#!/usr/bin/env node
// Run a JSON journey against one verification run's Idle Atlas instance in headless Chromium.
// Usage: drive.mjs RUN_ID JOURNEY.json [--headed]
//
// The browser profile lives in the run dir, so localStorage persists across `reload` steps
// and across separate drive.mjs calls within the same run. Every step is logged to
// <artifacts>/<journey>/steps.jsonl; failures save fail.png + fail.aria.txt and exit 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const [runId, journeyPath, ...flags] = process.argv.slice(2);
if (!runId || !journeyPath) {
  console.error('usage: drive.mjs RUN_ID JOURNEY.json [--headed]');
  process.exit(2);
}

const envFile = path.join(repo, '.verify/runs', runId, 'run.env');
if (!fs.existsSync(envFile)) {
  console.error(`drive: no run.env for ${runId}; run launch.sh first`);
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envFile, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);

const journey = JSON.parse(fs.readFileSync(journeyPath, 'utf8'));
const name = journey.name || path.basename(journeyPath, '.json');

// A journey states the sandbox it needs: `sandbox.save` is the run's VERIFY_SAVE (fixture | none | corrupt,
// default fixture) and `sandbox.tables` whether the run has game tables (default true). Refuse a mismatched run.
const want = { save: 'fixture', tables: true, ...journey.sandbox };
const have = {
  save: env.SAVE_MODE || 'none',
  tables: fs.existsSync(path.join(env.ENGINE_DATA, 'tables', 'actions.json')),
};
if (want.save !== have.save || want.tables !== have.tables) {
  console.error(`drive: ${name} needs sandbox ${JSON.stringify(want)}, but run ${runId} has ${JSON.stringify(have)}.` +
    ' Launch with VERIFY_SAVE / VERIFY_SAVE_FIXTURE / VERIFY_ENGINE_TABLES to match (see SKILL.md).');
  process.exit(2);
}
const outDir = path.join(env.ARTIFACT_DIR, name);
fs.mkdirSync(outDir, { recursive: true });
const logPath = path.join(outDir, 'steps.jsonl');
fs.writeFileSync(logPath, '');
const log = (entry) => fs.appendFileSync(logPath, JSON.stringify({ t: new Date().toISOString(), ...entry }) + '\n');

// Target spec -> Playwright locator. Prefer role+name; `label` exists because this app's
// <label>s are siblings of their inputs, not associated with them (no htmlFor).
function locate(root, t) {
  if (t.role) return root.getByRole(t.role, { name: t.name, exact: t.exact ?? true });
  if (t.label) {
    return root.locator(
      `xpath=//label[normalize-space(.)=${JSON.stringify(t.label)}]/following-sibling::*[1]` +
        `/descendant-or-self::*[self::input or self::select or self::textarea][1]`,
    );
  }
  if (t.title) return root.getByTitle(t.title, { exact: true });
  if (t.placeholder) return root.getByPlaceholder(t.placeholder, { exact: true });
  if (t.text) return root.getByText(t.text, { exact: t.exact ?? false });
  if (t.css) return root.locator(t.css);
  throw new Error(`unknown target ${JSON.stringify(t)}`);
}
// `within` scopes a step to the first element matching another target (e.g. one card).
const rootOf = (page, step) => (step.within ? locate(page, step.within).first() : page);
const one = (page, step, t) => {
  const loc = locate(rootOf(page, step), t);
  return t.nth !== undefined ? loc.nth(t.nth) : loc.first();
};

const FROZEN_TIME = '2026-01-01T12:00:00Z';
const ctx = await chromium.launchPersistentContext(path.join(env.RUN_DIR, 'browser-profile'), {
  headless: !flags.includes('--headed'),
  // Without this, glyph hinting of the heading web font varies between browser launches by a few pixels.
  args: ['--font-render-hinting=none'],
  viewport: journey.viewport || { width: 1440, height: 1000 },
});
const page = ctx.pages()[0] || (await ctx.newPage());
// Freeze Date to one instant before the first navigation, so time-of-day text (the header's
// last-sync clock) is the same on every run. Timers still run, so toasts still expire.
await page.clock.setFixedTime(new Date(FROZEN_TIME));
const consoleLines = [];
page.on('console', (m) => consoleLines.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => consoleLines.push(`[pageerror] ${e.message}`));
page.on('response', (r) => {
  if (r.url().includes('/api/melvor/')) consoleLines.push(`[api] ${r.status()} ${r.url().replace(env.URL, '')}`);
});

// Any string in a step can use {{NAME}}: a run.env value (e.g. {{SAVES_ROOT}}) or a value a `remember` step stored.
const vars = { ...env };
const fill = (v) => {
  if (typeof v === 'string') {
    return v.replace(/\{\{(\w+)\}\}/g, (_, k) => {
      if (!(k in vars)) throw new Error(`{{${k}}} used before a remember step set it`);
      return vars[k];
    });
  }
  if (Array.isArray(v)) return v.map(fill);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
  return v;
};

const timeout = journey.timeoutMs || 10000;
let i = 0;
let failed = null;
try {
  for (const rawStep of journey.steps) {
    i += 1;
    const step = fill(rawStep);
    const label = step.note || Object.keys(step).find((k) => !['note', 'within'].includes(k));
    let detail = '';
    if (step.goto !== undefined) {
      await page.goto(env.URL + step.goto, { waitUntil: 'networkidle' });
    } else if (step.viewport) {
      await page.setViewportSize(step.viewport);
      detail = `${step.viewport.width}x${step.viewport.height}`;
    } else if (step.addSave) {
      // Put the run's save fixture into the sandbox, as the game would write a first save.
      if (!env.SAVE_FIXTURE) throw new Error('addSave needs a run launched with VERIFY_SAVE_FIXTURE');
      const dest = path.join(env.SAVES_ROOT, '0', 'saves', 'save_0.sav');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(env.SAVE_FIXTURE, dest);
      detail = 'save_0.sav';
    } else if (step.remember) {
      // {"remember": "item", "from": T, "attr": "aria-label", "match": "^Protect (.*) from"}: the attribute (or
      // the text, without `attr`), narrowed to the regex's first group when `match` is given.
      const loc = one(page, step, step.from);
      const raw = step.attr ? await loc.getAttribute(step.attr, { timeout }) : await loc.innerText({ timeout });
      const m = step.match ? new RegExp(step.match).exec(raw ?? '') : null;
      if (step.match && !m) throw new Error(`${JSON.stringify(raw)} does not match ${step.match}`);
      vars[step.remember] = m ? m[1] : raw;
      detail = `${step.remember} = ${JSON.stringify(vars[step.remember])}`;
    } else if (step.reload) {
      await page.reload({ waitUntil: 'networkidle' });
    } else if (step.clearStorage) {
      await page.evaluate(() => localStorage.clear());
    } else if (step.click) {
      await one(page, step, step.click).click({ timeout });
    } else if (step.fill) {
      await one(page, step, step.fill).fill(String(step.value), { timeout });
    } else if (step.select) {
      await one(page, step, step.select).selectOption({ label: step.option }, { timeout });
    } else if (step.check !== undefined) {
      await one(page, step, step.target).setChecked(Boolean(step.check), { timeout });
    } else if (step.expectVisible) {
      await one(page, step, step.expectVisible).waitFor({ state: 'visible', timeout });
    } else if (step.expectHidden) {
      // Passes when no match is visible (in `within`, if given) once the timeout's worth of rendering settles.
      const t = step.expectHidden;
      const loc = locate(rootOf(page, step), t);
      await loc.first().waitFor({ state: 'hidden', timeout }).catch(() => {
        throw new Error(`${JSON.stringify(t)} is still visible`);
      });
    } else if (step.expectText) {
      const loc = one(page, step, step.expectText);
      const want = step.contains;
      await page.waitForFunction(
        ([el, w]) => (el && 'value' in el && el.tagName !== 'OPTION' ? el.value : el?.innerText ?? '').includes(w),
        [await loc.elementHandle({ timeout }), want],
        { timeout },
      ).catch(async () => {
        throw new Error(`expected text containing ${JSON.stringify(want)}, got ${JSON.stringify(await loc.innerText().catch(() => loc.inputValue()))}`);
      });
    } else if (step.expectValue) {
      const loc = one(page, step, step.expectValue);
      const got = await loc.inputValue({ timeout });
      if (got !== String(step.equals)) throw new Error(`expected value ${JSON.stringify(String(step.equals))}, got ${JSON.stringify(got)}`);
      detail = got;
    } else if (step.expectAttr) {
      const loc = one(page, step, step.expectAttr);
      const got = await loc.getAttribute(step.attr, { timeout });
      if (got !== String(step.equals)) throw new Error(`expected ${step.attr}=${JSON.stringify(String(step.equals))}, got ${JSON.stringify(got)}`);
      detail = got;
    } else if (step.screenshot) {
      const file = path.join(outDir, `${String(i).padStart(2, '0')}-${step.screenshot}.png`);
      // Park the cursor in a corner: one left over a card gives it the hover glow and lift.
      await page.mouse.move(0, 0);
      await page.screenshot({ path: file, fullPage: Boolean(step.fullPage), animations: 'disabled', caret: 'hide' });
      detail = file;
    } else if (step.aria) {
      const file = path.join(outDir, `${String(i).padStart(2, '0')}-${step.aria}.aria.txt`);
      const root = step.within ? rootOf(page, step) : page.locator('body');
      fs.writeFileSync(file, await root.ariaSnapshot({ timeout }));
      detail = file;
    } else if (step.storage) {
      const file = path.join(outDir, `${String(i).padStart(2, '0')}-${step.storage}.localStorage.json`);
      const data = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
      detail = file;
    } else if (step.expectStorage) {
      // Side-effect check: read the persisted app state and compare one dotted path. A `*` part matches any key,
      // and the step passes if any match equals (e.g. `keepList.*` for a keep-list entry whose id the journey
      // doesn't know).
      const { key, path: p, equals } = step.expectStorage;
      const got = await page.evaluate(([k, pp]) => {
        let vs = [JSON.parse(localStorage.getItem(k) || 'null')];
        for (const part of pp.split('.')) {
          vs = part === '*' ? vs.flatMap((v) => (v && typeof v === 'object' ? Object.values(v) : [])) : vs.map((v) => v?.[part]);
        }
        return pp.split('.').includes('*') ? vs : vs[0];
      }, [key, p]);
      const hit = p.split('.').includes('*')
        ? got.some((v) => JSON.stringify(v) === JSON.stringify(equals))
        : JSON.stringify(got) === JSON.stringify(equals);
      if (!hit) throw new Error(`localStorage ${key}.${p} = ${JSON.stringify(got)}, expected ${JSON.stringify(equals)}`);
      detail = JSON.stringify(got);
    } else if (step.expectNoStorage) {
      // The persisted app state has no value at this dotted path (dropped, or never written).
      const { key, path: p } = step.expectNoStorage;
      const got = await page.evaluate(([k, pp]) => {
        let v = JSON.parse(localStorage.getItem(k) || 'null');
        for (const part of pp.split('.')) v = v?.[part];
        return v;
      }, [key, p]);
      if (got !== undefined) throw new Error(`localStorage ${key}.${p} = ${JSON.stringify(got)}, expected no value`);
    } else if (step.wait) {
      await page.waitForTimeout(step.wait);
    } else {
      throw new Error(`unknown step ${JSON.stringify(step)}`);
    }
    log({ step: i, action: label, ok: true, ...(detail ? { detail } : {}) });
    console.log(`ok   ${String(i).padStart(2)} ${label}${detail ? ` -> ${detail}` : ''}`);
  }
} catch (err) {
  failed = err;
  log({ step: i, ok: false, error: err.message.split('\n')[0] });
  console.log(`FAIL ${String(i).padStart(2)} ${err.message.split('\n')[0]}`);
  await page.screenshot({ path: path.join(outDir, 'fail.png') }).catch(() => {});
  await page.locator('body').ariaSnapshot().then((s) => fs.writeFileSync(path.join(outDir, 'fail.aria.txt'), s)).catch(() => {});
} finally {
  fs.writeFileSync(path.join(outDir, 'console.log'), consoleLines.join('\n') + '\n');
  await ctx.close();
}
console.log(`${failed ? 'FAILED' : 'PASSED'} ${name}: evidence in ${outDir}`);
process.exit(failed ? 1 : 0);

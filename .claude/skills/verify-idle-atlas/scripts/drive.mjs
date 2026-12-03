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

const timeout = journey.timeoutMs || 10000;
let i = 0;
let failed = null;
try {
  for (const step of journey.steps) {
    i += 1;
    const label = step.note || Object.keys(step).find((k) => !['note', 'within'].includes(k));
    let detail = '';
    if (step.goto !== undefined) {
      await page.goto(env.URL + step.goto, { waitUntil: 'networkidle' });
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
      // Side-effect check: read the persisted app state and compare one dotted path.
      const { key, path: p, equals } = step.expectStorage;
      const got = await page.evaluate(([k, pp]) => {
        let v = JSON.parse(localStorage.getItem(k) || 'null');
        for (const part of pp.split('.')) v = v?.[part];
        return v;
      }, [key, p]);
      if (JSON.stringify(got) !== JSON.stringify(equals)) throw new Error(`localStorage ${key}.${p} = ${JSON.stringify(got)}, expected ${JSON.stringify(equals)}`);
      detail = JSON.stringify(got);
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

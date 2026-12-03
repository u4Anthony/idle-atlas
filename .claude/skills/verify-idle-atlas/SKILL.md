---
name: verify-idle-atlas
description: Launch and drive the real Idle Atlas web UI (React + Vite, Melvor Idle 2 planner) in headless Chromium to prove user-visible behavior and capture screenshots, ARIA snapshots and persisted-state evidence. Use after changing anything in src/, vite-plugin-melvor-sync.js or the save API, or when asked to verify, demo or screenshot an Idle Atlas feature.
---

# Verify Idle Atlas

Idle Atlas is a browser app. Its only backend is the Vite dev server: `vite-plugin-melvor-sync.js` serves `/api/melvor/*`, watches a Melvor save directory and runs `scripts/melvor_engine.py` for live data. `npm run build` / `preview` have **no** save API, so always verify against the dev server.

Everything below runs from the repo root. Helpers live in `.claude/skills/verify-idle-atlas/scripts/` (call that `$S`). Journeys (step lists the driver runs) live in `.claude/skills/verify-idle-atlas/journeys/`. The feature map in `features/` says which journey proves what.

## Launch

```bash
S=.claude/skills/verify-idle-atlas/scripts
RUN_ID=my-check                     # any unique name; omit to get a timestamped one
source "$($S/launch.sh $RUN_ID)"    # exports RUN_ID URL PORT PID PGID RUN_DIR ARTIFACT_DIR SAVES_ROOT
```

`launch.sh`:

- installs the app's deps (`npm ci`) and the harness's own deps (`playwright-core`, in `scripts/node_modules`, not the app's `package.json`) if missing
- creates `.verify/runs/$RUN_ID/` (scratch: server log, browser profile, empty `saves/`) and `.verify/artifacts/$RUN_ID/` (evidence); `.verify/` is gitignored
- picks a free port in 5210-5299 (or `VERIFY_PORT`), then starts vite in its own process group with `MELVOR_SAVES_ROOT=$RUN_DIR/saves`. It uses `scripts/vite.verify.config.js` (the repo's `vite.config.js` plus a per-run `cacheDir`) and `--bypass-lock`. Vite 8 normally refuses a second dev server for the same project, and these settings let a verification run sit beside the developer's own `npm run dev` without sharing `node_modules/.vite`. The vite pid, which is also the PGID, is in `$RUN_DIR/vite.pid` and `run.env`.
- prints the `run.env` path only when ready. Ready means `/` serves the page shell **and** `/api/melvor/saves` answers with `steamRoot` equal to this run's sandbox. It exits non-zero and prints the server log otherwise.

There is no database or seed step. The app starts on the built-in **Mid-Game Act 1/2** preset when its localStorage is empty, and every journey begins with `clearStorage` + `reload` to reach that baseline. The sandbox save root is empty on purpose: the player's real Melvor saves are never read.

Isolation: each run has its own port, save root, Vite cache and Chromium profile. Two runs side by side, plus a developer's `npm run dev`, have been tested together, and cleaning up a run left the others running. Do **not** point two runs at the same real save directory. The Python engine shares `engine/melvor2sim/data/` (or `$MELVOR2SIM_DATA`) as its on-disk cache, and the plugin only serializes engine calls within one server.

## Doctor

```bash
$S/doctor.sh $RUN_ID
```

Read-only. It checks that the pid is alive and is our vite on our port, that vite's `MELVOR_SAVES_ROOT` is the sandbox, that the page and save API answer for this run, that the harness deps are present, and that the artifacts dir exists. It also prints the git revision and whether there are uncommitted changes. Any `FAIL` line means do not drive: run cleanup and launch again. Run it first whenever a journey fails strangely.

## Drive

```bash
node $S/drive.mjs $RUN_ID .claude/skills/verify-idle-atlas/journeys/profile-keep-list.json   # add --headed to watch
```

The driver opens headless Chromium with the run's persistent profile, so localStorage survives `reload` steps and later `drive.mjs` calls in the same run. It runs the steps in order and prints `ok`/`FAIL` per step. It exits 0 only if every step passed.

Journey format: `{ "name": "...", "steps": [ ... ] }`. A step may carry `"note"` (logged) and `"within": <target>` (scope to the first match of another target, e.g. one table row).

| Step | Does |
|---|---|
| `{"goto": "/"}` / `{"reload": true}` / `{"clearStorage": true}` | navigate, reload, wipe localStorage |
| `{"click": T}` | click |
| `{"fill": T, "value": "..."}` | type into input/textarea |
| `{"select": T, "option": "visible label"}` | choose a `<select>` option by its text |
| `{"check": true\|false, "target": T}` | set a checkbox |
| `{"expectVisible": T}` / `{"expectHidden": T}` | wait for visible / assert not visible |
| `{"expectText": T, "contains": "..."}` | element text (or input value) contains |
| `{"expectValue": T, "equals": "..."}` | input/select value equals |
| `{"expectAttr": T, "attr": "aria-pressed", "equals": "true"}` | attribute equals |
| `{"expectStorage": {"key": "mi2_optimizer_state_v1", "path": "keepList.oak_logs", "equals": true}}` | persisted app state (dotted path) equals |
| `{"screenshot": "name", "fullPage": false}` / `{"aria": "name"}` / `{"storage": "name"}` | evidence: PNG, ARIA snapshot, localStorage dump |
| `{"wait": 500}` | last resort |

Targets `T`, most stable first:

- `{"role": "button", "name": "Gold Optimizer"}` matches the exact accessible name. Add `"exact": false` for a substring.
- `{"label": "Current GP"}` matches the input or select right after a `<label>` with that text. The app's labels are **not** linked to their inputs (no `htmlFor`), so `getByLabel` finds nothing. Use this form instead. Labels render in uppercase through CSS; use the source text (`Target Skill`, not `TARGET SKILL`).
- `{"title": "Switch starter preset"}`, `{"placeholder": "Search items..."}`, `{"text": "...", "exact": true}`
- `{"css": "main input[type=number]"}` is the last resort, for unlabelled controls.
- Any target can add `"nth": 2`.

Stable handles in this app:

- Navigation buttons: `Skill Leveling`, `Gold Optimizer`, `Offline / AFK`, `ROI & Combat`, `Profile & Bank`
- Each tab's `h2`: `Skill Leveling Optimizer`, `Gold-Making Optimizer`, `Offline / AFK Session Planner`, `Upgrade ROI, Unlocks & Combat Tools`, `Character Profile, Bank & Data Editor`
- Header: preset select titled `Switch starter preset`; `Save / Load JSON`; sync button `Live Sync` / `Sync Paused`; `Force refresh save file now`; GP total text such as `185.0k GP`
- Keep-list buttons, named `Protect <Item> from liquidation` or `Remove <Item> protection`, with `aria-pressed`
- Toasts are plain text (`Loaded preset: …`, `Profile & data imported successfully!`) and disappear after 3 s. Assert them immediately after the action.

To explore an unmapped screen, write a short journey made of `goto` + `click` + `aria` steps and read the `.aria.txt` it produces. That shows the real names before you write assertions.

## Evidence

Everything goes to `.verify/artifacts/$RUN_ID/<journey name>/`:

- `steps.jsonl`: one line per step, with action, ok/error and detail
- `NN-<name>.png`, `NN-<name>.aria.txt`, `NN-<name>.localStorage.json`, numbered by step
- `console.log`: browser console and page errors, plus every `/api/melvor/*` response status
- `fail.png` + `fail.aria.txt` on the first failing step
- `server.log` (the vite log), copied in by cleanup

Proof standards:

- Drive the real user path, meaning navigation buttons and visible controls. Don't call React setters or write localStorage to create a state. The only allowed localStorage write is `clearStorage`, which resets to the baseline.
- Capture the action and the resulting state: a screenshot or ARIA snapshot before **and** after a change.
- Check side effects as well as the screen. A change in this app should persist to localStorage key `mi2_optimizer_state_v1`, so assert it with `expectStorage`. Then `reload` and read it back through the UI.
- Prove a cross-feature effect from the second view. For example, a keep-list lock must show up in Gold Optimizer › Bank Liquidation, not only on the lock button.
- Report what this sandbox cannot reach (live save decoding, engine plans, combat safety) as **not verified**, giving the reason. Never count the fallback calculation as proof of the live engine.
- Don't weaken a journey to get a pass. If a precondition is missing, the journey fails and the reason goes in that feature's `Gotchas`.

## Cleanup

```bash
$S/cleanup.sh $RUN_ID
```

Cleanup SIGTERMs (then SIGKILLs) the process group `launch.sh` recorded, and only if its leader is still our vite on our port. It never kills by process name. It copies `server.log` into the artifacts, then deletes `.verify/runs/$RUN_ID/` (browser profile, sandbox saves). `.verify/artifacts/$RUN_ID/` is **kept**. Run cleanup after every run, failed ones included. Delete old artifact folders by hand once they're no longer needed.

## Not reachable in a bare checkout

The live-save path (`/api/melvor/profile`, `/plan`, `/safety`, the "Dynamic Live Engine" sidebar, the `Live Save Engine` badge) needs three things:

1. a real Melvor Idle 2 `.sav` in `$SAVES_ROOT/<steamId>/saves/save_*.sav`
2. the simulator's generated game tables in `engine/melvor2sim/data/tables/` (or `$MELVOR2SIM_DATA/tables/`), built from an installed copy of the game (see `engine/melvor2sim/README.md`)
3. a Python with the engine installed (`pip install -e engine`, which brings `brotli`); set `MELVOR_PYTHON` before launch to choose it

Without them, the UI runs on built-in fallback data and labels it (`No save file found (showing local fallback calculation)`, `Fallback Modifiers`). See `features/live-save-sync.md`.

## Feature map

Start at `features/README.md`. It lists each feature, the journey that proves it and the entry points that are still unmapped.

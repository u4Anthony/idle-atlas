---
name: verify-idle-atlas
description: Launch and drive the real Idle Atlas web UI (React + Vite, Melvor Idle 2 planner) in headless Chromium to prove user-visible behavior and capture screenshots, ARIA snapshots and persisted-state evidence. Use after changing anything in frontend/src/, backend/ or the save API, or when asked to verify, demo or screenshot an Idle Atlas feature.
---

# Verify Idle Atlas

Idle Atlas is a browser app with a Python backend. `python -m backend` (FastAPI, in `backend/`) serves `/api/melvor/*`, watches a Melvor save directory and holds one melvor2sim World for live data. In dev, the Vite dev server proxies `/api` to it. In production, the backend serves the `npm --prefix frontend run build` output itself, so one process serves page and API. The skill launches either shape: `dev` (default) or `prod`.

Everything below runs from the repo root. Helpers live in `.claude/skills/verify-idle-atlas/scripts/` (call that `$S`). Journeys (step lists the driver runs) live in `.claude/skills/verify-idle-atlas/journeys/`. The feature map in `features/` says which journey proves what.

## Launch

```bash
S=.claude/skills/verify-idle-atlas/scripts
RUN_ID=my-check                     # any unique name; omit to get a timestamped one
source "$($S/launch.sh $RUN_ID)"    # exports RUN_ID VERIFY_MODE URL PORT API_URL API_PORT API_PID WEB_PID RUN_DIR ARTIFACT_DIR SAVES_ROOT ENGINE_DATA
# production shape: VERIFY_MODE=prod $S/launch.sh $RUN_ID
```

`launch.sh`:

- installs the app's deps (`npm ci` in `frontend/`) and the harness's own deps (`playwright-core`, in `scripts/node_modules`, not the app's `package.json`) if missing
- picks the backend's Python: `MELVOR_PYTHON`, else the repo's `.venv/bin/python`, else `python3`. It must have `pip install -e ./engine -e "./backend[test]"`; launch stops if it can't import `backend`.
- creates `.verify/runs/$RUN_ID/` (scratch: server logs, browser profile, empty `saves/`, and `engine-data/`) and `.verify/artifacts/$RUN_ID/` (evidence); `.verify/` is gitignored
- gives the run its own engine data dir, `MELVOR2SIM_DATA=$RUN_DIR/engine-data`, with `tables` linked to `${VERIFY_ENGINE_TABLES:-engine/melvor2sim/data/tables}` when that exists. Two runs never share decoded-save files.
- picks free ports in 5210-5299 (`VERIFY_PORT` fixes the page's port) and starts each server in its own process group with `MELVOR_SAVES_ROOT=$RUN_DIR/saves`. Each pid, which is also its PGID, is in `$RUN_DIR/api.pid` / `web.pid` and `run.env`.
  - `dev`: the backend on `$API_PORT`, then vite on `$PORT` with `IDLE_ATLAS_PORT=$API_PORT`. Vite uses `scripts/vite.verify.config.js` (the repo's `frontend/vite.config.js` plus a per-run `cacheDir`) and `--bypass-lock`. Vite 8 normally refuses a second dev server for the same project, and these settings let a verification run sit beside the developer's own `npm --prefix frontend run dev` without sharing `frontend/node_modules/.vite`.
  - `prod`: `vite build` into `$RUN_DIR/dist` (log: `build.log`), then only the backend, on `$PORT`, serving that build (`--dist`). `WEB_PID` is empty.
- prints the `run.env` path only when ready. Ready means `/` serves the page shell **and** `/api/melvor/saves`, fetched through the page's own origin, answers with `steamRoot` equal to this run's sandbox. Otherwise it prints the logs, stops whatever it started and exits non-zero.

There is no database or seed step. The app starts on the built-in **Mid-Game Act 1/2** preset when its localStorage is empty, and every journey begins with `clearStorage` + `reload` to reach that baseline. The sandbox save root is empty on purpose: the player's real Melvor saves are never read.

Isolation: each run has its own ports, save root, engine data dir, Vite cache and Chromium profile. Two runs side by side, plus a developer's `npm --prefix frontend run dev`, can run together, and cleaning up a run leaves the others running. Within one run the backend serializes engine calls: one lock covers loading the save into its World and running the command.

## Doctor

```bash
$S/doctor.sh $RUN_ID
```

Read-only. It checks that the backend (and, in dev, vite) pid is alive and is ours on our port, that the backend's `MELVOR_SAVES_ROOT` and `MELVOR2SIM_DATA` are the run's, that vite proxies to this run's backend, that the page and save API answer for this run, that the harness deps are present, and that the artifacts dir exists. It also prints the git revision and whether there are uncommitted changes. Any `FAIL` line means do not drive: run cleanup and launch again. Run it first whenever a journey fails strangely.

## Drive

```bash
node $S/drive.mjs $RUN_ID .claude/skills/verify-idle-atlas/journeys/profile-keep-list.json   # add --headed to watch
```

The driver opens headless Chromium with the run's persistent profile, so localStorage survives `reload` steps and later `drive.mjs` calls in the same run. Before the first navigation it freezes the page's clock (`Date`) at 2026-01-01 12:00 UTC, so time-of-day text such as the header's last-sync time is the same on every run; timers still run. Before each screenshot it moves the mouse to (0, 0), so no hover style leaks into the image. It runs the steps in order and prints `ok`/`FAIL` per step. It exits 0 only if every step passed.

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
- `api.log` (the backend), `server.log` (vite, dev mode) and `build.log` (prod mode), copied in by cleanup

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

Cleanup SIGTERMs (then SIGKILLs) each process group `launch.sh` recorded (vite, then the backend), and only if its leader is still our server on our port. It never kills by process name. It copies the logs into the artifacts, then deletes `.verify/runs/$RUN_ID/` (browser profile, sandbox saves). `.verify/artifacts/$RUN_ID/` is **kept**. Run cleanup after every run, failed ones included. Delete old artifact folders by hand once they're no longer needed.

## Not reachable in a bare checkout

The live-save path (`/api/melvor/profile`, `/plan`, `/safety`, the "Dynamic Live Engine" sidebar, the `Live Save Engine` badge) needs three things:

1. a real Melvor Idle 2 `.sav` in `$SAVES_ROOT/<steamId>/saves/save_*.sav`
2. the simulator's generated game tables in `engine/melvor2sim/data/tables/` (or point `VERIFY_ENGINE_TABLES` at them), built from an installed copy of the game (see `engine/melvor2sim/README.md`)
3. the backend's Python, which launch already requires, with the engine installed (it brings `brotli`)

Without them, the UI runs on built-in fallback data and labels it (`No save file found (showing local fallback calculation)`, `Fallback Modifiers`). See `features/live-save-sync.md`.

## Feature map

Start at `features/README.md`. It lists each feature, the journey that proves it and the entry points that are still unmapped.

# Idle Atlas verification map

This directory is the maintained source for verifying what Idle Atlas users can see and do. Read this index before driving the app, then use the matching feature file and its journey as the recipe.

## Baseline preconditions

- Launch with `source "$(.claude/skills/verify-idle-atlas/scripts/launch.sh $RUN_ID)"`. You get the app at `$URL` (dev mode: vite plus the backend; `VERIFY_MODE=prod`: the backend serving a build) with an empty sandbox save root.
- Require a clean `doctor.sh $RUN_ID` before driving.
- Baseline app state is the built-in **Mid-Game Act 1/2 (Lv 50–70)** preset: 185.0k GP, total level 1405, Woodcutting 62, Mining 68, Oak Logs ×310, an empty keep list. Every journey reaches it with `goto /`, `clearStorage`, `reload`.
- Never drive an instance that this run's `launch.sh` did not start.

## Driving conventions

- Run journeys with `node .claude/skills/verify-idle-atlas/scripts/drive.mjs $RUN_ID <journey.json>`.
- Prefer role + accessible name. Use `{"label": ...}` for form fields, because the app's `<label>`s are not linked to their inputs.
- Treat names as literal, including `×`, `·`, `–` and `…`.
- Each journey resets to the baseline itself, so journeys can run in any order within one run.

## Proof and skip reporting

- UI proof is the `steps.jsonl` pass log plus at least one ARIA snapshot and one screenshot with the Idle Atlas header visible.
- Mutation proof includes `expectStorage` on `mi2_optimizer_state_v1`, plus a reload or a second view that reads the value back.
- Record the feature ID and the journey file next to every artifact you cite.
- Report a path that can't be reached with the command you tried and the precondition that was missing. A fallback calculation is not proof of the live engine.

## Feature entry contract

Each feature file opens with an H1 and a paragraph on what the user sees, then four H2s in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with drive.mjs`, `Gotchas`.

## Features

| Feature | File | Journey | Proven in a bare checkout |
|---|---|---|---|
| App shell, navigation, presets, JSON backup | [shell-navigation.md](./shell-navigation.md) | `journeys/shell-navigation.json` | yes |
| Profile & Bank editing and the keep list | [profile-keep-list.md](./profile-keep-list.md) | `journeys/profile-keep-list.json` | yes |
| Skill Leveling planner | [skill-leveling.md](./skill-leveling.md) | `journeys/skill-leveling.json` | fallback only; live plan needs a save |
| Gold Optimizer | [gold-optimizer.md](./gold-optimizer.md) | `journeys/gold-optimizer.json` | yes (bundled item data) |
| Live save sync | [live-save-sync.md](./live-save-sync.md) | `journeys/live-save-sync-empty.json` | empty-sandbox states only |

## Not yet mapped

- **Offline / AFK** (`Offline / AFK Session Planner`): activity picker and session KPIs.
- **ROI & Combat**: ROI calculator and presets, Unlock Checklist, `Can I Idle? (Auto-Eat Safety)` (needs a live save), Rare Drop Dry-Streak Calculator.
- **Profile & Bank › Add Custom Action / Early Access Hotfix Override** form.
- **Mobile layout**: the `Toggle navigation` button below the `lg` breakpoint.

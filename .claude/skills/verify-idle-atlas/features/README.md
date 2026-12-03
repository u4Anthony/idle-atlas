# Idle Atlas verification map

This directory is the maintained source for verifying what Idle Atlas users can see and do. Read this index before driving the app, then use the matching feature file and its journey as the recipe.

## Baseline preconditions

- Launch with `source "$(.claude/skills/verify-idle-atlas/scripts/launch.sh $RUN_ID)"`. You get the app at `$URL` (dev mode: vite plus the backend; `VERIFY_MODE=prod`: the backend serving a build) with a sandbox save root filled as the journey's `sandbox` asks (see SKILL.md › Launch).
- Require a clean `doctor.sh $RUN_ID` before driving.
- Baseline app state is the loaded save plus empty player settings (no keep list, no custom actions, no what-if edits). Every journey reaches it with `goto /`, `clearStorage`, `reload`; save-backed journeys then wait for `Dynamic Live Engine`.
- Never drive an instance that this run's `launch.sh` did not start.

## Driving conventions

- Run journeys with `node .claude/skills/verify-idle-atlas/scripts/drive.mjs $RUN_ID <journey.json>`.
- Prefer role + accessible name. Use `{"label": ...}` for form fields, because the app's `<label>`s are not linked to their inputs.
- Treat names as literal, including `×`, `·`, `–` and `…`.
- Each journey resets to the baseline itself, so journeys with the same `sandbox` can run in any order within one run.
- Committed journeys are save-agnostic: no character names, GP, levels or item counts from the fixture. Use `remember` and `{{name}}` to act on whatever the save holds.

## Proof and skip reporting

- UI proof is the `steps.jsonl` pass log plus at least one ARIA snapshot and one screenshot with the Idle Atlas header visible.
- Mutation proof includes `expectStorage` on `mi2_optimizer_state_v1`, plus a reload or a second view that reads the value back.
- Record the feature ID and the journey file next to every artifact you cite.
- Report a path that can't be reached with the command you tried and the precondition that was missing. The app shows no numbers the engine didn't send, so a missing plan is a finding, not a fallback.

## Feature entry contract

Each feature file opens with an H1 and a paragraph on what the user sees, then four H2s in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with drive.mjs`, `Gotchas`.

## Features

| Feature | File | Journey | Sandbox |
|---|---|---|---|
| No-save screen and disabled tabs | [no-save-screen.md](./no-save-screen.md) | `journeys/no-save-screen.json`, `engine-data-missing.json`, `decode-failed.json` | none / no tables / corrupt |
| App shell, navigation, JSON backup | [shell-navigation.md](./shell-navigation.md) | `journeys/shell-navigation.json` | save fixture |
| Profile & Bank editing and the keep list | [profile-keep-list.md](./profile-keep-list.md) | `journeys/profile-keep-list.json` | save fixture |
| Skill Leveling planner | [skill-leveling.md](./skill-leveling.md) | `journeys/skill-leveling.json` | save fixture |
| Gold Optimizer | [gold-optimizer.md](./gold-optimizer.md) | `journeys/gold-optimizer.json` | save fixture |
| Offline / AFK planner | [afk-planner.md](./afk-planner.md) | `journeys/afk-planner.json` | save fixture |
| Live save sync | [live-save-sync.md](./live-save-sync.md) | covered by the journeys above | save fixture |

## Not yet mapped

- **ROI & Combat**: ROI calculator and its examples, Unlock Checklist, `Can I Idle? (Auto-Eat Safety)` (needs a live save), Rare Drop Dry-Streak Calculator.
- **Profile & Bank › Add Custom Action / Early Access Hotfix Override** form.
- **Mobile layout**: the `Toggle navigation` button below the `lg` breakpoint. (The no-save journeys screenshot phone width but don't drive the menu.)

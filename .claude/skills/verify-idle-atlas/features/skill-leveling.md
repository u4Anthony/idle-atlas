# Skill Leveling planner

Skill Leveling plans a route from a skill's current level to a target level. It shows remaining XP, total time, XP/hr, action count and pet chance, plus a stage table of which action to train at each level band. Every number is the engine's: the Python engine builds the plan (pet chance included) from the loaded save and any what-if levels, and the tab marks it `Live Save Engine`. The tab computes no estimate of its own: while the plan loads it says `Calculating the engine’s route…`, on an error it shows `Live planner error: …` with `Retry`, a target the planner can't take (at or below the current level, or past the planner's max level, the profile's `plannerMaxLevel`) is a validation message naming the valid range, without `Retry`, and while sync is paused it can still plan from the last loaded save and any what-if levels.

## Sub-features

- `level-skill-pick` chooses the skill to plan.
- `level-target` sets the target by number or with a chip (`50`, `70 (Act 2)`, `80`, `92 (50%)`, `99 (EA Cap)`). The input and chips stop at the planner's max level (99), so there is no `120` chip.
- `level-current-edit` edits the current level as a what-if override and uses it for plans. Profile & Bank edits stay until reset; edits made here reset when changing skill or tab.
- `level-modes` switches between `Available Now · Use Bank`, `Available Now · Gather/Buy` and `Available Now · No Shop`.
- `level-stages` shows the stage table `Time Allocation by Stage · Available Now` and, when the engine provides one, `Best Path with Further Unlocks`.
- `level-live-plan` shows the engine plan with a `Live Save Engine` badge.
- `level-pet` shows the chance of the skill's pet over the route (the game's Pet table: 1 in its ScaleFactor per XP), or `Owned` when the save already has the pet.
- `level-plan-states` shows loading, error with `Retry`, and an out-of-range target as a validation message. A plan loaded while sync is paused is marked `Last Plan · Sync Paused`.

## How to get to it (user POV)

- `Skill Leveling` in the left navigation (the default tab).
- Controls: `Target Skill` select, `Current Level` and `Target Level` inputs, the target chips, and the mode buttons.

## Driving it with drive.mjs

Preconditions: the save fixture and tables; wait for `Dynamic Live Engine`.

- **Target.** Click `99 (EA Cap)`. `Target Level` reads `99`.
- **Engine plan.** `Live Save Engine` is visible and `Live planner error` is not. The heading `Time Allocation by Stage · Available Now` and a stage cell starting `Lv ` appear.
- **Edit current level.** Fill `{"label":"Current Level"}` with `70`. The selected option ends `(Lv 70)`, storage has `skills.Woodcutting.level = 70`, and the XP under the input reads `737,627 XP` (the engine's XP table).
- **Paused.** Click `Live Sync`: `Last Plan · Sync Paused` replaces the badge and the stages stay. Click `Available Now · No Shop`: `Sync is paused` replaces the stages. Click `Sync Paused` to resume: `Live Save Engine` and the stages return.
- **Proof.** `journeys/skill-leveling.json`. Artifacts: `plan-to-99.{png,aria.txt}` (full page), `paused-no-plan.png`.

## Gotchas

- The h2's accessible name includes the badge (`Skill Leveling Optimizer Live Save Engine`). Match it with `"exact": false`.
- Until the engine's plan arrives there are no stages or KPI cards. Wait for `Live Save Engine` before a screenshot or a check of plan numbers.
- The backend answers an out-of-range target with HTTP 400 and `validRange`. The tab only sends one after an edited `Current Level` below the save's level (the engine plans from the save's level), for example `Current Level` 1 and target 2. The browser logs the 400 as a console error, so committed journeys don't drive it.
- The engine plans from the save's level, not an edited `Current Level`, so stage cells keep the save's level after the edit.
- The journey plans Woodcutting to 99. On a save with Woodcutting at 99 or more there is no route to plan.

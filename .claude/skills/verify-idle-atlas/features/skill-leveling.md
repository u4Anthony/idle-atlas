# Skill Leveling planner

Skill Leveling plans a route from a skill's current level to a target level. It shows remaining XP, total time, XP/hr, action count and pet chance, plus a stage table of which action to train at each level band. With a live save, the Python engine builds the plan. Without one, the UI uses its built-in action data and labels the result as a fallback.

## Sub-features

- `level-skill-pick` chooses the skill to plan.
- `level-target` sets the target by number or with a chip (`50`, `70 (Act 2)`, `80`, `92 (50%)`, `99 (EA Cap)`, `120`).
- `level-current-edit` edits the current level, which writes back to the profile.
- `level-modes` switches between `Available Now · Use Bank`, `Available Now · Gather/Buy` and `Available Now · No Shop`.
- `level-stages` shows the stage table `Time Allocation by Stage · Available Now` and, when the engine provides one, `Best Path with Further Unlocks`.
- `level-live-plan` shows the engine plan with a `Live Save Engine` badge. This needs a live save.

## How to get to it (user POV)

- `Skill Leveling` in the left navigation (the default tab).
- Controls: `Target Skill` select, `Current Level` and `Target Level` inputs, the target chips, and the mode buttons.

## Driving it with drive.mjs

Preconditions:

- Baseline preset (Mining Lv 68).
- An empty sandbox save root. Expect the fallback note.

- **Fallback label.** The text `No save file found (showing local fallback calculation)` is visible.
- **Pick skill.** Run `select {"label":"Target Skill"}` and choose `Mining (Lv 68)`. `Current Level` reads `68`.
- **Target.** Click `99 (EA Cap)`. `Target Level` reads `99` and a stage cell starts with `Lv 68 →`.
- **Edit current level.** Run `fill {"label":"Current Level"} = 70`. The selected option reads `Mining (Lv 70)`, storage has `skills.Mining.level = 70`, and the first stage cell starts with `Lv 70 →`.
- **Proof.** Run `journeys/skill-leveling.json`. Artifacts: `mining-70-to-99.{png,aria.txt}` (full page).

## Gotchas

- With no save, the browser console logs a `404 /api/melvor/plan?...` for every plan request. That's expected in the sandbox. A 500 is not.
- `level-live-plan` and the `Best Path with Further Unlocks` table are **not verified** in a bare checkout. They need the setup in `live-save-sync.md`. Report them as skipped, and don't count fallback numbers as engine output.
- The fallback stage numbers come from `DEFAULT_ACTIONS` in `frontend/src/App.jsx`, not from the simulator, so they can differ from engine plans.
- The option labels in `Target Skill` include the level (`Mining (Lv 68)`). Select by the full label.

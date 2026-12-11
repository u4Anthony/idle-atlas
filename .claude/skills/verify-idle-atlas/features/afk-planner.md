# Offline / AFK planner

The Offline / AFK tab answers "what happens if I leave one action running for N hours?", up to Melvor Idle 2's 24-hour offline cap. Every number is the engine's (`GET /api/melvor/afk?hours=&action=`), from the save's bank, levels and bonuses: the actions completed, the XP and levels gained, the gross GP value of the outputs, the chance of the skill's pet (or `Owned` when the save already has it), and, when an input runs out, when the session stalls, how many of the input are missing and how long gathering them takes. The full input-depletion table shows every bank input's window requirement and actual use, and the comparison table ranks all unlocked actions for the same window. What-if edits in Profile & Bank don't apply here.

## Sub-features

- `afk-window` sets the window with the slider or a chip (`2h`, `8h (Overnight)`, `12h`, `24h (Max Cap)`); the label reads `<N> Hours`.
- `afk-activity` picks the action: `Auto-Recommend Best Uninterrupted AFK Action` (the most XP among actions the bank can run to the end) or one unlocked action, grouped by skill.
- `afk-outcome` shows a clean-run banner (`… will run cleanly for the entire <N>h window …`) or a `Stall Warning: Halts at …` banner with the missing input and `Prep Gather Time`.
- `afk-kpis` shows `Expected XP` (with end XP), `Actual AFK Time` (with the action count), `Gross GP Value` and `Pet Drop Chance`.
- `afk-inputs` lists every bank input with per-action use, bank stock, the full-window requirement, actual session use, remaining stock and depletion time.
- `afk-compare` ranks all unlocked actions for the same window and starting bank, with actual time, total/end XP, end level, gross GP and stall outcome. Choosing a row loads that action.
- `afk-picker-recovery` returns a stale selected action to Auto with a notice when it disappears from the save.
- `afk-states` shows `Simulating the session from your save…` while the first session loads, and `AFK session unavailable: …` with `Retry` on an error.

## How to get to it (user POV)

- `Offline / AFK` in the left navigation.

## Driving it with drive.mjs

Preconditions: the save fixture and tables; wait for `Dynamic Live Engine`.

- **Open.** Click `Offline / AFK`. The heading `Offline / AFK Session Planner` appears, then `Expected XP` once the engine's session arrives.
- **Window.** Click `24h (Max Cap)`. `24 Hours` shows, and the outcome banner names the `24h window` (clean or stalled).
- **Proof.** `journeys/afk-planner.json`. Artifacts: `afk-24h.{png,aria.txt}`.

## Gotchas

- Which action Auto picks, and whether it stalls, depends on the save's bank. Committed journeys check only text both outcomes share (`24h window`); values for one save are checked outside the repo.
- The banner's `<N>h` follows the slider at once, before the new session arrives. Wait for a session value, not the banner, when checking numbers.
- With no unlocked action in the save there is no session and no KPI cards; the picker says `No unlocked actions were found in the current save.`

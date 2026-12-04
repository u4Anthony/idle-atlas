# Gold Optimizer

The Gold Optimizer helps a user reach a GP goal in two ways: by ranking repeatable GP methods by net GP/hr (`Sustainable GP Loops`), and by planning which bank stacks to sell and in what quantity (`Bank Liquidation`). Protected keep-list items are never planned for sale.

Every rate is the engine's, from each action's `rates` in the profile (custom actions: `POST /api/melvor/rates`), with the save's own bonuses: net GP/hr and XP/hr with the full input chain, and the full-cycle seconds for one finished item (`totalCycleSec`, including every mining/crafting step). The tab only ranks, filters and adds them up. An action whose input has no source in this save has no chain rate and is left out of the loops; its XP/hr shows `—` where it appears. Target quantities and bank-adjusted resource paths come from `POST /api/melvor/gold-plan`.

## Sub-features

- `gold-target` sets the GP goal with a number or a chip (`18k (Ranch)`, `100k`, `500k`, `1M`, `5M`). `Goal basis` chooses `Target total gold` (current GP counts toward the target) or `Gold to earn` (the target is the amount still to earn, current GP ignored).
- `gold-loops` ranks sustainable methods under `Top Sustainable Methods (Net GP/hr)`. `Rate basis` chooses `Active Skill Time` (only active gathering/crafting; passive crops, animals and the Grain Mill are treated as supplied) or `Sustained (24/7)` (GP/hr limited to one plot or animal per passive ingredient). `Full Cycle` shows the time for one finished item from raw resources, including all intermediate steps and the save's bonuses. `To Sell` shows how many final items (or runs, for coin methods) are needed for the current target. `Resources & path` expands the full chain: raw gathering, intermediate crafting, final item, with per-step quantities and active/sustained time. Each step lists the production bonuses applied to it (skip step, doubling, preservation, interval, and so on; hover a bonus for its sources).
- `gold-bank-items` is the `Use Bank Items` toggle beside `Unlocked Only`. On, the loops use unprotected bank stacks as free ingredients: the target quantity can include final items already in the bank, and each resource step shows what is taken from the bank and what still must be made. Protected stacks are excluded. Off, every method is planned from raw resources.
- `gold-liquidation` shows the goal shortfall and a per-item sell plan. `Best Processing` offers only actions whose every input has a source in this save (no `missingInput`); `Extra Profit` is signed (`+1.2k`, `-14`). `Full-Chain GP/hr` divides that extra profit by the full production time, so processing is not recommended from the final action's interval alone.
- `gold-filters` provides the `Unlocked Only` checkbox. (The Thug Chest Key comes from the save's toolbelt bonuses now; there is no checkbox.)

## How to get to it (user POV)

- `Gold Optimizer` in the left navigation.
- The `Sustainable GP Loops` / `Bank Liquidation` buttons at the top right of the tab.

## Driving it with drive.mjs

Preconditions: the save fixture and tables; wait for `Dynamic Live Engine`.

- **Open.** Click `Gold Optimizer`. The heading `Gold-Making Optimizer` and the loops heading `Top Sustainable Methods (Net GP/hr)` appear.
- **Goal basis.** `Target total gold` starts pressed. Click `Gold to earn` to ignore current GP; its explanation ends `is ignored; earn the full target amount.` Click `Target total gold` to restore the default.
- **Rate basis.** `Active Skill Time` starts pressed. Click `Sustained (24/7)` to cap rates at one plot/animal per passive ingredient; its explanation starts `Limits GP/hr to one plot or animal per passive ingredient`. Click `Active Skill Time` to restore the default.
- **Bank items.** `Use Bank Items` starts unpressed. Click it to use unprotected bank stacks; the heading becomes `Top Sustainable Methods (Bank-assisted Active GP/hr)`. Click again to restore raw-resource planning.
- **Resource path.** Each method has `Resources & path`; expand it to see `Sell <n> <item>`, per-step quantities, `from bank` amounts, and active and sustained time.
- **Goal.** Click `1M`. The target input (`{"css":"main input[type=number]"}`) reads `1000000`. The `Full Cycle` column is present.

- **Liquidation.** Click `Bank Liquidation`. `Goal shortfall:` and at least one table row (`main tbody tr`) appear.
- **Proof.** `journeys/gold-optimizer.json`. Artifacts: `loops-1m.png`, `liquidation-1m.{png,aria.txt}`.
- **Keep-list interaction.** Covered by `profile-keep-list.md` (`keep-liquidation`).

## Gotchas

- The Target GP input is labelled `Target GP:` and is the first number input in `main` on this tab. Use the CSS target.
- The goal, goal basis, rate basis and bank toggle reset to 500000, `Target total gold`, `Active Skill Time` and off when you leave the tab and come back. They aren't persisted.
- The input enforces a minimum of 1000. Typing a smaller value snaps to 1000.
- The shortfall and rows depend on the save's GP and bank. Values for one save are checked outside the repo.

# Gold Optimizer

The Gold Optimizer helps a user reach a GP goal in two ways: by ranking repeatable GP methods by net GP/hr (`Sustainable GP Loops`), and by planning which bank stacks to sell and in what quantity (`Bank Liquidation`). Protected keep-list items are never planned for sale.

Every rate is the engine's, from each action's `rates` in the profile (custom actions: `POST /api/melvor/rates`), with the save's own bonuses: net GP/hr and XP/hr with the full input chain, and, for processing, input use per action after preservation, output value per action and interval. The tab only ranks, filters and adds them up. An action whose input has no source in this save has no chain rate and is left out of the loops; its XP/hr shows `—` where it appears.

## Sub-features

- `gold-target` sets the GP goal with a number or a chip (`18k (Ranch)`, `100k`, `500k`, `1M`, `5M`).
- `gold-loops` ranks sustainable methods under `Top Sustainable Methods (Net GP/hr)`.
- `gold-liquidation` shows the goal shortfall and a per-item sell plan. `Best Processing` offers only actions whose every input has a source in this save (no `missingInput`); `Extra Profit` is signed (`+1.2k`, `-14`).
- `gold-filters` provides the `Unlocked Only` checkbox. (The Thug Chest Key comes from the save's toolbelt bonuses now; there is no checkbox.)

## How to get to it (user POV)

- `Gold Optimizer` in the left navigation.
- The `Sustainable GP Loops` / `Bank Liquidation` buttons at the top right of the tab.

## Driving it with drive.mjs

Preconditions: the save fixture and tables; wait for `Dynamic Live Engine`.

- **Open.** Click `Gold Optimizer`. The heading `Gold-Making Optimizer` and the loops heading `Top Sustainable Methods (Net GP/hr)` appear.
- **Goal.** Click `1M`. The target input (`{"css":"main input[type=number]"}`) reads `1000000`.
- **Liquidation.** Click `Bank Liquidation`. `Goal shortfall:` and at least one table row (`main tbody tr`) appear.
- **Proof.** `journeys/gold-optimizer.json`. Artifacts: `loops-1m.png`, `liquidation-1m.{png,aria.txt}`.
- **Keep-list interaction.** Covered by `profile-keep-list.md` (`keep-liquidation`).

## Gotchas

- The Target GP input has no label element, only a `Target GP:` span. Use the CSS target. It is the first number input in `main` on this tab.
- The goal resets to 500000 when you leave the tab and come back. It isn't persisted.
- The input enforces a minimum of 1000. Typing a smaller value snaps to 1000.
- The shortfall and rows depend on the save's GP and bank. Values for one save are checked outside the repo.

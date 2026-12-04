# Gold Optimizer

The Gold Optimizer helps a user reach a GP goal in two ways: by ranking repeatable GP methods by net GP/hr (`Sustainable GP Loops`), and by planning which bank stacks to sell and in what quantity (`Bank Liquidation`). Protected keep-list items are never planned for sale.

## Sub-features

- `gold-target` sets the GP goal with a number or a chip (`18k (Ranch)`, `100k`, `500k`, `1M`, `5M`).
- `gold-loops` ranks sustainable methods under `Top Sustainable Methods (Net GP/hr)`.
- `gold-liquidation` shows the goal shortfall and a per-item sell plan.
- `gold-filters` provides the `Unlocked Only` and `Thug Chest Key Owned` checkboxes.

## How to get to it (user POV)

- `Gold Optimizer` in the left navigation.
- The `Sustainable GP Loops` / `Bank Liquidation` buttons at the top right of the tab.

## Driving it with drive.mjs

Preconditions:

- Baseline preset (185.0k GP, default bank, no locks).

- **Open.** Click `Gold Optimizer`. The heading `Gold-Making Optimizer` and the loops heading `Top Sustainable Methods (Net GP/hr)` appear.
- **Goal.** Click `1M`. The target input (`{"css":"main input[type=number]"}`) reads `1000000`.
- **Liquidation.** Click `Bank Liquidation`. The text `Goal shortfall: 815.0k GP` appears (1,000,000 − 185,000), along with a row starting `Cooked Lobster ×620`.
- **Proof.** Run `journeys/gold-optimizer.json`. Artifacts: `loops-1m.png`, `liquidation-1m.{png,aria.txt}`.
- **Keep-list interaction.** This is covered by `profile-keep-list.md` (`keep-liquidation`).

## Gotchas

- The Target GP input has no label element, only a `Target GP:` span. Use the CSS target. It is the first number input in `main` on this tab.
- The goal resets to 500000 when you leave the tab and come back. It isn't persisted.
- The input enforces a minimum of 1000. Typing a smaller value snaps to 1000.
- Item prices and processing chains come from bundled defaults unless a live save is loaded. Rates change once the live catalog arrives.

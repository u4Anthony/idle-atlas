# Profile & Bank editing and the keep list

The Profile & Bank tab lets a user edit their GP, modifiers, skill levels and bank quantities, and lock bank items so the Gold Optimizer won't recommend selling them. Edits save to the browser automatically and apply to every other tab.

## Sub-features

- `profile-edit-gp` edits Current GP; the header total updates.
- `keep-protect` locks an item; the button flips to `Remove <Item> protection`.
- `keep-persist` keeps locks and edits after a reload.
- `keep-liquidation` makes a locked item show as `Protected` / `Keep (Protected)` in Bank Liquidation, with no quantity planned for sale.
- `keep-unprotect` unlocks an item, which puts it back in the sell plan.
- `bank-search` filters bank items by name.

## How to get to it (user POV)

- Choose `Profile & Bank` in the left navigation.
- Type in `Search items...` to find an item, then choose its lock button.
- See the effect in `Gold Optimizer` › `Bank Liquidation`.

## Driving it with drive.mjs

Preconditions:

- Baseline preset, which has Oak Logs ×310 unprotected and Current GP 185000.
- `doctor.sh $RUN_ID` is clean.

- **Open tab.** Run `click {"role":"button","name":"Profile & Bank"}`. The heading `Character Profile, Bank & Data Editor` appears.
- **Find item.** Run `fill {"placeholder":"Search items..."} = "Oak"`. The button `Protect Oak Logs from liquidation` has `aria-pressed="false"`.
- **Protect.** Click that button. It is renamed `Remove Oak Logs protection` with `aria-pressed="true"`.
- **Edit GP.** Run `fill {"label":"Current GP"} = 250000`. The header shows `250.0k GP`.
- **Side effect.** `expectStorage` reads `keepList.oak_logs = true` and `gp = 250000`.
- **Persistence.** Reload and reopen the tab. The lock is still pressed and Current GP reads `250000`.
- **Second view.** Open `Gold Optimizer`, then `Bank Liquidation`. The row `Oak Logs ×310` contains `Keep (Protected)`, and other rows (e.g. `Coal Ore ×1,600`) still show `Sell Planned Qty`.
- **Reverse.** Unlock Oak Logs. Its liquidation row shows `Sell Planned Qty` again and no `Protected` badge.
- **Proof.** Run the whole sequence with `journeys/profile-keep-list.json`. Artifacts: `profile-before.png`, `profile-after-protect.{png,aria.txt}`, `liquidation-oak-protected.{png,aria.txt}`, `liquidation-oak-unprotected.png`.

## Gotchas

- A protected item stays **in** the liquidation table, labelled `Protected` and marked `Keep (Protected)`. Asserting the row is gone fails against correct behavior.
- The lock button's accessible name changes when it's toggled. Target the new name for the next assertion.
- `Owned Only` is checked by default, so items with quantity 0 are hidden from the bank grid.
- The bank grid shows at most 150 items. Search before targeting an item.
- The `Clear old suggested locks` banner appears only for older saved state that lacks `keepListVersion`. The baseline never shows it.

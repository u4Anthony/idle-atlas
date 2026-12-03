# Profile & Bank editing and the keep list

The Profile & Bank tab lets a user try what-if edits to their GP, modifiers, skill levels and bank quantities, and lock bank items so the Gold Optimizer won't recommend selling them. Edits save to the browser and apply to every other tab; the keep list is the player's own and survives every save reload.

## Sub-features

- `profile-edit-gp` edits Current GP; the header total updates.
- `keep-protect` locks an item; the button flips to `Remove <Item> protection`.
- `keep-persist` keeps locks after a reload.
- `keep-liquidation` makes a locked item show as `Protected` / `Keep (Protected)` in Bank Liquidation, with no quantity planned for sale.
- `keep-unprotect` unlocks an item, which puts it back in the sell plan.
- `bank-search` filters bank items by name.

## How to get to it (user POV)

- Choose `Profile & Bank` in the left navigation.
- Choose an item's lock button (type in `Search items...` to find one).
- See the effect in `Gold Optimizer` › `Bank Liquidation`.

## Driving it with drive.mjs

Preconditions: the save fixture and tables; wait for `Dynamic Live Engine`. The journey works on whatever the save holds.

- **Open tab.** Click `Profile & Bank`. The heading `Character Profile, Bank & Data Editor` appears.
- **First item.** `remember` `item` from the first lock button (`{"css":"main button[aria-pressed]"}`, `aria-label`, match `^Protect (.*) from liquidation$`). The bank grid sorts by value, so this is the most valuable stack.
- **Protect.** Click `Protect {{item}} from liquidation`. It is renamed `Remove {{item}} protection` with `aria-pressed="true"`, and `expectStorage` finds `keepList.* = true`.
- **Edit GP.** Fill `{"label":"Current GP"}` with `250000`. The header shows `250.0k GP` and storage has `gp = 250000`.
- **Persistence.** Reload, wait for ready, reopen the tab. The lock is still pressed.
- **Second view.** `Gold Optimizer` › `Bank Liquidation`: the row `{{item}} ×…` contains `Keep (Protected)`.
- **Reverse.** Unlock it. Its liquidation row has no `Protected` badge.
- **Proof.** `journeys/profile-keep-list.json`. Artifacts: `profile-before.png`, `profile-after-protect.{png,aria.txt}`, `liquidation-protected.{png,aria.txt}`, `liquidation-unprotected.png`.

## Gotchas

- A protected item stays **in** the liquidation table, sorted after every unprotected row. The table shows 80 rows, so on a save with more than 80 sellable stacks the protected row falls off the end and the second-view check fails. The fixture has fewer.
- GP, levels and bank come back from the save on every profile load (reload included), so a GP edit doesn't survive a reload. The keep list does.
- The lock button's accessible name changes when it's toggled. Target the new name for the next assertion.
- `Owned Only` is checked by default, so items with quantity 0 are hidden from the bank grid. The grid shows at most 150 items.
- The `Clear old suggested locks` banner appears only for older saved state that lacks `keepListVersion`. The baseline never shows it.

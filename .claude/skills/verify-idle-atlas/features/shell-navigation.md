# App shell, navigation and JSON backup

The header and sidebar hold the parts of Idle Atlas that apply across tabs: switching workspaces, seeing total level and GP from the save, and backing up or restoring the player's own settings as JSON.

## Sub-features

- `nav-tabs` switches between the five workspaces once the save is ready.
- `header-totals` shows `Total: <level>` and `<n> GP` when a save is loaded, and nothing before.
- `json-export` opens the current state as JSON.
- `json-import-invalid` rejects malformed JSON with an error toast.
- `json-import-valid` applies pasted JSON and updates every view.
- `json-import-legacy` accepts state saved before the no-save screen (it has `presetKey`): it keeps the keep list, custom actions and GP, and drops the preset's skills and bank, leaving the save's own. Any import, preset or not, drops the retired hand-entered fields (`masteryRank`, `modifiers`, `thugChestKey`): the save is the only source of modifiers.

## How to get to it (user POV)

- Left navigation buttons: `Skill Leveling`, `Gold Optimizer`, `Offline / AFK`, `ROI & Combat`, `Profile & Bank`.
- Header button `Save / Load JSON`, then `Copy` or `Import & Apply` in the dialog.

## Driving it with drive.mjs

Preconditions: the save fixture and tables; wait for `Dynamic Live Engine`.

- **Tabs.** Click each navigation button. The matching h2 appears (Skill Leveling's with `"exact": false`).
- **No preset picker.** `{"title":"Switch starter preset"}` is hidden; `Total:` is visible.
- **Export.** Click `Save / Load JSON`. The heading `Save / Load Optimizer State (JSON)` appears and the textarea contains `"keepList"`.
- **Bad import.** Fill `{not json` and click `Import & Apply`. The toast `Failed to parse JSON. Check syntax.` appears.
- **Good import.** Fill a full state object with `gp: 777777`. The toast `Profile & data imported successfully!` appears, the header shows `777.8k GP`, and storage has `gp = 777777`.
- **Legacy import.** Fill an old state with `presetKey`, preset modifiers, a bank entry, a keep-list entry and a custom action. Storage keeps `keepList.legacy_item`, `customActions.0.name` and `gp`; `masteryRank`, `modifiers` and `thugChestKey` are not stored at all (`"absent": true`). A reload keeps it that way.
- **Proof.** `journeys/shell-navigation.json`. Artifacts: `profile-tab.png`, `after-import.png`, `after-legacy-import.localStorage.json`.

## Gotchas

- Toasts disappear after 3 s. Assert them in the very next step.
- The JSON dialog has no accessible dialog role or name. Find it by its h3 and use `{"css":"textarea"}` for the editor.
- Import accepts any JSON object and lays it over the current state, so a partial object changes only its own keys.
- The save overwrites skills, bank and GP the next time its profile loads (reload, Retry, or an autosave). An imported GP shows until then.
- `Copy` uses `navigator.clipboard`, which headless Chromium may refuse. Don't use the clipboard as proof.
- Below the `lg` width the sidebar is hidden behind `Toggle navigation`. The driver's default 1440×1000 viewport avoids that.

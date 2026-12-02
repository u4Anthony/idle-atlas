# App shell, navigation, presets and JSON backup

The header and sidebar hold the parts of Idle Atlas that apply across tabs: switching workspaces, seeing total level and GP, loading a starter preset, and backing up or restoring all optimizer state as JSON.

## Sub-features

- `nav-tabs` switches between the five workspaces.
- `header-totals` shows `Total: <level>` and `<n> GP` for the current profile.
- `preset-switch` replaces the profile with a starter preset and shows a toast.
- `json-export` opens the current state as JSON.
- `json-import-invalid` rejects malformed JSON with an error toast.
- `json-import-valid` applies pasted JSON and updates every view.

## How to get to it (user POV)

- Left navigation buttons: `Skill Leveling`, `Gold Optimizer`, `Offline / AFK`, `ROI & Combat`, `Profile & Bank`.
- Header select titled `Switch starter preset`.
- Header button `Save / Load JSON`, then `Copy` or `Import & Apply` in the dialog.

## Driving it with drive.mjs

Preconditions:

- Baseline preset (Mid-Game, `185.0k GP`).

- **Tabs.** Click each navigation button. The matching h2 appears: `Skill Leveling Optimizer`, `Gold-Making Optimizer`, `Offline / AFK Session Planner`, `Upgrade ROI, Unlocks & Combat Tools`, `Character Profile, Bank & Data Editor`.
- **Preset.** Run `select {"title":"Switch starter preset"}` and choose `Early Game (Lv 1–20)`. The toast `Loaded preset: Early Game (Lv 1–20)` appears, the header shows `4.2k GP`, Profile's `Current GP` reads `4200`, and storage has `presetKey = "early"`.
- **Export.** Click `Save / Load JSON`. The heading `Save / Load Optimizer State (JSON)` appears and the textarea contains `"presetKey": "early"`.
- **Bad import.** Fill the textarea with `{not json` and click `Import & Apply`. The toast `Failed to parse JSON. Check syntax.` appears.
- **Good import.** Fill in a full state object with `gp: 777777` and click `Import & Apply`. The toast `Profile & data imported successfully!` appears, the header shows `777.8k GP`, and storage has `gp = 777777`.
- **Proof.** Run `journeys/shell-navigation.json`. Artifacts: `early-preset.png`, `after-import.png`.

## Gotchas

- Toasts disappear after 3 s. Assert them in the very next step.
- The JSON dialog has no accessible dialog role or name. Find it by its h3 and use `{"css":"textarea"}` for the editor.
- Import only checks that `skills` and `bank` exist, so a minimal object with `skills: {}` is accepted. That's the app's behavior, not a harness shortcut.
- `Copy` uses `navigator.clipboard`, which headless Chromium may refuse. Don't use the clipboard as proof.
- Below the `lg` width the sidebar is hidden behind `Toggle navigation`. The driver's default 1440×1000 viewport avoids that.

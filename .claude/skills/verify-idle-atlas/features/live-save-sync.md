# Live save sync

Idle Atlas watches the Melvor Idle 2 save directory, decodes the newest (or chosen) save with the Python engine, and fills every tab with the player's real levels, GP, bank, bonuses and actions. While it runs, it re-checks the save whenever the game autosaves. The header pill shows the sync state and lets the user pause it or force a refresh.

## Sub-features

- `sync-status`: the app asks `GET /api/melvor/status`, then `GET /api/melvor/profile` once the status is `ready`. Anything else shows the no-save screen (see `no-save-screen.md`).
- `sync-pause` toggles the pill (`Live Sync` or `No Save Loaded`) ↔ `Sync Paused` and hides or shows `Force refresh save file now`.
- `sync-pick-save` offers a save picker (a select listing `save_*.sav` files) when saves exist.
- `sync-profile` fills the header (character name badge), the GP and level totals, and the `Dynamic Live Engine` sidebar.
- `sync-autosave` picks up a newer file mtime within about 3 s: the backend pushes `save-updated` (or `save-error`) over `/api/melvor/events`, and the app re-checks the status.

## How to get to it (user POV)

- The header pill: the sync button, the save select, and the `Force refresh save file now` icon button.
- The side effects show up in every tab, especially the Skill Leveling `Live Save Engine` badge and the sidebar panel.

## Driving it with drive.mjs

Preconditions: launch with `VERIFY_SAVE_FIXTURE` (a save outside the repo) and the game tables (`engine/melvor2sim/data/tables/` or `VERIFY_ENGINE_TABLES`), which launch links into the run's own engine data dir. The tables are generated from an installed copy of the game (see `engine/melvor2sim/README.md`).

- **Ready.** Every save-backed journey waits for `Dynamic Live Engine` after `reload`; `console.log` shows `[api] 200 /api/melvor/status` then `[api] 200 /api/melvor/profile?id=…`.
- **Save picker.** `header select:not([title])` is visible (`no-save-screen.json` once its added save loads).
- **Pause.** `no-save-screen.json` clicks `No Save Loaded`, sees `Sync Paused` and no refresh button, and resumes.
- **Autosave.** Not driven by a journey: `touch` the sandbox save and watch `curl -N "$API_URL/api/melvor/events"` for `save-updated`.

## Gotchas

- The backend runs one engine call at a time. A plan request can wait behind a profile decode, so save-backed journeys set `"timeoutMs": 30000`.
- Don't point `MELVOR_SAVES_ROOT` at the player's real directory for a mutating test. The app never writes saves; the engine writes its decoded copy only to the run's `$ENGINE_DATA/save/`.
- Journeys that check one save's own values (its character name, GP, a named item) are kept outside the repo, next to the fixture. Committed journeys stay save-agnostic.

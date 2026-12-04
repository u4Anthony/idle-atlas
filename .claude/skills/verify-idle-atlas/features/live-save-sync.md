# Live save sync

Idle Atlas watches the Melvor Idle 2 save directory, decodes the newest (or chosen) save with the Python engine, and fills every tab with the player's real levels, GP, bank, bonuses and actions. While it runs, it pushes updates whenever the game autosaves. The header pill shows the sync state and lets the user pause it or force a refresh.

## Sub-features

- `sync-empty` with no saves: no save picker, `Fallback Modifiers` in the sidebar, the fallback note on Skill Leveling.
- `sync-pause` toggles `Live Sync` ↔ `Sync Paused` and hides or shows `Force refresh save file now`.
- `sync-pick-save` offers a save picker (a select listing `save_*.sav` files) when saves exist. Needs a save.
- `sync-profile` fills the header (character name badge), the GP and level totals, and the `Dynamic Live Engine` sidebar. Needs a save, the engine and game data.
- `sync-autosave` picks up a newer file mtime within about 3 s and pushes `save-updated` over `/api/melvor/events`. Needs a save, the engine and game data.

## How to get to it (user POV)

- The header pill: the `Live Sync` / `Sync Paused` button, the save select, and the `Force refresh save file now` icon button.
- The side effects show up in every tab, especially the Skill Leveling `Live Save Engine` badge and the sidebar panel title.

## Driving it with drive.mjs

Preconditions for `sync-empty` and `sync-pause`:

- A fresh run, where `launch.sh` makes `$SAVES_ROOT` empty.

- **No saves.** `Force refresh save file now` is visible and there is no save select (`header select:not([title])` is hidden). `Fallback Modifiers` and the fallback note are visible.
- **Pause.** Click `Live Sync`. The button is renamed `Sync Paused` and the refresh button disappears.
- **Resume.** Click `Sync Paused`. The refresh button comes back.
- **Proof.** Run `journeys/live-save-sync-empty.json`. Artifacts: `header-no-saves.aria.txt`, `sync-paused.png`, and `console.log` showing `[api] 200 /api/melvor/saves`.

Preconditions for `sync-pick-save`, `sync-profile` and `sync-autosave`:

- Copy a real save into the sandbox: `mkdir -p "$SAVES_ROOT/0/saves" && cp <save> "$SAVES_ROOT/0/saves/save_0.sav"`. Use a copy, never the player's live file.
- `engine/melvor2sim/data/tables/` (or `VERIFY_ENGINE_TABLES`) must exist when you run `launch.sh`, which links it into the run's own engine data dir. The tables are generated from an installed copy of the game (see `engine/melvor2sim/README.md`).
- The backend's Python (`MELVOR_PYTHON`, else the repo's `.venv`) has the engine installed, which brings `brotli`.
- Expected proof: `curl "$URL/api/melvor/profile"` returns `"ok":true`; the header shows the character badge; the sidebar heading is `Dynamic Live Engine`; `touch` on the save file is followed by a fresh `[api]`/SSE refresh in `console.log`.

## Gotchas

- In the empty sandbox the pill still reads `Live Sync`: status becomes `connected` as soon as the `/api/melvor/events` stream opens, even with zero saves. The label alone doesn't prove a save is connected. Assert the save select or `Dynamic Live Engine`.
- `/api/melvor/plan` returns 404 when there are no saves. That shows up as a console error in every Skill Leveling journey and is expected.
- The live journeys (a copied real save: profile, save picker, live plan, Gold Optimizer) are kept outside the repo for now, because they need a real save and the game tables. They ran and passed, in dev and prod mode, for the backend's first PR; a later PR moves them into this skill's `journeys/`. `sync-autosave` (touch the save, see `save-updated`) was checked with `curl -N` on the events stream, not by a journey.
- The backend runs one engine call at a time. A plan request can wait behind a profile decode, so allow more than the default 10 s (`"timeoutMs"` in the journey) for live journeys.
- Don't point `MELVOR_SAVES_ROOT` at the player's real directory for a mutating test. The app never writes saves; the engine writes its decoded copy only to the run's `$ENGINE_DATA/save/`.

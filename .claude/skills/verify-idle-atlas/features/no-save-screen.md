# No-save screen

Until a save has loaded, Idle Atlas shows no numbers. The backend's `GET /api/melvor/status` returns one state, and for each state that isn't `ready` the app shows a screen that says what's missing, where it looked and which setting fixes it, with a `Retry` button. Every tab needs save data, so all of them stay disabled until `ready`. `NoSaveScreen` is the one place that maps a state to a screen.

## Sub-features

- `nosave-no-saves` (`no_saves_found`): the heading `No Melvor Idle 2 save found`, the folder searched, and `MELVOR_SAVES_ROOT`.
- `nosave-engine-data` (`engine_data_missing`): the heading `Game tables not built yet`, the tables folder expected, the two build commands, `MELVOR2SIM_DATA` and the engine README section.
- `nosave-decode-failed` (`decode_failed`): the heading `Could not read this save`, the save's path, the decoder's error, and `pick another save in the header`.
- `nosave-load-failed` (frontend only): the heading `Could not load the save` when the backend answers with an error, for example a failing `/profile` after a `ready` status.
- `nosave-checking`: before the first answer, a spinner, `Looking for your save…`. After 8 s, or while sync is paused, it also offers `Retry`.
- `nosave-unknown`: any other state shows `Unexpected save status` with the state and `Retry`.
- `nosave-unreachable` (frontend only): the heading `Idle Atlas backend not reachable` when the API doesn't answer.
- `nosave-tabs`: every navigation button has `aria-disabled="true"` and a lock icon, and the note `Needs a save: these tabs open once a save loads.` gives the reason in text.
- `nosave-retry`: `Retry` checks the status again.
- `nosave-new-save`: a save that appears after the backend's first scan is pushed over the event stream (`save-updated`), so the screen turns into the ready app without a click.

## How to get to it (user POV)

- Open the app with no save in the save folder, with no game tables, or with a save that can't be decoded.
- `Save / Load JSON` stays available, so the player can back up or restore their own settings without a save.

## Driving it with drive.mjs

- **No saves.** `journeys/no-save-screen.json`, sandbox `{"save":"none"}` (launch with `VERIFY_SAVE=none` and `VERIFY_SAVE_FIXTURE` set, and tables). It asserts the heading, `{{SAVES_ROOT}}` as the folder searched, disabled tabs, no header totals, pause and resume, then a phone-width (390) screenshot. `Retry` with no save leaves the screen up; then `addSave` puts the fixture in the sandbox and, with no click, the page reaches `ready` (`Dynamic Live Engine`) and the tabs open. Artifacts: `no-saves-desktop.png`, `no-saves-phone.png`, `ready-desktop.png`, `ready-phone.png`, `no-saves.aria.txt`.
- **No tables.** `journeys/engine-data-missing.json`, sandbox `{"save":"fixture","tables":false}` (launch with `VERIFY_ENGINE_TABLES` pointing at an empty dir). It asserts `{{ENGINE_DATA}}/tables`, the build commands and `MELVOR2SIM_DATA`, and that `Retry` leaves the screen up.
- **Corrupt save.** `journeys/decode-failed.json`, sandbox `{"save":"corrupt"}`. It asserts the save path, the `brotli` decoder error, the header-picker fix, and that `Retry` leaves the screen up.

## Gotchas

- Playwright won't click an `aria-disabled` button. Assert the attribute; don't try to click a locked tab.
- The status check decodes the save (the backend caches the result, so the following `/profile` is a cache hit). On a real save, reaching `ready` takes a few seconds after the watcher's next poll (2.5 s); the journey allows 30 s.
- The watcher's first scan is silent: saves already there when the backend starts send no event.

# Repository Guidelines

## Project Structure

The React interface and current workspaces live in `src/App.jsx`; shared save-sync state is in `src/hooks/useMelvorLiveSync.js`. `backend/` is the Python API server (FastAPI): `server.py` serves `/api/melvor/*` (and a built frontend), `saves.py` finds and watches saves, and `adapter.py` turns the engine's World into the app's profile, plan and safety payloads. The simulation engine, a fork of upstream melvor2sim, is the installable package `engine/melvor2sim/` (formulas, Python tests); `engine/FORK.md` records the upstream commit and our changes. Static assets live in `public/` and `src/assets/`; generated game data belongs under the engine's ignored `data/` directory, or `$MELVOR2SIM_DATA`.

## Build and Development

- `pip install -e ./engine -e "./backend[test]"` (in a virtualenv) installs the simulator package, `brotli`, and the backend with FastAPI, uvicorn and its test client. The backend and the Python tests fail until it is installed.
- `npm run dev` starts the backend (`python -m backend --port 8787`) and the Vite dev app, which proxies `/api` to `$IDLE_ATLAS_API_URL` (default `http://127.0.0.1:8787`).
- `npm run build` creates the production frontend in `dist/`. `python -m backend --port PORT` (or `IDLE_ATLAS_PORT`) then serves it and the API from one process; `IDLE_ATLAS_DIST` points it at another build folder.
- `npm run preview` serves a built frontend through Vite, with the same `/api` proxy.
- `npm run lint` runs ESLint.
- `python -m unittest discover -s engine/melvor2sim/tests -v` and `python -m unittest discover -s backend/tests -v` run the Python tests.

The backend reads `MELVOR_SAVES_ROOT` (default: the game's save folder) and the engine reads `MELVOR2SIM_DATA` (default: the engine's `data/`).

`npm run check` runs the pre-commit hooks (ESLint, ruff, file checks) on every file, the build and the Python tests; run it before opening a PR. It needs `pre-commit`, plus a `python` with the engine and backend installed, on PATH (`pip install pre-commit -e ./engine -e "./backend[test]"`). Run `pre-commit install` once per clone to gate commits on the same hooks.

The root package has no frontend test script. Live profiles, plans and safety checks need the simulator's generated game tables.

## Style and Naming

Use two spaces in JavaScript/JSX and four spaces in Python. Match nearby formatting; ESLint is the JavaScript/JSX check. Name React components in PascalCase, hooks with the `use` prefix (for example, `useMelvorLiveSync`), helpers in camelCase, and constants in UPPER_SNAKE_CASE. Keep game calculations in the engine or adapters rather than duplicating formulas in UI components.

## Design Reference

Read DESIGN.md before changing user-facing screens or recommendation presentation. Preserve its visual tokens and accessibility rules, while treating accurate game data and core functionality as higher priority than decoration.

## Tests and Changes

Add Python regression cases using `unittest` and synthetic fixtures: engine cases under `engine/melvor2sim/tests/`, API and adapter cases under `backend/tests/`. For UI changes, run `npm run lint` and `npm run build`; include a screenshot in the pull request when layout or interactions change. State which operating systems and save versions you checked for save-integration changes.

## Commits and Pull Requests

The root history currently has only the initial snapshot, so no commit convention is established. Use short imperative subjects, such as `Fix selected-save parsing`. Pull requests should describe the user-visible change, list validation commands and results, and link an issue when one exists.

## Local Data and Third-Party Code

Keep save files, generated game data, and machine-specific paths out of commits. Configure local paths with environment variables; never put personal paths in source. Preserve `engine/melvor2sim/LICENSE` and list project-specific changes to the engine in `engine/FORK.md`.

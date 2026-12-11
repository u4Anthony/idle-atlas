# Repository Guidelines

## Project Structure

The React interface and current workspaces live in `frontend/src/App.jsx`; shared save-sync state is in `frontend/src/hooks/useMelvorLiveSync.js`. `backend/` is the Python API server (FastAPI): `server.py` serves `/api/melvor/*` (and a built frontend), `saves.py` finds and watches saves, and `adapter.py` turns the engine's World into the app's profile (every action with its engine `rates`, and the `xpTable`), plan, rates, AFK and safety payloads. The simulation engine, a fork of upstream melvor2sim, is the installable package `engine/melvor2sim/` (formulas, Python tests); `engine/FORK.md` records the upstream commit and our changes. Static assets live in `frontend/public/` and `frontend/src/assets/`; generated game data belongs under the engine's ignored `data/` directory, or `$MELVOR2SIM_DATA`.

## Build and Development

- `pip install -e ./engine -e "./backend[test]"` (in a virtualenv) installs the simulator package, `brotli`, and the backend with FastAPI, uvicorn and its test client. The backend and the Python tests fail until it is installed.
- `npm --prefix frontend run dev` starts the backend (`python -m backend`) and the Vite dev app, which proxies `/api` to it. Both use `IDLE_ATLAS_PORT`.
- `npm --prefix frontend run build` creates the production frontend in `frontend/dist/`. `python -m backend` then serves it and the API from one process.
- `npm --prefix frontend run preview` serves a built frontend through Vite, proxying `/api` to `IDLE_ATLAS_PORT` when it is set.
- `npm --prefix frontend run lint` runs ESLint.
- `python -m unittest discover -s engine/melvor2sim/tests -v` and `python -m unittest discover -s backend/tests -v` run the Python tests.

The backend's settings (`IDLE_ATLAS_PORT`, `MELVOR_SAVES_ROOT`, `MELVOR2SIM_DATA`, `--dist`) are documented once, in [README.md](README.md#backend-settings).

`npm --prefix frontend run check` runs the pre-commit hooks (ESLint, ruff, file checks) on every file, the build, the frontend component tests and the Python tests; run it before opening a PR. It needs `pre-commit`, plus a `python` with the engine and backend installed, on PATH (`pip install pre-commit -e ./engine -e "./backend[test]"`). Run `pre-commit install` once per clone to gate commits on the same hooks.

`npm --prefix frontend test` runs the Vitest/Testing Library component tests. Live profiles, plans and safety checks need the simulator's generated game tables.

## Style and Naming

Use two spaces in JavaScript/JSX and four spaces in Python. Match nearby formatting; ESLint is the JavaScript/JSX check. Name React components in PascalCase, hooks with the `use` prefix (for example, `useMelvorLiveSync`), helpers in camelCase, and constants in UPPER_SNAKE_CASE. Keep game calculations in the engine or adapters rather than duplicating formulas in UI components: the frontend has no game math, and `frontend/src/xpTable.js` only looks levels up in the profile's `xpTable`.

## Design Reference

Read DESIGN.md before changing user-facing screens or recommendation presentation. Preserve its visual tokens and accessibility rules, while treating accurate game data and core functionality as higher priority than decoration.

## Tests and Changes

Add Python regression cases using `unittest` and synthetic fixtures: engine cases under `engine/melvor2sim/tests/`, API and adapter cases under `backend/tests/`. For UI changes, run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; include a screenshot in the pull request when layout or interactions change. State which operating systems and save versions you checked for save-integration changes.

## Commits, Branches, and GitHub Workflow

- **Protected branches (`main` and `dev`):**
  - **Never touch `main`:** Do not check out, pull, commit to, push to, or open PRs against `main`.
  - **Read-only `dev`:** You may `git fetch` and `git pull` `dev` to stay up to date and use it as a base branch, but never commit or push directly to `dev`.
- **Feature branches only:** By default, fetch/pull the latest `dev` and create a new feature branch from `dev` before making any edits (e.g., `git fetch origin dev && git checkout -b fix/selected-save-parsing origin/dev`). Use a short prefix (`feat/`, `fix/`, `chore/`, or `docs/`). Only branch from another feature branch if explicitly instructed to stack changes; never branch from `main`.
- **Commits:** Use short imperative subjects (e.g., `Fix selected-save parsing`). Keep commits focused and exclude save files, generated game data, and machine-specific paths.
- **Validation:** Run `npm --prefix frontend run check` (or the relevant lint, build, and `unittest` commands) before committing or opening a pull request.
- **Pull requests (`gh`):**
  - Use `gh issue create` to open issues and `gh pr create --base dev` so all PRs target `dev` (never `main`).
  - Include the user-visible change, validation commands and results, and link the issue (`Closes #<number>`) when one exists.
  - **Never merge PRs:** Do not run `gh pr merge`, `git merge`, or `git rebase` into `dev` or `main`. All merges are performed manually by the repository owner.
- **Confirmation gates:** Always ask for explicit confirmation before running `git push`, `gh pr create`, or any destructive Git command (`reset --hard`, `push --force`, `branch -D`).

## Local Data and Third-Party Code

Keep save files, generated game data, and machine-specific paths out of commits. Configure local paths with environment variables; never put personal paths in source. Preserve `engine/melvor2sim/LICENSE` and list project-specific changes to the engine in `engine/FORK.md`.

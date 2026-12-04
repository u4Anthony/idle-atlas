# Repository Guidelines

## Project Structure

The React interface and current workspaces live in `src/App.jsx`; shared save-sync state is in `src/hooks/useMelvorLiveSync.js`. `vite-plugin-melvor-sync.js` provides the local save watcher and `/api/melvor` endpoints. Python adapters are in `scripts/`. The simulation engine, a fork of upstream melvor2sim, is the installable package `engine/melvor2sim/` (formulas, Python tests); `engine/FORK.md` records the upstream commit and our changes. Static assets live in `public/` and `src/assets/`; generated game data belongs under the engine's ignored `data/` directory, or `$MELVOR2SIM_DATA`.

## Build and Development

- `npm run dev` starts the Vite development app and local save API.
- `npm run build` creates the production frontend in `dist/`.
- `npm run preview` serves a built frontend locally.
- `npm run lint` runs ESLint.
- `python3 -m pip install -e engine` installs the simulator package and `brotli` (use a virtualenv). `scripts/melvor_engine.py` and the engine tests import `melvor2sim`, so they fail until it is installed.
- `python3 -m unittest discover -s engine/melvor2sim/tests -v` runs the simulator's Python regression tests.

`npm run check` runs the pre-commit hooks (ESLint, ruff, file checks) on every file, the build and the Python tests; run it before opening a PR. It needs `pre-commit`, plus a `python3` with the engine installed, on PATH (`pip install pre-commit -e engine`). Run `pre-commit install` once per clone to gate commits on the same hooks.

The root package has no frontend test script. The Python bridge requires the simulator's generated game tables and a compatible Python installation.

## Style and Naming

Use two spaces in JavaScript/JSX and four spaces in Python. Match nearby formatting; ESLint is the JavaScript/JSX check. Name React components in PascalCase, hooks with the `use` prefix (for example, `useMelvorLiveSync`), helpers in camelCase, and constants in UPPER_SNAKE_CASE. Keep game calculations in the engine or adapters rather than duplicating formulas in UI components.

## Design Reference

Read DESIGN.md before changing user-facing screens or recommendation presentation. Preserve its visual tokens and accessibility rules, while treating accurate game data and core functionality as higher priority than decoration.

## Tests and Changes

Add Python regression cases under `engine/melvor2sim/tests/` using `unittest` and synthetic save fixtures. For UI changes, run `npm run lint` and `npm run build`; include a screenshot in the pull request when layout or interactions change. State which operating systems and save versions you checked for save-integration changes.

## Commits and Pull Requests

The root history currently has only the initial snapshot, so no commit convention is established. Use short imperative subjects, such as `Fix selected-save parsing`. Pull requests should describe the user-visible change, list validation commands and results, and link an issue when one exists.

## Local Data and Third-Party Code

Keep save files, generated game data, and machine-specific paths out of commits. Configure local paths with environment variables; never put personal paths in source. Preserve `engine/melvor2sim/LICENSE` and list project-specific changes to the engine in `engine/FORK.md`.

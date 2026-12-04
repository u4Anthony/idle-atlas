# Idle Atlas

Idle Atlas is a local-first companion for planning progression in Melvor Idle 2. It combines save-aware planning with a practical view of skills, bank items, combat estimates, and offline activity.

## Current workspaces

- **Skill Leveling:** compare training actions and plan toward a target level.
- **Gold Optimizer:** review bank inventory and estimate item sales toward a GP goal.
- **Offline / AFK:** estimate resource use and survivability for idle activities.
- **ROI & Combat:** inspect combat and upgrade comparisons.
- **Profile & Bank:** review imported save data, edit planning inputs, and manage the keep list.

The shared interface and recommendation principles are in DESIGN.md.

## Run locally

Install dependencies and start the Vite app:

- npm install
- python3 -m pip install -e engine (the simulator package, for live saves; a virtualenv is fine)
- npm run dev

Use npm run lint for ESLint and npm run build to create the production bundle.

## Live save sync

The local Vite server watches the platform’s standard Melvor Idle 2 save directory and exposes the selected save to the app. On macOS this is under ~/Library/Application Support; on Windows it is under %APPDATA%. Set MELVOR_SAVES_ROOT to override the steam save directory, or MELVOR_PYTHON to select a Python executable.

The dynamic engine reads the selected .sav file and refreshes the simulator’s generated local cache. It does not write to the game save. Full simulator calculations require the game tables described in engine/melvor2sim/README.md. The engine keeps them, and its decoded-save cache, under engine/melvor2sim/data/; set MELVOR2SIM_DATA to use another folder.

## Development notes

See AGENTS.md for repository commands, code conventions, and contribution guidance. Keep save files, generated game data, and machine-specific settings out of commits.

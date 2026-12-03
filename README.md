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

Install dependencies, then start the backend and the Vite app together:

- npm install
- python3 -m venv .venv, then activate it
- pip install -e ./engine -e "./backend[test]" (the simulator package and the API server)
- npm run dev (the backend on port 8787, and Vite proxying /api to it)

For a production build, run npm run build and then python -m backend --port PORT: the one backend process serves the built app at / and the API under /api. The port can also come from IDLE_ATLAS_PORT, and IDLE_ATLAS_DIST serves a build from another folder.

Use npm run lint for ESLint. To run the backend on another port in dev, start python -m backend --port PORT and IDLE_ATLAS_API_URL=http://127.0.0.1:PORT npx vite yourself.

## Live save sync

The backend (python -m backend) watches the platform’s standard Melvor Idle 2 save directory and exposes the selected save to the app. On Linux this is under $XDG_DATA_HOME (default ~/.local/share), on macOS under ~/Library/Application Support, and on Windows under %APPDATA%, each followed by Games By Malcs/Melvor Idle 2/steam. Set MELVOR_SAVES_ROOT to use another steam save directory.

The backend keeps one simulator loaded. When the app asks about a save that changed or isn't loaded, it decodes that .sav into the simulator’s local cache and reloads. It does not write to the game save. Full simulator calculations require the game tables described in engine/melvor2sim/README.md. The engine keeps them, and its decoded-save cache, under engine/melvor2sim/data/; set MELVOR2SIM_DATA to use another folder.

## Development notes

See AGENTS.md for repository commands, code conventions, and contribution guidance. Keep save files, generated game data, and machine-specific settings out of commits.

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

- npm --prefix frontend install
- python3 -m venv .venv, then activate it
- pip install -e ./engine -e "./backend[test]" (the simulator package and the API server)
- npm --prefix frontend run dev (the backend, and Vite proxying /api to it)

For a production build, run npm --prefix frontend run build and then python -m backend: the one backend process serves the built app at / and the API under /api.

Use npm --prefix frontend run lint for ESLint.

### Backend settings

The backend (python -m backend; --help lists its flags) reads these environment variables:

- IDLE_ATLAS_PORT: the port it listens on, unless --port is given. npm --prefix frontend run dev sets it to 8787 when it is unset, and Vite proxies /api to the same port, so IDLE_ATLAS_PORT=9000 npm --prefix frontend run dev moves both.
- MELVOR_SAVES_ROOT: the steam save folder to watch (default: the game's own, below).
- MELVOR2SIM_DATA: the engine's data folder, with the game tables and the decoded-save cache (default: engine/melvor2sim/data/).

It serves the built frontend in frontend/dist/ when one exists; --dist DIR serves another build.

## Live save sync

The backend (python -m backend) watches the platform’s standard Melvor Idle 2 save directory and exposes the selected save to the app. On Linux this is under $XDG_DATA_HOME (default ~/.local/share), on macOS under ~/Library/Application Support, and on Windows under %APPDATA%, each followed by Games By Malcs/Melvor Idle 2/steam. Set MELVOR_SAVES_ROOT to use another steam save directory.

The backend keeps one simulator loaded. When the app asks about a save that changed or isn't loaded, it decodes that .sav into the simulator’s local cache and reloads. It does not write to the game save. Full simulator calculations require the game tables described in engine/melvor2sim/README.md. The engine keeps them, and its decoded-save cache, in MELVOR2SIM_DATA (see Backend settings).

## Development notes

See AGENTS.md for repository commands, code conventions, and contribution guidance. Keep save files, generated game data, and machine-specific settings out of commits.

## Donations and license

Set `VITE_STRIPE_DONATE_URL` to a Stripe Payment Link before building to override the default footer donation link. The link must use `https://buy.stripe.com/...` or `https://donate.stripe.com/...`; when it is unset or invalid, the app uses its configured project link. No payment data is handled by Idle Atlas.

Idle Atlas is proprietary software owned by Unfortunate Studios LLC. See [LICENSE](LICENSE). The bundled melvor2sim engine remains MIT-licensed under `engine/melvor2sim/LICENSE`.

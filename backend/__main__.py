"""Run the backend: python -m backend --port PORT [--host HOST] [--dist DIR].

Environment:
  IDLE_ATLAS_PORT     the port, when --port isn't given (one of the two is required)
  IDLE_ATLAS_DIST     the built frontend to serve at / (default: the repo's dist/, when it exists)
  MELVOR_SAVES_ROOT   the folder holding <steamId>/saves/save_*.sav (default: the game's own save folder)
  MELVOR2SIM_DATA     the engine's data folder, with tables/ (default: the engine's own data/)
"""
import argparse
import os
from pathlib import Path

import uvicorn

from .server import DEFAULT_DIST, create_app


def main():
    ap = argparse.ArgumentParser(prog="python -m backend", description=__doc__.splitlines()[0])
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=os.environ.get("IDLE_ATLAS_PORT"),
                    help="default: $IDLE_ATLAS_PORT")
    ap.add_argument("--dist", type=Path, default=os.environ.get("IDLE_ATLAS_DIST") or DEFAULT_DIST,
                    help="built frontend to serve at / (default: $IDLE_ATLAS_DIST, else the repo's dist/)")
    args = ap.parse_args()
    if args.port is None:
        ap.error("give --port or set IDLE_ATLAS_PORT")
    # A short graceful timeout: open event streams never end on their own.
    uvicorn.run(create_app(dist=Path(args.dist)), host=args.host, port=int(args.port),
                timeout_graceful_shutdown=1)


if __name__ == "__main__":
    main()

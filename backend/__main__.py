"""Run the backend: python -m backend [--port PORT] [--host HOST] [--dist DIR].

The settings it reads (IDLE_ATLAS_PORT, MELVOR_SAVES_ROOT, MELVOR2SIM_DATA) are documented in README.md.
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
                    help="default: $IDLE_ATLAS_PORT; one of the two is required")
    ap.add_argument("--dist", type=Path, default=DEFAULT_DIST,
                    help="built frontend to serve at / (default: the repo's frontend/dist/, when it exists)")
    args = ap.parse_args()
    if args.port is None:
        ap.error("give --port or set IDLE_ATLAS_PORT")
    # A short graceful timeout: open event streams never end on their own.
    uvicorn.run(create_app(dist=args.dist), host=args.host, port=int(args.port), timeout_graceful_shutdown=1)


if __name__ == "__main__":
    main()

"""Idle Atlas's API: save discovery, the live-save event stream, and the engine commands.

One process holds one melvor2sim World. A profile, plan or safety request for save X first makes the World hold X
at its current mtime (decode, then reload), then runs the adapter command. One lock covers both steps, so requests
run one at a time against the World. When a built frontend exists, it is served at `/` too.
"""
import asyncio
import contextlib
import io
import json
import threading
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from . import adapter, saves

DEFAULT_DIST = Path(__file__).resolve().parents[1] / "dist"


def _json(payload, status=200) -> Response:
    # default=str: the adapter's dicts may hold values json can't encode natively (as the old CLI printed them).
    body = json.dumps(payload, default=str, separators=(",", ":"))
    return Response(body, status_code=status, media_type="application/json")


class Engine:
    """The process's one melvor2sim World and the save it currently holds."""

    def __init__(self):
        self.lock = threading.Lock()  # guards creating the World as well as using it, so not World.lock
        self.world = None
        self.loaded = None  # (fullPath, mtimeMs) of the save the World holds
        self.profile_cache = {}  # one entry: (id, mtimeMs) -> profile response

    def run(self, save: saves.SaveMeta, command, *args):
        with self.lock:
            key = (save.fullPath, save.mtimeMs)
            if self.loaded != key:
                self.loaded = None
                self._load(Path(save.fullPath).resolve())
                self.loaded = key
            return command(self.world, *args)

    def _load(self, path: Path):
        # Imported here: melvor2sim reads MELVOR2SIM_DATA when its modules load.
        from melvor2sim import read_save, sim_server

        try:
            with contextlib.redirect_stdout(io.StringIO()):
                read_save.write_decoded(path)
                if self.world is None:
                    self.world = sim_server.World()
                else:
                    self.world.reload(run_reader=False)
        except SystemExit as exc:  # World.reload exits when the decoded save or tables are missing
            raise RuntimeError(str(exc)) from None

    def profile(self, save: saves.SaveMeta, force=False) -> dict:
        key = (save.id, save.mtimeMs)
        if not force and key in self.profile_cache:
            return self.profile_cache[key]
        result = {"ok": True, "meta": save.model_dump(), **self.run(save, adapter.cmd_profile)}
        self.profile_cache = {key: result}
        return result


class Events:
    """Server-sent events to every connected client."""

    def __init__(self):
        self.clients: set[asyncio.Queue] = set()

    @staticmethod
    def frame(event: str, payload) -> str:
        return f"event: {event}\ndata: {json.dumps(payload, default=str, separators=(',', ':'))}\n\n"

    def broadcast(self, event: str, payload):
        message = self.frame(event, payload)
        for queue in self.clients:
            queue.put_nowait(message)


class ProfileQuery(BaseModel):
    id: str = ""
    force: str = ""


class PlanQuery(BaseModel):
    id: str = ""
    skill: str = "Woodcutting"
    target: int = 80
    mode: Literal["self_sufficient", "bank_first", "no_shop"] = "self_sufficient"


class SafetyQuery(BaseModel):
    id: str = ""
    activity: str = ""
    food: str = ""


def create_app(save_root: Path | None = None, dist: Path | None = DEFAULT_DIST) -> FastAPI:
    """The app for one save root. `dist` is a built frontend to serve at `/`, if it has an index.html."""
    root = save_root or saves.save_root()
    engine = Engine()
    events = Events()

    async def on_save_change(save):
        try:
            events.broadcast("save-updated", await run_in_threadpool(engine.profile, save, True))
        except Exception as exc:  # reported to the client, as the old watcher did
            events.broadcast("save-error", {"id": save.id, "error": str(exc)})

    @contextlib.asynccontextmanager
    async def lifespan(app):
        watcher = asyncio.create_task(saves.watch(root, on_save_change))
        yield
        watcher.cancel()

    app = FastAPI(title="Idle Atlas", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(RequestValidationError)
    async def bad_query(request, exc):
        errors = "; ".join(f"{'.'.join(map(str, e['loc'][1:]))}: {e['msg']}" for e in exc.errors())
        return _json({"ok": False, "error": errors}, 400)

    def find(save_id: str):
        return saves.pick(saves.discover(root), save_id)

    @app.get("/api/melvor/saves", response_model=saves.SaveList)
    def list_saves():
        return saves.SaveList(steamRoot=str(root), saves=saves.discover(root))

    @app.get("/api/melvor/profile")
    def profile(q: ProfileQuery = Query()):
        try:
            save = find(q.id)
            if save is None:
                return _json({"ok": False, "error": f"No save_*.sav files found under {root}"}, 404)
            return _json(engine.profile(save, force=q.force == "1"))
        except Exception as exc:
            return _json({"ok": False, "error": str(exc)}, 500)

    @app.get("/api/melvor/plan")
    def plan(q: PlanQuery = Query()):
        try:
            save = find(q.id)
            if save is None:
                return _json({"ok": False, "error": "No save file found"}, 404)
            return _json(engine.run(save, adapter.cmd_plan, q.skill, q.target, q.mode))
        except Exception as exc:
            return _json({"ok": False, "error": str(exc)}, 500)

    @app.get("/api/melvor/safety")
    def safety(q: SafetyQuery = Query()):
        try:
            save = find(q.id)
            if save is None:
                return _json({"ok": False, "error": "No save file found"}, 404)
            result = engine.run(save, adapter.cmd_safety, q.activity, q.food)
            return _json(result, 200 if result.get("ok") else 400)
        except Exception as exc:
            return _json({"ok": False, "error": str(exc)}, 500)

    @app.get("/api/melvor/events")
    async def stream():
        queue: asyncio.Queue = asyncio.Queue()

        async def messages():
            events.clients.add(queue)
            try:
                yield events.frame("connected", {"status": "watching", "steamRoot": str(root)})
                while True:
                    yield await queue.get()
            finally:
                events.clients.discard(queue)

        return StreamingResponse(
            messages(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
        )

    if dist is not None and (dist / "index.html").is_file():
        dist = dist.resolve()

        @app.get("/{path:path}", include_in_schema=False)
        def frontend(path: str):
            if path.startswith("api/"):
                return _json({"ok": False, "error": "Not found"}, 404)
            file = (dist / path).resolve()
            if path and file.is_file() and file.is_relative_to(dist):
                return FileResponse(file)
            return FileResponse(dist / "index.html")  # client-side routes

    return app

"""Idle Atlas's API: save discovery, the live-save event stream, and the engine commands.

One process holds one melvor2sim World. A profile, plan or safety request for save X first makes the World hold X
at its current mtime (decode, then reload), then runs the adapter command. One lock covers both steps, so requests
run one at a time against the World. When a built frontend exists, it is served at `/` too.
"""
import asyncio
import contextlib
import io
import json
import logging
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Annotated, Literal, Union

from fastapi import FastAPI, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, Field

from . import adapter, saves

DEFAULT_DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
logger = logging.getLogger(__name__)

PROFILE_CACHE_SIZE = 4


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
        # Small LRUs so switching saves does not force a full profile rebuild each time.
        self.profile_cache = OrderedDict()  # (id, mtimeMs) -> profile response
        self.afk_inputs = OrderedDict()  # the same key -> the profile's private /afk entries
        # RLock: afk holds it while calling profile, which acquires it again. It keeps the profile
        # response and its private AFK inputs together as one snapshot.
        self.profile_lock = threading.RLock()
        self.gold_contexts = {}  # future flag -> the rate context cmd_gold_plan reuses between targets

    def _ensure_loaded(self, save):
        key = (save.fullPath, save.mtimeMs)
        if self.loaded != key:
            self.loaded = None
            self._load(Path(save.fullPath).resolve())
            self.loaded = key

    def _cache_get(self, key):
        if key not in self.profile_cache:
            return None
        self.profile_cache.move_to_end(key)
        if key in self.afk_inputs:
            self.afk_inputs.move_to_end(key)
        return self.profile_cache[key]

    def _cache_put(self, key, result, private):
        self.profile_cache[key] = result
        self.afk_inputs[key] = private
        self.profile_cache.move_to_end(key)
        self.afk_inputs.move_to_end(key)
        while len(self.profile_cache) > PROFILE_CACHE_SIZE:
            oldest, _ = self.profile_cache.popitem(last=False)
            self.afk_inputs.pop(oldest, None)

    def check(self, save: saves.SaveMeta):
        """Load/decode `save` without building its full profile, for readiness checks."""
        with self.lock:
            self._ensure_loaded(save)

    def run(self, save: saves.SaveMeta, command, *args):
        with self.lock:
            self._ensure_loaded(save)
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
                self.gold_contexts.clear()
        except SystemExit as exc:  # World.reload exits when the decoded save or tables are missing
            raise RuntimeError(str(exc)) from None

    def profile(self, save: saves.SaveMeta, force=False) -> dict:
        key = (save.id, save.mtimeMs)
        with self.profile_lock:
            if not force:
                cached = self._cache_get(key)
                if cached is not None:
                    return cached

            def build_profile(world):
                world._idle_atlas_cache_key = key
                world._idle_atlas_refresh = force
                return adapter.cmd_profile(world)

            result = {"ok": True, "meta": save.model_dump(), **self.run(save, build_profile)}
            private = {k: result.pop(k, {}) for k in (adapter.UNIT_SECONDS, adapter.SKILL_PETS)}
            self._cache_put(key, result, private)
            return result

    def gold_plan(self, save: saves.SaveMeta, requests: list, target_gp: float, stock: dict) -> dict:
        return self.run(save, adapter.cmd_gold_plan, requests, target_gp, stock, self.gold_contexts)

    def afk(self, save: saves.SaveMeta, hours: int, action: str) -> dict:
        with self.profile_lock:
            profile = self.profile(save)
            private = self.afk_inputs.get((save.id, save.mtimeMs), {})
            unit_seconds = private.get(adapter.UNIT_SECONDS, {})
            skill_pets = private.get(adapter.SKILL_PETS, {})
        return adapter.cmd_afk(profile, unit_seconds, hours, action, skill_pets)


class Events:
    """Server-sent events to every connected client."""

    def __init__(self):
        self.clients: set[asyncio.Queue] = set()

    @staticmethod
    def frame(event: str, payload) -> str:
        return f"event: {event}\ndata: {json.dumps(payload, default=str, separators=(',', ':'))}\n\n"

    def broadcast(self, event: str, payload):
        if not self.clients:
            return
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
    levels: str = ""


class SafetyQuery(BaseModel):
    id: str = ""
    activity: str = ""
    food: str = ""


class StatusQuery(BaseModel):
    id: str = ""


class AfkQuery(BaseModel):
    id: str = ""
    hours: int = Field(8, ge=1, le=24)
    action: str = "auto"  # an action id from the profile, or "auto"


class CustomActionItem(BaseModel):
    item: str
    qty: float = Field(ge=0)


class CustomAction(BaseModel):
    id: str
    name: str = ""
    skill: str
    level: int = 1
    xp: float = Field(ge=0)
    interval: float = Field(gt=0)  # seconds
    directGp: float = 0
    inputs: list[CustomActionItem] = Field(default_factory=list)
    outputs: list[CustomActionItem] = Field(default_factory=list)


class RatesBody(BaseModel):
    id: str = ""
    actions: list[CustomAction]


class GoldPlanAction(BaseModel):
    key: str
    future: bool = False


class GoldPlanBody(BaseModel):
    id: str = ""
    actions: list[GoldPlanAction]
    targetGp: float = Field(ge=0)
    bank: dict[str, float] = Field(default_factory=dict)


# GET /api/melvor/status: whether the app can show save data, and if not, why. One state from a fixed set,
# checked in this order; each carries what the no-save screen needs to explain it.
ENGINE_DATA_DOCS = "engine/melvor2sim/README.md#quick-start"
ENGINE_DATA_BUILD = ["python -I -m melvor2sim.unpack_melvor", "python -I -m melvor2sim.build_tables"]
ENGINE_TABLE_FILES = ("actions.json", "bonus_sources.json", "entity_config.json", "items.csv")


class NoSavesFound(BaseModel):
    state: Literal["no_saves_found"] = "no_saves_found"
    saveRoot: str  # the folder searched (MELVOR_SAVES_ROOT, else the game's default)


class EngineDataMissing(BaseModel):
    state: Literal["engine_data_missing"] = "engine_data_missing"
    dataDir: str  # MELVOR2SIM_DATA, else the engine's data/ folder
    tablesDir: str  # where the game tables were expected
    build: list[str] = ENGINE_DATA_BUILD
    docs: str = ENGINE_DATA_DOCS


class DecodeFailed(BaseModel):
    state: Literal["decode_failed"] = "decode_failed"
    save: saves.SaveMeta
    error: str


class Ready(BaseModel):
    state: Literal["ready"] = "ready"
    save: saves.SaveMeta


SaveStatus = Annotated[Union[NoSavesFound, EngineDataMissing, DecodeFailed, Ready], Field(discriminator="state")]


def engine_tables() -> Path:
    from melvor2sim import paths  # imported here: it reads MELVOR2SIM_DATA when it loads

    return paths.TABLES


def engine_data_dir() -> Path:
    from melvor2sim import paths

    return paths.DATA_DIR


def missing_engine_data() -> list[str]:
    """The generated tables needed before a save can be decoded and loaded."""
    tables = engine_tables()
    missing = [str(tables / name) for name in ENGINE_TABLE_FILES if not (tables / name).is_file()]
    objects = tables / "objects"
    if not objects.is_dir():
        missing.append(str(objects))
    return missing


def is_engine_data_failure(exc: Exception) -> bool:
    """Whether a profile load failed on missing engine data, rather than a bad save.

    World.reload turns a missing generated file into a RuntimeError beginning "missing <path>".
    read_save can also raise FileNotFoundError for a table or object it needs. Both paths live under
    the engine's data directory, while a corrupt save fails in the decoder itself.
    """
    if isinstance(exc, FileNotFoundError):
        path = exc.filename
    elif isinstance(exc, RuntimeError):
        message = str(exc)
        if not message.startswith("missing "):
            return False
        path = message.removeprefix("missing ").split(" - run ", 1)[0]
    else:
        return False
    if not path:
        return False
    try:
        Path(path).expanduser().resolve().relative_to(engine_data_dir().resolve())
        return True
    except (OSError, TypeError, ValueError):
        return False


def create_app(save_root: Path | None = None, dist: Path | None = DEFAULT_DIST) -> FastAPI:
    """The app for one save root. `dist` is a built frontend to serve at `/`, if it has an index.html."""
    root = save_root or saves.save_root()
    engine = Engine()
    events = Events()

    async def on_save_change(save):
        if not events.clients:
            return
        # Clients re-fetch the profile lazily; don't rebuild it (or send the catalog) from the watcher.
        events.broadcast("save-updated", {"id": save.id, "mtimeMs": save.mtimeMs})

    async def on_save_delete(save):
        events.broadcast("save-deleted", {"id": save.id, "save": save.model_dump()})

    @contextlib.asynccontextmanager
    async def lifespan(app):
        watcher = asyncio.create_task(saves.watch(root, on_save_change, on_save_delete))
        yield
        watcher.cancel()

    app = FastAPI(title="Idle Atlas", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(RequestValidationError)
    async def bad_query(request, exc):
        errors = "; ".join(f"{'.'.join(map(str, e['loc'][1:]))}: {e['msg']}" for e in exc.errors())
        return _json({"ok": False, "error": errors}, 400)

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        return _json({"ok": False, "error": exc.detail}, exc.status_code)

    @app.exception_handler(adapter.UnknownSkill)
    async def unknown_skill(request, exc):
        return _json({"ok": False, "error": str(exc)}, 400)

    @app.exception_handler(adapter.UnknownAction)
    async def unknown_action(request, exc):
        return _json({"ok": False, "error": str(exc), "code": "unknown_action"}, 400)

    @app.exception_handler(adapter.TargetOutOfRange)
    async def target_out_of_range(request, exc):
        return _json({"ok": False, "error": str(exc), "validRange": {"min": exc.low, "max": exc.high}}, 400)

    @app.exception_handler(Exception)
    async def failed(request, exc):
        # Starlette re-raises after this handler, so the server log already gets the traceback.
        return _json({"ok": False, "error": f"{type(exc).__name__}: {exc}"}, 500)

    def find(save_id: str, missing: str) -> saves.SaveMeta:
        """The save with this id (the newest when empty), else a 404 with the text `missing`."""
        save = saves.pick(saves.discover(root), save_id)
        if save is None:
            raise HTTPException(404, missing)
        return save

    @app.get("/api/melvor/saves", response_model=saves.SaveList)
    def list_saves():
        return saves.SaveList(steamRoot=str(root), saves=saves.discover(root))

    @app.get("/api/melvor/status", response_model=SaveStatus)
    def status(q: StatusQuery = Query()):
        found = saves.discover(root)
        if not found:
            return NoSavesFound(saveRoot=str(root))
        tables = engine_tables()
        if missing_engine_data():
            return EngineDataMissing(dataDir=str(engine_data_dir()), tablesDir=str(tables))
        # An unknown id (a save deleted since the client listed it) falls back to the newest; `save` says which.
        save = saves.pick(found, q.id) or found[0]
        try:
            engine.check(save)  # decode/load only; /profile builds the full catalog lazily
        except Exception as exc:
            if is_engine_data_failure(exc):
                logger.warning("Engine data incomplete while loading save %s: %s", save.id, exc)
                return EngineDataMissing(dataDir=str(engine_data_dir()), tablesDir=str(tables))
            logger.exception("Profile of save %s failed", save.id)
            return DecodeFailed(save=save, error=f"{type(exc).__name__}: {exc}")
        return Ready(save=save)

    @app.get("/api/melvor/profile")
    def profile(q: ProfileQuery = Query()):
        save = find(q.id, f"No save_*.sav files found under {root}")
        return _json(engine.profile(save, force=q.force == "1"))

    @app.get("/api/melvor/plan")
    def plan(q: PlanQuery = Query()):
        save = find(q.id, "No save file found")
        levels = None
        if q.levels:
            try:
                levels = json.loads(q.levels)
            except (TypeError, ValueError):
                raise HTTPException(400, "levels must be valid JSON") from None
            if not isinstance(levels, dict):
                raise HTTPException(400, "levels must be a JSON object")
        return _json(engine.run(save, adapter.cmd_plan, q.skill, q.target, q.mode, levels))

    @app.get("/api/melvor/safety")
    def safety(q: SafetyQuery = Query()):
        save = find(q.id, "No save file found")
        result = engine.run(save, adapter.cmd_safety, q.activity, q.food)
        return _json(result, 200 if result.get("ok") else 400)

    @app.post("/api/melvor/rates")
    def rates(body: RatesBody):
        save = find(body.id, "No save file found")
        return _json(engine.run(save, adapter.cmd_rates, [a.model_dump() for a in body.actions]))

    @app.post("/api/melvor/gold-plan")
    def gold_plan(body: GoldPlanBody):
        save = find(body.id, "No save file found")
        return _json(engine.gold_plan(
            save, [a.model_dump() for a in body.actions], body.targetGp, body.bank
        ))

    @app.get("/api/melvor/afk")
    def afk(q: AfkQuery = Query()):
        save = find(q.id, "No save file found")
        return _json(engine.afk(save, q.hours, q.action))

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

    @app.api_route("/api", methods=["GET", "HEAD"], include_in_schema=False)
    @app.api_route("/api/{rest:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def no_such_api(rest: str = ""):
        raise HTTPException(404, "Not found")

    if dist is not None and (dist / "index.html").is_file():
        dist = dist.resolve()

        @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
        def frontend(path: str):
            index = dist / "index.html"
            file = (dist / path).resolve()
            if not (path and file.is_file() and file.is_relative_to(dist)):
                if Path(path).suffix:  # a missing asset, not a client-side route
                    return Response("Not found", status_code=404, media_type="text/plain")
                file = index  # a client-side route
            # no-cache: a browser revalidates index.html, so it sees a new build's asset names at once.
            return FileResponse(file, headers={"Cache-Control": "no-cache"} if file == index else None)

    return app

"""Find Melvor Idle 2 saves under a save root, and watch them for changes."""
import asyncio
import math
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from pydantic import BaseModel

SAVE_NAME = re.compile(r"save_.*\.sav", re.IGNORECASE)
POLL_SECONDS = 2.5
DEBOUNCE_SECONDS = 0.5


class SaveMeta(BaseModel):
    id: str  # "<steamId>/<fileName>"
    steamId: str
    fileName: str
    fullPath: str
    size: int
    mtimeMs: float  # like Node's stat.mtimeMs
    updatedAt: str  # like Date.prototype.toISOString(): UTC, milliseconds, "Z"


class SaveList(BaseModel):
    steamRoot: str
    saves: list[SaveMeta]


def default_save_root() -> Path:
    """The game's per-user save folder: <data dir>/Games By Malcs/Melvor Idle 2/steam."""
    from melvor2sim.paths import SAVE_SUBDIR  # imported here: melvor2sim.paths reads MELVOR2SIM_DATA on load

    home = Path.home()
    if sys.platform == "win32":
        data = os.environ.get("APPDATA") or home / "AppData" / "Roaming"
    elif sys.platform == "darwin":
        data = home / "Library" / "Application Support"
    else:
        data = os.environ.get("XDG_DATA_HOME") or home / ".local" / "share"
    return Path(data) / SAVE_SUBDIR / "steam"


def save_root() -> Path:
    """MELVOR_SAVES_ROOT, else the game's default save folder."""
    return Path(os.environ.get("MELVOR_SAVES_ROOT") or default_save_root())


def _meta(steam_id: str, entry: os.DirEntry) -> SaveMeta:
    st = os.stat(entry.path)
    ns = st.st_mtime_ns
    mtime_ms = ns // 1_000_000_000 * 1e3 + ns % 1_000_000_000 / 1e6  # Node's formula
    ms = math.floor(mtime_ms + 0.5)  # Node's stat.mtime is new Date(Math.round(mtimeMs))
    stamp = datetime.fromtimestamp(ms // 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    return SaveMeta(
        id=f"{steam_id}/{entry.name}",
        steamId=steam_id,
        fileName=entry.name,
        fullPath=entry.path,
        size=st.st_size,
        mtimeMs=mtime_ms,
        updatedAt=f"{stamp}.{ms % 1000:03d}Z",
    )


def discover(root: Path) -> list[SaveMeta]:
    """Every <root>/<steamId>/saves/save_*.sav, newest first. Unreadable folders are skipped."""
    found = []
    try:
        accounts = [e for e in os.scandir(root) if e.is_dir(follow_symlinks=False)]
    except OSError:
        return found
    for account in accounts:
        try:
            for entry in os.scandir(os.path.join(account.path, "saves")):
                if entry.is_file(follow_symlinks=False) and SAVE_NAME.fullmatch(entry.name):
                    found.append(_meta(account.name, entry))
        except OSError:
            pass  # no saves/ folder in this account
    return sorted(found, key=lambda s: s.mtimeMs, reverse=True)


def pick(saves: list[SaveMeta], save_id: str | None) -> SaveMeta | None:
    """The save with this id, or the newest one when no id is given."""
    if save_id:
        return next((s for s in saves if s.id == save_id), None)
    return saves[0] if saves else None


async def watch(root: Path, on_change, on_delete=None):
    """Poll the save root and report saves that appear, change, or disappear.

    The first scan only records what is there. Afterwards `await on_change(save)` runs after a short
    debounce for a new or modified save. When a previously seen save disappears, `await on_delete(save)`
    receives its last known metadata and it is forgotten, so it can be removed from clients immediately.
    Events are coalesced by save id while the debounce is pending, so a delete cannot be lost behind a
    different save's change.
    """
    seen: dict[str, SaveMeta] = {}
    pending: dict[str, tuple[str, SaveMeta]] = {}
    first_scan = True
    waiting: asyncio.Task | None = None
    tasks: set[asyncio.Task] = set()  # strong references until each task finishes

    async def later():
        nonlocal waiting
        await asyncio.sleep(DEBOUNCE_SECONDS)
        batch = list(pending.values())
        pending.clear()
        waiting = None
        for kind, save in batch:
            if kind == "delete":
                if on_delete is not None:
                    await on_delete(save)
            else:
                await on_change(save)

    try:
        while True:
            current = await asyncio.to_thread(discover, root)
            current_ids = set()
            for save in current:
                current_ids.add(save.id)
                prev = seen.get(save.id)
                if not first_scan and (prev is None or prev.mtimeMs != save.mtimeMs):
                    pending[save.id] = ("change", save)
                    if waiting:
                        waiting.cancel()
                    waiting = asyncio.create_task(later())
                    tasks.add(waiting)
                    waiting.add_done_callback(tasks.discard)
                seen[save.id] = save
            if not first_scan:
                for save_id in list(seen):
                    if save_id in current_ids:
                        continue
                    previous = seen.pop(save_id)
                    if on_delete is not None:
                        pending[save_id] = ("delete", previous)
                        if waiting:
                            waiting.cancel()
                        waiting = asyncio.create_task(later())
                        tasks.add(waiting)
                        waiting.add_done_callback(tasks.discard)
            first_scan = False
            await asyncio.sleep(POLL_SECONDS)
    finally:
        for task in tasks:
            task.cancel()

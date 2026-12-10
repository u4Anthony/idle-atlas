"""The API's save discovery and error bodies, on synthetic save roots (no real save, no game tables)."""
import asyncio
import os
import re
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import uvicorn
from fastapi.testclient import TestClient

from backend import adapter, saves
from backend.saves import SaveMeta
from backend.server import PROFILE_CACHE_SIZE, Engine, Events, create_app

ISO_MS = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")


class SavesTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def get(self, url):
        with TestClient(create_app(self.root, dist=None)) as client:
            return client.get(url)

    def write(self, rel, mtime_ns):
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * 7)
        os.utime(path, ns=(mtime_ns, mtime_ns))
        return path

    def test_lists_only_save_files_newest_first(self):
        old = self.write("111/saves/save_a.sav", 1_700_000_000_500_600_000)
        self.write("222/saves/SAVE_B.SAV", 1_700_000_100_250_000_000)
        self.write("222/saves/backup.sav", 1_700_000_200 * 10**9)  # not save_*
        self.write("333/save_c.sav", 1_700_000_300 * 10**9)  # not under saves/
        (self.root / "notes.txt").write_text("not an account folder")

        res = self.get("/api/melvor/saves")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["steamRoot"], str(self.root))
        self.assertEqual([s["id"] for s in body["saves"]], ["222/SAVE_B.SAV", "111/save_a.sav"])
        first = body["saves"][1]
        self.assertEqual(first, {
            "id": "111/save_a.sav",
            "steamId": "111",
            "fileName": "save_a.sav",
            "fullPath": str(old),
            "size": 7,
            "mtimeMs": 1_700_000_000_500.6,
            "updatedAt": "2023-11-14T22:13:20.501Z",  # rounded, like Node
        })
        self.assertTrue(all(ISO_MS.fullmatch(s["updatedAt"]) for s in body["saves"]))

    def test_missing_root_lists_nothing(self):
        self.root = self.root / "missing"
        self.assertEqual(self.get("/api/melvor/saves").json(), {"steamRoot": str(self.root), "saves": []})

    def test_empty_root_404_bodies(self):
        self.assertEqual(self.get("/api/melvor/profile").status_code, 404)
        self.assertEqual(self.get("/api/melvor/profile?id=x/save_x.sav").json(),
                         {"ok": False, "error": f"No save_*.sav files found under {self.root}"})
        for url in ("/api/melvor/plan", "/api/melvor/plan?skill=Smithing&target=99", "/api/melvor/safety?activity=a|b"):
            res = self.get(url)
            self.assertEqual((res.status_code, res.json()), (404, {"ok": False, "error": "No save file found"}), url)

    def test_unknown_id_is_404_even_with_saves(self):
        self.write("111/saves/save_a.sav", 1_700_000_000 * 10**9)
        res = self.get("/api/melvor/plan?id=999/save_z.sav")
        self.assertEqual((res.status_code, res.json()), (404, {"ok": False, "error": "No save file found"}))

    def test_bad_query_is_400(self):
        res = self.get("/api/melvor/plan?target=high&mode=fast")
        self.assertEqual(res.status_code, 400)
        self.assertFalse(res.json()["ok"])
        self.assertIn("target", res.json()["error"])
        self.assertIn("mode", res.json()["error"])


class EventsTests(unittest.TestCase):
    def test_connected_event_on_connect(self):
        with tempfile.TemporaryDirectory() as tmp:
            # A real server: an event stream never ends, so read its first event over a socket.
            config = uvicorn.Config(create_app(Path(tmp), dist=None), host="127.0.0.1", port=0,
                                    log_level="warning", timeout_graceful_shutdown=1)
            server = uvicorn.Server(config)
            thread = threading.Thread(target=server.run, daemon=True)
            thread.start()
            deadline = time.monotonic() + 10
            while not (server.started and server.servers) and time.monotonic() < deadline:
                time.sleep(0.05)
            try:
                port = server.servers[0].sockets[0].getsockname()[1]
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/melvor/events", timeout=5) as res:
                    self.assertEqual(res.headers["Content-Type"].split(";")[0], "text/event-stream")
                    lines = [res.readline().decode() for _ in range(3)]
            finally:
                server.should_exit = True
                thread.join(10)
            self.assertEqual(lines, [
                "event: connected\n",
                f'data: {{"status":"watching","steamRoot":"{tmp}"}}\n',
                "\n",
            ])

    def test_broadcast_without_clients_does_not_serialize_the_payload(self):
        events = Events()
        with mock.patch.object(Events, "frame", side_effect=AssertionError("serialized without clients")) as frame:
            events.broadcast("save-updated", {"id": "1/save_a.sav"})
        frame.assert_not_called()


class WatchTests(unittest.IsolatedAsyncioTestCase):
    async def test_a_save_added_after_the_first_scan_is_one_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "1" / "saves").mkdir(parents=True)
            (root / "1" / "saves" / "save_old.sav").write_bytes(b"x")  # there at the first scan: no event
            changes = []

            async def on_change(save):
                changes.append(save.id)

            with mock.patch.object(saves, "POLL_SECONDS", 0.02), mock.patch.object(saves, "DEBOUNCE_SECONDS", 0.02):
                watcher = asyncio.create_task(saves.watch(root, on_change))
                try:
                    await asyncio.sleep(0.1)
                    self.assertEqual(changes, [])
                    (root / "1" / "saves" / "save_new.sav").write_bytes(b"y")
                    await asyncio.sleep(0.3)
                finally:
                    watcher.cancel()
            self.assertEqual(changes, ["1/save_new.sav"])


    async def test_a_deleted_save_is_reported_with_its_last_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "1" / "saves").mkdir(parents=True)
            old = root / "1" / "saves" / "save_old.sav"
            old.write_bytes(b"x")  # there at the first scan: no event
            changes = []
            deleted = []

            async def on_change(save):
                changes.append(save.id)

            async def on_delete(save):
                deleted.append((save.id, save.fileName, save.size))

            with mock.patch.object(saves, "POLL_SECONDS", 0.02), mock.patch.object(saves, "DEBOUNCE_SECONDS", 0.02):
                watcher = asyncio.create_task(saves.watch(root, on_change, on_delete))
                try:
                    await asyncio.sleep(0.1)
                    self.assertEqual((changes, deleted), ([], []))
                    old.unlink()
                    (root / "1" / "saves" / "save_new.sav").write_bytes(b"new")
                    await asyncio.sleep(0.3)
                finally:
                    watcher.cancel()
            self.assertEqual(changes, ["1/save_new.sav"])
            self.assertEqual(deleted, [("1/save_old.sav", "save_old.sav", 1)])


def fake_save(path: Path, mtime_ms: float) -> SaveMeta:
    return SaveMeta(id=f"1/{path.name}", steamId="1", fileName=path.name, fullPath=str(path), size=1,
                    mtimeMs=mtime_ms, updatedAt="2023-11-14T22:13:20.000Z")


class WatcherBroadcastTests(unittest.TestCase):
    def test_save_change_is_a_lightweight_event_and_does_not_build_a_profile(self):
        captured = {}
        instances = []
        original_init = Events.__init__

        def capture_init(events_self):
            original_init(events_self)
            instances.append(events_self)

        async def fake_watch(root, on_change, on_delete):
            captured["on_change"] = on_change
            await asyncio.Event().wait()

        async def emit_change():
            await captured["on_change"](fake_save(Path("save_a.sav"), 1.0))

        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.object(Events, "__init__", capture_init), \
                mock.patch.object(saves, "watch", fake_watch), \
                mock.patch.object(Engine, "profile") as profile:
            with TestClient(create_app(Path(tmp), dist=None)):
                queue = asyncio.Queue()
                instances[0].clients.add(queue)
                asyncio.run(emit_change())
                message = queue.get_nowait()
            profile.assert_not_called()

        self.assertIn("event: save-updated\n", message)
        self.assertIn('"id":"1/save_a.sav"', message)
        self.assertNotIn("actions", message)


class EngineTests(unittest.TestCase):
    """Engine.run with the engine's decoder and World replaced by fakes (no tables)."""

    def setUp(self):
        self.decoded = []
        self.worlds = []
        self.fail_next_decode = False
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.a, self.b = Path(tmp.name) / "save_a.sav", Path(tmp.name) / "save_b.sav"
        for patcher in (mock.patch("melvor2sim.read_save.write_decoded", self.write_decoded),
                        mock.patch("melvor2sim.sim_server.World", self.new_world)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.engine = Engine()

    def write_decoded(self, path):
        if self.fail_next_decode:
            self.fail_next_decode = False
            raise ValueError(f"corrupt save {path.name}")
        self.decoded.append(path.name)

    def new_world(self):
        world = mock.Mock(name="World")
        world.reload.side_effect = lambda run_reader: self.assertFalse(run_reader)
        self.worlds.append(world)
        return world

    def holds(self, save):
        return self.engine.run(save, lambda world: (world, self.decoded[-1]))

    def test_switching_saves_reloads_the_world(self):
        world, held = self.holds(fake_save(self.a, 1.0))
        self.assertEqual(held, "save_a.sav")
        self.holds(fake_save(self.a, 1.0))  # already held: no decode
        self.assertEqual(self.decoded, ["save_a.sav"])
        self.assertEqual(self.holds(fake_save(self.b, 1.0)), (world, "save_b.sav"))
        self.assertEqual(self.holds(fake_save(self.a, 2.0)), (world, "save_a.sav"))  # A changed on disk
        self.assertEqual(self.decoded, ["save_a.sav", "save_b.sav", "save_a.sav"])
        self.assertEqual(len(self.worlds), 1)  # one World, reloaded
        self.assertEqual(world.reload.call_count, 2)

    def test_failed_load_leaves_nothing_half_loaded(self):
        self.holds(fake_save(self.a, 1.0))
        self.fail_next_decode = True
        with self.assertRaisesRegex(ValueError, "corrupt save save_b.sav"):
            self.holds(fake_save(self.b, 1.0))
        self.assertIsNone(self.engine.loaded)
        self.assertEqual(self.holds(fake_save(self.b, 1.0))[1], "save_b.sav")  # the next request loads B
        self.assertEqual(self.holds(fake_save(self.a, 1.0))[1], "save_a.sav")  # and A is not mistaken as held

    def test_missing_tables_is_an_error_not_an_exit(self):
        with mock.patch("melvor2sim.sim_server.World", side_effect=SystemExit("no tables")):
            with self.assertRaisesRegex(RuntimeError, "no tables"):
                self.holds(fake_save(self.a, 1.0))
        self.assertIsNone(self.engine.loaded)


class EngineConcurrencyTests(unittest.TestCase):
    def test_profile_updates_are_serialized_with_their_afk_inputs(self):
        engine = Engine()
        entered = threading.Barrier(2)
        active = 0
        max_active = 0
        guard = threading.Lock()

        def fake_run(engine_self, save, command):
            nonlocal active, max_active
            try:
                entered.wait(timeout=0.5)
            except threading.BrokenBarrierError:
                pass
            with guard:
                active += 1
                max_active = max(max_active, active)
            time.sleep(0.02)
            with guard:
                active -= 1
            return {
                "owner": save.id,
                adapter.UNIT_SECONDS: {"owner": save.id},
                adapter.SKILL_PETS: {"owner": save.id},
            }

        saves_to_load = [
            fake_save(Path("save_a.sav"), 1.0),
            fake_save(Path("save_b.sav"), 2.0),
        ]
        with mock.patch.object(Engine, "run", fake_run):
            threads = [
                threading.Thread(target=engine.profile, args=(save,), kwargs={"force": True})
                for save in saves_to_load
            ]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(2)
        self.assertTrue(all(not thread.is_alive() for thread in threads))
        self.assertEqual(max_active, 1)
        self.assertEqual(set(engine.afk_inputs), set(engine.profile_cache))
        for cache_key, profile in engine.profile_cache.items():
            private = engine.afk_inputs[cache_key]
            self.assertEqual(private[adapter.UNIT_SECONDS]["owner"], profile["owner"])
            self.assertEqual(private[adapter.SKILL_PETS]["owner"], profile["owner"])

    def test_afk_snapshots_private_inputs_while_another_profile_loads(self):
        engine = Engine()
        original_profile = Engine.profile
        save_a = fake_save(Path("save_a.sav"), 1.0)
        save_b = fake_save(Path("save_b.sav"), 2.0)
        a_profile_ready = threading.Event()
        allow_a_to_continue = threading.Event()
        b_profile_done = threading.Event()
        afk_calls = []

        def fake_run(engine_self, save, command):
            return {
                "owner": save.id,
                adapter.UNIT_SECONDS: {"owner": save.id},
                adapter.SKILL_PETS: {"owner": save.id},
            }

        def controlled_profile(engine_self, save, force=False):
            result = original_profile(engine_self, save, force)
            if save.id == save_a.id and not force:
                a_profile_ready.set()
                allow_a_to_continue.wait(1)
            elif save.id == save_b.id:
                b_profile_done.set()
            return result

        def fake_cmd_afk(profile, unit_seconds, hours, action, skill_pets):
            afk_calls.append((profile, unit_seconds, skill_pets))
            return {"ok": True}

        with mock.patch.object(Engine, "run", fake_run), \
                mock.patch.object(Engine, "profile", controlled_profile), \
                mock.patch.object(adapter, "cmd_afk", fake_cmd_afk):
            afk_thread = threading.Thread(target=engine.afk, args=(save_a, 1, "auto"))
            afk_thread.start()
            a_ready = a_profile_ready.wait(1)
            b_thread = threading.Thread(target=engine.profile, args=(save_b,), kwargs={"force": True})
            b_thread.start()
            b_interleaved = b_profile_done.wait(0.5)
            allow_a_to_continue.set()
            afk_thread.join(2)
            b_thread.join(2)

        self.assertTrue(a_ready)
        self.assertFalse(b_interleaved)
        self.assertFalse(afk_thread.is_alive())
        self.assertFalse(b_thread.is_alive())
        self.assertEqual(len(afk_calls), 1)
        profile, unit_seconds, skill_pets = afk_calls[0]
        self.assertEqual(profile["owner"], save_a.id)
        self.assertEqual(unit_seconds, {"owner": save_a.id})
        self.assertEqual(skill_pets, {"owner": save_a.id})
        self.assertEqual(engine.profile_cache[(save_b.id, save_b.mtimeMs)]["owner"], save_b.id)


class EngineCacheTests(unittest.TestCase):
    def test_profile_cache_evicts_the_least_recently_used_entry_with_its_afk_inputs(self):
        engine = Engine()
        saves_to_load = [fake_save(Path(f"save_{i}.sav"), float(i)) for i in range(5)]

        def fake_run(engine_self, save, command):
            return {
                "owner": save.id,
                adapter.UNIT_SECONDS: {"owner": save.id},
                adapter.SKILL_PETS: {"owner": save.id},
            }

        with mock.patch.object(Engine, "run", fake_run):
            for save in saves_to_load[:4]:
                engine.profile(save)
            engine.profile(saves_to_load[0])  # cache hit: mark as recently used
            engine.profile(saves_to_load[4])  # evicts save 1, not save 0

        self.assertEqual(len(engine.profile_cache), PROFILE_CACHE_SIZE)
        self.assertEqual(set(engine.profile_cache), set(engine.afk_inputs))
        self.assertNotIn((saves_to_load[1].id, saves_to_load[1].mtimeMs), engine.profile_cache)
        self.assertIn((saves_to_load[0].id, saves_to_load[0].mtimeMs), engine.profile_cache)
        self.assertIn((saves_to_load[4].id, saves_to_load[4].mtimeMs), engine.profile_cache)

    def test_check_loads_the_save_without_building_a_profile(self):
        engine = Engine()
        save = fake_save(Path("save_a.sav"), 1.0)
        with mock.patch.object(Engine, "_load") as load, \
                mock.patch.object(adapter, "cmd_profile") as profile:
            engine.check(save)
            engine.check(save)
        load.assert_called_once()
        profile.assert_not_called()


class ErrorTests(unittest.TestCase):
    """Error bodies from the engine endpoints, with a stand-in World."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "1" / "saves").mkdir(parents=True)
        (self.root / "1" / "saves" / "save_a.sav").write_bytes(b"x")
        world = SimpleNamespace(state={"skills": {"Woodcutting": {"level": 1, "xp": 0}}},
                                planner=SimpleNamespace(skills=lambda: [{"skill": "Woodcutting"}]))

        def load(engine, path):
            engine.world = world

        patcher = mock.patch.object(Engine, "_load", load)
        patcher.start()
        self.addCleanup(patcher.stop)

    def get(self, url):
        with TestClient(create_app(self.root, dist=None), raise_server_exceptions=False) as client:
            return client.get(url)

    def test_unexpected_error_is_500_with_type_and_message(self):
        with mock.patch.object(adapter, "cmd_plan", side_effect=KeyError("Smithing")):
            res = self.get("/api/melvor/plan?skill=Smithing")
        self.assertEqual((res.status_code, res.json()), (500, {"ok": False, "error": "KeyError: 'Smithing'"}))

    def test_unknown_skill_is_400(self):
        res = self.get("/api/melvor/plan?skill=Nope&target=99")
        self.assertEqual((res.status_code, res.json()), (400, {"ok": False, "error": "Unknown skill: Nope"}))

    def test_plan_levels_are_validated_and_passed_to_the_planner(self):
        with mock.patch.object(adapter, "cmd_plan", return_value={"ok": True}) as cmd:
            res = self.get("/api/melvor/plan?skill=Mining&target=50&levels=%7B%22Mining%22%3A40%7D")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(cmd.call_args.args[1:], ("Mining", 50, "self_sufficient", {"Mining": 40}))

        self.assertEqual(self.get("/api/melvor/plan?levels=nope").status_code, 400)
        self.assertEqual(self.get("/api/melvor/plan?levels=%5B%5D").status_code, 400)


class StatusTests(unittest.TestCase):
    """GET /api/melvor/status: each state from synthetic inputs (an empty root, an empty data dir, a corrupt .sav)."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "saves"
        self.data = Path(tmp.name) / "engine-data"
        self.tables = self.data / "tables"
        self.root.mkdir()
        self.tables.mkdir(parents=True)
        for target, value in (("engine_data_dir", self.data), ("engine_tables", self.tables)):
            patcher = mock.patch(f"backend.server.{target}", return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        # The engine's decoder writes into its data dir: point that at the temp dir too.
        patcher = mock.patch("melvor2sim.read_save.OUT", self.data / "save")
        patcher.start()
        self.addCleanup(patcher.stop)

    def add_save(self, name, body, mtime_s):
        path = self.root / "1" / "saves" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        os.utime(path, (mtime_s, mtime_s))
        return path

    def add_tables(self):
        for name in ("actions.json", "bonus_sources.json", "entity_config.json", "items.csv"):
            (self.tables / name).write_text("[]")
        (self.tables / "objects").mkdir(exist_ok=True)

    def test_no_saves_found_names_the_folder_searched(self):
        with TestClient(create_app(self.root, dist=None)) as client:
            res = client.get("/api/melvor/status")
        self.assertEqual((res.status_code, res.json()), (200, {"state": "no_saves_found", "saveRoot": str(self.root)}))

    def test_engine_data_missing_says_where_and_how_to_build(self):
        self.add_save("save_a.sav", b"x", 1_700_000_000)
        with TestClient(create_app(self.root, dist=None)) as client:
            body = client.get("/api/melvor/status").json()
        self.assertEqual(body, {
            "state": "engine_data_missing",
            "dataDir": str(self.data),
            "tablesDir": str(self.tables),
            "build": ["python -I -m melvor2sim.unpack_melvor", "python -I -m melvor2sim.build_tables"],
            "docs": "engine/melvor2sim/README.md#quick-start",
        })

    def test_every_required_engine_table_must_exist_before_ready(self):
        self.add_save("save_a.sav", b"x", 1_700_000_000)
        required = ("actions.json", "bonus_sources.json", "entity_config.json", "items.csv", "objects")
        for missing in required:
            self.add_tables()
            path = self.tables / missing
            if path.is_dir():
                path.rmdir()
            else:
                path.unlink()
            with TestClient(create_app(self.root, dist=None)) as client:
                body = client.get("/api/melvor/status").json()
            self.assertEqual(body["state"], "engine_data_missing", missing)

    def test_missing_decoded_engine_files_are_engine_data_missing(self):
        from melvor2sim import read_save

        self.add_tables()
        self.add_save("save_a.sav", b"x", 1_700_000_000)

        def player_state_only(path):
            out = Path(read_save.OUT)
            out.mkdir(parents=True, exist_ok=True)
            (out / "player_state.json").write_text("{}")

        with mock.patch("melvor2sim.read_save.write_decoded", player_state_only), \
                mock.patch("melvor2sim.sim_server.calc.TABLES", self.tables), \
                mock.patch("melvor2sim.sim_server.calc.SAVE", self.data / "save"):
            with TestClient(create_app(self.root, dist=None)) as client, self.assertLogs("backend.server", "WARNING"):
                body = client.get("/api/melvor/status").json()
        self.assertEqual(body["state"], "engine_data_missing")
        self.assertEqual(body["tablesDir"], str(self.tables))

    def test_a_missing_object_during_decode_is_engine_data_missing(self):
        self.add_tables()
        self.add_save("save_a.sav", b"x", 1_700_000_000)
        missing_object = self.tables / "objects" / "MasteryGuildBonus.json"

        def missing_table(path):
            raise FileNotFoundError(2, "No such file or directory", str(missing_object))

        with mock.patch("melvor2sim.read_save.write_decoded", missing_table):
            with TestClient(create_app(self.root, dist=None)) as client, self.assertLogs("backend.server", "WARNING"):
                body = client.get("/api/melvor/status").json()
        self.assertEqual(body["state"], "engine_data_missing")
        self.assertEqual(body["tablesDir"], str(self.tables))

    def test_decode_failed_on_a_corrupt_save(self):
        self.add_tables()
        self.add_save("save_a.sav", b"not a melvor save", 1_700_000_000)
        with TestClient(create_app(self.root, dist=None)) as client, self.assertLogs("backend.server", "ERROR"):
            body = client.get("/api/melvor/status").json()
        self.assertEqual(body["state"], "decode_failed")
        self.assertEqual(body["save"]["id"], "1/save_a.sav")
        self.assertIn("brotli", body["error"])

    def test_status_checks_saves_without_building_profiles(self):
        self.add_tables()
        self.add_save("save_old.sav", b"x", 1_700_000_000)
        self.add_save("save_new.sav", b"x", 1_700_000_100)
        checked = []
        profiled = []

        def fake_check(engine, save):
            checked.append(save.id)

        def fake_profile(engine, save, force=False):
            profiled.append(save.id)
            return {"ok": True, "gp": 1}

        with mock.patch.object(Engine, "check", fake_check), \
                mock.patch.object(Engine, "profile", fake_profile):
            with TestClient(create_app(self.root, dist=None)) as client:
                newest = client.get("/api/melvor/status").json()
                chosen = client.get("/api/melvor/status?id=1/save_old.sav").json()
                profile = client.get("/api/melvor/profile?id=1/save_old.sav").json()
                unknown = client.get("/api/melvor/status?id=1/save_gone.sav").json()
        self.assertEqual((newest["state"], newest["save"]["id"]), ("ready", "1/save_new.sav"))
        self.assertEqual((chosen["state"], chosen["save"]["id"]), ("ready", "1/save_old.sav"))
        self.assertEqual((profile["ok"], profile["gp"]), (True, 1))
        self.assertEqual(unknown["save"]["id"], "1/save_new.sav")  # an unknown id falls back to the newest
        # Status only loads/checks the save; the full profile is built lazily by /profile.
        self.assertEqual(checked, ["1/save_new.sav", "1/save_old.sav", "1/save_new.sav"])
        self.assertEqual(profiled, ["1/save_old.sav"])


class FrontendTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.dist = self.tmp / "dist"
        (self.dist / "assets").mkdir(parents=True)
        (self.dist / "index.html").write_text("<div id=root></div>")
        (self.dist / "assets" / "app.js").write_text("console.log(1)")
        (self.tmp / "secret.txt").write_text("outside dist")

    def client(self, dist):
        return TestClient(create_app(self.tmp / "saves", dist=dist))

    def test_serves_dist_with_spa_fallback(self):
        with self.client(self.dist) as client:
            self.assertEqual(client.get("/").text, "<div id=root></div>")
            self.assertEqual(client.get("/assets/app.js").text, "console.log(1)")
            self.assertEqual(client.get("/some/route").text, "<div id=root></div>")

    def test_does_not_serve_files_outside_dist(self):
        with self.client(self.dist) as client:
            res = client.get("/%2e%2e/secret.txt")  # percent-encoded, so the client sends it as is
            self.assertEqual(res.status_code, 404)
            self.assertNotIn("outside dist", res.text)
            self.assertEqual(client.get("/%2e%2e/%2e%2e/etc/passwd").text, "<div id=root></div>")

    def test_missing_asset_is_404_not_index(self):
        with self.client(self.dist) as client:
            res = client.get("/assets/nope.js")
            self.assertEqual(res.status_code, 404)
            self.assertNotIn("root", res.text)

    def test_index_is_revalidated_and_head_works(self):
        with self.client(self.dist) as client:
            for url in ("/", "/index.html", "/some/route"):
                self.assertEqual(client.get(url).headers["cache-control"], "no-cache", url)
            self.assertNotIn("cache-control", client.get("/assets/app.js").headers)
            res = client.head("/")
            self.assertEqual((res.status_code, res.text), (200, ""))
            self.assertEqual(client.head("/assets/app.js").status_code, 200)

    def test_unknown_api_path_is_json_404_with_or_without_dist(self):
        for dist in (self.dist, None):
            with self.client(dist) as client:
                for url in ("/api", "/api/", "/api/melvor/nope"):
                    for res in (client.get(url), client.head(url)):
                        self.assertEqual(res.status_code, 404, (dist, url))
                    self.assertEqual(client.get(url).json(), {"ok": False, "error": "Not found"}, (dist, url))


if __name__ == "__main__":
    unittest.main()

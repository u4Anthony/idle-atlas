"""The API's save discovery and error bodies, on synthetic save roots (no real save, no game tables)."""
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

from backend import adapter
from backend.saves import SaveMeta
from backend.server import Engine, create_app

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


def fake_save(path: Path, mtime_ms: float) -> SaveMeta:
    return SaveMeta(id=f"1/{path.name}", steamId="1", fileName=path.name, fullPath=str(path), size=1,
                    mtimeMs=mtime_ms, updatedAt="2023-11-14T22:13:20.000Z")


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

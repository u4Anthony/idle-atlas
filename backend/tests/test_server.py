"""The API's save discovery and error bodies, on synthetic save roots (no real save, no game tables)."""
import os
import re
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path

import uvicorn
from fastapi.testclient import TestClient

from backend.server import create_app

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


class FrontendTests(unittest.TestCase):
    def test_serves_dist_with_spa_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp) / "dist"
            (dist / "assets").mkdir(parents=True)
            (dist / "index.html").write_text("<div id=root></div>")
            (dist / "assets" / "app.js").write_text("console.log(1)")
            with TestClient(create_app(Path(tmp) / "saves", dist=dist)) as client:
                self.assertEqual(client.get("/").text, "<div id=root></div>")
                self.assertEqual(client.get("/assets/app.js").text, "console.log(1)")
                self.assertEqual(client.get("/some/route").text, "<div id=root></div>")
                self.assertEqual(client.get("/../../etc/passwd").text, "<div id=root></div>")
                self.assertEqual(client.get("/api/melvor/nope").status_code, 404)


if __name__ == "__main__":
    unittest.main()

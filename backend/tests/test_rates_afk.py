"""POST /api/melvor/rates and GET /api/melvor/afk, with a stand-in World and synthetic profiles (no game tables)."""
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from fastapi.testclient import TestClient

from backend import adapter
from backend.server import Engine, create_app
from melvor2sim import calculator

GOLD = "MelvorBase:GoldPieces"


def bonus(stat, value, entity, context=None):
    return dict(stat=stat, value=value, effective_value=value, entity=entity, component="Action",
                context=context or {}, condition=None, scaling=None, from_context=None, note=None)


def rates(interval, xp, inputs=None, gross=0.0):
    return {"interval": interval, "xpPerAction": xp, "pureXpHr": xp / interval * 3600, "grossGpPerAction": gross,
            "inputsPerAction": inputs or {}}


def action(action_id, skill, level, r, unlocked=True):
    return {"id": action_id, "skill": skill, "name": action_id.title(), "level": level, "unlocked": unlocked,
            "rates": r}


def profile(actions, bank=None, levels=None):
    return {
        "levels": levels or {"Smithing": {"level": 10, "xp": 1_200}, "Mining": {"level": 10, "xp": 1_200}},
        "bank": bank or {},
        "items": {"copper_ore": {"name": "Copper Ore"}},
        "actions": actions,
        "xpTable": adapter.xp_table(),
    }


class AfkSessionTests(unittest.TestCase):
    def test_auto_prefers_the_action_the_bank_can_run_to_the_end(self):
        smelt = action("smelt", "Smithing", 1, rates(2.0, 50, {"copper_ore": 1}, gross=10))
        mine = action("mine", "Mining", 1, rates(3.0, 7, gross=2))
        locked = action("locked", "Mining", 1, rates(1.0, 999), unlocked=False)
        too_high = action("high", "Mining", 50, rates(1.0, 999))
        result = adapter.cmd_afk(profile([smelt, mine, locked, too_high], {"copper_ore": 100}), {}, 1)
        self.assertEqual([o["id"] for o in result["options"]], ["mine", "smelt"])
        session = result["session"]
        self.assertEqual(session["actionId"], "mine")
        self.assertEqual((session["windowActions"], session["actualActions"]), (1200, 1200))
        self.assertEqual((session["totalXp"], session["totalGp"]), (8_400, 2_400))
        self.assertIsNone(session["bottleneck"])

    def test_a_stall_names_the_input_and_the_time_to_gather_the_rest(self):
        smelt = action("smelt", "Smithing", 1, rates(2.0, 50, {"copper_ore": 1.5}, gross=10))
        result = adapter.cmd_afk(profile([smelt], {"copper_ore": 300}), {"copper_ore": 3.0}, 1, "smelt")
        session = result["session"]
        self.assertEqual(session["actualActions"], 200)
        self.assertEqual(session["bottleneck"], {"itemId": "copper_ore", "itemName": "Copper Ore",
                                                 "missing": 2_400, "depletionHrs": 400 / 3600})
        # 1,800 actions in the hour need 2,700 ore; the bank has 300.
        self.assertAlmostEqual(session["prepGatherHours"], 2_400 * 3.0 / 3600)
        self.assertEqual(session["totalXp"], 10_000)
        # 1,200 + 10,000 XP = 11,200 XP: level 28 starts at 10,824 and level 29 at 12,031.
        self.assertEqual(session["endLevel"], adapter.level_for_xp(adapter.xp_table(), 11_200))
        self.assertEqual(session["endLevel"], 28)
        self.assertAlmostEqual(session["petChance"], 100 * (1 - (1 - 1 / 13_034_431) ** 10_000), places=9)

    def test_unknown_or_locked_action_is_refused(self):
        locked = action("locked", "Mining", 1, rates(1.0, 1), unlocked=False)
        with self.assertRaises(adapter.UnknownAction):
            adapter.cmd_afk(profile([locked]), {}, 8, "locked")

    def test_no_unlocked_action_gives_no_session(self):
        self.assertEqual(adapter.cmd_afk(profile([]), {}, 8)["session"], None)


class RatesJsonTests(unittest.TestCase):
    def test_item_ids_are_the_apps_and_missing_chains_are_null(self):
        summary = dict(interval_s=2.0, xp_per_action=5, pure_xp_hr=9_000, gross_gp_per_action=1,
                       inputs_per_action={"MelvorBase:CopperOre": 2}, self_xp_hr=None, net_gp_per_action=None,
                       net_gp_hr=None, upstream_s=None, cycle_s=None, shop_cost_per_action=None,
                       raw_per_action=None, missing="MelvorBase:CopperOre")
        out = adapter.action_rates_json(summary)
        self.assertEqual(out["inputsPerAction"], {"copperore": 2})
        self.assertEqual(out["missingInput"], "copperore")
        self.assertIsNone(out["netGpHr"])


class EndpointTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "1" / "saves").mkdir(parents=True)
        (self.root / "1" / "saves" / "save_a.sav").write_bytes(b"x")
        world = SimpleNamespace(
            state={"skills": {"Smithing": {"level": 10, "xp": 1_200}}, "currencies": {GOLD: 0}},
            bonuses=calculator.Bonuses([bonus("PercentXPGained", 0.1, "Smithing"),
                                        bonus("PercentInterval", -0.2, "Smithing")], include_uncertain=False),
            price=lambda item: 0,
        )

        def load(engine, path):
            engine.world = world

        for patcher in (mock.patch.object(Engine, "_load", load),
                        mock.patch.object(adapter, "cmd_profile", self.fake_profile)):
            patcher.start()
            self.addCleanup(patcher.stop)

    @staticmethod
    def fake_profile(world):
        smelt = action("smelt", "Smithing", 1, rates(2.0, 50, {"copper_ore": 1}, gross=10))
        return {**profile([smelt], {"copper_ore": 100}), adapter.UNIT_SECONDS: {"copper_ore": 3.0}}

    def client(self):
        return TestClient(create_app(self.root, dist=None), raise_server_exceptions=False)

    def test_custom_action_rates_use_the_saves_skill_bonuses(self):
        body = {"actions": [{"id": "custom_1", "name": "Mine", "skill": "smithing", "level": 1, "xp": 25,
                             "interval": 2.5, "directGp": 50}]}
        with self.client() as client:
            res = client.post("/api/melvor/rates", json=body)
        self.assertEqual(res.status_code, 200)
        r = res.json()["rates"]["custom_1"]
        self.assertEqual(r["interval"], 2.0)
        self.assertAlmostEqual(r["xpPerAction"], 27.5)
        self.assertAlmostEqual(r["netGpHr"], 90_000)
        self.assertEqual(r["totalCycleSec"], 2.0)

    def test_rates_refuses_bad_bodies_and_unknown_skills(self):
        with self.client() as client:
            unknown = client.post("/api/melvor/rates", json={"actions": [
                {"id": "c", "skill": "Nope", "xp": 1, "interval": 1}]})
            bad = client.post("/api/melvor/rates", json={"actions": [{"id": "c", "skill": "Smithing", "xp": 1,
                                                                      "interval": 0}]})
        self.assertEqual((unknown.status_code, unknown.json()), (400, {"ok": False, "error": "Unknown skill: Nope"}))
        self.assertEqual(bad.status_code, 400)
        self.assertIn("interval", bad.json()["error"])

    def test_afk_runs_the_session_and_keeps_unit_seconds_out_of_the_profile(self):
        with self.client() as client:
            profile_body = client.get("/api/melvor/profile").json()
            res = client.get("/api/melvor/afk?hours=1&action=smelt")
            bad = client.get("/api/melvor/afk?hours=25")
            unknown = client.get("/api/melvor/afk?action=nope")
        self.assertNotIn(adapter.UNIT_SECONDS, profile_body)
        session = res.json()["session"]
        self.assertEqual((session["actualActions"], session["bottleneck"]["missing"]), (100, 1_700))
        self.assertAlmostEqual(session["prepGatherHours"], 1_700 * 3.0 / 3600)
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(unknown.status_code, 400)


if __name__ == "__main__":
    unittest.main()

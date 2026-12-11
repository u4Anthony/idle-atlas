"""POST /api/melvor/rates, GET /api/melvor/afk and /plan's target range, the profile's GP chains and pets, with a
stand-in World and synthetic profiles (no game tables)."""
import math
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from fastapi.testclient import TestClient

from backend import adapter
from backend.server import Engine, create_app
from melvor2sim import calculator

GOLD = calculator.GOLD
MINER = {"id": "MelvorBase:Miner", "name": "Miner", "scale": 13_034_431, "owned": False}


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


class XpCapTests(unittest.TestCase):
    def test_app_xp_table_and_afk_end_level_use_the_engine_cap(self):
        from melvor2sim import planner

        table = adapter.xp_table()
        self.assertEqual(len(table), planner.MAX_LEVEL + 1)
        self.assertEqual(adapter.level_for_xp(table, 10**12), planner.MAX_LEVEL)

        grind = action("grind", "Mining", 1, rates(1.0, 1_000_000_000))
        session = adapter.cmd_afk(profile([grind]), {}, 1, "grind")["session"]
        self.assertEqual(session["endLevel"], planner.MAX_LEVEL)
        self.assertEqual(session["levelsGained"], planner.MAX_LEVEL - 10)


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
        self.assertIsNone(session["petChance"])  # no pet given for Smithing

    def test_session_details_include_end_xp_and_input_depletion(self):
        smelt = action("smelt", "Smithing", 1, rates(2.0, 50, {"copper_ore": 1.5}, gross=10))
        result = adapter.cmd_afk(profile([smelt], {"copper_ore": 300}), {}, 1, "smelt")
        session = result["session"]
        self.assertEqual(session["startXp"], 1_200)
        self.assertEqual(session["endXp"], 11_200)
        self.assertEqual(session["actualHours"], 400 / 3600)
        self.assertEqual(session["inputs"], [{
            "itemId": "copper_ore",
            "name": "Copper Ore",
            "perAction": 1.5,
            "owned": 300,
            "neededForWindow": 2_700,
            "usedInSession": 300,
            "remaining": 0,
            "depletionHrs": 400 / 3600,
            "shortForWindow": True,
        }])

    def test_comparisons_rank_actions_for_the_same_window_and_bank(self):
        smelt = action("smelt", "Smithing", 1, rates(2.0, 50, {"copper_ore": 1}, gross=10))
        mine = action("mine", "Mining", 1, rates(3.0, 7, gross=2))
        result = adapter.cmd_afk(profile([smelt, mine], {"copper_ore": 100}), {}, 1)
        self.assertEqual([row["actionId"] for row in result["comparisons"]], ["mine", "smelt"])
        best = result["comparisons"][0]
        self.assertEqual(best["totalXp"], 8_400)
        self.assertEqual(best["endXp"], 1_200 + 8_400)
        self.assertEqual(best["actualHours"], 1)
        self.assertIsNone(best["bottleneck"])
        stalled = result["comparisons"][1]
        self.assertEqual(stalled["actualActions"], 100)
        self.assertEqual(stalled["bottleneck"]["itemId"], "copper_ore")

    def test_pet_chance_uses_the_skills_pet_and_says_when_the_save_has_it(self):
        mine = action("mine", "Mining", 1, rates(3.0, 7))
        session = adapter.cmd_afk(profile([mine]), {}, 1, "mine", {"Mining": MINER})["session"]
        self.assertAlmostEqual(session["petChance"], 100 * (1 - (1 - 1 / 13_034_431) ** 8_400), places=9)
        self.assertEqual(session["pet"], {"id": "Miner", "name": "Miner", "owned": False, "scaleFactor": 13_034_431})
        owned = adapter.cmd_afk(profile([mine]), {}, 1, "mine", {"Mining": {**MINER, "owned": True}})["session"]
        self.assertTrue(owned["pet"]["owned"])

    def test_afk_uses_only_the_action_skills_share_of_a_combat_xp_split(self):
        row = dict(key="Combat/Test", skill="Attack", name="Test", level_req=1, ms=2000,
                   xp=15, xp_split={"Attack": 10, "Hitpoints": 5}, inputs={}, outputs={}, currency={}, detail="")
        rates = {"Combat/Test": row}
        summary = calculator.action_summary(
            "Combat/Test", rates, calculator.solve_chains(rates, {}), {}, lambda item: 0, calculator.GOLD
        )
        api_rates = adapter.action_rates_json(summary)
        self.assertEqual(api_rates["xpPerSkill"], {"Attack": 10, "Hitpoints": 5})
        self.assertEqual(api_rates["xpPerAction"], 10)

        attack_pet = {"id": "Attacker", "name": "Attacker", "scale": 1_000, "owned": False}
        session = adapter.cmd_afk(
            profile([action("combat", "Attack", 1, api_rates)],
                    levels={"Attack": {"level": 1, "xp": 0}, "Hitpoints": {"level": 1, "xp": 0}}),
            {}, 1, "combat", {"Attack": attack_pet},
        )["session"]
        self.assertEqual(session["totalXp"], 18_000)
        self.assertEqual(session["endLevel"], adapter.level_for_xp(adapter.xp_table(), 18_000))
        self.assertAlmostEqual(session["petChance"], 100 * (1 - (1 - 1 / 1_000) ** 18_000), places=9)

    def test_unknown_or_locked_action_is_refused(self):
        locked = action("locked", "Mining", 1, rates(1.0, 1), unlocked=False)
        with self.assertRaises(adapter.UnknownAction):
            adapter.cmd_afk(profile([locked]), {}, 8, "locked")

    def test_no_unlocked_action_gives_no_session(self):
        self.assertEqual(adapter.cmd_afk(profile([]), {}, 8)["session"], None)


class ProfileGoldTests(unittest.TestCase):
    """A save keys GP as "GoldPieces"; the engine's rates and shop costs use calculator.GOLD."""

    def test_gp_shop_sources_and_coin_drops_count_with_the_saves_short_gold_key(self):
        state = {"currencies": {"GoldPieces": 24}, "bank": {}}
        hide, leather = "MelvorBase:Cowhide", "MelvorBase:Leather"
        rows = {
            "Thieving/Citizen": dict(key="Thieving/Citizen", skill="Thieving", name="Citizen", level_req=1, ms=3000,
                                     xp=10, xp_split={"Thieving": 10}, inputs={}, outputs={}, currency={GOLD: 8},
                                     detail=""),
            "Crafting/Leather": dict(key="Crafting/Leather", skill="Crafting", name="Leather", level_req=1, ms=2000,
                                     xp=5, xp_split={"Crafting": 5}, inputs={hide: 1}, outputs={leather: 1},
                                     currency={}, detail=""),
        }
        shop = [{"id": "MelvorBase:BuyCowhide", "name": "Cowhide", "buy_limit": 0, "requirements": [],
                 "costs": {"Currencies": [{"Currency": "MelvorBase:GoldPieces", "Quantity": 5}], "Items": []},
                 "provides_items": [{"Item": hide, "Quantity": 1}]}]
        reqs = SimpleNamespace(check_raw=lambda requirement: (True, ""))
        sources, best = adapter.chain_sources(rows, reqs, shop_purchases=shop)
        self.assertEqual(sources[hide], ("shop", 5.0))
        summaries = adapter.action_summaries(rows, sources, best, {leather: 7}.get, state)
        self.assertEqual(summaries["Thieving/Citizen"]["gross_gp_per_action"], 8)
        self.assertAlmostEqual(summaries["Thieving/Citizen"]["net_gp_hr"], 8 * 1200)
        self.assertIsNone(summaries["Crafting/Leather"]["missing"])
        self.assertEqual(summaries["Crafting/Leather"]["shop_cost_per_action"], 5)
        self.assertAlmostEqual(summaries["Crafting/Leather"]["net_gp_hr"], (7 - 5) * 1800)


class ProfileWarningsTests(unittest.TestCase):
    def test_decoder_warnings_are_included_in_the_profile(self):
        world = SimpleNamespace(
            state={
                "header": {"character": "Test", "version": "0.0"},
                "skills": {},
                "bank": {},
                "warnings": ["save version 0.0 not supported"],
            },
            active=[],
        )
        with mock.patch.object(adapter, "load_items_catalog", return_value={}), \
                mock.patch.object(adapter, "extract_live_actions", return_value=[]), \
                mock.patch.object(adapter, "extract_bonuses_and_ranks", return_value=({}, {})), \
                mock.patch.object(adapter, "extract_idle_safety", return_value={"available": True}), \
                mock.patch("melvor2sim.calculator.objects", return_value={}):
            profile = adapter.cmd_profile(world)
        self.assertEqual(profile["warnings"], ["save version 0.0 not supported"])
        self.assertIsInstance(profile["unlocks"], list)


class GoldPlanTests(unittest.TestCase):
    def test_target_quantity_uses_sale_price_and_bank_ingredients_shrink_the_path(self):
        ore, coal, bar, plate = (f"MelvorBase:{x}" for x in ("IronOre", "Coal", "IronsteelBar", "IronsteelPlatebody"))
        prices = {ore: 1, coal: 1, bar: 66, plate: 753}

        def calc_rate(key, skill, ms, inputs=None, outputs=None):
            return dict(key=key, skill=skill, name=key, level_req=1, ms=ms, xp=0, xp_split={skill: 0},
                        inputs=inputs or {}, outputs=outputs or {}, currency={}, detail="")

        rates = {
            "Mining/IronOre": calc_rate("Mining/IronOre", "Mining", 3000, outputs={ore: 1}),
            "Mining/Coal": calc_rate("Mining/Coal", "Mining", 3000, outputs={coal: 1}),
            "Smithing/IronsteelBar": calc_rate("Smithing/IronsteelBar", "Smithing", 2500,
                                               {ore: 3, coal: 1}, {bar: 1}),
            "Smithing/IronsteelPlatebody": calc_rate("Smithing/IronsteelPlatebody", "Smithing", 18000,
                                                     {bar: 5}, {plate: 1}),
        }
        best = calculator.solve_chains(rates, {})
        world = SimpleNamespace(price=lambda item: prices.get(item, 0), name=lambda item: item.split(":")[-1])
        with mock.patch.object(adapter, "gold_rate_context", return_value=(rates, {}, best, {}, {})):
            result = adapter.cmd_gold_plan(
                world, [{"key": "Smithing/IronsteelPlatebody", "future": False}],
                500_000, {bar: 100},
            )
        plan = result["plans"]["Smithing/IronsteelPlatebody"]
        self.assertEqual(plan["itemsToSell"], math.ceil(500_000 / 753))
        self.assertEqual(plan["fromBank"], 0)
        steps = {step["key"]: step for step in plan["steps"]}
        bars_needed = plan["itemsToSell"] * 5
        self.assertEqual(steps["Smithing/IronsteelBar"]["required"], bars_needed)
        self.assertEqual(steps["Smithing/IronsteelBar"]["bankUsed"], 100)
        self.assertEqual(steps["Mining/IronOre"]["required"], (bars_needed - 100) * 3)
        self.assertEqual(steps["Mining/Coal"]["required"], bars_needed - 100)

        # Final items already in the bank count toward the target and are not crafted again.
        with mock.patch.object(adapter, "gold_rate_context", return_value=(rates, {}, best, {}, {})):
            stocked = adapter.cmd_gold_plan(
                world, [{"key": "Smithing/IronsteelPlatebody", "future": False}],
                500_000, {plate: 10, bar: 100},
            )["plans"]["Smithing/IronsteelPlatebody"]
        self.assertEqual(stocked["fromBank"], 10)
        self.assertEqual(stocked["toCraft"], stocked["itemsToSell"] - 10)
        stocked_steps = {step["key"]: step for step in stocked["steps"]}
        self.assertEqual(stocked_steps["Smithing/IronsteelBar"]["required"], stocked["toCraft"] * 5)

    def test_sustained_plan_uses_passive_supply(self):
        chicken, sandwich = "MelvorBase:RawChicken", "MelvorBase:Sandwich"
        rates = {
            "Cooking/Sandwich": dict(
                key="Cooking/Sandwich", skill="Cooking", name="Sandwich", level_req=1, ms=6000, xp=0,
                xp_split={"Cooking": 0}, inputs={chicken: 1}, outputs={sandwich: 1}, currency={}, detail="",
            ),
        }
        sources = {chicken: ("passive", 0.0)}
        best = calculator.solve_chains(rates, sources)
        world = SimpleNamespace(price=lambda item: {sandwich: 100}.get(item, 0),
                                name=lambda item: item.split(":")[-1])
        with mock.patch.object(adapter, "gold_rate_context",
                               return_value=(rates, sources, best, {}, {chicken: 1.0})):
            plan = adapter.cmd_gold_plan(
                world, [{"key": "Cooking/Sandwich", "future": False}], 1_000, {}
            )["plans"]["Cooking/Sandwich"]
        self.assertEqual(plan["itemsToSell"], 10)
        self.assertEqual(plan["activeSeconds"], 60)
        self.assertEqual(plan["sustainedSeconds"], 36_000)
        self.assertEqual(plan["activeGpHr"], 60_000)
        self.assertEqual(plan["sustainedGpHr"], 100)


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
            state={"skills": {"Smithing": {"level": 10, "xp": 1_200}, "Mining": {"level": 99, "xp": 13_034_431}},
                   "currencies": {"GoldPieces": 0}},
            planner=SimpleNamespace(skills=lambda: [{"skill": "Smithing"}, {"skill": "Mining"}]),
            bonuses=calculator.Bonuses([bonus("PercentXPGained", 0.1, "Smithing"),
                                        bonus("PercentInterval", -0.2, "Smithing")], include_uncertain=False),
            items={
                "MelvorBase:CopperOre": {"DisplayName": {"Singular": "Copper Ore"}},
                "MelvorBase:IronBar": {"DisplayName": {"Singular": "Iron Bar"}},
            },
            price=lambda item: {"MelvorBase:CopperOre": 2, "MelvorBase:IronBar": 10}.get(item, 0),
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

    def test_custom_action_inputs_and_outputs_round_trip_to_engine_item_ids(self):
        body = {"actions": [{
            "id": "custom_items", "name": "Smelt", "skill": "Smithing", "level": 1, "xp": 25,
            "interval": 2.5, "directGp": 1,
            "inputs": [{"item": "copperore", "qty": 2}],
            "outputs": [{"item": "ironbar", "qty": 3}],
        }]}
        with self.client() as client:
            res = client.post("/api/melvor/rates", json=body)
        self.assertEqual(res.status_code, 200)
        r = res.json()["rates"]["custom_items"]
        self.assertEqual(r["inputsPerAction"], {"copperore": 2})
        self.assertEqual(r["missingInput"], "copperore")
        self.assertAlmostEqual(r["grossGpPerAction"], 31.0)  # 3 bars at 10 GP + 1 direct GP
        self.assertIsNone(r["netGpHr"])

    def test_custom_action_item_quantities_are_validated(self):
        body = {"actions": [{
            "id": "bad_items", "skill": "Smithing", "xp": 1, "interval": 1,
            "inputs": [{"item": "copperore", "qty": -1}],
        }]}
        with self.client() as client:
            res = client.post("/api/melvor/rates", json=body)
        self.assertEqual(res.status_code, 400)
        self.assertIn("qty", res.json()["error"])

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
        self.assertEqual(unknown.json()["code"], "unknown_action")

    def test_an_out_of_range_target_is_a_400_naming_the_valid_range(self):
        with self.client() as client:
            low = client.get("/api/melvor/plan?skill=Smithing&target=5")
            high = client.get("/api/melvor/plan?skill=Smithing&target=120")
            capped = client.get("/api/melvor/plan?skill=Mining&target=100")
        for res in (low, high):
            self.assertEqual(res.status_code, 400)
            body = res.json()
            self.assertEqual(body["validRange"], {"min": 11, "max": 99})
            self.assertIn("between 11 and 99", body["error"])
            self.assertNotIn("ValueError", body["error"])
        self.assertEqual(capped.status_code, 400)
        self.assertEqual(capped.json()["validRange"], {"min": 99, "max": 99})
        self.assertIn("max level", capped.json()["error"])


if __name__ == "__main__":
    unittest.main()

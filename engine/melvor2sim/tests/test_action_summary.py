"""action_summary, custom_rate, xp_table, skill_pet and pet_chance on synthetic rows (no game tables)."""
import math
import unittest

from melvor2sim import calculator, planner

GOLD = "MelvorBase:GoldPieces"
ORE = "MelvorBase:CopperOre"
BAR = "MelvorBase:BronzeBar"
COAL = "MelvorBase:Coal"
PRICES = {ORE: 2, BAR: 10, COAL: 5, "MelvorBase:Key": 100}


def rate(key, skill, ms, xp, inputs=None, outputs=None, currency=None):
    return dict(key=key, skill=skill, name=key, level_req=1, ms=ms, xp=xp, xp_split={skill: xp},
                inputs=dict(inputs or {}), outputs=dict(outputs or {}), currency=dict(currency or {}), detail="")


def summary(key, rates, sources=None):
    sources = sources or {}
    best = calculator.solve_chains(rates, sources)
    return calculator.action_summary(key, rates, best, sources, lambda i: PRICES.get(i, 0), GOLD)


def bonus(stat, value, entity, context=None):
    return dict(stat=stat, value=value, effective_value=value, entity=entity, component="Action",
                context=context or {}, condition=None, scaling=None, from_context=None, note=None)


class StubReqs:
    def __init__(self, levels):
        self.levels = levels

    def level(self, skill):
        return self.levels.get(skill, 1)


def stub_rates(bonus_rows, levels=None, thieving=None):
    """A calculator.Rates without its table loading: only what the recipe methods under test read."""
    calc = calculator.Rates.__new__(calculator.Rates)
    calc.state, calc.reqs = {}, StubReqs(levels or {})
    calc.b = calculator.Bonuses(bonus_rows, include_uncertain=False)
    calc.items, calc.thieving, calc.extra_stealth = {}, thieving or {}, 0
    return calc


def smelt_action():
    return dict(key="Smithing/BronzeBar", skill="Smithing", id="MelvorBase:BronzeBar", type="ArtisanRecipe",
                category=None, subcategory=None, raw_extra={}, base_xp=5, interval_ms=2000, steps=1,
                inputs=[{"item": ORE, "qty": 2}], outputs=[{"item": BAR, "qty": 1, "chance": 1}])


class ActionSummaryTests(unittest.TestCase):
    def test_gathering_action_has_no_upstream(self):
        rates = {"Mining/Copper": rate("Mining/Copper", "Mining", 3000, 7, outputs={ORE: 1})}
        s = summary("Mining/Copper", rates)
        self.assertEqual(s["interval_s"], 3.0)
        self.assertAlmostEqual(s["pure_xp_hr"], 8400)
        self.assertAlmostEqual(s["self_xp_hr"], 8400)
        self.assertEqual((s["upstream_s"], s["cycle_s"]), (0.0, 3.0))
        self.assertEqual((s["gross_gp_per_action"], s["net_gp_per_action"]), (2, 2))
        self.assertAlmostEqual(s["net_gp_hr"], 2400)
        self.assertEqual((s["raw_per_action"], s["shop_cost_per_action"], s["missing"]), ({}, 0.0, None))

    def test_chain_adds_the_time_to_gather_each_input(self):
        rates = {
            "Mining/Copper": rate("Mining/Copper", "Mining", 3000, 7, outputs={ORE: 1}),
            "Smithing/BronzeBar": rate("Smithing/BronzeBar", "Smithing", 2000, 5, inputs={ORE: 2}, outputs={BAR: 1}),
        }
        s = summary("Smithing/BronzeBar", rates)
        self.assertAlmostEqual(s["pure_xp_hr"], 9000)
        self.assertAlmostEqual(s["upstream_s"], 6.0)
        self.assertAlmostEqual(s["cycle_s"], 8.0)
        self.assertAlmostEqual(s["self_xp_hr"], 5 * 3600 / 8)
        self.assertEqual(s["inputs_per_action"], {ORE: 2})
        self.assertEqual(s["gross_gp_per_action"], 10)
        # The bar sells for 10 and the chain sells nothing else: the ore is used up, not sold.
        self.assertAlmostEqual(s["net_gp_per_action"], 10)

    def test_shop_input_is_raw_material_with_its_cost(self):
        rates = {"Smithing/BronzeBar": rate("Smithing/BronzeBar", "Smithing", 2000, 5,
                                            inputs={ORE: 2, COAL: 1}, outputs={BAR: 1})}
        sources = {ORE: ("shop", 3.0), COAL: ("shop", 4.0)}
        s = summary("Smithing/BronzeBar", rates, sources)
        self.assertEqual(s["raw_per_action"], {ORE: 2, COAL: 1})
        self.assertAlmostEqual(s["shop_cost_per_action"], 10.0)
        self.assertAlmostEqual(s["net_gp_per_action"], 0.0)
        self.assertEqual((s["upstream_s"], s["cycle_s"]), (0.0, 2.0))

    def test_unsourced_input_leaves_the_chain_unknown(self):
        rates = {"Smithing/BronzeBar": rate("Smithing/BronzeBar", "Smithing", 2000, 5, inputs={ORE: 2})}
        s = summary("Smithing/BronzeBar", rates)
        self.assertEqual(s["missing"], ORE)
        self.assertAlmostEqual(s["pure_xp_hr"], 9000)
        for field in ("self_xp_hr", "net_gp_hr", "net_gp_per_action", "cycle_s", "raw_per_action"):
            self.assertIsNone(s[field], field)

    def test_coins_count_as_gp(self):
        rates = {"Thieving/Man": rate("Thieving/Man", "Thieving", 3000, 5, currency={GOLD: 6.0})}
        s = summary("Thieving/Man", rates)
        self.assertEqual(s["gross_gp_per_action"], 6.0)
        self.assertAlmostEqual(s["net_gp_hr"], 7200)

    def test_preservation_from_the_save_cuts_input_use_and_upstream_time(self):
        mine = rate("Mining/Copper", "Mining", 3000, 7, outputs={ORE: 1})
        plain = stub_rates([]).r_ArtisanRecipe(smelt_action())
        kept = stub_rates([bonus("PreservationChance", 0.25, "Smithing")]).r_ArtisanRecipe(smelt_action())
        self.assertEqual(plain["inputs"], {ORE: 2})
        self.assertEqual(kept["inputs"], {ORE: 1.5})
        results = []
        for r in (plain, kept):
            r.update(key="Smithing/BronzeBar", skill="Smithing", name="Bronze Bar", level_req=1,
                     xp_split={"Smithing": r["xp"]})
            results.append(summary("Smithing/BronzeBar", {"Mining/Copper": mine, "Smithing/BronzeBar": r}))
        self.assertAlmostEqual(results[0]["upstream_s"], 6.0)
        self.assertAlmostEqual(results[1]["upstream_s"], 4.5)
        self.assertEqual(results[1]["inputs_per_action"], {ORE: 1.5})

    def test_thug_chest_key_comes_from_the_save_bonuses(self):
        chest = "MelvorBase:LockedThugChest"
        rec = dict(BaseInterval=8000, Perception=203, Stages=1, Damage=0, CurrencyReward=None,
                   BaseCurrencyLootChance=0, BaseCommonLootChance=0, BaseRareLootChance=0,
                   CommonDropTable=[], RareDropTable=[], CompletionDropTable=[])
        action = dict(key="Thieving/LockedThugChest", skill="Thieving", id=chest, type="ThievingRecipe",
                      category="MelvorBase:LowtownDistrict", subcategory=None, raw_extra={}, base_xp=38,
                      outputs=[], inputs=[])
        key_row = bonus("FlatStealth", 500, "Thieving", {"Recipe": chest})
        other_row = bonus("FlatStealth", 500, "Thieving", {"Recipe": "MelvorBase:Thug"})
        levels = {"Thieving": 10}
        without = stub_rates([], levels, {chest: rec}).r_ThievingRecipe(action)
        elsewhere = stub_rates([other_row], levels, {chest: rec}).r_ThievingRecipe(action)
        with_key = stub_rates([key_row], levels, {chest: rec}).r_ThievingRecipe(action)
        self.assertAlmostEqual(without["thieving"]["success"], 110 / 303)
        self.assertEqual(elsewhere["ms"], without["ms"])
        self.assertEqual(with_key["thieving"]["success"], 1.0)
        self.assertEqual(with_key["ms"], 8000)
        self.assertGreater(without["ms"], with_key["ms"])


class CustomRateTests(unittest.TestCase):
    def test_skill_wide_bonuses_apply_and_contextual_ones_do_not(self):
        rows = [
            bonus("PercentXPGained", 0.1, "Smithing"),
            bonus("FlatXPGained", 2, "Smithing"),
            bonus("PercentInterval", -0.2, "Smithing"),
            bonus("PercentInterval", -0.5, "Smithing", {"Recipe": "MelvorBase:BronzeBar"}),
            bonus("PercentXPGained", 1.0, "Mining"),
        ]
        r = calculator.custom_rate("Custom/x", "X", "Smithing", 25, 2500, 50,
                                   calculator.Bonuses(rows, include_uncertain=False), GOLD)
        self.assertEqual(r["ms"], 2000)
        self.assertAlmostEqual(r["xp"], 27 * 1.1)
        s = summary("Custom/x", {"Custom/x": r})
        self.assertAlmostEqual(s["pure_xp_hr"], 27 * 1.1 * 1800)
        self.assertAlmostEqual(s["net_gp_hr"], 50 * 1800)
        self.assertEqual(s["cycle_s"], 2.0)


class XpTableTests(unittest.TestCase):
    def test_known_levels(self):
        table = planner.xp_table(120)
        self.assertEqual(len(table), 121)
        self.assertEqual((table[1], table[2], table[99], table[120]), (0, 83, 13_034_431, 104_273_167))
        self.assertEqual(table[:101], planner.XP)

    def test_pet_chance(self):
        self.assertEqual(planner.pet_chance(0, 13_034_431), 0.0)
        self.assertAlmostEqual(planner.pet_chance(13_034_431, 13_034_431), 1 - math.exp(-1), places=6)
        self.assertAlmostEqual(planner.pet_chance(104_273_167, 104_273_167), 1 - math.exp(-1), places=6)


def pet(pid, skill, scale, trigger="MelvorBase:ChancePerExperience", component="Experience"):
    return {"Id": pid, "DisplayName": pid.title(), "Trigger": {"Type": trigger, "Data": {
        "Component": {"Entity": f"MelvorBase:{skill}", "Component": component}, "ScaleFactor": scale}}}


PETS = {f"MelvorBase:{p['Id']}": p for p in (
    pet("MinerMaster", "Mining", 104_273_167),
    pet("Miner", "Mining", 13_034_431),
    pet("Chopper", "Woodcutting", 13_034_431),
    pet("Other", "Fishing", 5, trigger="MelvorBase:SomethingElse"),
    pet("Levels", "Fishing", 5, component="Level"),
)}


class SkillPetTests(unittest.TestCase):
    def test_the_base_pet_and_its_scale_factor_come_from_the_pet_table(self):
        self.assertEqual(planner.skill_pet("Mining", pets=PETS),
                         dict(id="MelvorBase:Miner", name="Miner", scale=13_034_431, owned=False))

    def test_owned_matches_the_saves_pets_with_or_without_the_namespace(self):
        self.assertTrue(planner.skill_pet("Mining", owned=["MelvorBase:Miner"], pets=PETS)["owned"])
        self.assertTrue(planner.skill_pet("Mining", owned=["Miner"], pets=PETS)["owned"])
        self.assertFalse(planner.skill_pet("Mining", owned=["MelvorBase:MinerMaster"], pets=PETS)["owned"])

    def test_a_skill_without_an_experience_pet_has_none(self):
        self.assertIsNone(planner.skill_pet("Fishing", pets=PETS))
        self.assertIsNone(planner.skill_pet("Cooking", pets=PETS))

if __name__ == "__main__":
    unittest.main()

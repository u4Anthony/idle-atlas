"""action_summary, custom_rate, xp_table, skill_pet and pet_chance on synthetic rows (no game tables)."""
import math
import unittest

from melvor2sim import build_tables, calculator, planner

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
    calc.mining, calc.stone_items = {}, []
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

    def test_full_chain_time_includes_every_step_and_bonus(self):
        """Gold Ruby Amulet: 2 gold ore + 1 uncut ruby, mined, smithed/cut, then crafted.

        Each step uses its own bonus-adjusted interval; the final recipe's five crafting steps count too.
        """
        ore, uncut, bar, ruby, amulet = (
            "MelvorBase:GoldOre", "MelvorBase:UncutRuby", "MelvorBase:GoldBar",
            "MelvorBase:Ruby", "MelvorBase:GoldRubyAmulet",
        )
        calc = stub_rates([
            bonus("PercentInterval", -0.2, "Mining"),
            bonus("PercentInterval", -0.2, "Smithing"),
            bonus("PercentInterval", -0.25, "Crafting"),
        ])
        calc.mining = {
            ore: {"BaseProductChance": 1.0, "Product": {"Item": ore, "Quantity": 1}},
            uncut: {"BaseProductChance": 1.0, "Product": {"Item": uncut, "Quantity": 1}},
        }

        def mining(key, item, ms, xp):
            return dict(key=key, skill="Mining", id=item, type="MiningRecipe", category=None,
                        subcategory=None, raw_extra={}, base_xp=xp, interval_ms=ms, steps=None,
                        inputs=[], outputs=[], other_requirements=[], level_req=1)

        def artisan(key, skill, ms, xp, steps, inputs, outputs):
            return dict(key=key, skill=skill, id=key, type="ArtisanRecipe", category=None,
                        subcategory=None, raw_extra={}, base_xp=xp, interval_ms=ms, steps=steps,
                        inputs=[dict(item=i, qty=q) for i, q in inputs],
                        outputs=[dict(item=i, qty=q, chance=1) for i, q in outputs],
                        other_requirements=[], level_req=1)

        actions = [
            mining("Mining/GoldOre", ore, 3000, 20),
            mining("Mining/Ruby", uncut, 2000, 92),
            artisan("Smithing/GoldBar", "Smithing", 2500, 9, 1, [(ore, 1)], [(bar, 1)]),
            artisan("Crafting/Ruby", "Crafting", 2000, 18, 1, [(uncut, 1)], [(ruby, 1)]),
            artisan("Crafting/GoldRubyAmulet", "Crafting", 2000, 116, 5,
                    [(bar, 2), (ruby, 1)], [(amulet, 1)]),
        ]
        rates = {}
        for action in actions:
            r = calc.compute(action)
            r.update(key=action["key"], skill=action["skill"], name=action["key"], level_req=1,
                     xp_split={action["skill"]: r["xp"]})
            rates[action["key"]] = r
        self.assertEqual([rates[a["key"]]["ms"] for a in actions], [2400, 1600, 2000, 1500, 7500])

        best = calculator.solve_chains(rates, {})
        s = calculator.action_summary(
            "Crafting/GoldRubyAmulet", rates, best, {}, lambda i: {amulet: 1000}.get(i, 0), GOLD
        )
        # 2 x 2.4s mining + 1 x 1.6s mining + 2 x 2.0s smithing + 1 x 1.5s cutting + 5 x 1.5s crafting.
        self.assertAlmostEqual(s["interval_s"], 7.5)
        self.assertAlmostEqual(s["upstream_s"], 11.9)
        self.assertAlmostEqual(s["cycle_s"], 19.4)
        self.assertEqual(s["net_gp_per_action"], 1000)
        self.assertAlmostEqual(s["net_gp_hr"], 1000 * 3600 / 19.4)

    def test_bank_plan_uses_stock_first_and_shrinks_upstream_steps(self):
        plate = "MelvorBase:TestPlate"
        rates = {
            "Mining/Ore": rate("Mining/Ore", "Mining", 3000, 7, outputs={ORE: 1}),
            "Smithing/Bar": rate("Smithing/Bar", "Smithing", 2000, 5, inputs={ORE: 2}, outputs={BAR: 1}),
            "Smithing/Plate": rate("Smithing/Plate", "Smithing", 5000, 20, inputs={BAR: 3}, outputs={plate: 1}),
        }
        best = calculator.solve_chains(rates, {})
        plan = calculator.plan_action(
            "Smithing/Plate", rates, best, {}, lambda i: 0, GOLD,
            stock={BAR: 2}, quantity=10, item_name=lambda i: i,
        )
        steps = {step["key"]: step for step in plan["steps"]}
        # 10 plates need 30 bars; two come from the bank, so only 28 bars (56 ore) are made.
        self.assertEqual(steps["Smithing/Bar"]["bank_used"], 2)
        self.assertEqual(steps["Smithing/Bar"]["remaining"], 28)
        self.assertEqual(steps["Mining/Ore"]["required"], 56)
        self.assertEqual(plan["seconds"], 56 * 3 + 28 * 2 + 10 * 5)

    def test_doubling_and_preservation_feed_the_resource_plan(self):
        plate = "MelvorBase:TestPlate"
        calc = stub_rates([
            bonus("DoublingChance", 0.03, "Smithing"),
            bonus("PreservationChance", 0.03, "Smithing"),
            bonus("SkipStepChance", 0.11, "Smithing"),
        ])

        def artisan(key, ms, inputs, outputs):
            return dict(key=key, skill="Smithing", id=key, type="ArtisanRecipe", category=None,
                        subcategory=None, raw_extra={}, base_xp=0, interval_ms=ms, steps=1,
                        inputs=[dict(item=i, qty=q) for i, q in inputs],
                        outputs=[dict(item=i, qty=q, chance=1) for i, q in outputs],
                        other_requirements=[], level_req=1)

        actions = [
            artisan("Smithing/Bar", 2500, [(ORE, 3)], [(BAR, 1)]),
            artisan("Smithing/Plate", 2000, [(BAR, 5)], [(plate, 2)]),
        ]
        rates = {"Mining/Ore": rate("Mining/Ore", "Mining", 3000, 7, outputs={ORE: 1})}
        for action in actions:
            r = calc.compute(action)
            r.update(key=action["key"], skill="Smithing", name=action["key"], level_req=1,
                     xp_split={"Smithing": r["xp"]}, bonuses=calc.bonuses_for(action))
            rates[action["key"]] = r
        # 5 bars x 0.97 preservation per craft; 2 x 1.03 doubling platebodies per craft.
        self.assertAlmostEqual(rates["Smithing/Plate"]["inputs"][BAR], 4.85)
        self.assertAlmostEqual(rates["Smithing/Plate"]["outputs"][plate], 2.06)
        self.assertTrue(any(b["stat"] == "DoublingChance" for b in rates["Smithing/Plate"]["bonuses"]))

        best = calculator.solve_chains(rates, {})
        plan = calculator.plan_action(
            "Smithing/Plate", rates, best, {}, lambda i: 0, GOLD,
            quantity=665, item_name=lambda i: i,
        )
        steps = {step["key"]: step for step in plan["steps"]}
        bars_needed = 665 / 2.06 * 4.85
        self.assertAlmostEqual(steps["Smithing/Bar"]["required"], bars_needed)
        self.assertAlmostEqual(steps["Mining/Ore"]["required"], bars_needed / 1.03 * 2.91)
        self.assertAlmostEqual(plan["actions"], 665 / 2.06)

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

    def test_sustained_rate_is_limited_by_passive_supply(self):
        chicken = "MelvorBase:RawChicken"
        sandwich = "MelvorBase:Sandwich"
        rates = {
            "Cooking/Sandwich": rate("Cooking/Sandwich", "Cooking", 6000, 0,
                                     inputs={chicken: 1}, outputs={sandwich: 1}),
        }
        sources = {chicken: ("passive", 0.0)}
        best = calculator.solve_chains(rates, sources)
        s = calculator.action_summary(
            "Cooking/Sandwich", rates, best, sources, lambda i: {sandwich: 100}.get(i, 0), GOLD,
            passive_supply={chicken: 1.0},
        )
        self.assertAlmostEqual(s["active_gp_hr"], 600 * 100)
        self.assertAlmostEqual(s["sustained_gp_hr"], 100)
        self.assertEqual(s["passive_inputs"], {chicken: 1.0})
        self.assertEqual(
            calculator.passive_supply_rates([
                dict(interval_ms=3_600_000, outputs=[dict(item=chicken, qty=1, chance=1)]),
            ]),
            {chicken: 1.0},
        )

    def test_product_chance_above_one_is_a_single_guaranteed_roll(self):
        action = smelt_action()
        action["outputs"] = [{"item": BAR, "qty": 1, "chance": 2}]
        self.assertEqual(stub_rates([]).compute(action)["outputs"][BAR], 1.0)
        self.assertEqual(build_tables.io(BAR, 1, 2)["expected_qty"], 1.0)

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

    def test_combat_xp_stays_split_by_skill_for_rates_and_summaries(self):
        class FakeCalc:
            items = {}

            def compute(self, action):
                return dict(ms=3000, xp=15, xp_split={"Attack": 10, "Hitpoints": 5},
                            inputs={}, outputs={}, currency={}, detail="")

            def bonuses_for(self, action):
                return []

        class FakeReqs:
            def action(self, action):
                return True, [], []

        action = dict(key="Combat/Test", skill="Attack", name="Test", type="Combat", category=None, level_req=1)
        rates, _, _ = calculator.action_rates([action], {}, None, FakeReqs(), FakeCalc())
        self.assertEqual(rates[action["key"]]["xp_split"], {"Attack": 10, "Hitpoints": 5})

        s = summary(action["key"], rates)
        self.assertEqual(s["xp_per_skill"], {"Attack": 10, "Hitpoints": 5})
        self.assertEqual(s["xp_per_action"], 10)
        self.assertEqual(s["xp_total_per_action"], 15)
        self.assertAlmostEqual(s["pure_xp_hr"], 12_000)
        self.assertAlmostEqual(s["self_xp_hr"], 12_000)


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

    def test_inputs_and_outputs_are_part_of_the_rate_row(self):
        r = calculator.custom_rate(
            "Custom/items", "Items", "Smithing", 25, 2500, 0,
            calculator.Bonuses([], include_uncertain=False), GOLD,
            inputs={ORE: 2}, outputs={BAR: 1},
        )
        self.assertEqual(r["inputs"], {ORE: 2})
        self.assertEqual(r["outputs"], {BAR: 1})
        s = summary("Custom/items", {"Custom/items": r})
        self.assertEqual(s["inputs_per_action"], {ORE: 2})
        self.assertAlmostEqual(s["gross_gp_per_action"], 10)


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

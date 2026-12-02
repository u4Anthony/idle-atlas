"""Shop purchase chains respect item costs, unlocks, and the available GP balance."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import calculator
from planner import Planner


GOLD = "MelvorBase:GoldPieces"
HIDE = "MelvorBase:GreenDragonhide"
COWHIDE = "MelvorBase:Cowhide"
LEATHER = "MelvorBase:GreenDragonhideLeather"


class StubRequirements:
    def check_raw(self, requirement):
        return requirement["met"], requirement["label"]


def tan_greenhide(requirement_met=True):
    return {
        "id": "MelvorBase:TanGreenDragonhide",
        "name": "Tan Green Dragonhide",
        "buy_limit": 0,
        "costs": {
            "Items": [
                {"Item": COWHIDE, "Quantity": 100},
                {"Item": HIDE, "Quantity": 100},
            ],
            "Currencies": [{"Currency": GOLD, "Quantity": 6_000}],
        },
        "requirements": [{"met": requirement_met, "label": "VeteranCrafter rank"}],
        "provides_items": [{"Item": LEATHER, "Quantity": 100}],
    }


class ShopPurchaseSourceTests(unittest.TestCase):
    def test_item_costs_become_a_gated_purchase_chain(self):
        action_key = "Crafting/TestRecipe"
        rates = {
            action_key: {
                "key": action_key,
                "skill": "Crafting",
                "name": "Test Recipe",
                "level_req": 1,
                "ms": 2_000,
                "xp": 10,
                "xp_split": {"Crafting": 10},
                "inputs": {LEATHER: 100},
                "outputs": {"MelvorBase:TestProduct": 1},
                "currency": {},
                "detail": "test",
            },
        }
        sources = calculator.zero_time_sources(
            StubRequirements(), GOLD, rates=rates, shop_purchases=[tan_greenhide()]
        )
        purchase_key = "ShopPurchase/TanGreenDragonhide"
        self.assertEqual(rates[purchase_key]["inputs"], {COWHIDE: 100, HIDE: 100})
        self.assertEqual(rates[purchase_key]["outputs"], {LEATHER: 100})
        self.assertEqual(rates[purchase_key]["currency"], {GOLD: -6_000})
        self.assertEqual(rates[purchase_key]["requirements"], ["VeteranCrafter rank"])

        sources.update({COWHIDE: ("shop", 2), HIDE: ("shop", 60)})
        best = calculator.solve_chains(rates, sources)
        row, missing = calculator.chain_row(
            action_key, rates, best, sources, lambda item: item, lambda _: 0, GOLD
        )
        self.assertIsNone(missing)
        self.assertAlmostEqual(row["shop_cost_hr"] / row["per_hr"], 12_200)

    def test_unmet_purchase_requirement_does_not_supply_the_item(self):
        rates = {}
        sources = calculator.zero_time_sources(
            StubRequirements(), GOLD, rates=rates, shop_purchases=[tan_greenhide(False)]
        )
        self.assertNotIn(LEATHER, sources)
        self.assertNotIn("ShopPurchase/TanGreenDragonhide", rates)

    def test_no_shop_mode_omits_item_cost_purchase_steps(self):
        rates = {}
        sources = calculator.zero_time_sources(
            StubRequirements(), GOLD, no_shop=True, rates=rates, shop_purchases=[tan_greenhide()]
        )
        self.assertEqual(sources, {})
        self.assertEqual(rates, {})

    def test_stage_is_rejected_when_shop_cost_exceeds_gp_balance(self):
        action_key = "Crafting/TestRecipe"
        rates = {
            action_key: {
                "skill": "Crafting",
                "ms": 1_000,
                "xp_split": {"Crafting": 10},
                "inputs": {HIDE: 1},
                "outputs": {"MelvorBase:TestProduct": 1},
            },
        }
        best = {HIDE: (0, "shop")}
        sources = {HIDE: ("shop", 60)}
        planner = Planner.__new__(Planner)

        self.assertIsNone(planner._level_with_stock(action_key, 10, "Crafting", {}, rates, best, sources, 59))
        stage = planner._level_with_stock(action_key, 10, "Crafting", {}, rates, best, sources, 60)
        self.assertEqual(stage["gp_spent"], 60)


if __name__ == "__main__":
    unittest.main()

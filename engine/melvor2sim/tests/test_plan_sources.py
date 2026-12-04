"""The UI plan adapter keeps shop and assumed passive sources visible."""
import sys
import unittest
from pathlib import Path

# This tests the app's adapter (scripts/), which is not part of the package, so it puts the repo
# root on the path. It belongs with the adapter and moves out of engine/ when the adapter does.
sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from scripts.melvor_engine import normalize_plan_result


class PlanSourceTests(unittest.TestCase):
    def test_normalized_stage_distinguishes_shop_and_future_passive_sources(self):
        result = normalize_plan_result(
            {
                "kind": "skill",
                "from": 54,
                "to": 58,
                "reached": 58,
                "hours": 2,
                "xp_needed": 100,
                "segments": [{
                    "key": "Crafting/GreenDragonhideLeather",
                    "from": 54,
                    "to": 58,
                    "name": "Green Dragonhide Leather",
                    "hours": 2,
                    "xp": {"Crafting": 100},
                    "xp_hr": 50,
                    "actions": 50,
                    "chain": [{
                        "name": "Green Dragonhide Leather",
                        "skill": "Crafting",
                        "final": True,
                        "times": 50,
                        "makes": {},
                    }],
                    "from_bank": {"Cowhide": 726},
                    "bought": {"Cowhide": 2_954, "Green Dragonhide": 3_680},
                    "passive": {"Ranching Herb": 75},
                }],
            },
            "Crafting",
            58,
            54,
            0,
            bank_by_name={"cowhide": 726, "green dragonhide": 0},
            passive_sources_by_action={
                "Crafting/GreenDragonhideLeather": [{
                    "item": "Green Dragonhide",
                    "source": "Green Dragon (Ranching)",
                    "requirements": ["Ranching 75", "complete the Green Dragon enemy task"],
                }],
            },
        )

        stage = result["stages"][0]
        resources = {resource["name"]: resource for resource in stage["resources"]}
        self.assertEqual(resources["Green Dragonhide"]["boughtFromShop"], 3_680)
        self.assertEqual(resources["Cowhide"]["plannedFromBank"], 726)
        self.assertEqual(resources["Cowhide"]["boughtFromShop"], 2_954)
        self.assertEqual(resources["Ranching Herb"]["fromPassive"], 75)
        self.assertEqual(stage["passiveSources"][0]["source"], "Green Dragon (Ranching)")
        self.assertEqual(
            stage["passiveSources"][0]["requirements"],
            ["Ranching 75", "complete the Green Dragon enemy task"],
        )


if __name__ == "__main__":
    unittest.main()

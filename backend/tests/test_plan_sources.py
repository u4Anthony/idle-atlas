"""The UI plan adapter keeps shop and assumed passive sources visible."""
import unittest

from backend.adapter import normalize_plan_result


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


class PlannerResultNormalizationTests(unittest.TestCase):
    def test_reads_secondary_skills_and_products_from_the_planners_result_shape(self):
        result = normalize_plan_result(
            {
                "kind": "skill",
                "from": 40,
                "to": 50,
                "reached": 50,
                "hours": 1,
                "xp_needed": 1_000,
                "segments": [],
                "other_levels": [
                    {"skill": "MelvorBase:Hitpoints", "from": 10, "to": 12},
                    {"skill": "Crafting", "from": 20, "to": 21},
                ],
                "xp_total": {"Smithing": 1_000, "Hitpoints": 1_400, "Crafting": 300, "Magic": 50},
                "made": [
                    {"item": "Iron Bar", "qty": 42},
                    {"item": "Coal Ore", "qty": 10},
                ],
            },
            "Smithing",
            50,
            40,
            0,
        )

        self.assertEqual(result["otherSkills"], [
            {"skill": "Hitpoints", "xp": 1_400.0, "fromLvl": 10, "toLvl": 12},
            {"skill": "Crafting", "xp": 300.0, "fromLvl": 20, "toLvl": 21},
            {"skill": "Magic", "xp": 50.0},
        ])
        self.assertEqual(result["products"], [
            {"name": "Iron Bar", "qty": 42.0},
            {"name": "Coal Ore", "qty": 10.0},
        ])


if __name__ == "__main__":
    unittest.main()

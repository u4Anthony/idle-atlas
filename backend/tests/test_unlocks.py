"""The ROI/Combat unlock checklist is evaluated from game-table requirements, not hardcoded levels."""
import unittest
from types import SimpleNamespace
from unittest import mock

from backend import adapter
from melvor2sim import calculator


def level(skill, value, is_or=False):
    return {
        "Type": "MelvorBase:Level",
        "Data": {
            "IsOr": is_or,
            "Component": {"Entity": f"MelvorBase:{skill}", "Component": "Experience"},
            "Level": value,
        },
    }


def item_statistic(item, value):
    return {
        "Type": "MelvorBase:ItemStatistic",
        "Data": {
            "IsOr": False,
            "Value": value,
            "Statistic": "MelvorBase:CraftingItemGained",
            "Item": f"MelvorBase:{item}",
        },
    }


def enemy_statistic(enemy, value):
    return {
        "Type": "MelvorBase:EnemyStatistic",
        "Data": {
            "IsOr": False,
            "Value": value,
            "Statistic": "MelvorBase:CombatEnemyKilled",
            "Enemy": f"MelvorBase:{enemy}",
        },
    }


def slayer_statistic(master, value):
    return {
        "Type": "MelvorBase:SlayerMasterStatistic",
        "Data": {
            "IsOr": False,
            "Value": value,
            "Statistic": "MelvorBase:SlayerMasterTasksCompleted",
            "Master": f"MelvorBase:{master}",
        },
    }


class UnlockChecklistTests(unittest.TestCase):
    def setUp(self):
        self.state = {
            "skills": {
                "Woodcutting": {"level": 8},
                "Farming": {"level": 1},
                "Crafting": {"level": 5},
                "Mining": {"level": 8},
                "Cooking": {"level": 15},
                "Smithing": {"level": 98},
                "Fishing": {"level": 99},
            },
            "item_statistics": {
                "MelvorBase:CraftingItemGained": {"MelvorBase:BasicSnare": 5},
            },
            "object_statistics": {
                "MelvorBase:CombatEnemyKilled": {
                    "MelvorBase:MindGolbin": 5,
                    "MelvorBase:DrownedOvermind": 200,
                },
                "MelvorBase:SlayerMasterTasksCompleted": {"MelvorBase:Zaos": 10},
            },
            "quests": {"MelvorBase:MQ8": {"status": 3}},
            "astrology": {},
            "shop_purchases": {},
            "toolbelts": {},
        }
        self.tables = {
            "LegacySkillNavigationOption": {
                "MelvorBase:LegacyAstrology": {
                    "Id": "LegacyAstrology",
                    "Requirements": [level("Woodcutting", 8), level("Farming", 5, is_or=True)],
                },
                "MelvorBase:LegacyHunting": {
                    "Id": "LegacyHunting",
                    "Requirements": [level("Crafting", 3), item_statistic("BasicSnare", 5)],
                },
                "MelvorBase:LegacyRunecrafting": {
                    "Id": "LegacyRunecrafting",
                    "Requirements": [
                        level("Mining", 8),
                        level("Crafting", 5),
                        enemy_statistic("MindGolbin", 5),
                    ],
                },
                "MelvorBase:LegacyAgility": {
                    "Id": "LegacyAgility",
                    "Requirements": [level("Cooking", 15)],
                },
            },
            "RecipeCategory": {
                "MelvorBase:StarForge": {
                    "Id": "StarForge",
                    "Requirements": [{
                        "Type": "MelvorBase:AstrologyMajorNodeUnlocked",
                        "Data": {
                            "IsOr": False,
                            "Component": {"Entity": "MelvorBase:Astrology"},
                            "MajorNode": "MelvorBase:IridanMajor2",
                        },
                    }],
                },
            },
            "Quest": {
                "MelvorBase:MQ9": {
                    "Id": "MQ9",
                    "DisplayName": "Sand in the Wind",
                    "Category": "MelvorBase:Act2",
                    "Requirements": [{
                        "Type": "MelvorBase:QuestComplete",
                        "Data": {
                            "IsOr": False,
                            "Component": {"Entity": "MelvorBase:Quests"},
                            "Quest": "MelvorBase:MQ8",
                        },
                    }],
                },
                "MelvorBase:MQ10": {
                    "Id": "MQ10",
                    "DisplayName": "The Path to Melvor",
                    "Category": "MelvorBase:Act2",
                    "Requirements": [],
                },
            },
            "ArtisanRecipe": {
                "MelvorBase:InfernalPickaxe": {
                    "Id": "InfernalPickaxe",
                    "Requirements": [level("Smithing", 98)],
                },
            },
            "Dungeon": {
                "MelvorBase:KrakensDomain": {
                    "Id": "KrakensDomain",
                    "UnlockRequirements": [
                        enemy_statistic("DrownedOvermind", 200),
                        level("Fishing", 99),
                        slayer_statistic("Zaos", 10),
                    ],
                },
            },
        }
        patcher = mock.patch.object(
            calculator, "objects", side_effect=lambda table: self.tables.get(table, {})
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        self.unlocks = {
            unlock["name"]: unlock
            for unlock in adapter.extract_unlock_checklist(SimpleNamespace(state=self.state))
        }

    def test_unlocks_use_every_game_table_requirement(self):
        self.assertEqual(self.unlocks["Astrology Unlock"]["state"], "unlocked")
        self.assertIn("Woodcutting 8 or Farming 5", self.unlocks["Astrology Unlock"]["req"])

        self.assertEqual(self.unlocks["Hunting Unlock"]["state"], "unlocked")
        self.assertIn("BasicSnare 5/5", self.unlocks["Hunting Unlock"]["req"])

        self.assertEqual(self.unlocks["Runecrafting Unlock"]["state"], "unlocked")
        self.assertIn("MindGolbin 5/5", self.unlocks["Runecrafting Unlock"]["req"])

        self.assertEqual(self.unlocks["Agility Unlock"]["state"], "unlocked")
        self.assertEqual(self.unlocks["Star Forge"]["state"], "locked")
        self.assertIn("IridanMajor2", self.unlocks["Star Forge"]["req"])
        self.assertEqual(self.unlocks["Act 2: Sand in the Wind"]["state"], "unlocked")
        self.assertIn("MQ8", self.unlocks["Act 2: Sand in the Wind"]["req"])
        self.assertEqual(self.unlocks["Infernal Pickaxe"]["state"], "unlocked")
        self.assertEqual(self.unlocks["Kraken's Domain"]["state"], "unlocked")
        self.assertIn("DrownedOvermind 200/200", self.unlocks["Kraken's Domain"]["req"])
        self.assertIn("Zaos 10/10", self.unlocks["Kraken's Domain"]["req"])

    def test_or_requirements_and_statistic_progress_are_respected(self):
        self.state["skills"]["Woodcutting"] = {"level": 7}
        self.state["skills"]["Farming"] = {"level": 5}
        self.state["item_statistics"]["MelvorBase:CraftingItemGained"]["MelvorBase:BasicSnare"] = 4
        unlocks = {
            unlock["name"]: unlock
            for unlock in adapter.extract_unlock_checklist(SimpleNamespace(state=self.state))
        }
        self.assertEqual(unlocks["Astrology Unlock"]["state"], "unlocked")
        self.assertEqual(unlocks["Hunting Unlock"]["state"], "locked")

    def test_unavailable_statistics_are_unknown_not_unlocked(self):
        del self.state["object_statistics"]
        unlocks = {
            unlock["name"]: unlock
            for unlock in adapter.extract_unlock_checklist(SimpleNamespace(state=self.state))
        }
        self.assertEqual(unlocks["Kraken's Domain"]["state"], "unknown")
        self.assertFalse(unlocks["Kraken's Domain"]["ok"])
        self.assertIn("DrownedOvermind", unlocks["Kraken's Domain"]["req"])


if __name__ == "__main__":
    unittest.main()

"""What-if level overrides are applied to a plan without mutating the loaded save."""
import unittest
from types import SimpleNamespace
from unittest import mock

from backend import adapter
from melvor2sim import planner


class FakePlanner:
    def __init__(self, world):
        self.w = world
        self.actions = []
        self.reqs = SimpleNamespace(assume_unlocks=False, state=world.state)

    def skills(self):
        return [{"skill": "Attack"}]

    def plan(self, skill, target, **kwargs):
        return {
            "kind": "combat",
            "skill": skill,
            "from": self.w.state["skills"]["Attack"]["level"],
            "to": target,
            "reached": target,
            "hours": 1,
            "xp_needed": 100,
            "segments": [],
            "other_levels": [],
            "xp_total": {},
            "made": [],
        }


class FakeWorld:
    def __init__(self):
        self.state = {
            "skills": {
                "Attack": {"level": 10, "xp": planner.XP[10]},
                "Mining": {"level": 20, "xp": planner.XP[20]},
            },
            "bank": {},
        }
        self.planner = FakePlanner(self)

    def planner_init(self):
        return {"loadouts": []}

    def name(self, item_id):
        return item_id


class WhatIfLevelTests(unittest.TestCase):
    def test_world_copy_uses_overridden_levels_and_xp(self):
        world = FakeWorld()
        original = world.state["skills"]["Attack"]["level"]

        copied = adapter._world_with_levels(world, {"Attack": 50, "Mining": 999})

        self.assertIsNot(copied, world)
        self.assertEqual(world.state["skills"]["Attack"]["level"], original)
        self.assertEqual(copied.state["skills"]["Attack"]["level"], 50)
        self.assertEqual(copied.state["skills"]["Attack"]["xp"], planner.XP[50])
        self.assertEqual(copied.state["skills"]["Mining"]["level"], planner.MAX_LEVEL)
        self.assertEqual(copied.state["skills"]["Mining"]["xp"], planner.XP[planner.MAX_LEVEL])
        self.assertIs(copied.planner.w, copied)

    def test_plan_uses_the_overridden_current_level(self):
        world = FakeWorld()
        with mock.patch.object(adapter, "skill_pet", return_value=None):
            result = adapter.cmd_plan(world, "Attack", 20, "bank_first", {"Attack": 15})

        self.assertEqual(result["availablePlan"]["currentLevel"], 15)
        self.assertEqual(result["availablePlan"]["currentXp"], planner.XP[15])
        self.assertEqual(result["availablePlan"]["targetLevel"], 20)


if __name__ == "__main__":
    unittest.main()

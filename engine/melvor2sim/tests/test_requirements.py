"""Requirement checks use the right save-statistic key and keep unknown requirements visible."""
import unittest
from unittest import mock

from melvor2sim import calculator


class RequirementStatisticTests(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(calculator, "objects", return_value={})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_slayer_master_statistic_uses_its_master_key(self):
        state = {
            "skills": {},
            "object_statistics": {
                "MelvorBase:SlayerMasterTasksCompleted": {
                    "MelvorBase:Zaos": 10,
                    "MelvorBase:AnotherMaster": 99,
                },
            },
        }
        reqs = calculator.Requirements(state)
        met, label = reqs.check_raw({
            "Type": "MelvorBase:SlayerMasterStatistic",
            "Data": {
                "Value": 10,
                "Statistic": "MelvorBase:SlayerMasterTasksCompleted",
                "Master": "MelvorBase:Zaos",
            },
        })
        self.assertTrue(met)
        self.assertIn("Zaos 10/10", label)

    def test_missing_statistics_are_unknown_and_name_the_requirement(self):
        reqs = calculator.Requirements({"skills": {}})
        met, label = reqs.check_raw({
            "Type": "MelvorBase:EnemyStatistic",
            "Data": {
                "Value": 200,
                "Statistic": "MelvorBase:CombatEnemyKilled",
                "Enemy": "MelvorBase:DrownedOvermind",
            },
        })
        self.assertIsNone(met)
        self.assertIn("DrownedOvermind", label)
        self.assertIn("save data unavailable", label)


if __name__ == "__main__":
    unittest.main()

"""Mastery rank extraction from the shapes read_save.mastery_ranks produces."""
from types import SimpleNamespace
import unittest

from backend.adapter import extract_bonuses_and_ranks


class MasteryRankTests(unittest.TestCase):
    def test_reads_the_rank_min_from_a_mastery_rank_entry(self):
        world = SimpleNamespace(
            state={
                "mastery_ranks": {
                    "Woodcutting": {
                        "points_min": 60,
                        "points_max": 60,
                        "total_points": 413,
                        "rank_min": "MelvorBase:JourneymanWoodcutter",
                        "rank_max": "MelvorBase:JourneymanWoodcutter",
                        "rank_pct": {"MelvorBase:JourneymanWoodcutter": 0.1},
                    },
                },
            },
            active=[],
        )

        _bonuses, ranks = extract_bonuses_and_ranks(world, [])

        self.assertEqual(ranks, {"Woodcutting": "MelvorBase:JourneymanWoodcutter"})


if __name__ == "__main__":
    unittest.main()

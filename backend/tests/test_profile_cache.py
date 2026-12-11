"""The profile assembler caches expensive actions and safety pieces per save key."""
import unittest
from types import SimpleNamespace
from unittest import mock

from backend import adapter
from melvor2sim import calculator


class ProfilePieceCacheTests(unittest.TestCase):
    def test_actions_and_safety_are_reused_for_the_same_save_key(self):
        world = SimpleNamespace(state={"header": {}, "skills": {}, "bank": {}, "warnings": []})
        world._idle_atlas_cache_key = ("profile-cache-test-save", 1.0)
        world._idle_atlas_refresh = False

        with mock.patch.object(adapter, "load_items_catalog", return_value={}), \
                mock.patch.object(adapter, "extract_bonuses_and_ranks", return_value=({}, {})), \
                mock.patch.object(adapter, "extract_live_actions", return_value=[]) as actions, \
                mock.patch.object(adapter, "extract_idle_safety", return_value={"available": True}) as safety, \
                mock.patch.object(adapter, "extract_unlock_checklist", return_value=[]), \
                mock.patch.object(calculator, "objects", return_value={}):
            adapter.cmd_profile(world)
            adapter.cmd_profile(world)
            self.assertEqual(actions.call_count, 1)
            self.assertEqual(safety.call_count, 1)

            world._idle_atlas_refresh = True
            adapter.cmd_profile(world)
            self.assertEqual(actions.call_count, 2)
            self.assertEqual(safety.call_count, 2)


if __name__ == "__main__":
    unittest.main()

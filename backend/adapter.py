"""Public adapter surface for the app's profile, planning, gold and AFK payloads.

The implementation lives in `backend.adapter_parts`; this module keeps the stable import surface and
passes the module-level `TABLES_DIR` through to the pieces that read game data.
"""
from melvor2sim import paths, planner

from .adapter_parts import actions as _actions
from .adapter_parts import afk as _afk
from .adapter_parts import bonuses as _bonuses
from .adapter_parts import common as _common
from .adapter_parts import gold as _gold
from .adapter_parts import planning as _planning
from .adapter_parts import profile as _profile
from .adapter_parts import rates as _rates
from .adapter_parts import safety as _safety
from .adapter_parts import unlocks as _unlocks

TABLES_DIR = paths.TABLES
UNLOCK_SOURCES = _common.UNLOCK_SOURCES
UNIT_SECONDS = _common.UNIT_SECONDS
SKILL_PETS = _common.SKILL_PETS
XP_TABLE_LEVELS = planner.MAX_LEVEL

# Common parsing helpers.
normalize_item_id = _common.normalize_item_id
short_id = _common.short_id
extract_field = _common.extract_field
extract_gp = _common.extract_gp
collect_bank = _common.collect_bank
prettify_stat = _common.prettify_stat


def load_items_catalog(world):
    return _common.load_items_catalog(world, TABLES_DIR)


def extract_bonuses_and_ranks(world, warnings):
    return _bonuses.extract_bonuses_and_ranks(world, warnings, TABLES_DIR)


# Unlock requirements.
requirement_groups = _unlocks.requirement_groups
evaluate_unlock_requirements = _unlocks.evaluate_unlock_requirements
extract_unlock_checklist = _unlocks.extract_unlock_checklist


def extract_live_actions(world, items_catalog: dict, warnings: list, unit_seconds: dict | None = None) -> list:
    return _actions.extract_live_actions(world, items_catalog, warnings, unit_seconds, TABLES_DIR)


chain_sources = _actions.chain_sources
action_summaries = _actions.action_summaries
gold_rates_json = _actions.gold_rates_json
action_rates_json = _actions.action_rates_json

# Safety.
combat_setup = _safety.combat_setup
extract_idle_safety = _safety.extract_idle_safety
cmd_safety = _safety.cmd_safety

# Planning and plan normalization.
skill_pet = _planning.skill_pet
pet_json = _planning.pet_json
normalize_plan_result = _planning.normalize_plan_result
planner_max_level = _planning.planner_max_level
check_target = _planning.check_target
_world_with_levels = _planning._world_with_levels
cmd_plan = _planning.cmd_plan
UnknownSkill = _planning.UnknownSkill
UnknownAction = _planning.UnknownAction
TargetOutOfRange = _planning.TargetOutOfRange

# Gold planning.
def gold_rate_context(world, future=False):
    return _gold.gold_rate_context(world, future, TABLES_DIR)


cmd_gold_plan = _gold.cmd_gold_plan

# AFK.
xp_table = _afk.xp_table
level_for_xp = _afk.level_for_xp
cmd_afk = _afk.cmd_afk

# Custom rates and profile assembly.
cmd_rates = _rates.cmd_rates
cmd_profile = _profile.cmd_profile

from collections import OrderedDict

from .common import SKILL_PETS, UNIT_SECONDS, collect_bank, extract_field, extract_gp, short_id


def _facade():
    from backend import adapter
    return adapter


_PROFILE_PIECES = OrderedDict()
_PROFILE_PIECE_CACHE_SIZE = 8


def _piece_get(key, refresh):
    if refresh or key is None:
        return None
    value = _PROFILE_PIECES.get(key)
    if value is not None:
        _PROFILE_PIECES.move_to_end(key)
    return value


def _piece_put(key, value):
    if key is None:
        return
    _PROFILE_PIECES[key] = value
    _PROFILE_PIECES.move_to_end(key)
    while len(_PROFILE_PIECES) > _PROFILE_PIECE_CACHE_SIZE:
        _PROFILE_PIECES.popitem(last=False)


def cmd_profile(world):
    from melvor2sim import calculator

    cache_key = getattr(world, "_idle_atlas_cache_key", None)
    refresh = bool(getattr(world, "_idle_atlas_refresh", False))

    warnings = []
    state = world.state
    stored_warnings = state.get("warnings")
    if isinstance(stored_warnings, (list, tuple)):
        warnings.extend(str(warning) for warning in stored_warnings if warning)

    header = state.get("header") or {}
    version = extract_field(state, "version", "save_version", default=extract_field(header, "version", "save_version"))
    character = extract_field(header, "character", "name", default="")

    raw_skills = state.get("skills") or {}
    levels = {}
    for k, v in raw_skills.items():
        sk = short_id(k)
        if isinstance(v, dict):
            lvl = extract_field(v, "level", "lvl")
            xp = extract_field(v, "xp", "exp", "experience")
            levels[sk] = {
                **({"level": int(lvl)} if lvl is not None else {}),
                **({"xp": float(xp)} if xp is not None else {}),
            }
        elif isinstance(v, (int, float)):
            levels[sk] = int(v)

    bank = {}
    collect_bank(state.get("bank") or {}, bank)

    items_catalog = dict(_facade().load_items_catalog(world))
    pets = calculator.objects("Pet")
    bonuses_by_skill, mastery_ranks = _facade().extract_bonuses_and_ranks(world, warnings)

    actions_key = (cache_key, "actions") if cache_key is not None else None
    actions_piece = _piece_get(actions_key, refresh)
    if actions_piece is None:
        unit_seconds = {}
        actions = _facade().extract_live_actions(world, items_catalog, warnings, unit_seconds)
        _piece_put(actions_key, (actions, unit_seconds))
    else:
        actions, unit_seconds = actions_piece

    food_id = (world.state.get("food") or {}).get("food")
    safety_key = (cache_key, "safety") if cache_key is not None else None
    safety_piece = _piece_get(safety_key, refresh)
    if safety_piece is None:
        try:
            safety = _facade().extract_idle_safety(world, actions, food_id)
            safety_warning = None
        except Exception as ex:
            safety = {"available": False, "reason": "Safety data could not be read from this save."}
            safety_warning = f"idle safety data unavailable: {ex}"
        _piece_put(safety_key, (safety, safety_warning))
    else:
        safety, safety_warning = safety_piece
    if safety_warning:
        warnings.append(safety_warning)
    try:
        unlocks = _facade().extract_unlock_checklist(world)
    except Exception as ex:
        warnings.append(f"unlock checklist unavailable: {ex}")
        unlocks = []

    # Ensure every owned bank item exists in items_catalog
    for norm_id in bank.keys():
        if norm_id not in items_catalog:
            items_catalog[norm_id] = {
                "id": norm_id,
                "rawId": norm_id,
                "name": norm_id.replace("_", " ").title(),
                "sell": 0,
                "capabilities": [],
            }

    return {
        "ok": True,
        "decoderMode": "melvor2sim-dynamic",
        "saveVersion": version,
        "character": character,
        "gp": extract_gp(state),
        "levels": levels,
        "bank": bank,
        "items": items_catalog,
        "actions": actions,
        "safety": safety,
        "unlocks": unlocks,
        "bonusesBySkill": bonuses_by_skill,
        "masteryRanks": mastery_ranks,
        "warnings": warnings,
        "xpTable": _facade().xp_table(),
        "plannerMaxLevel": _facade().planner_max_level(),
        UNIT_SECONDS: unit_seconds,
        SKILL_PETS: {sk: _facade().skill_pet(state, sk, pets) for sk in levels},
    }


# cmd_profile's private entries, which the server keeps for /afk and takes out of the profile response: each
# item's fastest active time to obtain one unit (seconds), and each skill's pet (skill_pet).

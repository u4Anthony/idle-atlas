import bisect
import math


def _facade():
    from backend import adapter
    return adapter


def xp_table() -> list:
    """Total XP to reach each level, index = level (0 unused), up to the game/planner cap."""
    from melvor2sim import planner

    return planner.xp_table(planner.MAX_LEVEL)


def level_for_xp(table: list, xp: float) -> int:
    return max(1, bisect.bisect_right(table, xp, lo=1) - 1)


def cmd_afk(profile: dict, unit_seconds: dict, hours: int, action_id: str = "auto",
            skill_pets: dict | None = None) -> dict:
    """An offline session of `hours` on one action from the save's bank, using the profile's engine rates.
    `skill_pets`: each skill's pet (skill_pet), for the chance of finding it in the session.

    The session stops when an input runs out. action_id "auto" picks the action with the most XP over the
    window among those the bank can run to the end (else the most XP overall)."""
    skill_pets = skill_pets or {}
    levels = {
        sk: (v if isinstance(v, dict) else {"level": v}) for sk, v in (profile.get("levels") or {}).items()
    }
    bank = profile.get("bank") or {}
    items = profile.get("items") or {}
    table = profile.get("xpTable") or _facade().xp_table()

    def skill_level(skill):
        return int((levels.get(skill) or {}).get("level") or 1)

    options = sorted(
        (
            a for a in profile.get("actions") or []
            if a.get("unlocked") is True and a.get("rates") and skill_level(a["skill"]) >= a["level"]
        ),
        key=lambda a: (a["skill"], a["level"], a["name"]),
    )
    window_sec = hours * 3600

    def session(action):
        rates = action["rates"]
        interval = rates["interval"]
        window_actions = math.floor(window_sec / interval)
        actual = window_actions
        bottleneck = None
        inputs = []
        for item, per_action in (rates.get("inputsPerAction") or {}).items():
            owned = bank.get(item, 0)
            needed = math.ceil(window_actions * per_action)
            sustainable = math.floor(owned / per_action) if per_action > 0 else window_actions
            depletion_hrs = sustainable * interval / 3600
            name = (items.get(item) or {}).get("name", item)
            if sustainable < actual:
                actual = sustainable
                bottleneck = {
                    "itemId": item,
                    "itemName": name,
                    "missing": max(0, needed - owned),
                    "depletionHrs": depletion_hrs,
                }
            inputs.append({
                "itemId": item,
                "name": name,
                "perAction": per_action,
                "owned": owned,
                "neededForWindow": needed,
                "depletionHrs": depletion_hrs,
                "shortForWindow": sustainable < window_actions,
            })
        for entry in inputs:
            used = round(actual * entry["perAction"], 6)
            entry["usedInSession"] = used
            entry["remaining"] = round(max(0.0, entry["owned"] - used), 6)
        prep_hours = None
        if bottleneck and bottleneck["missing"] > 0 and bottleneck["itemId"] in unit_seconds:
            prep_hours = bottleneck["missing"] * unit_seconds[bottleneck["itemId"]] / 3600
        xp_per_skill = rates.get("xpPerSkill") or {}
        xp_per_action = xp_per_skill.get(action["skill"], 0) if xp_per_skill else rates["xpPerAction"]
        total_xp = actual * xp_per_action
        skill = levels.get(action["skill"]) or {}
        start_xp = float(skill.get("xp") or table[skill_level(action["skill"])])
        end_level = _facade().level_for_xp(table, start_xp + total_xp)
        return {
            "actionId": action["id"],
            "actionName": action["name"],
            "skill": action["skill"],
            "level": action["level"],
            "interval": interval,
            "windowActions": window_actions,
            "actualActions": actual,
            "actualHours": actual * interval / 3600,
            "bottleneck": bottleneck,
            "prepGatherHours": prep_hours,
            "inputs": inputs,
            "totalXp": total_xp,
            "startXp": start_xp,
            "endXp": start_xp + total_xp,
            "startLevel": skill_level(action["skill"]),
            "endLevel": end_level,
            "levelsGained": max(0, end_level - skill_level(action["skill"])),
            "totalGp": actual * rates["grossGpPerAction"],
            **_facade().pet_json(skill_pets.get(action["skill"]), total_xp),
        }

    def comparison(row):
        """The session fields needed for side-by-side action comparison."""
        keys = (
            "actionId", "actionName", "skill", "level", "interval", "actualHours", "actualActions",
            "totalXp", "startXp", "endXp", "startLevel", "endLevel", "levelsGained", "totalGp",
        )
        return {**{key: row[key] for key in keys}, "bottleneck": row["bottleneck"]}

    runs = [session(action) for action in options]
    if action_id == "auto":
        survivors = [row for row in runs if row["bottleneck"] is None]
        result = max(survivors or runs, key=lambda row: row["totalXp"], default=None)
    else:
        result = next((row for row in runs if row["actionId"] == action_id), None)
        if result is None:
            raise _facade().UnknownAction(f"Not an unlocked action in this save: {action_id}")
    comparisons = sorted(
        (comparison(row) for row in runs),
        key=lambda row: (-row["totalXp"], row["actionName"].casefold()),
    )
    return {
        "ok": True,
        "hours": hours,
        "auto": action_id == "auto",
        "options": [{"id": a["id"], "name": a["name"], "skill": a["skill"], "level": a["level"]} for a in options],
        "comparisons": comparisons,
        "session": result,
    }

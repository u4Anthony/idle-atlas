import contextlib
import copy
import io
import sys

from .common import extract_field, short_id


def _facade():
    from backend import adapter
    return adapter


def skill_pet(state, skill: str, pets=None):
    """The skill's pet from the game's Pet table (or `pets`), and whether the save has it (planner.skill_pet)."""
    from melvor2sim import planner

    return planner.skill_pet(short_id(skill), owned=state.get("pets") or (), pets=pets)


def pet_json(pet, xp: float) -> dict:
    """The response's pet fields for `xp` XP: petChance in percent (None when the skill has no pet) and pet
    (id, name, owned, scaleFactor: 1 in scaleFactor per XP)."""
    from melvor2sim import planner

    if pet is None:
        return {"petChance": None, "pet": None}
    return {
        "petChance": planner.pet_chance(xp, pet["scale"]) * 100,
        "pet": {"id": short_id(pet["id"]), "name": pet["name"], "owned": pet["owned"], "scaleFactor": pet["scale"]},
    }


def normalize_plan_result(
    res: dict,
    skill: str,
    target: int,
    current_level: int,
    current_xp: float,
    bank_by_name: dict | None = None,
    requirements_by_action: dict | None = None,
    passive_sources_by_action: dict | None = None,
    pet: dict | None = None,
) -> dict:
    """Normalize melvor2sim Planner.plan() output into a stable React schema. `pet`: the skill's pet
    (skill_pet), for the chance of finding it on the way."""
    if not isinstance(res, dict):
        return {"ok": False, "error": "Unexpected plan output"}
    if res.get("error"):
        return {"ok": False, "error": str(res["error"])}

    raw_steps = extract_field(res, "steps", "stages", "segments", "plan", default=[]) or []
    stages = []

    def skill_value(value):
        if isinstance(value, dict):
            return next(
                (
                    amount
                    for key, amount in value.items()
                    if short_id(key).casefold() == skill.casefold()
                ),
                0,
            )
        return value

    bank_by_name = bank_by_name or {}
    requirements_by_action = requirements_by_action or {}
    passive_sources_by_action = passive_sources_by_action or {}

    def numeric_items(value):
        if not isinstance(value, dict):
            return {}
        return {
            str(name): float(qty)
            for name, qty in value.items()
            if isinstance(qty, (int, float)) and qty > 0
        }

    for st in raw_steps:
        if not isinstance(st, dict):
            continue

        # Levels
        from_lvl = extract_field(st, "from_level", "start_level", "from", "start", "lvl_from")
        to_lvl = extract_field(st, "to_level", "end_level", "to", "end", "lvl_to")
        if (from_lvl is None or to_lvl is None) and isinstance(st.get("levels"), (list, tuple)) and len(st["levels"]) >= 2:
            from_lvl, to_lvl = st["levels"][0], st["levels"][1]

        # Time in hours
        hrs = extract_field(st, "hours", "time_h", "hrs", "total_hours")
        if hrs is None:
            sec = extract_field(st, "seconds", "time_s", "sec")
            ms = extract_field(st, "ms", "time_ms")
            if sec is not None:
                hrs = float(sec) / 3600.0
            elif ms is not None:
                hrs = float(ms) / 3600000.0
            else:
                hrs = 0.0
        hrs = float(hrs or 0.0)

        # XP & rates
        xp_gain = extract_field(st, "xp", "xp_gained", "skill_xp", "target_xp")
        xp_hr = extract_field(st, "xp_hr", "xp_per_hr", "xp_per_hour", "rate")
        xp_gain = skill_value(xp_gain)
        xp_hr = skill_value(xp_hr)
        if xp_gain is None and xp_hr is not None and hrs > 0:
            xp_gain = float(xp_hr) * hrs
        if xp_hr is None and xp_gain is not None and hrs > 0:
            xp_hr = float(xp_gain) / hrs

        actions_cnt = extract_field(st, "actions", "count", "n", "qty", "completions")
        name = extract_field(st, "name", "action_name", "label", "action", "title", default="Action")

        # Optional multi-step chain breakdown (e.g. mine -> smelt -> smith)
        chain_items = []
        raw_chain = extract_field(st, "chain", "substeps", "breakdown", "tasks", "items", default=[])
        resource_needs = {}
        from_bank = numeric_items(extract_field(st, "from_bank", "fromBank", default={}))
        bought = numeric_items(extract_field(st, "bought", "shop_items", default={}))
        passive = numeric_items(extract_field(st, "passive", "passive_sources", default={}))
        bought_by_name = {name.casefold(): qty for name, qty in bought.items()}
        for source in (from_bank, bought, passive):
            for item_name, qty in source.items():
                resource_needs[item_name] = resource_needs.get(item_name, 0.0) + qty

        if isinstance(raw_chain, list):
            for c in raw_chain:
                if isinstance(c, dict):
                    cname = extract_field(c, "name", "action", "label", "item", default="")
                    cqty = extract_field(c, "count", "actions", "qty", "n", "times", "made")
                    chrs = extract_field(c, "hours", "time_h")
                    if chrs is None and extract_field(c, "ms") is not None:
                        chrs = float(extract_field(c, "ms")) / 3600000.0
                    cskill = extract_field(c, "skill", default="")
                    makes = numeric_items(extract_field(c, "makes", default={}))
                    is_final = bool(extract_field(c, "final", default=False))
                    if cname:
                        chain_items.append({
                            "name": str(cname),
                            "skill": short_id(cskill) if cskill else "",
                            "count": float(cqty) if isinstance(cqty, (int, float)) else None,
                            "hours": float(chrs) if isinstance(chrs, (int, float)) else None,
                            "makes": makes,
                            "final": is_final,
                            "requirements": extract_field(c, "requirements", default=[]) or [],
                        })
                    if not is_final:
                        for item_name, qty in makes.items():
                            resource_needs[item_name] = resource_needs.get(item_name, 0.0) + qty
                elif isinstance(c, str):
                    chain_items.append({"name": c, "skill": "", "count": None, "hours": None})

        if actions_cnt is None:
            actions_cnt = sum(
                c["count"] or 0 for c in chain_items if c.get("final")
            )
        action_key = str(extract_field(st, "key", "action_key", default="") or "")
        resources = [
            {
                "name": item_name,
                "required": qty,
                "inBank": float(bank_by_name.get(item_name.casefold(), 0) or 0),
                "plannedFromBank": float(from_bank.get(item_name, 0) or 0),
                "boughtFromShop": float(bought_by_name.get(item_name.casefold(), 0) or 0),
                "fromPassive": float(passive.get(item_name, 0) or 0),
                "shortfall": max(0.0, qty - float(bank_by_name.get(item_name.casefold(), 0) or 0)),
            }
            for item_name, qty in sorted(resource_needs.items(), key=lambda item: -item[1])
        ]

        stages.append({
            "fromLvl": int(from_lvl) if isinstance(from_lvl, (int, float)) else current_level,
            "toLvl": int(to_lvl) if isinstance(to_lvl, (int, float)) else target,
            "actionName": str(name),
            "xp": float(xp_gain or 0.0),
            "actions": float(actions_cnt or 0.0),
            "hours": hrs,
            "xpHr": float(xp_hr or 0.0),
            "gpHr": float(extract_field(st, "gp_hr", "gp_per_hr", default=0) or 0),
            "shopGpSpent": float(extract_field(st, "gp_spent", "shop_gp_spent", default=0) or 0),
            "chain": chain_items,
            "resources": resources,
            "fromBank": from_bank,
            "bought": bought,
            "passiveSources": passive_sources_by_action.get(action_key, []),
            "requires": requirements_by_action.get(action_key, []),
            "note": str(extract_field(st, "note", "reason", "unlock", default="") or ""),
        })

    total_hours = float(
        extract_field(res, "hours", "total_hours", "time_h", default=sum(s["hours"] for s in stages)) or 0.0
    )
    if total_hours == 0 and stages:
        total_hours = sum(s["hours"] for s in stages)

    remaining_xp = float(
        extract_field(res, "xp", "total_xp", "xp_needed", "remaining_xp", default=sum(s["xp"] for s in stages)) or 0.0
    )
    total_actions = float(
        extract_field(res, "actions", "total_actions", default=sum(s["actions"] for s in stages)) or 0.0
    )

    # Secondary skills trained along the way. Planner._result returns level ranges in
    # `other_levels` and the XP gained per skill in `xp_total`; older/other callers may
    # use the aliases below.
    xp_total = extract_field(res, "xp_total", default={})
    xp_by_skill = {}
    if isinstance(xp_total, dict):
        for raw_skill, value in xp_total.items():
            xp = extract_field(value, "xp", "gained") if isinstance(value, dict) else value
            if isinstance(xp, (int, float)):
                xp_by_skill[short_id(raw_skill).lower()] = float(xp)

    other_skills = []
    raw_other = extract_field(
        res, "other_skills", "side_skills", "extra_xp", "skill_xp", "other_levels", "xp_total", default={}
    )
    if isinstance(raw_other, dict):
        for sk, val in raw_other.items():
            if short_id(sk).lower() == skill.lower():
                continue
            if isinstance(val, (int, float)) and val > 0:
                other_skills.append({"skill": short_id(sk), "xp": float(val)})
            elif isinstance(val, dict):
                other_skills.append({
                    "skill": short_id(sk),
                    "xp": float(extract_field(val, "xp", "gained", default=0) or 0),
                    "fromLvl": extract_field(val, "from", "from_level", "start"),
                    "toLvl": extract_field(val, "to", "to_level", "end"),
                })
    elif isinstance(raw_other, list):
        for entry in raw_other:
            if isinstance(entry, dict):
                sk = short_id(extract_field(entry, "skill", "name", default=""))
                if sk and sk.lower() != skill.lower():
                    xp = extract_field(entry, "xp", "gained")
                    if not isinstance(xp, (int, float)):
                        xp = xp_by_skill.get(sk.lower(), 0)
                    other_skills.append({
                        "skill": sk,
                        "xp": float(xp or 0),
                        "fromLvl": extract_field(entry, "from", "from_level", "start"),
                        "toLvl": extract_field(entry, "to", "to_level", "end"),
                    })

    # xp_total covers every skill that gained XP, including a secondary skill that
    # gained XP without reaching its next level.
    if isinstance(xp_total, dict):
        seen = {entry["skill"].lower() for entry in other_skills}
        for raw_skill, value in xp_total.items():
            sk = short_id(raw_skill)
            key = sk.lower()
            if not sk or key == skill.lower() or key in seen:
                continue
            xp = extract_field(value, "xp", "gained") if isinstance(value, dict) else value
            if isinstance(xp, (int, float)) and xp > 0:
                other_skills.append({"skill": sk, "xp": float(xp)})
                seen.add(key)

    # Leftover outputs / products
    products = []
    raw_prod = extract_field(res, "products", "outputs", "items", "leftover", "made", default={})
    if isinstance(raw_prod, dict):
        for k, v in raw_prod.items():
            if isinstance(v, (int, float)) and v > 0:
                products.append({"name": short_id(k), "qty": float(v)})
    elif isinstance(raw_prod, list):
        for entry in raw_prod:
            if isinstance(entry, dict):
                nm = extract_field(entry, "name", "item", "id")
                q = extract_field(entry, "qty", "quantity", "count", "amount")
                if nm and isinstance(q, (int, float)) and q > 0:
                    products.append({"name": str(nm), "qty": float(q)})

    return {
        "ok": True,
        "engine": "melvor2sim-planner",
        "skill": skill,
        "currentLevel": current_level,
        "currentXp": current_xp,
        "targetLevel": target,
        "remainingXp": remaining_xp,
        "totalHours": total_hours,
        "totalActions": total_actions,
        "effectiveXpHr": (remaining_xp / total_hours) if total_hours > 0 else 0.0,
        **_facade().pet_json(pet, remaining_xp),
        "stages": stages,
        "otherSkills": other_skills,
        "products": products[:25],
        "reachedLevel": int(extract_field(res, "reached", default=target) or current_level),
        "stuck": str(res["stuck"]) if res.get("stuck") else None,
        "rawKeys": list(res.keys()),
    }


class UnknownSkill(ValueError):
    """The plan asked for a skill this save doesn't have."""


class UnknownAction(ValueError):
    """The AFK session asked for an action that isn't unlocked in this save."""


class TargetOutOfRange(ValueError):
    """The plan's target level is not above the save's level or is past the planner's max level."""

    def __init__(self, message: str, low: int, high: int):
        super().__init__(message)
        self.low, self.high = low, high


def planner_max_level() -> int:
    from melvor2sim import planner

    return planner.MAX_LEVEL


def check_target(skill: str, level: int, target: int):
    """Raise TargetOutOfRange unless level < target <= the planner's max level."""
    top = _facade().planner_max_level()
    if level >= top:
        raise TargetOutOfRange(f"{skill} is level {level}, the planner's max level, so there is nothing to plan.",
                               top, top)
    if not level < target <= top:
        raise TargetOutOfRange(
            f"Target level must be between {level + 1} and {top}: {skill} is level {level} in this save, and "
            f"the planner plans up to level {top}.", level + 1, top)


def _world_with_levels(world, levels: dict | None):
    """A copy of `world` whose skills start at the supplied what-if levels, for one plan.

    Unknown skills and invalid levels are ignored. The caller's World is never mutated.
    """
    if not isinstance(levels, dict) or not levels:
        return world
    from melvor2sim import planner

    state = copy.deepcopy(world.state)
    skills = state.get("skills") or {}
    keys = {short_id(key).casefold(): key for key in skills}
    changed = False
    for raw_skill, raw_level in levels.items():
        key = keys.get(short_id(raw_skill).casefold())
        if key is None:
            continue
        try:
            level = int(raw_level)
        except (TypeError, ValueError):
            continue
        level = max(1, min(planner.MAX_LEVEL, level))
        info = skills.get(key)
        skills[key] = {
            **(info if isinstance(info, dict) else {}),
            "level": level,
            "xp": float(planner.XP[level]),
        }
        changed = True
    if not changed:
        return world

    world_copy = copy.copy(world)
    world_copy.state = state
    world_copy.planner = world.planner.__class__(world_copy)
    return world_copy


def cmd_plan(world, skill: str, target: int, mode: str, levels: dict | None = None):
    world = _facade()._world_with_levels(world, levels)
    state = world.state

    # Match exact skill key used by melvor2sim Planner
    available_skills = world.planner.skills()
    matched_skill = skill
    if isinstance(available_skills, list):
        for entry in available_skills:
            cand = entry["skill"] if isinstance(entry, dict) and "skill" in entry else (
                entry["id"] if isinstance(entry, dict) and "id" in entry else str(entry)
            )
            if short_id(cand).lower() == short_id(skill).lower():
                matched_skill = cand
                break
    elif isinstance(available_skills, dict):
        for cand in available_skills.keys():
            if short_id(cand).lower() == short_id(skill).lower():
                matched_skill = cand
                break
    if short_id(matched_skill) not in (state.get("skills") or {}):
        raise UnknownSkill(f"Unknown skill: {skill}")
    sk_info = (state.get("skills") or {}).get(short_id(matched_skill)) or {}
    cur_lvl = int(sk_info.get("level", 1)) if isinstance(sk_info, dict) else 1
    cur_xp = float(sk_info.get("xp", 0)) if isinstance(sk_info, dict) else 0.0
    _facade().check_target(short_id(matched_skill), cur_lvl, int(target))

    # Attach worn combat loadout automatically if planning a combat skill
    combat_skills = {"attack", "strength", "defence", "hitpoints", "ranged", "magic", "prayer", "slayer"}
    setup = None
    if short_id(matched_skill).lower() in combat_skills:
        pinit = world.planner_init()
        loadouts = pinit.get("loadouts") or []
        worn = next((lo for lo in loadouts if lo.get("worn")), loadouts[0] if loadouts else None)
        if worn:
            setup = worn.get("setup")

    use_bank = mode == "bank_first"
    no_shop = mode == "no_shop"

    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        res = world.planner.plan(
            matched_skill,
            int(target),
            no_shop=no_shop,
            setup=setup,
            use_bank=use_bank,
        )

    normalized_skill = short_id(matched_skill)
    pet = _facade().skill_pet(state, normalized_skill)
    bank_by_name = {
        world.name(item_id).casefold(): float(qty)
        for item_id, qty in (state.get("bank") or {}).items()
    }
    available_plan = _facade().normalize_plan_result(
        res, normalized_skill, int(target), cur_lvl, cur_xp, bank_by_name=bank_by_name, pet=pet
    )

    future_plan = None
    if normalized_skill.casefold() not in combat_skills and not res.get("error"):
        try:
            from melvor2sim import calculator

            future_world = copy.copy(world)
            future_state = copy.deepcopy(state)
            planner_module = sys.modules[world.planner.__class__.__module__]
            future_level = planner_module.MAX_LEVEL
            future_xp = planner_module.XP[future_level]
            for key, info in future_state.get("skills", {}).items():
                if short_id(key).casefold() == normalized_skill.casefold():
                    continue
                info["level"] = future_level
                info["xp"] = max(float(info.get("xp", 0) or 0), float(future_xp))

            future_world.state = future_state
            future_planner = world.planner.__class__(future_world)
            future_planner.reqs.assume_unlocks = True
            future_result = future_planner.plan(
                matched_skill,
                int(target),
                no_shop=no_shop,
                use_bank=use_bank,
            )

            current_requirements = calculator.Requirements(state)
            unmet_by_action = {}
            for action in future_planner.actions:
                _, missing, unknown = current_requirements.action(action)
                own_level_requirement = f"{action['skill']} {action['level_req']}"
                requirements = list(dict.fromkeys(missing + unknown))
                if action["skill"].casefold() == normalized_skill.casefold():
                    requirements = [r for r in requirements if r != own_level_requirement]
                if requirements:
                    unmet_by_action[action["key"]] = requirements

            # Show passive products that a future route relies on, along with what the save
            # would still need to unlock before those products are available.
            future_planner.reqs.state = future_state
            future_planner.rates.state, future_planner.rates.reqs = future_state, future_planner.reqs
            future_rates, future_passive, _ = calculator.action_rates(
                future_planner.actions, future_state, world.bonuses, future_planner.reqs, future_planner.rates
            )
            future_sources = calculator.zero_time_sources(
                future_planner.reqs,
                "MelvorBase:GoldPieces",
                no_shop,
                future_passive,
                rates=future_rates,
            )
            passive_by_item = {}
            for source in future_passive:
                for output in source.get("outputs", []):
                    if future_sources.get(output["item"], (None,))[0] == "passive":
                        passive_by_item[output["item"]] = source

            passive_sources_by_action = {}
            enemies = calculator.objects("Enemy")
            for action in future_planner.actions:
                for ingredient in action.get("inputs", []):
                    source = passive_by_item.get(ingredient["item"])
                    if not source:
                        continue
                    _, missing, unknown = current_requirements.action(source)
                    requirements = list(dict.fromkeys(missing + unknown))
                    if not requirements:
                        continue
                    readable_requirements = []
                    for requirement in requirements:
                        if requirement.startswith("EnemyTasksCompleted "):
                            enemy_id = requirement.split(" ", 2)[1]
                            enemy = enemies.get(f"MelvorBase:{enemy_id}", {})
                            enemy_name = extract_field(enemy, "DisplayName", "Name", default=enemy_id)
                            requirement = f"complete the {enemy_name} enemy task"
                        readable_requirements.append(requirement)
                    source_details = {
                        "item": world.name(ingredient["item"]),
                        "source": f"{source['name']} ({source['skill']})",
                        "requirements": readable_requirements,
                    }
                    details = passive_sources_by_action.setdefault(action["key"], [])
                    if source_details not in details:
                        details.append(source_details)

            future_plan = _facade().normalize_plan_result(
                future_result,
                normalized_skill,
                int(target),
                cur_lvl,
                cur_xp,
                bank_by_name=bank_by_name,
                requirements_by_action=unmet_by_action,
                passive_sources_by_action=passive_sources_by_action,
                pet=pet,
            )
            future_plan["assumptions"] = (
                f"Assumes other skills are level {future_level} and unmet action unlocks are completed. "
                "Rates retain bonuses active in this save; stage requirements show current gaps."
            )
        except Exception as ex:
            future_plan = {"ok": False, "error": f"Future unlock estimate unavailable: {ex}"}

    return {
        "ok": True,
        "skill": normalized_skill,
        "targetLevel": int(target),
        "availablePlan": available_plan,
        "futurePlan": future_plan,
    }

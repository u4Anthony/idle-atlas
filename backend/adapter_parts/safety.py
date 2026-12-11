import contextlib
import io
import random

from .common import short_id


def _facade():
    from backend import adapter
    return adapter


def combat_setup(world, food_id: str | None) -> dict:
    """The worn loadout's fight setup, eating `food_id` (None: no food) from the bank."""
    from melvor2sim import combat as cmb

    setup = cmb.setup_from_state(world.state)
    setup["food"] = food_id
    setup["food_qty"] = (world.state.get("bank") or {}).get(food_id, 0) if food_id else 0
    return setup


def extract_idle_safety(world, actions: list, food_id: str | None) -> dict:
    """Expose save-derived combat stats and currently available dangerous activities, eating `food_id`."""
    from melvor2sim import calculator
    from melvor2sim import combat as cmb

    state = world.state
    reqs = calculator.Requirements(state)
    setup = combat_setup(world, food_id)
    engine = world.engine(setup)
    bank = state.get("bank") or {}

    stance_id = engine.saved_stance if engine.saved_stance in engine.stances else None
    if stance_id is None and engine.weapon_type:
        stance_id = next((sid for sid in engine.weapon_type.get("Stances", []) if sid in engine.stances), None)
    if stance_id is None:
        stance_id = next(iter(engine.stances), None)
    stance = engine.stances.get(stance_id) if stance_id else None
    if stance is None:
        return {"available": False, "reason": "No combat stance is present in the game data."}

    player_damage_type = engine.weapon_cap.get("DamageType") or cmb.NS + "Normal"
    player_element = (engine.weapon_cap.get("Elements") or [cmb.NS + "Neutral"])[0]
    player_attacks = engine.normalized(engine.weapon_attacks)
    direct_damage_taken = 0.0
    hitpoints_level = engine.levels.get(cmb.NS + "Hitpoints", 1)
    base_hp = 10 * hitpoints_level
    max_hp = base_hp
    found_player_stats = False

    def player_mods_for(enemy_stance, enemy_element):
        return (
            engine.base_mods
            + [cmb.norm_mod(b) for b in (stance.get("Bonuses") or {}).get("Component", [])]
            + engine.triangle.get((stance["CombatStyle"], enemy_stance["CombatStyle"]), [])
            + engine.elemental.get((player_element, enemy_element), [])
        )

    def requirements_met(rows):
        return all(reqs.check_raw(row)[0] is True for row in rows or [])

    combat_targets = []
    for area_id, area in engine.areas.items():
        if short_id(area.get("Category", "")) == "Quests" or not area.get("Enemies"):
            continue
        if engine.area_ok(area) is not True:
            continue

        passives = [engine.passives[pid]["Modifiers"] for pid in area.get("Passives") or [] if pid in engine.passives]
        area_modifiers = [(area.get("Effect") or {}).get("Modifiers")] + passives
        for enemy_id in area["Enemies"]:
            enemy = engine.enemies.get(enemy_id)
            if not enemy or not requirements_met(enemy.get("Requirements")) or not enemy.get("Stances"):
                continue

            enemy_stance_id = enemy["Stances"][0]["Stance"]
            enemy_stance = engine.stances.get(enemy_stance_id)
            if not enemy_stance:
                continue
            enemy_passives = [engine.passives[pid]["Modifiers"] for pid in enemy.get("Passives") or [] if pid in engine.passives]
            enemy_mods = [
                cmb.norm_mod(modifier)
                for group in enemy_passives + area_modifiers
                for modifier in (group or {}).get("Component") or []
                if ((modifier.get("LocalContext") or {}).get("Component") or {}).get("Component") == "Enemy"
            ]
            player_mods = player_mods_for(enemy_stance, enemy.get("Element"))

            player = cmb.Side(
                engine, "player", True, engine.stats, engine.levels, engine.power, engine.protection,
                player_mods, stance, player_element, player_damage_type, player_attacks, [], enemy_stance,
            )
            foe = cmb.Side(
                engine, "enemy", False,
                {row["Stat"]: row["Value"] for row in enemy["Stats"]["Stats"]},
                {row["Key"]: row["Value"] for row in enemy["Levels"]},
                {row["DamageType"]: row["Value"] for row in enemy["Stats"].get("PowerRatings") or []},
                {row["DamageType"]: row["Value"] for row in enemy["Stats"].get("ProtectionRatings") or []},
                enemy_mods, enemy_stance, enemy.get("Element"), enemy["DamageType"],
                engine.normalized([(row["Attack"], row["Chance"]) for row in enemy.get("Attacks") or []]),
                engine.triggers_from(enemy_passives + area_modifiers, "Enemy"), stance,
            )
            player.opp_damage_type, foe.opp_damage_type = enemy["DamageType"], player_damage_type
            player._cache.clear()
            foe._cache.clear()
            player.reset()
            foe.reset()
            player_stats, enemy_stats = player.snap(), foe.snap()
            if not found_player_stats:
                max_hp = player_stats["hp"]
                direct_damage_taken = player_stats["taken"]
                found_player_stats = True
            hit = cmb.Fight(engine, player, foe, random.Random(0)).modify(enemy_stats["max_hit"], foe, player, attack=False)
            combat_targets.append({
                "id": f"{area_id}|{enemy_id}",
                "enemyId": enemy_id,
                "areaId": area_id,
                "name": enemy["DisplayName"],
                "area": area["DisplayName"],
                "maxHit": enemy_stats["max_hit"],
                "damageAfterMitigation": hit,
                "playerMaxHp": player_stats["hp"],
                "damageReductionPct": round(-player_stats["taken"] * 100, 1),
                "mitigationPct": round((1 - hit / max(1, enemy_stats["max_hit"])) * 100, 1),
            })

    threshold_modifier = cmb.total(engine.base_mods, "FlatAutoEatThreshold") + cmb.total(engine.base_mods, "GlobalFlatAutoEatThreshold")
    auto_eat_pct = max(0.0, min(1.0, 0.25 + threshold_modifier))
    for target in combat_targets:
        target["autoEatThresholdPct"] = round(auto_eat_pct * 100, 1)
        target["autoEatAtHp"] = round(auto_eat_pct * target["playerMaxHp"])
    current_food_id = food_id
    foods = []
    for item_id, item in engine.items.items():
        food = (item.get("Capabilities") or {}).get(cmb.NS + "Food")
        qty = int(bank.get(item_id, 0) or 0)
        if food and (qty > 0 or item_id == current_food_id):
            foods.append({
                "id": item_id,
                "name": world.name(item_id),
                "heal": int(food.get("BaseHealing", 0)),
                "quantity": qty,
                "equipped": item_id == current_food_id,
            })
    foods.sort(key=lambda food: (not food["equipped"], -food["heal"], food["name"]))

    equipped_ids = {
        slot.get("item") for slot in (state.get("equipment") or {}).values()
        if isinstance(slot, dict) and slot.get("item")
    }
    available_upgrades = []
    relevant_stats = {
        "FlatMaxHitpoints", "PercentMaxHitpoints", "PercentDamageTaken",
        "FlatResistance", "PercentResistance", "FlatProtectionRating", "PercentProtectionRating",
    }
    for item_id, item in engine.items.items():
        quantity = int(bank.get(item_id, 0) or 0)
        if quantity <= 0 or item_id in equipped_ids:
            continue
        equipment = (item.get("Capabilities") or {}).get(cmb.NS + "Equipment")
        if not equipment or not requirements_met(equipment.get("Requirements")):
            continue
        bonuses = ((equipment.get("Bonuses") or {}).get("Component") or [])
        summary = []
        for bonus in bonuses:
            modifier = cmb.norm_mod(bonus)
            stat, value = modifier["stat"], modifier["value"]
            if stat not in relevant_stats:
                continue
            if stat == "FlatMaxHitpoints" and value > 0:
                summary.append(f"+{value:g} max HP")
            elif stat == "PercentMaxHitpoints" and value > 0:
                summary.append(f"+{value * 100:g}% max HP")
            elif stat == "PercentDamageTaken" and value < 0:
                summary.append(f"{-value * 100:g}% less damage taken")
            elif stat in ("FlatResistance", "PercentResistance", "FlatProtectionRating", "PercentProtectionRating") and value > 0:
                summary.append(f"{value * 100:g}% {stat}" if "Percent" in stat else f"+{value:g} {stat}")
        if summary:
            available_upgrades.append({"id": item_id, "name": world.name(item_id), "quantity": quantity, "bonuses": summary})

    activity_targets = {"combat": combat_targets, "thieving": [], "agility": []}
    for action in actions:
        category = action.get("skill", "").lower()
        if category not in ("thieving", "agility") or not action.get("unlocked") or not action.get("riskDamage"):
            continue
        after = max(1, round(action["riskDamage"] * (1 + direct_damage_taken)))
        activity_targets[category].append({
            "id": action["id"],
            "name": action["name"],
            "level": action["level"],
            "maxHit": int(action["riskDamage"]),
            "damageAfterMitigation": after,
            "mitigationPct": round((1 - after / max(1, action["riskDamage"])) * 100, 1),
        })

    return {
        "available": True,
        "baseMaxHp": base_hp,
        "maxHp": max_hp,
        "hpBonus": max_hp - base_hp,
        "damageReductionPct": round(-direct_damage_taken * 100, 1),
        "autoEatThresholdPct": round(auto_eat_pct * 100, 1),
        "autoEatAtHp": round(auto_eat_pct * max_hp),
        "currentFoodId": current_food_id,
        "foods": foods,
        "availableUpgrades": available_upgrades[:12],
        "activities": activity_targets,
    }


def cmd_safety(world, target_id: str, food_id: str = "") -> dict:
    """Run melvor2sim's combat survival estimate for one selected enemy and food."""
    from melvor2sim import combat as cmb

    try:
        area_id, enemy_id = target_id.split("|", 1)
    except ValueError:
        return {"ok": False, "error": "Invalid combat target."}

    # The chosen food goes into this fight's setup only: the shared World's state stays as the save left it.
    food_id = food_id or None
    if food_id:
        food_item = world.items.get(food_id)
        food_cap = ((food_item or {}).get("Capabilities") or {}).get(cmb.NS + "Food")
        quantity = int((world.state.get("bank") or {}).get(food_id, 0) or 0)
        if not food_cap or quantity <= 0:
            return {"ok": False, "error": "Choose food currently available in the bank."}
    setup = _facade().combat_setup(world, food_id)

    engine = world.engine(setup)
    area = engine.areas.get(area_id)
    enemy = engine.enemies.get(enemy_id)
    if not area or not enemy or enemy_id not in (area.get("Enemies") or []):
        return {"ok": False, "error": "That enemy is not in the selected area."}
    if engine.area_ok(area) is not True or not engine.enemy_playable(enemy):
        return {"ok": False, "error": "That area or enemy is not verified as unlocked in this save."}

    safety = _facade().extract_idle_safety(world, [], food_id)
    selected_target = next(
        (target for target in safety.get("activities", {}).get("combat", []) if target["id"] == target_id),
        None,
    )
    if not selected_target:
        return {"ok": False, "error": "Safety stats for that target could not be calculated."}

    stance_id = engine.saved_stance
    if not stance_id or stance_id not in engine.stances:
        stance_id = next(iter(engine.weapon_type.get("Stances", [])), None) if engine.weapon_type else None
    if not stance_id:
        return {"ok": False, "error": "No usable combat stance is available for the equipped weapon."}

    with contextlib.redirect_stdout(io.StringIO()):
        result = engine.fight(area_id, enemy_id, stance_id, survival=True)
    if not result:
        return {"ok": False, "error": "The combat simulator could not model this fight with the current equipment."}
    combat_result = result.get("combat") or {}
    return {
        "ok": True,
        "targetId": target_id,
        "foodId": food_id,
        "survival": combat_result.get("survival"),
        "combat": {
            "maxHit": combat_result.get("enemy_max_hit"),
            "playerHp": combat_result.get("player_hp"),
            "damageTakenPerKill": combat_result.get("damage_taken"),
            "food": combat_result.get("food"),
        },
        "loadoutStats": {
            "baseMaxHp": safety.get("baseMaxHp"),
            "maxHp": selected_target.get("playerMaxHp"),
            "hpBonus": selected_target.get("playerMaxHp", 0) - safety.get("baseMaxHp", 0),
            "damageReductionPct": selected_target.get("damageReductionPct"),
            "autoEatThresholdPct": selected_target.get("autoEatThresholdPct"),
            "autoEatAtHp": selected_target.get("autoEatAtHp"),
            "target": selected_target,
        },
        "simulatedKills": engine.kills,
        "note": result.get("note"),
    }

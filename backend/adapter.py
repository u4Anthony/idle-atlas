"""The app's view of melvor2sim: profile, plan and safety payloads built from a loaded World.

Each command takes the backend's shared melvor2sim World (backend/server.py loads the selected save into it)
and returns a JSON-ready dict. None of them may change the World's state.
"""
import bisect
import contextlib
import copy
import csv
import io
import json
import math
import random
import re
import sys

from melvor2sim import paths

TABLES_DIR = paths.TABLES


# Milestone definitions are deliberately small: the actual requirements live in the game's own
# LegacySkillNavigationOption / RecipeCategory / Quest / ArtisanRecipe / Dungeon tables.
UNLOCK_SOURCES = (
    {"name": "Astrology Unlock", "table": "LegacySkillNavigationOption", "id": "LegacyAstrology"},
    {"name": "Hunting Unlock", "table": "LegacySkillNavigationOption", "id": "LegacyHunting"},
    {"name": "Runecrafting Unlock", "table": "LegacySkillNavigationOption", "id": "LegacyRunecrafting"},
    {"name": "Agility Unlock", "table": "LegacySkillNavigationOption", "id": "LegacyAgility"},
    {"name": "Star Forge", "table": "RecipeCategory", "id": "StarForge"},
    {"name": "Act 2", "table": "Quest", "category": "MelvorBase:Act2", "appendName": True},
    {"name": "Infernal Pickaxe", "table": "ArtisanRecipe", "id": "InfernalPickaxe"},
    {
        "name": "Kraken's Domain",
        "table": "Dungeon",
        "id": "KrakensDomain",
        "requirementsField": "UnlockRequirements",
    },
)


def normalize_item_id(raw_id: str) -> str:
    name = str(raw_id).split(":")[-1].strip().lower()
    return re.sub(r"[\s\-]+", "_", name)


def short_id(raw_id: str) -> str:
    return str(raw_id).split(":")[-1].strip()


def extract_field(obj, *keys, default=None):
    for key in keys:
        if isinstance(obj, dict):
            if key in obj:
                return obj[key]
            continue
        if hasattr(obj, key):
            return getattr(obj, key)
    return default


def extract_gp(raw: dict) -> int:
    header = raw.get("header") if isinstance(raw, dict) else None
    for container in (raw, header):
        if not isinstance(container, dict):
            continue
        direct = extract_field(container, "gp", "gold", "coins")
        if isinstance(direct, (int, float)):
            return int(direct)

        currencies = extract_field(container, "currencies", "currency")
        if isinstance(currencies, dict):
            for k, v in currencies.items():
                norm = short_id(k).lower()
                if norm in ("gp", "gold", "coins"):
                    if isinstance(v, (int, float)):
                        return int(v)
                    if isinstance(v, dict):
                        amt = extract_field(v, "amount", "qty", "quantity", "value", "gp")
                        if isinstance(amt, (int, float)):
                            return int(amt)
        elif isinstance(currencies, list):
            for entry in currencies:
                cid = short_id(
                    extract_field(entry, "id", "name", "currency", default="")
                ).lower()
                if cid in ("gp", "gold", "coins"):
                    amt = extract_field(entry, "amount", "qty", "quantity", "value")
                    if isinstance(amt, (int, float)):
                        return int(amt)
    return 0


def collect_bank(node, out: dict):
    if isinstance(node, dict):
        item_id = extract_field(node, "id", "item_id", "item", "itemId", "name")
        qty = extract_field(node, "qty", "quantity", "count", "amount")
        if item_id is not None and isinstance(qty, (int, float)):
            key = normalize_item_id(item_id)
            out[key] = out.get(key, 0) + int(qty)
            return
        for subkey in ("items", "tabs", "slots", "bank_items"):
            if subkey in node:
                collect_bank(node[subkey], out)
                return
        for k, v in node.items():
            if isinstance(v, (int, float)):
                key = normalize_item_id(k)
                out[key] = out.get(key, 0) + int(v)
            elif isinstance(v, dict):
                sub_qty = extract_field(v, "qty", "quantity", "count", "amount")
                if isinstance(sub_qty, (int, float)):
                    key = normalize_item_id(k)
                    out[key] = out.get(key, 0) + int(sub_qty)
                else:
                    collect_bank(v, out)
            elif isinstance(v, list):
                collect_bank(v, out)
    elif isinstance(node, list):
        for entry in node:
            collect_bank(entry, out)


def load_items_catalog(world) -> dict:
    """Build normalized item_id -> { id, rawId, name, sell, capabilities } from unpacked items.csv."""
    items = {}
    csv_path = TABLES_DIR / "items.csv"
    if csv_path.exists():
        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                raw_id = row.get("id") or row.get("item_id") or row.get("item") or ""
                if not raw_id:
                    continue
                norm = normalize_item_id(raw_id)
                name = row.get("name") or short_id(raw_id)
                sell_raw = row.get("sell_price") or row.get("sell") or row.get("price") or row.get("sells_for") or 0
                try:
                    sell = int(float(sell_raw))
                except (TypeError, ValueError):
                    sell = 0
                items[norm] = {
                    "id": norm,
                    "rawId": raw_id,
                    "name": name,
                    "sell": sell,
                    "capabilities": [
                        capability.strip()
                        for capability in (row.get("capabilities") or "").split(",")
                        if capability.strip()
                    ],
                }
    return items


def prettify_stat(stat: str) -> str:
    try:
        from melvor2sim import boosters

        return boosters.words(stat)
    except Exception:
        return re.sub(r"([a-z])([A-Z])", r"\1 \2", str(stat)).replace("_", " ").strip()


def extract_bonuses_and_ranks(world, warnings: list):
    from melvor2sim import read_save

    state = world.state
    objects_dir = TABLES_DIR / "objects"

    ranks = (
        getattr(world, "ranks", None)
        or getattr(world, "mastery_ranks", None)
        or state.get("mastery_ranks")
    )
    if ranks is None:
        try:
            config = json.loads((TABLES_DIR / "entity_config.json").read_text(encoding="utf-8"))
            ranks = read_save.mastery_ranks(state, objects_dir, config)
        except Exception as ex:
            warnings.append(f"mastery_ranks fallback error: {ex}")
            ranks = {}

    # World.bonuses is a calculator wrapper; World.active holds the source rows.
    raw_bonuses = getattr(world, "active", None)
    if not isinstance(raw_bonuses, (list, dict)):
        try:
            bonus_sources = json.loads((TABLES_DIR / "bonus_sources.json").read_text(encoding="utf-8"))
            active_result = read_save.active_bonuses(state, bonus_sources, ranks, objects_dir)
            raw_bonuses = active_result.get("active", []) if isinstance(active_result, dict) else active_result
        except Exception as ex:
            warnings.append(f"active_bonuses fallback error: {ex}")
            raw_bonuses = []

    by_skill: dict = {}

    def add_bonus(skill_key, stat, value, source="", source_type=""):
        sk = short_id(skill_key) if skill_key else "Global"
        if not sk or sk.lower() in ("none", "all", "global", "*"):
            sk = "Global"
        try:
            num_val = float(value)
        except (TypeError, ValueError):
            return
        if num_val == 0:
            return
        entry = by_skill.setdefault(sk, {"totals": {}, "sources": []})
        stat_key = str(stat)
        entry["totals"][stat_key] = round(entry["totals"].get(stat_key, 0.0) + num_val, 4)
        entry["sources"].append({
            "stat": stat_key,
            "label": prettify_stat(stat_key),
            "value": round(num_val, 4),
            "source": str(source or source_type or "Active Bonus"),
            "sourceType": str(source_type or ""),
        })

    if isinstance(raw_bonuses, list):
        for row in raw_bonuses:
            if not isinstance(row, dict):
                continue
            sk = extract_field(row, "skill", "target_skill", "scope", "entity", default="Global")
            stat = extract_field(row, "stat", "modifier", "key", "bonus", default="bonus")
            val = extract_field(row, "effective_value", "value", "amount", "val", default=0)
            src = extract_field(row, "source_name", "source", "name", default="")
            if not src:
                source_id = extract_field(row, "source_id")
                src = short_id(source_id) if source_id else extract_field(row, "via", "from", default="")
            stype = extract_field(row, "source_type", "type", "kind", default="")
            add_bonus(sk, stat, val, src, stype)
    elif isinstance(raw_bonuses, dict):
        # Could be {skill: {stat: val}} or {stat: val} or {"rows": [...]}
        if "rows" in raw_bonuses and isinstance(raw_bonuses["rows"], list):
            for row in raw_bonuses["rows"]:
                if isinstance(row, dict):
                    add_bonus(
                        extract_field(row, "skill", "scope", default="Global"),
                        extract_field(row, "stat", "modifier", "key", default="bonus"),
                        extract_field(row, "value", "amount", default=0),
                        extract_field(row, "source_name", "source", "name", default=""),
                        extract_field(row, "source_type", "type", default=""),
                    )
        else:
            for k, v in raw_bonuses.items():
                if isinstance(v, dict):
                    for stat_k, stat_v in v.items():
                        if isinstance(stat_v, (int, float)):
                            add_bonus(k, stat_k, stat_v, "Active Total", "Aggregated")
                        elif isinstance(stat_v, list):
                            for item in stat_v:
                                if isinstance(item, dict):
                                    add_bonus(
                                        k,
                                        stat_k,
                                        extract_field(item, "value", "amount", default=0),
                                        extract_field(item, "source_name", "source", "name", default=""),
                                        extract_field(item, "source_type", "type", default=""),
                                    )
                elif isinstance(v, (int, float)):
                    add_bonus("Global", k, v, "Active Total", "Aggregated")
                elif isinstance(v, list):
                    for item in v:
                        if isinstance(item, dict):
                            add_bonus(
                                k,
                                extract_field(item, "stat", "modifier", "key", default="bonus"),
                                extract_field(item, "value", "amount", default=0),
                                extract_field(item, "source_name", "source", "name", default=""),
                                extract_field(item, "source_type", "type", default=""),
                            )

    # Convert totals into clean display arrays
    bonuses_out = {}
    for sk, info in by_skill.items():
        bonuses_out[sk] = {
            "totals": [
                {"stat": st, "label": prettify_stat(st), "value": round(val, 4)}
                for st, val in sorted(info["totals"].items())
            ],
            "sources": info["sources"][:80],
        }

    ranks_out = {}
    if isinstance(ranks, dict):
        for sk, r in ranks.items():
            rk = short_id(sk)
            if isinstance(r, dict):
                ranks_out[rk] = str(extract_field(r, "name", "rank", "title", "rank_min", "rank_max", default="None"))
            else:
                ranks_out[rk] = str(r)

    return bonuses_out, ranks_out


def requirement_groups(rows: list) -> list:
    """Group game-data requirements joined by `IsOr` into AND-ed groups.

    A group is satisfied when any of its requirements is met. All groups must be satisfied.
    """
    groups = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        is_or = bool((row.get("Data") or {}).get("IsOr"))
        if is_or and groups:
            groups[-1].append(row)
        else:
            groups.append([row])
    return groups


def evaluate_unlock_requirements(reqs, rows) -> tuple[str, list]:
    """Return (unlocked/locked/unknown, human-readable requirement groups) for raw game rows."""
    if rows is None:
        return "unknown", [{"label": "Requirement data is unavailable in these game tables.", "state": "unknown"}]

    groups = requirement_groups(rows)
    overall = "unlocked"
    labels = []
    for group in groups:
        states = []
        group_labels = []
        for row in group:
            try:
                met, label = reqs.check_raw(row)
            except Exception:
                met, label = None, short_id(row.get("Type", "requirement"))
            states.append(met)
            group_labels.append(str(label))
        if any(met is True for met in states):
            group_state = "unlocked"
        elif all(met is False for met in states):
            group_state = "locked"
        else:
            group_state = "unknown"
        if group_state == "locked":
            overall = "locked"
        elif group_state == "unknown" and overall != "locked":
            overall = "unknown"
        labels.append({"label": " or ".join(group_labels), "state": group_state})
    return overall, labels


def extract_unlock_checklist(world) -> list:
    """Build the milestone checklist from game-table requirements and the loaded save.

    Each entry's state is `unlocked`, `locked`, or `unknown`; unknown means the save or game
    tables do not contain enough information to prove the requirement either way.
    """
    from melvor2sim import calculator

    reqs = calculator.Requirements(world.state)
    tables = {}
    unlocks = []
    for source in UNLOCK_SOURCES:
        table = source["table"]
        if table not in tables:
            try:
                tables[table] = calculator.objects(table)
            except Exception:
                tables[table] = {}
        objects = tables[table]
        obj = None
        if source.get("category"):
            obj = next(
                (candidate for candidate in objects.values()
                 if candidate.get("Category") == source["category"]),
                None,
            )
        elif source.get("id"):
            obj = objects.get(f"{calculator.NS}{source['id']}")
            if obj is None:
                obj = next(
                    (candidate for candidate in objects.values()
                     if short_id(candidate.get("Id", "")) == source["id"]),
                    None,
                )

        name = source["name"]
        if obj is None:
            unlocks.append({
                "id": source.get("id") or name,
                "name": name,
                "state": "unknown",
                "ok": False,
                "req": "Requirement data is unavailable in these game tables.",
                "requirements": [{
                    "label": "Requirement data is unavailable in these game tables.",
                    "state": "unknown",
                }],
            })
            continue

        object_name = extract_field(obj, "DisplayName", "Name", default="")
        if source.get("appendName") and object_name:
            name = f"{name}: {object_name}"
        field = source.get("requirementsField", "Requirements")
        state, requirements = evaluate_unlock_requirements(reqs, obj.get(field))
        unlocks.append({
            "id": short_id(obj.get("Id", source.get("id", name))),
            "name": name,
            "state": state,
            "ok": state == "unlocked",
            "req": " & ".join(group["label"] for group in requirements),
            "requirements": requirements,
        })
    return unlocks


def extract_live_actions(world, items_catalog: dict, warnings: list, unit_seconds: dict | None = None) -> list:
    """Extract all real actions enriched with melvor2sim's rates (see action_rates_json).

    `unit_seconds`, when given, is filled with each item's fastest active time to obtain one unit (seconds)."""
    unit_seconds = {} if unit_seconds is None else unit_seconds
    raw_actions = []
    actions_path = TABLES_DIR / "actions.json"
    if actions_path.exists():
        raw_actions = json.loads(actions_path.read_text(encoding="utf-8"))

    # Compute exact, sustainable chains for currently unlocked and future actions.
    live_by_key = {}
    summaries_by_key = {}
    gold_summaries_by_key = {}
    future_chain_rows_by_key = {}
    future_gold_summaries_by_key = {}
    from melvor2sim import calculator

    state = world.state
    bonuses = getattr(world, "bonuses", None)
    reqs = calculator.Requirements(state)
    if bonuses is not None:
        with contextlib.redirect_stdout(io.StringIO()):
            calc = calculator.Rates(state, bonuses, reqs)
            current_rates, current_passive, _ = calculator.action_rates(raw_actions, state, bonuses, reqs, calc)
            live_by_key = current_rates
            item_name = world.name
            price = world.price

            def chain_rows(rates, requirements, action_state):
                sources, best = chain_sources(rates, requirements)
                rows = {}
                for key, rate in rates.items():
                    if rate.get("converter"):
                        continue
                    row, _ = calculator.chain_row(
                        key, rates, best, sources, item_name, price, calculator.GOLD, state=action_state
                    )
                    if row:
                        rows[key] = row
                return rows

            # Every action gets the engine's rates: unlocked ones as the save stands, locked ones as if they
            # were unlocked now, with the save's bonuses, fed by the chains the save can already run. Passive
            # and quest actions get none, as in action_rates (a quest action exists only while its step runs).
            sources, best = chain_sources(current_rates, reqs)  # adds GP shop orders with item costs to the rates
            all_rates = dict(current_rates)
            for act in raw_actions:
                if (
                    act.get("key") in all_rates
                    or act.get("type") in calculator.PASSIVE_TYPES
                    or "Quest" in (act.get("category") or "")
                    or act.get("quest_gates")
                ):
                    continue
                try:
                    rate = calc.compute(act)
                except Exception:
                    rate = None
                if rate and rate.get("ms"):
                    rate.update(key=act["key"], skill=act["skill"], name=act["name"],
                                level_req=act.get("level_req") or 1, xp_split={act["skill"]: rate["xp"]})
                    all_rates[act["key"]] = rate
            summaries_by_key = action_summaries(all_rates, sources, best, price, state)
            gold_rates = {
                key: {**rate, "inputs": dict(rate["inputs"]), "outputs": dict(rate["outputs"])}
                for key, rate in current_rates.items()
            }
            gold_sources, gold_best = chain_sources(
                gold_rates, reqs, passive_rows=current_passive, passive_free=True
            )
            gold_supply = calculator.passive_supply_rates(current_passive)
            gold_summaries_by_key = action_summaries(
                gold_rates, gold_sources, gold_best, price, state, passive_supply=gold_supply
            )
            unit_seconds.update({
                normalize_item_id(item): ms / 1000.0
                for item, (ms, _) in best.items()
                if math.isfinite(ms)
            })

            planner_module = sys.modules[world.planner.__class__.__module__]
            max_level = planner_module.MAX_LEVEL
            future_state = copy.deepcopy(state)
            future_xp = planner_module.XP[max_level]
            for skill_info in future_state.get("skills", {}).values():
                skill_info["level"] = max_level
                skill_info["xp"] = max(float(skill_info.get("xp", 0) or 0), float(future_xp))
            future_reqs = calculator.Requirements(future_state)
            future_reqs.assume_unlocks = True
            future_rates, future_passive, _ = calculator.action_rates(
                raw_actions, future_state, bonuses, future_reqs
            )
            future_chain_rows_by_key = chain_rows(future_rates, future_reqs, future_state)
            future_gold_rates = {
                key: {**rate, "inputs": dict(rate["inputs"]), "outputs": dict(rate["outputs"])}
                for key, rate in future_rates.items()
            }
            future_gold_sources, future_gold_best = chain_sources(
                future_gold_rates, future_reqs, passive_rows=future_passive, passive_free=True
            )
            future_gold_supply = calculator.passive_supply_rates(future_passive)
            future_gold_summaries_by_key = action_summaries(
                future_gold_rates, future_gold_sources, future_gold_best, price, future_state,
                passive_supply=future_gold_supply,
            )

    # Also try world.game.view('best_gp') / ('best_xp') if available on sim_server.World
    game_views = {}
    if hasattr(world, "game") and hasattr(world.game, "view"):
        for view_name in ("gp", "best_gp", "xp", "best_xp", "skills"):
            try:
                v = world.game.view(view_name, {})
                if v:
                    game_views[view_name] = v
            except Exception:
                pass

    out_actions = []
    for act in raw_actions:
        if not isinstance(act, dict):
            continue
        skill = short_id(extract_field(act, "skill", default=""))
        if not skill:
            continue
        raw_id = str(extract_field(act, "id", "key", "action_id", default=""))
        action_key = str(extract_field(act, "key", default=""))
        name = str(extract_field(act, "name", default=short_id(raw_id)))
        lvl = int(extract_field(act, "level_req", "level", "req_level", default=1) or 1)
        xp = float(extract_field(act, "xp", "base_xp", "skill_xp", default=0) or 0)
        ms = float(extract_field(act, "interval_ms", "ms", "base_ms", default=0) or 0)
        interval = ms / 1000.0 if ms > 0 else float(extract_field(act, "interval", "seconds", default=3.0) or 3.0)
        hp = extract_field(act, "health", "hp", "max_health")

        # Normalize inputs & outputs
        inputs = []
        for inp in extract_field(act, "inputs", "ingredients", default=[]) or []:
            if isinstance(inp, dict):
                iid = extract_field(inp, "item", "id", "item_id")
                qty = float(extract_field(inp, "expected_qty", "qty", "quantity", "amount", default=1) or 1)
                if iid:
                    inputs.append({"item": normalize_item_id(iid), "qty": qty})

        outputs = extract_field(act, "outputs", "products", default=[]) or []
        output_item = None
        output_qty = 1.0
        if isinstance(outputs, list) and outputs:
            first_out = outputs[0]
            if isinstance(first_out, dict):
                oid = extract_field(first_out, "item", "id", "item_id")
                if oid:
                    output_item = normalize_item_id(oid)
                    raw_qty = float(extract_field(first_out, "qty", "quantity", "amount", default=1) or 1)
                    expected_qty = float(extract_field(
                        first_out, "expected_qty", "qty", "quantity", "amount", default=raw_qty
                    ) or raw_qty)
                    # Chance is a probability: an old table may still carry 2 for a guaranteed single roll.
                    output_qty = min(expected_qty, raw_qty) if raw_qty >= 0 else expected_qty

        # Match live rate & chain row if computed
        key_candidates = [action_key, raw_id, f"{skill}:{raw_id}", f"{skill}:{short_id(raw_id)}", (skill, raw_id), (skill, short_id(raw_id))]
        live_rate = next((live_by_key[k] for k in key_candidates if k in live_by_key), None)
        summary = next((summaries_by_key[k] for k in key_candidates if k in summaries_by_key), None)

        live_ms = extract_field(live_rate, "ms", "action_ms", "interval_ms") if isinstance(live_rate, dict) else None
        live_interval = float(live_ms) / 1000.0 if live_ms else interval
        live_xp = float(extract_field(live_rate, "xp", "skill_xp", default=xp) or xp) if isinstance(live_rate, dict) else xp
        live_xp_hr = None
        live_gp_hr = None

        if live_rate is not None and summary is not None and summary["missing"] is None:
            live_xp_hr = summary["self_xp_hr"]
            live_gp_hr = summary["net_gp_hr"]
        if live_xp_hr is None and live_interval > 0 and live_xp > 0:
            live_xp_hr = (live_xp / live_interval) * 3600.0

        gold_summary = next(
            (gold_summaries_by_key[k] for k in key_candidates if k in gold_summaries_by_key), None
        )
        future_gold_summary = next(
            (future_gold_summaries_by_key[k] for k in key_candidates if k in future_gold_summaries_by_key), None
        )
        future_chain_row = next(
            (future_chain_rows_by_key[k] for k in key_candidates if k in future_chain_rows_by_key), None
        )
        future_gp_hr = (
            extract_field(future_chain_row, "gp_hr", "gp_per_hr", "net_gp_hr")
            if isinstance(future_chain_row, dict)
            else None
        )

        risk_damage = None
        raw_extra = extract_field(act, "raw_extra", default={}) or {}
        if skill == "Thieving":
            risk_damage = extract_field(raw_extra, "Damage")
        elif skill == "Agility":
            obstacles = extract_field(raw_extra, "obstacles", default=[]) or []
            risk_damage = max(
                (extract_field(obstacle, "damage", default=0) or 0 for obstacle in obstacles if isinstance(obstacle, dict)),
                default=0,
            )
        unlock_requirements = []
        try:
            if reqs is not None:
                is_unlocked, missing, unknown = reqs.action(act)
                unlocked = bool(is_unlocked)
                unlock_requirements = list(dict.fromkeys(missing + unknown))
            else:
                unlocked = False
        except Exception:
            unlocked = False
        # The rate calculator only emits rows for actions that passed its
        # requirement checks. Keep that result authoritative if the raw-action
        # requirement shape differs from the normalized rate action.
        unlocked = unlocked or live_rate is not None

        out_actions.append({
            "id": f"{skill.lower()}_{normalize_item_id(raw_id or name)}",
            "rawId": raw_id,
            "actionKey": action_key,
            "skill": skill,
            "name": name,
            "level": lvl,
            "xp": round(live_xp, 3),
            "baseXp": xp,
            "interval": round(live_interval, 4),
            "hp": int(hp) if isinstance(hp, (int, float)) else None,
            "outputItem": output_item,
            "outputQty": output_qty,
            "inputs": inputs,
            "riskDamage": float(risk_damage) if isinstance(risk_damage, (int, float)) and risk_damage > 0 else None,
            "liveXpHr": round(float(live_xp_hr), 2) if isinstance(live_xp_hr, (int, float)) else None,
            "liveGpHr": round(float(live_gp_hr), 2) if isinstance(live_gp_hr, (int, float)) else None,
            "futureGpHr": round(float(future_gp_hr), 2) if isinstance(future_gp_hr, (int, float)) else None,
            "unlocked": unlocked,
            "unlockRequirements": unlock_requirements,
            "rates": action_rates_json(summary) if summary is not None else None,
            "goldRates": gold_rates_json(gold_summary),
            "futureGoldRates": gold_rates_json(future_gold_summary),
        })

    return out_actions


def chain_sources(rates, requirements, shop_purchases=None, passive_rows=(), passive_free=False):
    """The engine's zero-time sources (GP shop orders, bank, passive) and each item's fastest chain.

    Farmed/passive produce is finite and takes real growth time, so it isn't a free, unlimited ingredient in a
    sustained gold rate unless `passive_free` asks for the active-time view. GP is the engine's currency id
    (calculator.GOLD), whatever the save calls it."""
    from melvor2sim import calculator

    sources = calculator.zero_time_sources(
        requirements, calculator.GOLD, rates=rates, shop_purchases=shop_purchases,
        passive_rows=passive_rows, passive_free=passive_free,
    )
    best = calculator.solve_chains(rates, sources)
    if calculator.drop_unsourced_supplies(rates, best):
        best = calculator.solve_chains(rates, sources)
    return sources, best


def action_summaries(rates, sources, best, price, state, passive_supply=None):
    """The engine's action_summary for every action in `rates` (converters aside), from chain_sources."""
    from melvor2sim import calculator

    return {
        key: calculator.action_summary(
            key, rates, best, sources, price, calculator.GOLD, state=state, passive_supply=passive_supply
        )
        for key, rate in rates.items()
        if not rate.get("converter")
    }


def gold_rates_json(summary: dict | None) -> dict | None:
    """The two gold-rate views for a gold action: active play and continuous passive-limited supply."""
    if summary is None:
        return None

    def number(value):
        return round(value, 2) if isinstance(value, (int, float)) and math.isfinite(value) else None

    def items(d):
        out = {}
        for item, qty in (d or {}).items():
            key = normalize_item_id(item)
            out[key] = out.get(key, 0.0) + qty
        return out

    return {
        "activeGpHr": number(summary["active_gp_hr"]),
        "sustainedGpHr": number(summary["sustained_gp_hr"]),
        "activeCycleSec": number(summary["cycle_s"]),
        "netGpPerAction": number(summary["net_gp_per_action"]),
        "passiveInputs": items(summary["passive_inputs"]),
    }


def action_rates_json(summary: dict) -> dict:
    """An engine action_summary as the API's `rates` object: camelCase, seconds, the app's item ids.

    interval, xpPerAction, pureXpHr and grossGpPerAction describe one completion of the action alone;
    xpPerAction is the XP for the action's skill, xpPerSkill is the full per-skill split, and
    xpTotalPerAction is the sum across skills (combat gives XP in several). inputsPerAction is what one
    completion uses up (after the save's preservation). The rest cost the action
    with its full input chain from a standing start: selfSufficientXpHr, netGpPerAction, netGpHr,
    upstreamTimePerAction (seconds spent making the inputs), totalCycleSec, shopCostPerAction and
    rawPerAction (items bought or taken from passive sources per completion). Those are null, and
    `missingInput` names the item, when an input has no source."""
    def items(d):
        if d is None:
            return None
        out = {}
        for item, qty in d.items():
            key = normalize_item_id(item)
            out[key] = out.get(key, 0.0) + qty
        return out

    return {
        "interval": summary["interval_s"],
        "xpPerAction": summary["xp_per_action"],
        "xpPerSkill": summary.get("xp_per_skill") or {},
        "xpTotalPerAction": summary.get("xp_total_per_action", summary["xp_per_action"]),
        "pureXpHr": summary["pure_xp_hr"],
        "grossGpPerAction": summary["gross_gp_per_action"],
        "inputsPerAction": items(summary["inputs_per_action"]),
        "selfSufficientXpHr": summary["self_xp_hr"],
        "netGpPerAction": summary["net_gp_per_action"],
        "netGpHr": summary["net_gp_hr"],
        "upstreamTimePerAction": summary["upstream_s"],
        "totalCycleSec": summary["cycle_s"],
        "shopCostPerAction": summary["shop_cost_per_action"],
        "rawPerAction": items(summary["raw_per_action"]),
        "missingInput": normalize_item_id(summary["missing"]) if summary["missing"] else None,
    }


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
    setup = combat_setup(world, food_id)

    engine = world.engine(setup)
    area = engine.areas.get(area_id)
    enemy = engine.enemies.get(enemy_id)
    if not area or not enemy or enemy_id not in (area.get("Enemies") or []):
        return {"ok": False, "error": "That enemy is not in the selected area."}
    if engine.area_ok(area) is not True or not engine.enemy_playable(enemy):
        return {"ok": False, "error": "That area or enemy is not verified as unlocked in this save."}

    safety = extract_idle_safety(world, [], food_id)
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
        **pet_json(pet, remaining_xp),
        "stages": stages,
        "otherSkills": other_skills,
        "products": products[:25],
        "reachedLevel": int(extract_field(res, "reached", default=target) or current_level),
        "stuck": str(res["stuck"]) if res.get("stuck") else None,
        "rawKeys": list(res.keys()),
    }


def cmd_profile(world):
    from melvor2sim import calculator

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

    items_catalog = load_items_catalog(world)
    pets = calculator.objects("Pet")
    bonuses_by_skill, mastery_ranks = extract_bonuses_and_ranks(world, warnings)
    unit_seconds = {}
    actions = extract_live_actions(world, items_catalog, warnings, unit_seconds)
    try:
        safety = extract_idle_safety(world, actions, (world.state.get("food") or {}).get("food"))
    except Exception as ex:
        warnings.append(f"idle safety data unavailable: {ex}")
        safety = {"available": False, "reason": "Safety data could not be read from this save."}
    try:
        unlocks = extract_unlock_checklist(world)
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
        "xpTable": xp_table(),
        "plannerMaxLevel": planner_max_level(),
        UNIT_SECONDS: unit_seconds,
        SKILL_PETS: {sk: skill_pet(state, sk, pets) for sk in levels},
    }


# cmd_profile's private entries, which the server keeps for /afk and takes out of the profile response: each
# item's fastest active time to obtain one unit (seconds), and each skill's pet (skill_pet).
UNIT_SECONDS = "_unitSeconds"
SKILL_PETS = "_skillPets"
XP_TABLE_LEVELS = 120


def xp_table() -> list:
    """Total XP to reach each level, index = level (0 unused), from the engine, up to level 120."""
    from melvor2sim import planner

    return planner.xp_table(XP_TABLE_LEVELS)


def level_for_xp(table: list, xp: float) -> int:
    return max(1, bisect.bisect_right(table, xp, lo=1) - 1)


def cmd_rates(world, custom_actions: list) -> dict:
    """Engine rates for player-typed actions (dicts with id, name, skill, xp, interval in seconds, directGp),
    with the save's skill-wide bonuses. Returns {"ok": True, "rates": {id: rates}}."""
    from melvor2sim import calculator

    skills = {short_id(k).casefold(): short_id(k) for k in (world.state.get("skills") or {})}
    gold = calculator.GOLD
    out = {}
    for action in custom_actions:
        skill = skills.get(short_id(action["skill"]).casefold())
        if skill is None:
            raise UnknownSkill(f"Unknown skill: {action['skill']}")
        key = f"Custom/{action['id']}"
        rate = calculator.custom_rate(
            key, action.get("name") or action["id"], skill, float(action["xp"]),
            float(action["interval"]) * 1000.0, float(action.get("directGp") or 0), world.bonuses, gold,
        )
        rates = {key: rate}
        summary = calculator.action_summary(
            key, rates, calculator.solve_chains(rates, {}), {}, world.price, gold, state=world.state
        )
        out[action["id"]] = action_rates_json(summary)
    return {"ok": True, "rates": out}


def gold_rate_context(world, future=False):
    """(rates, sources, best, state, passive supply) for gold planning, current or max-level what-if.

    Passive Farming/Ranching produce is a free, zero-time ingredient for the active-time view; the supply
    map (one plot/animal per item) is what limits the sustained, continuous view.
    """
    from melvor2sim import calculator

    raw_actions = []
    actions_path = TABLES_DIR / "actions.json"
    if actions_path.exists():
        raw_actions = json.loads(actions_path.read_text(encoding="utf-8"))
    state = world.state
    bonuses = getattr(world, "bonuses", None)
    reqs = calculator.Requirements(state)
    calc = None if future else calculator.Rates(state, bonuses, reqs)
    if future:
        planner_module = sys.modules[world.planner.__class__.__module__]
        max_level = planner_module.MAX_LEVEL
        state = copy.deepcopy(state)
        future_xp = planner_module.XP[max_level]
        for info in state.get("skills", {}).values():
            info["level"] = max_level
            info["xp"] = max(float(info.get("xp", 0) or 0), float(future_xp))
        reqs = calculator.Requirements(state)
        reqs.assume_unlocks = True
    rates, passive, _ = calculator.action_rates(raw_actions, state, bonuses, reqs, calc)
    sources, best = chain_sources(rates, reqs, passive_rows=passive, passive_free=True)
    supply = calculator.passive_supply_rates(passive)
    return rates, sources, best, state, supply


def cmd_gold_plan(world, requests: list, target_gp: float, stock: dict, context_cache: dict | None = None) -> dict:
    """Target quantities and full resource paths for gold methods.

    `requests` are {key, future} engine action keys. `stock` is the caller's unprotected bank as
    engine item ids; it is used as free ingredients, never as a sale-value cost. The requested target
    is already the amount still to earn (the caller applies the gold-basis mode).
    """
    from melvor2sim import calculator

    gold = calculator.GOLD
    contexts = {} if context_cache is None else context_cache
    context_stocks = {}
    plans = {}

    def rnd(value, places=4):
        return round(value, places) if isinstance(value, (int, float)) and math.isfinite(value) else value

    def normalize_stock(raw, rates, sources):
        """The frontend's item catalog uses short ids (items.csv); engine chains use namespaced ids."""
        ids = set(sources)
        for rate in rates.values():
            ids.update(rate["inputs"])
            ids.update(rate["outputs"])
        by_short = {short_id(item): item for item in ids}
        out = {}
        for item, qty in (raw or {}).items():
            if not isinstance(qty, (int, float)) or qty <= 0:
                continue
            full = item if item in ids else by_short.get(short_id(item))
            if full:
                out[full] = out.get(full, 0.0) + qty
        return out

    for request in requests:
        key = request.get("key")
        future = bool(request.get("future"))
        if not key:
            continue
        if future not in contexts:
            contexts[future] = gold_rate_context(world, future)
        if future not in context_stocks:
            context_stocks[future] = normalize_stock(stock, contexts[future][0], contexts[future][1])
        rates, sources, best, state, passive_supply = contexts[future]
        available_stock = context_stocks[future]
        if key not in rates:
            plans[key] = None
            continue
        summary = calculator.action_summary(
            key, rates, best, sources, world.price, gold, state=state, passive_supply=passive_supply
        )
        probe = calculator.plan_action(
            key, rates, best, sources, world.price, gold, state=state, stock={}, quantity=1,
            item_name=world.name, use_final_stock=False,
        )
        if probe is None:
            plans[key] = None
            continue
        item = probe["item"]
        per_action = probe["item_per_action"] or 1.0
        net = summary["net_gp_per_action"]
        if not isinstance(net, (int, float)) or not math.isfinite(net):
            net = summary["gross_gp_per_action"] or 0.0
        if item:
            unit = world.price(item)
            if unit <= 0 and per_action:
                unit = net / per_action
        else:
            unit = summary["gross_gp_per_action"] or net
        if not isinstance(unit, (int, float)) or not math.isfinite(unit) or unit <= 0:
            plans[key] = None
            continue

        items_to_sell = int(math.ceil(target_gp / unit)) if target_gp > 0 else 0
        bank_final = min(float(available_stock.get(item, 0)), items_to_sell) if item else 0.0
        to_craft = max(0, items_to_sell - bank_final)
        plan = calculator.plan_action(
            key, rates, best, sources, world.price, gold, state=state, stock=available_stock,
            quantity=to_craft, item_name=world.name, use_final_stock=False,
        )
        if plan is None:
            plans[key] = None
            continue
        actions = plan["actions"]
        total_net = actions * net + bank_final * unit
        seconds = plan["seconds"]
        instant = seconds <= 0 and total_net > 0
        gp_hr = None if instant else (total_net / (seconds / 3600) if seconds > 0 else 0.0)
        if gp_hr is not None and not math.isfinite(gp_hr):
            instant, gp_hr = True, None
        sustained_seconds = seconds
        for step in plan["steps"]:
            if step["kind"] != "passive" or step["remaining"] <= 1e-9:
                continue
            supply = passive_supply.get(step["item"], 0.0)
            if supply <= 0:
                sustained_seconds = None
                break
            sustained_seconds = max(sustained_seconds, step["remaining"] / supply * 3600)
        sustained_gp_hr = 0.0
        if sustained_seconds is not None and total_net > 0:
            sustained_gp_hr = total_net / (sustained_seconds / 3600) if sustained_seconds > 0 else None
        sustained_instant = sustained_seconds == 0 and total_net > 0
        if sustained_gp_hr is not None and not math.isfinite(sustained_gp_hr):
            sustained_instant, sustained_gp_hr = True, None
        net_gp_hr = summary["net_gp_hr"]
        if not isinstance(net_gp_hr, (int, float)) or not math.isfinite(net_gp_hr):
            net_gp_hr = None
        steps = [
            {
                "key": step["key"],
                "name": step["name"],
                "skill": step["skill"],
                "kind": step["kind"],
                "item": step["item"],
                "itemName": step["item_name"],
                "required": rnd(step["required"]),
                "bankUsed": rnd(step["bank_used"]),
                "remaining": rnd(step["remaining"]),
                "completions": rnd(step["completions"]),
                "secondsEach": rnd(step["seconds_each"]),
                "seconds": rnd(step["seconds"]),
                "bonuses": step.get("bonuses", []),
                "final": step["final"],
            }
            for step in plan["steps"]
            if step["required"] > 1e-9 or step["bank_used"] > 1e-9
        ]
        plans[key] = {
            "key": key,
            "future": future,
            "item": item,
            "itemName": world.name(item) if item else None,
            "itemPerAction": rnd(per_action),
            "unitPrice": rnd(unit),
            "itemsToSell": items_to_sell,
            "fromBank": rnd(bank_final),
            "toCraft": rnd(to_craft),
            "actions": rnd(actions),
            "seconds": rnd(seconds),
            "activeSeconds": rnd(seconds),
            "sustainedSeconds": rnd(sustained_seconds) if sustained_seconds is not None else None,
            "instant": instant,
            "sustainedInstant": sustained_instant,
            "gpPerHour": rnd(gp_hr, 2) if gp_hr is not None else None,
            "activeGpHr": rnd(gp_hr, 2) if gp_hr is not None else None,
            "sustainedGpHr": rnd(sustained_gp_hr, 2) if sustained_gp_hr is not None else 0.0,
            "netGpHr": rnd(net_gp_hr, 2) if net_gp_hr is not None else None,
            "shopCost": rnd(plan["shop_cost"]),
            "steps": steps,
        }
    return {"ok": True, "plans": plans}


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
    table = profile.get("xpTable") or xp_table()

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
            inputs.append({"itemId": item, "name": name, "owned": owned, "neededForWindow": needed,
                           "depletionHrs": depletion_hrs})
        prep_hours = None
        if bottleneck and bottleneck["missing"] > 0 and bottleneck["itemId"] in unit_seconds:
            prep_hours = bottleneck["missing"] * unit_seconds[bottleneck["itemId"]] / 3600
        xp_per_skill = rates.get("xpPerSkill") or {}
        xp_per_action = xp_per_skill.get(action["skill"], 0) if xp_per_skill else rates["xpPerAction"]
        total_xp = actual * xp_per_action
        skill = levels.get(action["skill"]) or {}
        start_xp = float(skill.get("xp") or table[skill_level(action["skill"])])
        end_level = level_for_xp(table, start_xp + total_xp)
        return {
            "actionId": action["id"],
            "actionName": action["name"],
            "skill": action["skill"],
            "interval": interval,
            "windowActions": window_actions,
            "actualActions": actual,
            "actualHours": actual * interval / 3600,
            "bottleneck": bottleneck,
            "prepGatherHours": prep_hours,
            "inputs": inputs,
            "totalXp": total_xp,
            "startLevel": skill_level(action["skill"]),
            "endLevel": end_level,
            "levelsGained": max(0, end_level - skill_level(action["skill"])),
            "totalGp": actual * rates["grossGpPerAction"],
            **pet_json(skill_pets.get(action["skill"]), total_xp),
        }

    result = None
    if action_id == "auto":
        runs = [session(a) for a in options]
        survivors = [r for r in runs if r["bottleneck"] is None]
        result = max(survivors or runs, key=lambda r: r["totalXp"], default=None)
    else:
        action = next((a for a in options if a["id"] == action_id), None)
        if action is None:
            raise UnknownAction(f"Not an unlocked action in this save: {action_id}")
        result = session(action)
    return {
        "ok": True,
        "hours": hours,
        "auto": action_id == "auto",
        "options": [{"id": a["id"], "name": a["name"], "skill": a["skill"], "level": a["level"]} for a in options],
        "session": result,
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
    top = planner_max_level()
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
    world = _world_with_levels(world, levels)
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
    check_target(short_id(matched_skill), cur_lvl, int(target))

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
    pet = skill_pet(state, normalized_skill)
    bank_by_name = {
        world.name(item_id).casefold(): float(qty)
        for item_id, qty in (state.get("bank") or {}).items()
    }
    available_plan = normalize_plan_result(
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

            future_plan = normalize_plan_result(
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

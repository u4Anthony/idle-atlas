#!/usr/bin/env python3
"""
Dynamic Melvor Idle 2 engine bridge backed by vendor/melvor2sim.
Supports:
  --cmd profile --save <path.sav>
  --cmd plan    --save <path.sav> --skill Woodcutting --target 80 --mode self_sufficient
"""
import argparse
import contextlib
import csv
import io
import json
import os
import re
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
VENDOR_DIR = PROJECT_ROOT / "vendor" / "melvor2sim"
TABLES_DIR = VENDOR_DIR / "data" / "tables"

sys.path.insert(0, str(VENDOR_DIR))


def normalize_item_id(raw_id: str) -> str:
    name = str(raw_id).split(":")[-1].strip().lower()
    return re.sub(r"[\s\-]+", "_", name)


def short_id(raw_id: str) -> str:
    return str(raw_id).split(":")[-1].strip()


def extract_field(obj, *keys, default=None):
    for key in keys:
        if isinstance(obj, dict) and key in obj:
            return obj[key]
        if hasattr(obj, key):
            return getattr(obj, key)
    return default


def load_world(save_path: Path):
    """Initialize melvor2sim World pointed read-only at save_path."""
    os.chdir(VENDOR_DIR)
    import paths  # type: ignore

    resolved = save_path.resolve()
    paths.find_save = lambda cli=None: resolved

    # Suppress any progress prints from melvor2sim during initialization
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        import sim_server  # type: ignore

        world = sim_server.World()
    return world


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
    """Build normalized item_id -> { id, rawId, name, sell } from unpacked items.csv."""
    items = {}
    csv_path = TABLES_DIR / "items.csv"
    if csv_path.exists():
        with csv_path.open("r", encoding="utf-8", newline="") as f:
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
                }
    return items


def prettify_stat(stat: str) -> str:
    try:
        import boosters  # type: ignore

        return boosters.words(stat)
    except Exception:
        return re.sub(r"([a-z])([A-Z])", r"\1 \2", str(stat)).replace("_", " ").strip()


def extract_bonuses_and_ranks(world, warnings: list):
    import read_save  # type: ignore

    state = world.state
    objects_dir = TABLES_DIR / "objects"

    ranks = getattr(world, "ranks", None) or getattr(world, "mastery_ranks", None)
    if ranks is None:
        try:
            config = json.loads((TABLES_DIR / "entity_config.json").read_text(encoding="utf-8"))
            ranks = read_save.mastery_ranks(state, objects_dir, config)
        except Exception as ex:
            warnings.append(f"mastery_ranks fallback error: {ex}")
            ranks = {}

    raw_bonuses = getattr(world, "bonuses", None)
    if raw_bonuses is None:
        try:
            bonus_sources = json.loads((TABLES_DIR / "bonus_sources.json").read_text(encoding="utf-8"))
            raw_bonuses = read_save.active_bonuses(state, bonus_sources, ranks, objects_dir)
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
            sk = extract_field(row, "skill", "target_skill", "scope", default="Global")
            stat = extract_field(row, "stat", "modifier", "key", "bonus", default="bonus")
            val = extract_field(row, "value", "amount", "val", default=0)
            src = extract_field(row, "source_name", "source", "name", "from", default="")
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
                ranks_out[rk] = str(extract_field(r, "name", "rank", "title", default="None"))
            else:
                ranks_out[rk] = str(r)

    return bonuses_out, ranks_out


def extract_live_actions(world, items_catalog: dict, warnings: list) -> list:
    """Extract all real actions enriched with melvor2sim's live XP/hr, GP/hr & intervals."""
    raw_actions = []
    actions_path = TABLES_DIR / "actions.json"
    if actions_path.exists():
        raw_actions = json.loads(actions_path.read_text(encoding="utf-8"))

    # Pull live computed chain rows / rates from world or calculator
    live_by_key = {}
    try:
        # Check if world.game or world already exposes computed rates
        world_rates = getattr(world, "rates", None)
        if isinstance(world_rates, dict):
            live_by_key.update(world_rates)
    except Exception as ex:
        warnings.append(f"world.rates inspection warning: {ex}")

    # Also compute chain-solved GP/hr & XP/hr directly via calculator if not present
    chain_rows_by_key = {}
    try:
        import calculator  # type: ignore

        state = world.state
        bonuses = getattr(world, "bonuses", None)
        reqs = getattr(world, "reqs", None)
        if bonuses is not None and reqs is not None:
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rates = live_by_key or calculator.action_rates(raw_actions, state, bonuses, reqs)
                if isinstance(rates, dict):
                    live_by_key = rates
                    gold_key = next(
                        (k for k in (state.get("currencies") or {}) if short_id(k).lower() in ("gp", "gold")),
                        "GP",
                    )
                    sources = calculator.zero_time_sources(reqs, gold_key, rates=rates)
                    best = calculator.solve_chains(rates, sources)
                    item_name = {v["rawId"]: v["name"] for v in items_catalog.values()}
                    price = {v["rawId"]: v["sell"] for v in items_catalog.values()}
                    for key in rates.keys():
                        try:
                            row = calculator.chain_row(key, rates, best, sources, item_name, price, gold_key, state=state)
                            if row:
                                chain_rows_by_key[key] = row
                        except Exception:
                            pass
    except Exception as ex:
        warnings.append(f"calculator chain_row enrichment note: {ex}")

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
        name = str(extract_field(act, "name", default=short_id(raw_id)))
        lvl = int(extract_field(act, "level", "req_level", "level_req", default=1) or 1)
        xp = float(extract_field(act, "xp", "base_xp", "skill_xp", default=0) or 0)
        ms = float(extract_field(act, "interval_ms", "ms", "base_ms", default=0) or 0)
        interval = ms / 1000.0 if ms > 0 else float(extract_field(act, "interval", "seconds", default=3.0) or 3.0)
        hp = extract_field(act, "health", "hp", "max_health")

        # Normalize inputs & outputs
        inputs = []
        for inp in extract_field(act, "inputs", "ingredients", default=[]) or []:
            if isinstance(inp, dict):
                iid = extract_field(inp, "item", "id", "item_id")
                qty = float(extract_field(inp, "qty", "quantity", "amount", default=1) or 1)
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
                    output_qty = float(extract_field(first_out, "qty", "quantity", "amount", default=1) or 1)

        # Match live rate & chain row if computed
        key_candidates = [raw_id, f"{skill}:{raw_id}", f"{skill}:{short_id(raw_id)}", (skill, raw_id), (skill, short_id(raw_id))]
        live_rate = next((live_by_key[k] for k in key_candidates if k in live_by_key), None)
        chain_row = next((chain_rows_by_key[k] for k in key_candidates if k in chain_rows_by_key), None)

        live_ms = extract_field(live_rate, "ms", "action_ms", "interval_ms") if isinstance(live_rate, dict) else None
        live_interval = float(live_ms) / 1000.0 if live_ms else interval
        live_xp = float(extract_field(live_rate, "xp", "skill_xp", default=xp) or xp) if isinstance(live_rate, dict) else xp
        live_xp_hr = None
        live_gp_hr = None

        if isinstance(chain_row, dict):
            live_xp_hr = extract_field(chain_row, "xp_hr", "xp_per_hr", "skill_xp_hr", "target_xp_hr")
            live_gp_hr = extract_field(chain_row, "gp_hr", "gp_per_hr", "net_gp_hr")
        if live_xp_hr is None and live_interval > 0 and live_xp > 0:
            live_xp_hr = (live_xp / live_interval) * 3600.0
        if live_gp_hr is None and output_item and output_item in items_catalog and live_interval > 0:
            live_gp_hr = (items_catalog[output_item]["sell"] * output_qty / live_interval) * 3600.0

        out_actions.append({
            "id": f"{skill.lower()}_{normalize_item_id(raw_id or name)}",
            "rawId": raw_id,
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
            "liveXpHr": round(float(live_xp_hr), 2) if isinstance(live_xp_hr, (int, float)) else None,
            "liveGpHr": round(float(live_gp_hr), 2) if isinstance(live_gp_hr, (int, float)) else None,
            "unlocked": live_rate is not None,
        })

    return out_actions


def normalize_plan_result(res: dict, skill: str, target: int, current_level: int, current_xp: float) -> dict:
    """Normalize melvor2sim Planner.plan() output into a stable React schema."""
    if not isinstance(res, dict):
        return {"ok": False, "error": "Unexpected plan output"}
    if res.get("error"):
        return {"ok": False, "error": str(res["error"])}

    raw_steps = extract_field(res, "steps", "stages", "segments", "plan", default=[]) or []
    stages = []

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
        if xp_gain is None and xp_hr is not None and hrs > 0:
            xp_gain = float(xp_hr) * hrs
        if xp_hr is None and xp_gain is not None and hrs > 0:
            xp_hr = float(xp_gain) / hrs

        actions_cnt = extract_field(st, "actions", "count", "n", "qty", "completions", default=0)
        name = extract_field(st, "name", "action_name", "label", "action", "title", default="Action")

        # Optional multi-step chain breakdown (e.g. mine -> smelt -> smith)
        chain_items = []
        raw_chain = extract_field(st, "chain", "substeps", "breakdown", "tasks", "items", default=[])
        if isinstance(raw_chain, list):
            for c in raw_chain:
                if isinstance(c, dict):
                    cname = extract_field(c, "name", "action", "label", "item", default="")
                    cqty = extract_field(c, "count", "actions", "qty", "n", "made")
                    chrs = extract_field(c, "hours", "time_h")
                    if chrs is None and extract_field(c, "ms") is not None:
                        chrs = float(extract_field(c, "ms")) / 3600000.0
                    cskill = extract_field(c, "skill", default="")
                    if cname:
                        chain_items.append({
                            "name": str(cname),
                            "skill": short_id(cskill) if cskill else "",
                            "count": float(cqty) if isinstance(cqty, (int, float)) else None,
                            "hours": float(chrs) if isinstance(chrs, (int, float)) else None,
                        })
                elif isinstance(c, str):
                    chain_items.append({"name": c, "skill": "", "count": None, "hours": None})

        stages.append({
            "fromLvl": int(from_lvl) if isinstance(from_lvl, (int, float)) else current_level,
            "toLvl": int(to_lvl) if isinstance(to_lvl, (int, float)) else target,
            "actionName": str(name),
            "xp": float(xp_gain or 0.0),
            "actions": float(actions_cnt or 0.0),
            "hours": hrs,
            "xpHr": float(xp_hr or 0.0),
            "gpHr": float(extract_field(st, "gp_hr", "gp_per_hr", default=0) or 0),
            "chain": chain_items,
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

    # Secondary skills trained along the way
    other_skills = []
    raw_other = extract_field(res, "other_skills", "side_skills", "extra_xp", "skill_xp", default={})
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
                    other_skills.append({
                        "skill": sk,
                        "xp": float(extract_field(entry, "xp", "gained", default=0) or 0),
                        "fromLvl": extract_field(entry, "from", "from_level", "start"),
                        "toLvl": extract_field(entry, "to", "to_level", "end"),
                    })

    # Leftover outputs / products
    products = []
    raw_prod = extract_field(res, "products", "outputs", "items", "leftover", default={})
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
        "stages": stages,
        "otherSkills": other_skills,
        "products": products[:25],
        "rawKeys": list(res.keys()),
    }


def cmd_profile(save_path: Path):
    warnings = []
    world = load_world(save_path)
    state = world.state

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
    bonuses_by_skill, mastery_ranks = extract_bonuses_and_ranks(world, warnings)
    actions = extract_live_actions(world, items_catalog, warnings)

    # Ensure every owned bank item exists in items_catalog
    for norm_id in bank.keys():
        if norm_id not in items_catalog:
            items_catalog[norm_id] = {
                "id": norm_id,
                "rawId": norm_id,
                "name": norm_id.replace("_", " ").title(),
                "sell": 0,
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
        "bonusesBySkill": bonuses_by_skill,
        "masteryRanks": mastery_ranks,
        "warnings": warnings,
    }


def cmd_plan(save_path: Path, skill: str, target: int, mode: str):
    world = load_world(save_path)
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

    # Attach worn combat loadout automatically if planning a combat skill
    combat_skills = {"attack", "strength", "defence", "hitpoints", "ranged", "magic", "prayer", "slayer"}
    setup = None
    if short_id(matched_skill).lower() in combat_skills:
        pinit = world.planner_init()
        loadouts = pinit.get("loadouts") or []
        worn = next((l for l in loadouts if l.get("worn")), loadouts[0] if loadouts else None)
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

    sk_info = (state.get("skills") or {}).get(short_id(matched_skill)) or {}
    cur_lvl = int(sk_info.get("level", 1)) if isinstance(sk_info, dict) else 1
    cur_xp = float(sk_info.get("xp", 0)) if isinstance(sk_info, dict) else 0.0

    return normalize_plan_result(res, short_id(matched_skill), int(target), cur_lvl, cur_xp)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cmd", choices=["profile", "plan"], required=True)
    parser.add_argument("--save", required=True)
    parser.add_argument("--skill", default="Woodcutting")
    parser.add_argument("--target", type=int, default=80)
    parser.add_argument("--mode", default="self_sufficient")
    parser.add_argument("--raw", action="store_true")
    args = parser.parse_args()

    save_path = Path(args.save)
    if args.cmd == "profile":
        out = cmd_profile(save_path)
    else:
        if args.raw:
            world = load_world(save_path)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                out = world.planner.plan(args.skill, args.target, use_bank=(args.mode == "bank_first"))
        else:
            out = cmd_plan(save_path, args.skill, args.target, args.mode)

    print(json.dumps(out, default=str))


if __name__ == "__main__":
    main()
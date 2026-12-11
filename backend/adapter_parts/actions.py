import contextlib
import copy
import io
import json
import math
import sys

from .common import TABLES_DIR as DEFAULT_TABLES_DIR, extract_field, normalize_item_id, short_id


def _facade():
    from backend import adapter
    return adapter


def extract_live_actions(
    world,
    items_catalog: dict,
    warnings: list,
    unit_seconds: dict | None = None,
    tables_dir=None,
) -> list:
    """Extract all real actions enriched with melvor2sim's rates (see action_rates_json).

    `unit_seconds`, when given, is filled with each item's fastest active time to obtain one unit (seconds)."""
    unit_seconds = {} if unit_seconds is None else unit_seconds
    raw_actions = []
    if tables_dir is None:
        tables_dir = DEFAULT_TABLES_DIR
    actions_path = tables_dir / "actions.json"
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
                sources, best = _facade().chain_sources(rates, requirements)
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
            sources, best = _facade().chain_sources(current_rates, reqs)  # adds GP shop orders with item costs to the rates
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
            summaries_by_key = _facade().action_summaries(all_rates, sources, best, price, state)
            gold_rates = {
                key: {**rate, "inputs": dict(rate["inputs"]), "outputs": dict(rate["outputs"])}
                for key, rate in current_rates.items()
            }
            gold_sources, gold_best = _facade().chain_sources(
                gold_rates, reqs, passive_rows=current_passive, passive_free=True
            )
            gold_supply = calculator.passive_supply_rates(current_passive)
            gold_summaries_by_key = _facade().action_summaries(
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
            future_gold_sources, future_gold_best = _facade().chain_sources(
                future_gold_rates, future_reqs, passive_rows=future_passive, passive_free=True
            )
            future_gold_supply = calculator.passive_supply_rates(future_passive)
            future_gold_summaries_by_key = _facade().action_summaries(
                future_gold_rates, future_gold_sources, future_gold_best, price, future_state,
                passive_supply=future_gold_supply,
            )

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
            "rates": _facade().action_rates_json(summary) if summary is not None else None,
            "goldRates": _facade().gold_rates_json(gold_summary),
            "futureGoldRates": _facade().gold_rates_json(future_gold_summary),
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

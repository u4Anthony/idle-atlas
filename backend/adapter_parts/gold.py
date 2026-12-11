import copy
import json
import math
import sys

from .common import TABLES_DIR as DEFAULT_TABLES_DIR, short_id


def _facade():
    from backend import adapter
    return adapter


def gold_rate_context(world, future=False, tables_dir=None):
    """(rates, sources, best, state, passive supply) for gold planning, current or max-level what-if.

    Passive Farming/Ranching produce is a free, zero-time ingredient for the active-time view; the supply
    map (one plot/animal per item) is what limits the sustained, continuous view.
    """
    from melvor2sim import calculator

    if tables_dir is None:
        tables_dir = DEFAULT_TABLES_DIR
    raw_actions = []
    actions_path = tables_dir / "actions.json"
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
    sources, best = _facade().chain_sources(rates, reqs, passive_rows=passive, passive_free=True)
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
            contexts[future] = _facade().gold_rate_context(world, future)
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

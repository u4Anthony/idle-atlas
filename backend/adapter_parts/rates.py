import math

from .common import normalize_item_id, short_id


def _facade():
    from backend import adapter
    return adapter


def _custom_item_map(entries, item_ids):
    """{item, qty} rows from the app to {engine item id: quantity per action}."""
    out = {}
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        try:
            qty = float(entry.get("qty", 0))
        except (TypeError, ValueError):
            continue
        if not math.isfinite(qty) or qty < 0:
            continue
        app_id = normalize_item_id(entry.get("item", ""))
        if not app_id:
            continue
        item_id = item_ids.get(app_id, app_id)
        out[item_id] = out.get(item_id, 0.0) + qty
    return out


def cmd_rates(world, custom_actions: list) -> dict:
    """Engine rates for player-typed actions.

    Each action's inputs and outputs are item quantities per completion, mapped from the app's normalized
    item ids to the engine's ids. Returns {"ok": True, "rates": {id: rates}}.
    """
    from melvor2sim import calculator

    skills = {short_id(k).casefold(): short_id(k) for k in (world.state.get("skills") or {})}
    item_ids = {normalize_item_id(item_id): item_id for item_id in (getattr(world, "items", None) or {})}
    gold = calculator.GOLD
    out = {}
    for action in custom_actions:
        skill = skills.get(short_id(action["skill"]).casefold())
        if skill is None:
            raise _facade().UnknownSkill(f"Unknown skill: {action['skill']}")
        key = f"Custom/{action['id']}"
        inputs = _custom_item_map(action.get("inputs"), item_ids)
        outputs = _custom_item_map(action.get("outputs"), item_ids)
        rate = calculator.custom_rate(
            key, action.get("name") or action["id"], skill, float(action["xp"]),
            float(action["interval"]) * 1000.0, float(action.get("directGp") or 0), world.bonuses, gold,
            inputs=inputs, outputs=outputs,
        )
        rates = {key: rate}
        summary = calculator.action_summary(
            key, rates, calculator.solve_chains(rates, {}), {}, world.price, gold, state=world.state
        )
        out[action["id"]] = _facade().action_rates_json(summary)
    return {"ok": True, "rates": out}

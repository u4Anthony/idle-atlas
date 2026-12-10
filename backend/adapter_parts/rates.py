from .common import short_id


def _facade():
    from backend import adapter
    return adapter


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
            raise _facade().UnknownSkill(f"Unknown skill: {action['skill']}")
        key = f"Custom/{action['id']}"
        rate = calculator.custom_rate(
            key, action.get("name") or action["id"], skill, float(action["xp"]),
            float(action["interval"]) * 1000.0, float(action.get("directGp") or 0), world.bonuses, gold,
        )
        rates = {key: rate}
        summary = calculator.action_summary(
            key, rates, calculator.solve_chains(rates, {}), {}, world.price, gold, state=world.state
        )
        out[action["id"]] = _facade().action_rates_json(summary)
    return {"ok": True, "rates": out}

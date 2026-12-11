import json

from .common import extract_field, prettify_stat, short_id


def extract_bonuses_and_ranks(world, warnings: list, tables_dir):
    from melvor2sim import read_save

    state = world.state
    objects_dir = tables_dir / "objects"

    ranks = (
        getattr(world, "ranks", None)
        or getattr(world, "mastery_ranks", None)
        or state.get("mastery_ranks")
    )
    if ranks is None:
        try:
            config = json.loads((tables_dir / "entity_config.json").read_text(encoding="utf-8"))
            ranks = read_save.mastery_ranks(state, objects_dir, config)
        except Exception as ex:
            warnings.append(f"mastery_ranks fallback error: {ex}")
            ranks = {}

    # World.bonuses is a calculator wrapper; World.active holds the source rows.
    raw_bonuses = getattr(world, "active", None)
    if not isinstance(raw_bonuses, (list, dict)):
        try:
            bonus_sources = json.loads((tables_dir / "bonus_sources.json").read_text(encoding="utf-8"))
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

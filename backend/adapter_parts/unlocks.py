from .common import UNLOCK_SOURCES, extract_field, short_id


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

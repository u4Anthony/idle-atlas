import csv
import re
from collections import OrderedDict

from melvor2sim import paths

TABLES_DIR = paths.TABLES
UNIT_SECONDS = "_unitSeconds"
SKILL_PETS = "_skillPets"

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

_ITEMS_CATALOG_CACHE = OrderedDict()
_ITEMS_CATALOG_CACHE_SIZE = 4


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


def load_items_catalog(world, tables_dir) -> dict:
    """Build normalized item_id -> { id, rawId, name, sell, capabilities } from unpacked items.csv.

    Cached by the CSV path and its mtime/size so repeated profiles do not re-read the catalog.
    """
    csv_path = tables_dir / "items.csv"
    try:
        stat = csv_path.stat()
        signature = (str(csv_path), stat.st_mtime_ns, stat.st_size)
    except OSError:
        signature = (str(csv_path), None, None)
    cached = _ITEMS_CATALOG_CACHE.get(signature)
    if cached is not None:
        _ITEMS_CATALOG_CACHE.move_to_end(signature)
        return cached

    items = {}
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
    _ITEMS_CATALOG_CACHE[signature] = items
    _ITEMS_CATALOG_CACHE.move_to_end(signature)
    while len(_ITEMS_CATALOG_CACHE) > _ITEMS_CATALOG_CACHE_SIZE:
        _ITEMS_CATALOG_CACHE.popitem(last=False)
    return items


def prettify_stat(stat: str) -> str:
    try:
        from melvor2sim import boosters

        return boosters.words(stat)
    except Exception:
        return re.sub(r"([a-z])([A-Z])", r"\1 \2", str(stat)).replace("_", " ").strip()

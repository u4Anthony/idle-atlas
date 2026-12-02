#!/usr/bin/env python3
"""
Read-only adapter bridging vendor/melvor2sim/read_save.py to Vite's /api/melvor/profile endpoint.
Outputs normalized JSON: { decoderMode, saveVersion, gp, levels, bank }
"""
import json
import re
import sys
from pathlib import Path

VENDOR_DIR = Path(__file__).resolve().parent.parent / "vendor" / "melvor2sim"
sys.path.insert(0, str(VENDOR_DIR))

import read_save  # type: ignore


def normalize_item_id(raw_id: str) -> str:
    """Convert 'melvor2:Normal_Logs' or 'Normal Logs' -> 'normal_logs'."""
    name = str(raw_id).split(":")[-1].strip().lower()
    return re.sub(r"[\s\-]+", "_", name)


def normalize_skill_name(raw_name: str) -> str:
    """Convert 'melvor2:Woodcutting' -> 'Woodcutting'."""
    return str(raw_name).split(":")[-1].strip()


def extract_field(obj, *keys, default=None):
    for key in keys:
        if isinstance(obj, dict) and key in obj:
            return obj[key]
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
                norm = str(k).split(":")[-1].strip().lower()
                if norm in ("gp", "gold", "coins"):
                    if isinstance(v, (int, float)):
                        return int(v)
                    if isinstance(v, dict):
                        amt = extract_field(v, "amount", "qty", "quantity", "value", "gp")
                        if isinstance(amt, (int, float)):
                            return int(amt)
        elif isinstance(currencies, list):
            for entry in currencies:
                cid = str(
                    extract_field(entry, "id", "name", "currency", default="")
                ).split(":")[-1].strip().lower()
                if cid in ("gp", "gold", "coins"):
                    amt = extract_field(entry, "amount", "qty", "quantity", "value")
                    if isinstance(amt, (int, float)):
                        return int(amt)
    return 0


def collect_bank_entries(node, bank_out: dict):
    if isinstance(node, dict):
        item_id = extract_field(node, "id", "item_id", "item", "itemId", "name")
        qty = extract_field(node, "qty", "quantity", "count", "amount")
        if item_id is not None and isinstance(qty, (int, float)):
            key = normalize_item_id(item_id)
            bank_out[key] = bank_out.get(key, 0) + int(qty)
            return

        for subkey in ("items", "tabs", "slots", "bank_items"):
            if subkey in node:
                collect_bank_entries(node[subkey], bank_out)
                return

        for k, v in node.items():
            if isinstance(v, (int, float)):
                key = normalize_item_id(k)
                bank_out[key] = bank_out.get(key, 0) + int(v)
            elif isinstance(v, dict):
                sub_qty = extract_field(v, "qty", "quantity", "count", "amount")
                if isinstance(sub_qty, (int, float)):
                    key = normalize_item_id(k)
                    bank_out[key] = bank_out.get(key, 0) + int(sub_qty)
                else:
                    collect_bank_entries(v, bank_out)
            elif isinstance(v, list):
                collect_bank_entries(v, bank_out)
    elif isinstance(node, list):
        for entry in node:
            collect_bank_entries(entry, bank_out)


def normalize_payload(raw) -> dict:
    header = extract_field(raw, "header", default={}) or {}
    version = extract_field(
        raw,
        "version",
        "save_version",
        "saveVersion",
        default=extract_field(header, "version", "save_version", "saveVersion"),
    )

    raw_skills = extract_field(raw, "skills", "levels", "skill_levels", default={}) or {}
    levels = {}
    if isinstance(raw_skills, dict):
        for k, v in raw_skills.items():
            sk = normalize_skill_name(k)
            if isinstance(v, (int, float)):
                levels[sk] = int(v)
            elif isinstance(v, dict):
                lvl = extract_field(v, "level", "lvl")
                xp = extract_field(v, "xp", "exp", "experience")
                if lvl is not None or xp is not None:
                    levels[sk] = {
                        **({"level": int(lvl)} if lvl is not None else {}),
                        **({"xp": int(xp)} if xp is not None else {}),
                    }

    raw_bank = extract_field(raw, "bank", "items", "inventory", default={}) or {}
    bank = {}
    collect_bank_entries(raw_bank, bank)

    return {
        "decoderMode": "melvor2sim-read_save",
        "saveVersion": version,
        "gp": extract_gp(raw) if isinstance(raw, dict) else 0,
        "levels": levels,
        "bank": bank,
    }


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: decode_save.py <path-to-save.sav> [--raw]")

    save_path = Path(sys.argv[1])
    raw = read_save.parse_save(save_path)

    if "--raw" in sys.argv[2:]:
        print(json.dumps(raw, indent=2, default=str))
        return

    print(json.dumps(normalize_payload(raw)))


if __name__ == "__main__":
    main()
"""Save bank v31/v32/v33 regression tests using synthetic, non-personal fixtures.

Run with the package installed (pip install -e engine): python -m unittest discover -s engine/melvor2sim/tests -v
"""
import struct
import tempfile
import unittest
from pathlib import Path

import brotli

from melvor2sim.read_save import Reader, d_bank, parse_save


def i32(value):
    return struct.pack("<i", value)


def i64(value):
    return struct.pack("<q", value)


def text(value):
    encoded = value.encode("utf-8")
    length = len(encoded)
    prefix = bytearray()
    while length >= 128:
        prefix.append((length & 0x7F) | 0x80)
        length >>= 7
    prefix.append(length)
    return bytes(prefix) + encoded


def region(payload):
    return i32(len(payload)) + payload


def tab(name, items, version):
    # Three stack limits and two configuration flags.
    data = bytearray(i32(99) + i32(999) + i32(9999) + b"\x00\x01")
    data.extend(i32(len(items)))
    for item_id, quantity in items:
        data.extend(i32(quantity) + b"\x00\x00" + text(item_id))
    data.extend(text(name))
    data.extend(i32(0))  # no bank tags in this synthetic fixture
    if version >= 32:
        data.extend(b"\x01")  # extra per-tab flag
    return bytes(data)


def bank_payload(version, tabs, trailing=b""):
    return i32(0) + i32(len(tabs)) + b"".join(
        tab(name, items, version) for name, items in tabs
    ) + trailing


def tab_assignments(entries):
    """The trailing v33 bank section that maps each item to its tab index."""
    data = bytearray(i32(0) + i32(len(entries)))
    for item_id, tab_index in entries:
        data.extend(i32(tab_index) + text(item_id))
    return bytes(data) + b"\x00" * 15


def save_bytes(version, components):
    header = bytearray(i32(version) + b"\x00" * 16)
    header.extend(text("Test") + text("Test"))
    header.extend(i64(0))  # timestamp
    header.extend(text("") + text("") + text("") + text(""))
    header.extend(i32(0) + i64(0) + i64(0) + b"\x00")

    body = bytearray(i32(len(components)))
    for entity_name, entity_components in components.items():
        entity = bytearray(i32(len(entity_components)))
        for component_name, payload in entity_components.items():
            entity.extend(text(component_name) + region(payload))
        body.extend(text(entity_name) + region(bytes(entity)))
    return bytes(header + body)


class BankVersionTests(unittest.TestCase):
    def test_v31_two_tabs(self):
        payload = bank_payload(31, [("Materials", [("MelvorBase:Copper_Ore", 100)]),
                                    ("Food", [("MelvorBase:Shrimp", 20)])])
        reader = Reader(payload)
        result = d_bank(reader, 31)
        self.assertEqual([t["label"] for t in result], ["Materials", "Food"])
        self.assertEqual([t["stacks"][0]["qty"] for t in result], [100, 20])
        self.assertEqual(reader.left, 0)

    def test_v32_two_tabs(self):
        payload = bank_payload(32, [("Materials", [("MelvorBase:Copper_Ore", 100)]),
                                    ("Food", [("MelvorBase:Shrimp", 20)])])
        reader = Reader(payload)
        result = d_bank(reader, 32)
        self.assertEqual([t["label"] for t in result], ["Materials", "Food"])
        self.assertEqual([t["stacks"][0]["qty"] for t in result], [100, 20])
        self.assertEqual(reader.left, 0)

    def test_v32_empty_bank(self):
        reader = Reader(bank_payload(32, []))
        self.assertEqual(d_bank(reader, 32), [])
        self.assertEqual(reader.left, 0)

    def test_v32_single_tab(self):
        reader = Reader(bank_payload(32, [("Tab", [])]))
        self.assertEqual(len(d_bank(reader, 32)), 1)
        self.assertEqual(reader.left, 0)

    def test_v33_two_tabs_and_trailing_assignment_section(self):
        trailing = tab_assignments([
            ("MelvorBase:Copper_Ore", 0),
            ("MelvorBase:Shrimp", 1),
        ])
        payload = bank_payload(33, [("Materials", [("MelvorBase:Copper_Ore", 100)]),
                                    ("Food", [("MelvorBase:Shrimp", 20)])], trailing)
        reader = Reader(payload)
        result = d_bank(reader, 33)
        self.assertEqual([t["label"] for t in result], ["Materials", "Food"])
        self.assertEqual([t["stacks"][0]["qty"] for t in result], [100, 20])
        self.assertEqual(reader.left, len(trailing))

    def test_v33_parse_has_no_version_warning(self):
        tabs = [("Materials", [("MelvorBase:Copper_Ore", 100)]),
                ("Food", [("MelvorBase:Shrimp", 20)])]
        trailing = tab_assignments([
            ("MelvorBase:Copper_Ore", 0),
            ("MelvorBase:Shrimp", 1),
        ])
        payload = bank_payload(33, tabs, trailing)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "save_test.sav"
            path.write_bytes(brotli.compress(save_bytes(33, {"Bank": {"Inventory": payload}})))
            state = parse_save(path)
        self.assertEqual(state["warnings"], [])
        self.assertEqual(state["bank"], {
            "MelvorBase:Copper_Ore": 100,
            "MelvorBase:Shrimp": 20,
        })
        self.assertEqual([t["label"] for t in state["bank_tabs"]], ["Materials", "Food"])

    def test_future_versions_still_warn(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "save_test.sav"
            path.write_bytes(brotli.compress(save_bytes(34, {})))
            state = parse_save(path)
        self.assertEqual(state["warnings"], [
            "save version 34 not in [31, 32, 33]; layouts may have changed",
        ])


if __name__ == "__main__":
    unittest.main()

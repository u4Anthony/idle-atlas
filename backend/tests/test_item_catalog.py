"""The item catalog exposes the game CSV's capabilities for bank category filters."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from backend import adapter


class ItemCatalogTests(unittest.TestCase):
    def test_capabilities_are_parsed_from_items_csv(self):
        with tempfile.TemporaryDirectory() as tmp:
            tables = Path(tmp)
            (tables / "items.csv").write_text(
                "id,name,sell_price,capabilities\n"
                "MelvorBase:NormalLog,Normal Log,3,\n"
                'MelvorBase:Fists,Fists,0,"Equipment,Weapon"\n',
                encoding="utf-8",
            )
            with mock.patch.object(adapter, "TABLES_DIR", tables):
                items = adapter.load_items_catalog(None)

        self.assertEqual(items["normallog"]["capabilities"], [])
        self.assertEqual(items["fists"]["capabilities"], ["Equipment", "Weapon"])
        self.assertEqual(items["fists"]["sell"], 0)


if __name__ == "__main__":
    unittest.main()

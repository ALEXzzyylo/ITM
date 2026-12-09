import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import itm.app as app_module
from itm.app import _rebase_scan_result, _rebase_value, _rebase_vanilla_value, resolve_vanilla_source
from itm.catalog import AssetRecord, VanillaCatalog
from itm.scanner import ScanResult


class MigrationTests(unittest.TestCase):
    def test_startup_does_not_claim_unconfigured_local_vanilla_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "vanilla_resources").mkdir()
            config = root / "last_config.json"
            config.write_text(json.dumps({"vanilla_dir": str(root / "vanilla_resources")}), encoding="utf-8")
            with mock.patch.multiple(
                app_module,
                DATA_DIR=root,
                CONFIG_PATH=config,
                CACHE_PATH=root / "scan_cache.json",
                SELECTION_PATH=root / "selection_cache.json",
            ):
                state = app_module.AppState()
                self.assertIsNone(state.vanilla_dir)

    def test_startup_keeps_configured_valid_local_vanilla_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            vanilla = root / "vanilla_resources"
            (vanilla / "resources" / "gfx").mkdir(parents=True)
            config = root / "last_config.json"
            config.write_text(json.dumps({"vanilla_dir": str(vanilla)}), encoding="utf-8")
            with mock.patch.multiple(
                app_module,
                DATA_DIR=root,
                CONFIG_PATH=config,
                CACHE_PATH=root / "scan_cache.json",
                SELECTION_PATH=root / "selection_cache.json",
            ):
                state = app_module.AppState()
                self.assertEqual(state.vanilla_dir, vanilla)

    def test_missing_vanilla_path_stays_unconfigured(self):
        self.assertIsNone(resolve_vanilla_source(""))

    def test_rebases_nested_cache_paths(self):
        old = Path(r"C:\old\vanilla_resources")
        new = Path(r"E:\portable\data\vanilla_resources")
        value = {
            "vanilla_dir": str(old),
            "groups": [{"sources": [{"file": str(old / "resources" / "gfx" / "a.png")}]}],
        }

        result = _rebase_value(value, old, new)

        self.assertEqual(result["vanilla_dir"], str(new))
        self.assertEqual(result["groups"][0]["sources"][0]["file"], str(new / "resources" / "gfx" / "a.png"))

    def test_rebases_vanilla_paths_when_cache_header_is_already_new(self):
        old = Path(r"C:\old\itm\data\vanilla_resources")
        new = Path(r"E:\portable\data\vanilla_resources")
        value = {
            "vanilla_dir": str(new),
            "groups": [{"sources": [{"file": str(old / "resources" / "gfx" / "a.png")}]}],
        }

        result = _rebase_vanilla_value(value, new)

        self.assertEqual(result["groups"][0]["sources"][0]["file"], str(new / "resources" / "gfx" / "a.png"))

    def test_rebases_previous_scan_result_before_rescan(self):
        old = Path(r"C:\old\itm\data\vanilla_resources")
        new = Path(r"E:\portable\data\vanilla_resources")
        result = ScanResult(
            mods_dir="mods",
            game_dir="game",
            groups=[{"slots": [{"path": "gfx/a.png", "sources": [{"file": str(old / "resources" / "gfx" / "a.png")}]}]}],
            file_cache={str(old / "resources" / "gfx" / "a.png"): {"hash": "x"}},
        )

        _rebase_scan_result(result, new)

        self.assertEqual(result.groups[0]["slots"][0]["sources"][0]["file"], str(new / "resources" / "gfx" / "a.png"))
        self.assertIn(str(new / "resources" / "gfx" / "a.png"), result.file_cache)
        self.assertIn("gfx/a.png", result.slots_by_path)

    def test_rebases_catalog_absolute_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            catalog = VanillaCatalog(Path(tmp) / "catalog.db")
            old = Path(tmp) / "old"
            new = Path(tmp) / "new"
            catalog.add(
                AssetRecord(
                    path="gfx/a.png",
                    category="Other",
                    group_key="other:a",
                    display_name="A",
                    abs_path=str(old / "resources" / "gfx" / "a.png"),
                )
            )
            catalog.commit()

            catalog.rebase_paths(old, new)

            try:
                self.assertEqual(catalog.get("gfx/a.png").abs_path, str(new / "resources" / "gfx" / "a.png"))
            finally:
                catalog.close()

    def test_rebases_catalog_vanilla_paths_without_old_header(self):
        with tempfile.TemporaryDirectory() as tmp:
            catalog = VanillaCatalog(Path(tmp) / "catalog.db")
            old = Path(r"C:\old\itm\data\vanilla_resources")
            new = Path(r"E:\portable\data\vanilla_resources")
            catalog.add(
                AssetRecord(
                    path="gfx/a.png",
                    category="Other",
                    group_key="other:a",
                    display_name="A",
                    abs_path=str(old / "resources" / "gfx" / "a.png"),
                )
            )
            catalog.commit()

            try:
                catalog.rebase_vanilla_paths(new)
                self.assertEqual(catalog.get("gfx/a.png").abs_path, str(new / "resources" / "gfx" / "a.png"))
            finally:
                catalog.close()


if __name__ == "__main__":
    unittest.main()

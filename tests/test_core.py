import hashlib
import json
import os
import shutil
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from unittest.mock import patch

from itm.catalog import AssetRecord, VanillaCatalog, build_catalog, classify_asset
from itm.compat import audit_selections
from itm.exporter import apply_cleaned_mods, export_cleaned_mods
from itm.scanner import scan_mods


class CatalogTests(unittest.TestCase):
    def test_catalog_build_without_vanilla_stays_empty(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            result = build_catalog(None, root / "catalog.db", root / "work", None)
            catalog = VanillaCatalog(root / "catalog.db")
            try:
                self.assertEqual(result["assets"], 0)
                self.assertEqual(result["roots"], [])
                self.assertEqual(catalog.count(), 0)
            finally:
                catalog.close()
            self.assertFalse((root / "work" / "vanilla_resources").exists())

    def test_item_and_costume_share_group(self):
        item = classify_asset("gfx/items/collectibles/collectibles_001_test.png")
        costume = classify_asset("gfx/characters/costumes/costume_001_test.png")
        self.assertEqual(item[1], "item:1")
        self.assertEqual(costume[1], "item:1")

    def test_boss_resources_share_normalized_group(self):
        sprite = classify_asset("gfx/bosses/classic/boss_054_mom.png")
        portrait = classify_asset("gfx/ui/boss/portrait_45.0_mom.png")
        self.assertEqual(sprite[1], "boss:mom")
        self.assertEqual(portrait[1], "boss:mom")


class ScannerExportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.mods = self.root / "mods"
        self.mods.mkdir()
        self.vanilla_file = self.root / "vanilla" / "gfx/items/collectibles/collectibles_001_test.png"
        self.vanilla_file.parent.mkdir(parents=True)
        self.vanilla_file.write_bytes(b"vanilla")
        self.vanilla_costume = self.root / "vanilla" / "gfx/characters/costumes/costume_001_test.png"
        self.vanilla_costume.parent.mkdir(parents=True, exist_ok=True)
        self.vanilla_costume.write_bytes(b"vanilla-costume")
        self.catalog = VanillaCatalog(self.root / "catalog.db")
        self.catalog.add(
            AssetRecord(
                path="gfx/items/collectibles/collectibles_001_test.png",
                category="Item",
                group_key="item:1",
                display_name="Test Item",
                abs_path=str(self.vanilla_file),
                item_id="1",
            )
        )
        self.catalog.add(
            AssetRecord(
                path="gfx/characters/costumes/costume_001_test.png",
                category="Costume",
                group_key="item:1",
                display_name="Test Item Costume",
                abs_path=str(self.vanilla_costume),
                item_id="1",
            )
        )
        self.catalog.commit()

    def tearDown(self):
        self.catalog.close()
        self.temp.cleanup()

    def write_mod_file(self, mod, rel, data):
        path = self.mods / mod / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def select_first_mods(self, result):
        selections = {}
        for slot in result.slots_by_path.values():
            source = next((source for source in slot["sources"] if not source["is_vanilla"]), None)
            if source:
                selections[slot["path"]] = source["id"]
        return selections

    def test_scan_groups_icon_and_costume_and_includes_vanilla(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"a")
        self.write_mod_file("mod_b", "resources/gfx/items/collectibles/collectibles_001_test.png", b"b")
        self.write_mod_file("mod_a", "resources/gfx/characters/costumes/costume_001_test.png", b"ca")
        self.write_mod_file("mod_b", "resources/gfx/characters/costumes/costume_001_test.png", b"cb")

        result = scan_mods(self.mods, self.catalog)
        self.assertEqual(result.stats["conflict_paths"], 2)
        self.assertEqual(result.stats["conflict_groups"], 1)
        group = result.groups[0]
        self.assertEqual(group["group_key"], "item:1")
        icon = next(slot for slot in group["slots"] if slot["kind"] == "Item icon")
        self.assertIn("vanilla", [source["id"] for source in icon["sources"]])

    def test_single_mod_override_is_opt_in(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"a")
        default = scan_mods(self.mods, self.catalog)
        expanded = scan_mods(self.mods, self.catalog, include_vanilla_only=True)
        self.assertEqual(default.stats["conflict_paths"], 0)
        self.assertEqual(expanded.stats["conflict_paths"], 1)

    def test_cross_resource_prefixes_are_same_logical_path(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"a")
        self.write_mod_file("mod_b", "resources-dlc3/gfx/items/collectibles/collectibles_001_test.png", b"b")
        result = scan_mods(self.mods, self.catalog)
        self.assertEqual(result.stats["conflict_paths"], 1)
        self.assertEqual(result.groups[0]["slots"][0]["path"], "gfx/items/collectibles/collectibles_001_test.png")

    def test_language_variant_is_not_default_conflict(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"a")
        self.write_mod_file("mod_a", "resources.zh/gfx/items/collectibles/collectibles_001_test.png", b"zh")
        result = scan_mods(self.mods, self.catalog)
        self.assertEqual(result.stats["conflict_paths"], 0)

    def test_redundant_copy_is_selectable_and_promoted(self):
        base_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", base_rel, b"base")
        self.write_mod_file("mod_a", copy_rel, b"copy")
        result = scan_mods(self.mods, self.catalog)
        self.assertEqual(result.stats["conflict_paths"], 1)
        slot = result.groups[0]["slots"][0]
        self.assertTrue(slot["has_copies"])
        copy_source = next(s for s in slot["sources"] if s["is_copy"])
        selections = {slot["path"]: copy_source["id"]}
        output = self.root / "output"
        export_cleaned_mods(self.mods, output, result, selections)
        self.assertEqual((output / "mod_a" / base_rel).read_bytes(), b"copy")
        self.assertFalse((output / "mod_a" / copy_rel).exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_remove_copies_keeps_canonical_file(self):
        base_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", base_rel, b"base")
        self.write_mod_file("mod_a", copy_rel, b"copy")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        export_cleaned_mods(self.mods, output, result, {"gfx/items/collectibles/collectibles_001_test.png": "__remove_copies__"})
        self.assertEqual((output / "mod_a" / base_rel).read_bytes(), b"base")
        self.assertFalse((output / "mod_a" / copy_rel).exists())

    def test_backup_compare_keeps_single_current_source_visible(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"same")
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / rel
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"same")
        result = scan_mods(self.mods, self.catalog, backup_dir=backup)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "backup_compare")
        self.assertEqual(result.stats["backup_compare_paths"], 1)
        self.assertEqual(result.stats["conflict_types"].get("cross_mod_same_namespace", 0), 0)

    def test_backup_compare_different_hash_is_not_runtime_conflict(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"current")
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / rel
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"backup")
        result = scan_mods(self.mods, self.catalog, backup_dir=backup)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "backup_compare")
        self.assertEqual(slot["effective_source_id"], "mod:mod_a")

    def test_backup_directory_is_additional_source(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"current")
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / rel
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"backup")
        result = scan_mods(self.mods, self.catalog, backup_dir=backup)
        slot = result.groups[0]["slots"][0]
        self.assertTrue(any(source["label"].startswith("备份/") for source in slot["sources"]))

    def test_apply_in_place_creates_backup(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        result = scan_mods(self.mods, self.catalog)
        backup = self.root / "backup"
        apply_cleaned_mods(self.mods, result, {"gfx/items/collectibles/collectibles_001_test.png": "mod:mod_a"}, backup_dir=backup)
        self.assertEqual((backup / "mod_a" / rel).read_bytes(), b"a")
        self.assertEqual((backup / "mod_b" / rel).read_bytes(), b"b")
        self.assertEqual((self.mods / "mod_a" / rel).read_bytes(), b"a")
        self.assertFalse((self.mods / "mod_b" / rel).exists())
        self.assertEqual(scan_mods(self.mods, self.catalog).stats["conflict_paths"], 0)
        backup_scan = scan_mods(self.mods, self.catalog, backup_dir=backup)
        self.assertEqual(backup_scan.stats["conflict_paths"], 1)
        self.assertEqual(backup_scan.stats["backup_visual_files"], 2)

    def test_export_selected_dlc_removes_base_copy(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"base")
        self.write_mod_file("mod_b", "resources-dlc3/gfx/items/collectibles/collectibles_001_test.png", b"dlc")
        result = scan_mods(self.mods, self.catalog)
        selections = {"gfx/items/collectibles/collectibles_001_test.png": "mod:mod_b"}
        output = self.root / "output"
        manifest = export_cleaned_mods(self.mods, output, result, selections, sync_base_to_dlc=True)
        dlc_path = output / "mod_b/resources-dlc3/gfx/items/collectibles/collectibles_001_test.png"
        self.assertEqual(dlc_path.read_bytes(), b"dlc")
        self.assertFalse((output / "mod_b/resources/gfx/items/collectibles/collectibles_001_test.png").exists())
        self.assertFalse((output / "mod_a/resources/gfx/items/collectibles/collectibles_001_test.png").exists())
        self.assertEqual(len(manifest["mirrored"]), 0)
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_export_selected_base_can_sync_to_dlc(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"base")
        self.write_mod_file("mod_b", "resources-dlc3/gfx/items/collectibles/collectibles_001_test.png", b"dlc")
        result = scan_mods(self.mods, self.catalog)
        selections = {"gfx/items/collectibles/collectibles_001_test.png": "mod:mod_a"}
        output = self.root / "output"
        manifest = export_cleaned_mods(self.mods, output, result, selections, sync_base_to_dlc=True)
        base_path = output / "mod_a/resources/gfx/items/collectibles/collectibles_001_test.png"
        dlc_path = output / "mod_a/resources-dlc3/gfx/items/collectibles/collectibles_001_test.png"
        self.assertEqual(base_path.read_bytes(), b"base")
        self.assertEqual(dlc_path.read_bytes(), b"base")
        self.assertFalse((output / "mod_b/resources-dlc3/gfx/items/collectibles/collectibles_001_test.png").exists())
        self.assertEqual(len(manifest["mirrored"]), 1)
        remaining = scan_mods(output, self.catalog)
        self.assertEqual(remaining.stats["conflict_paths"], 1)
        self.assertEqual(remaining.stats["conflict_types"].get("intra_mod_dlc_fallback"), 1)

    def test_export_keeps_only_selected_source(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"a")
        self.write_mod_file("mod_b", "resources/gfx/items/collectibles/collectibles_001_test.png", b"b")
        self.write_mod_file("mod_a", "resources/gfx/characters/costumes/costume_001_test.png", b"ca")
        self.write_mod_file("mod_b", "resources/gfx/characters/costumes/costume_001_test.png", b"cb")
        result = scan_mods(self.mods, self.catalog)
        selections = {
            "gfx/items/collectibles/collectibles_001_test.png": "mod:mod_a",
            "gfx/characters/costumes/costume_001_test.png": "vanilla",
        }
        output = self.root / "output"
        export_cleaned_mods(self.mods, output, result, selections)
        self.assertEqual(
            (output / "mod_a/resources/gfx/items/collectibles/collectibles_001_test.png").read_bytes(),
            b"a",
        )
        self.assertFalse((output / "mod_b/resources/gfx/items/collectibles/collectibles_001_test.png").exists())
        self.assertFalse((output / "mod_a/resources/gfx/characters/costumes/costume_001_test.png").exists())
        self.assertFalse((output / "mod_b/resources/gfx/characters/costumes/costume_001_test.png").exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)


    def test_export_reports_unselected_conflicts(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        manifest = export_cleaned_mods(self.mods, output, result, {})
        self.assertEqual(manifest["processed"], 0)
        self.assertEqual(manifest["unselected"], 1)
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 1)

    def test_export_selected_anm2_cleans_dependency_conflicts(self):
        sheet_rel = "resources/gfx/effects/test.png"
        anm2_rel = "resources/gfx/effects/test.anm2"
        self.write_mod_file("mod_a", sheet_rel, b"sheet-a")
        self.write_mod_file("mod_b", sheet_rel, b"sheet-b")
        for mod, fps in (("mod_a", 30), ("mod_b", 24)):
            self.write_mod_file(
                mod,
                anm2_rel,
                f"""<AnimatedActor><Info Fps="{fps}"/><Content><Spritesheets>
<Spritesheet Id="0" Path="gfx/effects/test.png"/></Spritesheets></Content></AnimatedActor>""".encode(),
            )
        result = scan_mods(self.mods, self.catalog)
        selections = {"gfx/effects/test.anm2": "mod:mod_a"}
        output = self.root / "output"
        manifest = export_cleaned_mods(self.mods, output, result, selections)
        self.assertEqual(manifest["processed"], 1)
        self.assertEqual(manifest["unselected"], 1)
        self.assertEqual((output / "mod_a" / sheet_rel).read_bytes(), b"sheet-a")
        self.assertFalse((output / "mod_b" / sheet_rel).exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_export_progress_callback_reports_copy_and_apply(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        result = scan_mods(self.mods, self.catalog)
        progress = []
        export_cleaned_mods(
            self.mods,
            self.root / "output",
            result,
            self.select_first_mods(result),
            progress_callback=lambda stage, current, total: progress.append((stage, current, total)),
        )
        self.assertTrue(any(stage == "copy" for stage, _, _ in progress))
        self.assertTrue(any(stage == "apply" for stage, _, _ in progress))
        self.assertEqual(progress[-1][0:2], ("apply", 1))

    def test_copy_only_sources_are_redundancy_not_conflicts(self):
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", copy_rel, b"copy-a")
        self.write_mod_file("mod_b", copy_rel, b"copy-b")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "redundant_copies")
        self.assertEqual(result.stats["conflict_types"].get("cross_mod_same_namespace", 0), 0)
        self.assertEqual(result.stats["redundant_paths"], 1)

    def test_copy_from_other_mod_does_not_create_runtime_conflict(self):
        base_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources-dlc3/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", base_rel, b"base")
        self.write_mod_file("mod_b", copy_rel, b"copy")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "redundant_copies")
        self.assertIsNone(slot["dlc_priority_source"])

    def test_canonical_conflict_with_copy_candidate_stays_conflict(self):
        base_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", base_rel, b"a")
        self.write_mod_file("mod_b", base_rel, b"b")
        self.write_mod_file("mod_a", copy_rel, b"copy")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "cross_mod_same_namespace")
        self.assertTrue(slot["has_copies"])
        self.assertEqual(result.stats["redundant_paths"], 0)

    def test_export_anm2_uses_cross_mod_dependency(self):
        anm2_rel = "resources/gfx/effects/test.anm2"
        sheet_rel = "resources/gfx/familiar/test.png"
        self.write_mod_file("mod_b", sheet_rel, b"sheet-b")
        self.write_mod_file(
            "mod_a",
            anm2_rel,
            b"""<AnimatedActor><Info Fps="30"/><Content><Spritesheets><Spritesheet Id="0" Path="familiar/test.png"/></Spritesheets></Content></AnimatedActor>""",
        )
        self.write_mod_file(
            "mod_b",
            anm2_rel,
            b"""<AnimatedActor><Info Fps="24"/><Content><Spritesheets><Spritesheet Id="0" Path="familiar/test.png"/></Spritesheets></Content></AnimatedActor>""",
        )
        result = scan_mods(self.mods, self.catalog)
        source = next(source for source in result.slots_by_path["gfx/effects/test.anm2"]["sources"] if source["id"] == "mod:mod_a")
        self.assertEqual(source["dependencies"], ["familiar/test.png"])
        self.assertTrue(source["previews"])
        output = self.root / "output"
        export_cleaned_mods(self.mods, output, result, {"gfx/effects/test.anm2": source["id"]})
        self.assertEqual((output / "mod_a" / sheet_rel).read_bytes(), b"sheet-b")
        self.assertFalse((output / "mod_b" / sheet_rel).exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_mod_identical_to_vanilla_is_hidden_without_conflict(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"vanilla")
        result = scan_mods(self.mods, self.catalog)
        self.assertEqual(result.stats["conflict_paths"], 0)

    def test_mod_identical_to_vanilla_is_visible_when_another_mod_conflicts(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"vanilla")
        self.write_mod_file("mod_b", rel, b"mod-b")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "cross_mod_same_namespace")
        self.assertEqual(len(slot["sources"]), 3)
        same = next(source for source in slot["sources"] if source["id"] == "mod:mod_a")
        self.assertTrue(same["matches_vanilla"])
        self.assertIn("与原版相同", same["label"])

    def test_same_hash_mods_are_separate_sources_and_conflicts(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"same")
        self.write_mod_file("mod_b", rel, b"same")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "cross_mod_same_namespace")
        self.assertTrue(slot["same_content_only"])
        self.assertEqual(result.stats["same_content_conflicts"], 1)
        mod_sources = [source for source in slot["sources"] if not source["is_vanilla"]]
        self.assertEqual({source["id"] for source in mod_sources}, {"mod:mod_a", "mod:mod_b"})
        self.assertEqual(len(mod_sources), 2)
        self.assertTrue(all(" | " not in source["label"] for source in mod_sources))

    def test_existing_slot_splits_same_hash_mod_sources(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", rel, b"same")
        self.write_mod_file("mod_b", rel, b"same")
        self.write_mod_file("mod_a", copy_rel, b"different-copy")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        mod_sources = [source for source in slot["sources"] if not source["is_vanilla"]]
        self.assertEqual(len(mod_sources), 3)
        self.assertEqual({source["id"] for source in mod_sources if not source["is_copy"]}, {"mod:mod_a", "mod:mod_b"})
        self.assertTrue(any(source["is_copy"] for source in mod_sources))
        self.assertTrue(all(" | " not in source["label"] for source in mod_sources))

    def test_export_conflict_selection_preserves_copies_as_redundancy(self):
        base_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", base_rel, b"a")
        self.write_mod_file("mod_b", base_rel, b"b")
        self.write_mod_file("mod_a", copy_rel, b"copy")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        export_cleaned_mods(self.mods, output, result, {"gfx/items/collectibles/collectibles_001_test.png": "mod:mod_a"})
        self.assertEqual((output / "mod_a" / base_rel).read_bytes(), b"a")
        self.assertFalse((output / "mod_b" / base_rel).exists())
        self.assertEqual((output / "mod_a" / copy_rel).read_bytes(), b"copy")
        remaining = scan_mods(output, self.catalog)
        slot = remaining.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "redundant_copies")
        self.assertEqual(remaining.stats["conflict_types"].get("cross_mod_same_namespace", 0), 0)

    def test_export_clear_copies_removes_conflict_copies(self):
        base_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", base_rel, b"a")
        self.write_mod_file("mod_b", base_rel, b"b")
        self.write_mod_file("mod_a", copy_rel, b"copy")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        export_cleaned_mods(
            self.mods,
            output,
            result,
            {"gfx/items/collectibles/collectibles_001_test.png": "mod:mod_a"},
            clear_copies=True,
        )
        self.assertFalse((output / "mod_a" / copy_rel).exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_export_clear_copies_includes_unselected_pure_redundancy(self):
        base_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        copy_rel = "resources/gfx/items/collectibles/collectibles_001_test (2).png"
        self.write_mod_file("mod_a", base_rel, b"base")
        self.write_mod_file("mod_a", copy_rel, b"copy")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        manifest = export_cleaned_mods(self.mods, output, result, {}, clear_copies=True)
        self.assertEqual(manifest["processed"], 1)
        self.assertFalse((output / "mod_a" / copy_rel).exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_export_auto_merges_same_hash_mod_sources(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"same")
        self.write_mod_file("mod_b", rel, b"same")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        export_cleaned_mods(self.mods, output, result, {"gfx/items/collectibles/collectibles_001_test.png": "mod:mod_a"})
        self.assertEqual((output / "mod_a" / rel).read_bytes(), b"same")
        self.assertFalse((output / "mod_b" / rel).exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_export_anm2_mix_replaces_selected_spritesheets(self):
        anm2_rel = "resources/gfx/effects/test.anm2"
        for mod, prefix in (("mod_a", "a"), ("mod_b", "b")):
            for index in range(2):
                self.write_mod_file(mod, f"resources/gfx/effects/{prefix}{index}.png", f"{prefix}{index}".encode())
            self.write_mod_file(
                mod,
                anm2_rel,
                f"""<AnimatedActor><Content><Spritesheets>
<Spritesheet Id="0" Path="gfx/effects/{prefix}0.png"/>
<Spritesheet Id="1" Path="gfx/effects/{prefix}1.png"/>
</Spritesheets></Content></AnimatedActor>""".encode(),
            )
        result = scan_mods(self.mods, self.catalog)
        logical = "gfx/effects/test.anm2"
        output = self.root / "output"
        manifest = export_cleaned_mods(
            self.mods,
            output,
            result,
            {logical: "__mix_anm2__"},
            mixes={logical: {"base_source_id": "mod:mod_a", "sheet_sources": {"0": "mod:mod_b", "1": "mod:mod_a"}}},
        )
        self.assertEqual(len(manifest["mixed"]), 1)
        import xml.etree.ElementTree as ET
        tree = ET.parse(output / "mod_a" / anm2_rel)
        paths = [sheet.get("Path") for sheet in tree.getroot().findall("./Content/Spritesheets/Spritesheet")]
        self.assertTrue(all(not path.startswith("gfx/") for path in paths))
        sheet_files = [(output / "mod_a/resources/gfx/effects" / path).read_bytes() for path in paths]
        self.assertEqual(sheet_files, [b"b0", b"a1"])
        self.assertFalse((output / "mod_b" / anm2_rel).exists())
        self.assertEqual(scan_mods(output, self.catalog).stats["conflict_paths"], 0)

    def test_character_color_and_form_variants_share_group(self):
        paths = [
            "gfx/characters/costumes/costume_002x_schoolbag.png",
            "gfx/characters/costumes/costume_002x_schoolbag_black.png",
            "gfx/characters/costumes/costume_002x_schoolbag_blue.png",
        ]
        groups = {classify_asset(path)[1] for path in paths}
        self.assertEqual(groups, {"character:schoolbag"})
        self.assertEqual(classify_asset(paths[0])[2], "Schoolbag")

    def test_character_non_color_variants_share_group(self):
        paths = [
            "gfx/characters/costumes/costume_041x_jupiter.png",
            "gfx/characters/costumes/costume_041x_jupiter_angel.png",
            "gfx/characters/costumes_auri/costume_041x_jupiter_whitepony.png",
            "gfx/characters/costumes_auri/costume_041x_jupiter_halfchewedpony_black.png",
        ]
        self.assertEqual({classify_asset(path)[1] for path in paths}, {"character:jupiter"})

    def test_character_body_parts_share_base_group(self):
        body = classify_asset("gfx/characters/costumes/steven_body.png")
        head = classify_asset("gfx/characters/costumes/steven_head.png")
        self.assertEqual(body[1], "character:steven")
        self.assertEqual(head[1], "character:steven")

    def test_character_variant_uses_vanilla_item_semantics(self):
        maps = {"items": {"534": {"name": "Schoolbag"}, "594": {"name": "Jupiter"}}}
        schoolbag = classify_asset("gfx/characters/costumes/costume_002x_schoolbag_black.png", maps)
        jupiter = classify_asset("gfx/characters/costumes/costume_041x_jupiter_angel.png", maps)
        self.assertEqual(schoolbag[1], "item:534")
        self.assertEqual(jupiter[1], "item:594")

    def test_catalog_version_rebuilds_old_classification(self):
        with tempfile.TemporaryDirectory() as temp:
            db_path = Path(temp) / "catalog.db"
            catalog = VanillaCatalog(db_path)
            catalog.add(AssetRecord(path="gfx/test.png", category="Character", group_key="old", display_name="Old", abs_path="gfx/test.png"))
            catalog.conn.execute("PRAGMA user_version = 0")
            catalog.conn.commit()
            catalog.close()
            rebuilt = VanillaCatalog(db_path)
            self.assertEqual(rebuilt.count(), 0)
            self.assertEqual(rebuilt.conn.execute("PRAGMA user_version").fetchone()[0], 3)
            rebuilt.close()

    def test_catalog_persists_semantic_item_maps(self):
        with tempfile.TemporaryDirectory() as temp:
            db_path = Path(temp) / "catalog.db"
            catalog = VanillaCatalog(db_path)
            catalog.set_item_maps({"534": {"name": "#SCHOOLBAG_NAME"}})
            catalog.close()
            reopened = VanillaCatalog(db_path)
            self.assertEqual(reopened.classify("gfx/characters/costumes/costume_002x_schoolbag_black.png")[1], "item:534")
            reopened.close()

    def test_character_body_colors_share_group(self):
        paths = [
            "gfx/characters/costumes/costume_body_grey.png",
            "gfx/characters/costumes/costume_body_red.png",
            "gfx/characters/costumes/costume_body_blue.png",
        ]
        self.assertEqual({classify_asset(path)[1] for path in paths}, {"character:body"})

    def test_catalog_build_does_not_require_game_dir_with_vanilla_pack(self):
        from itm.catalog import build_catalog

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            vanilla = root / "vanilla"
            image = vanilla / "resources/gfx/test.png"
            image.parent.mkdir(parents=True)
            image.write_bytes(b"png")
            result = build_catalog(None, root / "catalog.db", root / "work", vanilla_dir=vanilla)
            self.assertEqual(result["assets"], 1)

    def test_case_only_variants_are_not_conflicts(self):
        self.write_mod_file("mod_a", "resources/gfx/ui/CharacterMenu.anm2", b"a")
        self.write_mod_file("mod_b", "resources/gfx/ui/charactermenu.anm2", b"b")
        result = scan_mods(self.mods, self.catalog)
        self.assertEqual(result.stats["conflict_paths"], 0)
        self.assertEqual(result.stats["case_variant_paths"], 1)

    def test_export_preserves_case_variant_of_conflicting_path(self):
        self.write_mod_file("mod_a", "resources/gfx/ui/CharacterMenu.anm2", b"a")
        self.write_mod_file("mod_c", "resources/gfx/ui/CharacterMenu.anm2", b"c")
        self.write_mod_file("mod_b", "resources/gfx/ui/charactermenu.anm2", b"b")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        export_cleaned_mods(self.mods, output, result, {"gfx/ui/CharacterMenu.anm2": "mod:mod_a"})
        self.assertFalse((output / "mod_c/resources/gfx/ui/CharacterMenu.anm2").exists())
        self.assertEqual((output / "mod_b/resources/gfx/ui/charactermenu.anm2").read_bytes(), b"b")
        remaining = scan_mods(output, self.catalog)
        self.assertEqual(remaining.stats["conflict_paths"], 0)
        self.assertEqual(remaining.stats["case_variant_paths"], 1)

    def test_export_skips_stale_source_and_processes_valid_selection(self):
        icon_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        costume_rel = "resources/gfx/characters/costumes/costume_001_test.png"
        self.write_mod_file("mod_a", icon_rel, b"a")
        self.write_mod_file("mod_b", icon_rel, b"b")
        self.write_mod_file("mod_a", costume_rel, b"ca")
        self.write_mod_file("mod_b", costume_rel, b"cb")
        result = scan_mods(self.mods, self.catalog)
        output = self.root / "output"
        manifest = export_cleaned_mods(
            self.mods,
            output,
            result,
            {
                "gfx/items/collectibles/collectibles_001_test.png": "mod:missing",
                "gfx/characters/costumes/costume_001_test.png": "mod:mod_a",
            },
        )
        self.assertEqual(manifest["processed"], 1)
        self.assertEqual(len(manifest["stale_sources"]), 1)
        self.assertEqual((output / "mod_a" / costume_rel).read_bytes(), b"ca")
        self.assertFalse((output / "mod_b" / costume_rel).exists())

    def test_backup_only_slot_can_restore_deleted_mod_file(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / rel
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"backup")
        result = scan_mods(self.mods, self.catalog, backup_dir=backup)
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "backup_only")
        self.assertFalse(slot["has_current_mod"])
        self.assertEqual({source["id"] for source in slot["sources"]}, {"vanilla", "mod:备份/mod_a"})
        backup_source = next(source for source in slot["sources"] if source["is_backup"])
        apply_cleaned_mods(self.mods, result, {slot["path"]: backup_source["id"]})
        self.assertEqual((self.mods / "mod_a" / rel).read_bytes(), b"backup")

    def test_backup_only_slot_can_be_disabled(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / rel
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"backup")
        result = scan_mods(self.mods, self.catalog, backup_dir=backup, include_backup_only=False)
        self.assertEqual(result.stats["conflict_paths"], 0)
        self.assertEqual(result.stats["backup_only_paths"], 1)

    def test_costume_naming_variants_merge_with_anm2_references(self):
        costumes = self.root / "vanilla" / "gfx/characters/costumes"
        costumes.mkdir(parents=True, exist_ok=True)
        vanilla_base = costumes / "costume_plain tea.png"
        vanilla_base.write_bytes(b"vanilla-plain")
        self.catalog.add(
            AssetRecord(
                path="gfx/characters/costumes/costume_plain tea.png",
                category="Costume",
                group_key="item:999",
                display_name="Plain Tea",
                abs_path=str(vanilla_base),
                item_id="999",
            )
        )
        self.catalog.commit()
        rel = "resources/gfx/characters/costumes/costume_plain_tea.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        anm2_rel = "resources/gfx/characters/082_test.anm2"
        anm2_body = b'<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="costumes\\costume_plain_tea.png"/></Spritesheets></Content></AnimatedActor>'
        self.write_mod_file("mod_a", anm2_rel, anm2_body)
        self.write_mod_file("mod_b", anm2_rel, anm2_body)
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / "resources/gfx/characters/costumes/costume_plain tea.png"
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"backup-space")

        result = scan_mods(self.mods, self.catalog, backup_dir=backup)
        space = "gfx/characters/costumes/costume_plain tea.png"
        underscore = "gfx/characters/costumes/costume_plain_tea.png"
        self.assertIn(space, result.slots_by_path)
        self.assertIn(underscore, result.slots_by_path)
        self.assertEqual(result.slots_by_path[space]["naming_variants"], [underscore])
        self.assertEqual(result.slots_by_path[underscore]["naming_variants"], [space])
        refs = result.slots_by_path[underscore]["naming_references"]
        self.assertTrue(any(ref["anm2"] == "gfx/characters/082_test.anm2" for ref in refs))
        self.assertEqual(result.slots_by_path[space]["naming_references"], [])

    def test_backup_compare_slots_can_be_disabled(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"current")
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / rel
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"backup")
        first = scan_mods(self.mods, self.catalog, backup_dir=backup, include_backup_compare=True)
        self.assertEqual(
            first.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]["conflict_type"],
            "backup_compare",
        )
        second = scan_mods(
            self.mods,
            self.catalog,
            backup_dir=backup,
            previous=first,
            include_backup_compare=False,
        )
        self.assertNotIn("gfx/items/collectibles/collectibles_001_test.png", second.slots_by_path)

    def test_backup_only_disable_survives_incremental_scan(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        backup = self.root / "backup"
        backup_file = backup / "mod_a" / rel
        backup_file.parent.mkdir(parents=True)
        backup_file.write_bytes(b"backup")
        first = scan_mods(self.mods, self.catalog, backup_dir=backup, include_backup_only=True)
        self.assertIn("gfx/items/collectibles/collectibles_001_test.png", first.slots_by_path)
        second = scan_mods(
            self.mods,
            self.catalog,
            backup_dir=backup,
            previous=first,
            include_backup_only=False,
        )
        self.assertNotIn("gfx/items/collectibles/collectibles_001_test.png", second.slots_by_path)

    def test_vanilla_missing_animation_layer_is_not_an_error(self):
        anm2_rel = "gfx/characters/test.anm2"
        vanilla_anm2 = self.root / "vanilla" / anm2_rel
        vanilla_anm2.parent.mkdir(parents=True, exist_ok=True)
        vanilla_anm2.write_text(
            """<AnimatedActor><Content>
<Spritesheets><Spritesheet Id="0" Path="test.png"/></Spritesheets>
<Layers><Layer Id="0" Name="body" SpritesheetId="0"/></Layers></Content>
<Animations DefaultAnimation="Idle"><Animation Name="Idle" FrameNum="1">
<LayerAnimations><LayerAnimation LayerId="6" Visible="true"/></LayerAnimations>
</Animation></Animations></AnimatedActor>""",
            encoding="utf-8",
        )
        (vanilla_anm2.parent / "test.png").write_bytes(b"png")
        self.catalog.add(
            AssetRecord(
                path=anm2_rel,
                category="Character",
                group_key="character:test",
                display_name="Test",
                abs_path=str(vanilla_anm2),
            )
        )
        self.catalog.commit()
        self.write_mod_file("mod_a", "resources/" + anm2_rel, b"mod-anm2")
        result = scan_mods(self.mods, self.catalog, include_vanilla_only=True)
        slot = result.slots_by_path[anm2_rel]
        vanilla = next(source for source in slot["sources"] if source["is_vanilla"])
        self.assertFalse(any(issue["code"] == "missing_animation_layer" for issue in vanilla["dependency_issues"]))

    def test_backup_anm2_prefers_backup_dependencies(self):
        anm2_rel = "resources/gfx/effects/test.anm2"
        sheet_rel = "resources/gfx/shared/test.png"
        backup = self.root / "backup"
        backup_anm2 = backup / "mod_a" / anm2_rel
        backup_anm2.parent.mkdir(parents=True)
        backup_anm2.write_bytes(b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="shared/test.png"/></Spritesheets></Content></AnimatedActor>""")
        backup_sheet = backup / "mod_b" / sheet_rel
        backup_sheet.parent.mkdir(parents=True)
        backup_sheet.write_bytes(b"backup-sheet")
        self.write_mod_file("mod_c", sheet_rel, b"current-sheet")
        result = scan_mods(self.mods, self.catalog, backup_dir=backup)
        source = next(source for source in result.slots_by_path["gfx/effects/test.anm2"]["sources"] if source["is_backup"])
        self.assertEqual(Path(source["dependency_paths"]["shared/test.png"]).resolve(), backup_sheet.resolve())

    def test_anm2_structure_diff_detects_missing_functional_layer(self):
        vanilla = self.root / "vanilla" / "gfx/effects/test.anm2"
        vanilla.parent.mkdir(parents=True, exist_ok=True)
        vanilla.write_bytes(b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="effects/sheet.png"/></Spritesheets><Layers><Layer Name="Sign" Id="0" SpritesheetId="0"/><Layer Name="Dude" Id="1" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle" FrameNum="1"/></Animations></AnimatedActor>""")
        (self.root / "vanilla" / "gfx/effects/sheet.png").write_bytes(b"vanilla-sheet")
        self.catalog.add(AssetRecord(path="gfx/effects/test.anm2", category="Animation", group_key="effect:test", display_name="Test", abs_path=str(vanilla)))
        self.catalog.commit()
        rel = "resources/gfx/effects/test.anm2"
        self.write_mod_file("mod_a", rel, b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="effects/sheet.png"/></Spritesheets><Layers><Layer Name="Hands" Id="0" SpritesheetId="0"/><Layer Name="Gal" Id="1" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle" FrameNum="1"/></Animations></AnimatedActor>""")
        self.write_mod_file("mod_b", rel, b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="effects/sheet.png"/></Spritesheets><Layers><Layer Name="Other" Id="0" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle" FrameNum="1"/></Animations></AnimatedActor>""")
        self.write_mod_file("mod_a", "resources/gfx/effects/sheet.png", b"sheet-a")
        self.write_mod_file("mod_b", "resources/gfx/effects/sheet.png", b"sheet-b")
        result = scan_mods(self.mods, self.catalog)
        source = next(source for source in result.slots_by_path["gfx/effects/test.anm2"]["sources"] if source["id"] == "mod:mod_a")
        self.assertIn("Sign", source["structure_diff"]["missing_layers"])
        report = audit_selections(result, {"gfx/effects/test.anm2": "mod:mod_a"})
        issue = next(issue for issue in report["issues"] if issue["code"] == "structure_diff")
        self.assertEqual(issue["severity"], "info")
        self.assertEqual(report["summary"]["warnings"], 0)
        self.assertTrue(report["ok"])

    def test_anm2_missing_dependency_is_error(self):
        rel = "resources/gfx/effects/test.anm2"
        for mod, fps in (("mod_a", 30), ("mod_b", 24)):
            self.write_mod_file(mod, rel, f"""<AnimatedActor><Info Fps="{fps}"/><Content><Spritesheets><Spritesheet Id="0" Path="effects/missing.png"/></Spritesheets></Content></AnimatedActor>""".encode())
        result = scan_mods(self.mods, self.catalog)
        source = next(source for source in result.slots_by_path["gfx/effects/test.anm2"]["sources"] if source["id"] == "mod:mod_a")
        self.assertTrue(any(issue["code"] == "missing_dependency" for issue in source["dependency_issues"]))
        report = audit_selections(result, {"gfx/effects/test.anm2": "mod:mod_a"})
        self.assertFalse(report["ok"])
        self.assertGreaterEqual(report["summary"]["errors"], 1)

    def test_anm2_cross_mod_dependency_is_warning(self):
        anm2_rel = "resources/gfx/effects/test.anm2"
        sheet_rel = "resources/gfx/shared/test.png"
        self.write_mod_file("mod_b", sheet_rel, b"sheet")
        self.write_mod_file("mod_a", anm2_rel, b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="shared/test.png"/></Spritesheets></Content></AnimatedActor>""")
        self.write_mod_file("mod_c", anm2_rel, b"""<AnimatedActor><Info Fps="24"/><Content><Spritesheets><Spritesheet Id="0" Path="shared/test.png"/></Spritesheets></Content></AnimatedActor>""")
        result = scan_mods(self.mods, self.catalog)
        source = next(source for source in result.slots_by_path["gfx/effects/test.anm2"]["sources"] if source["id"] == "mod:mod_a")
        self.assertTrue(any(issue["code"] == "cross_mod_dependency" for issue in source["dependency_issues"]))
        report = audit_selections(result, {"gfx/effects/test.anm2": "mod:mod_a"})
        self.assertTrue(report["ok"])
        self.assertGreaterEqual(report["summary"]["infos"], 1)
        self.assertEqual(report["summary"]["warnings"], 0)

    def test_audit_detects_dependency_source_mix(self):
        anm2_rel = "resources/gfx/effects/test.anm2"
        sheet_rel = "resources/gfx/shared/test.png"
        self.write_mod_file("mod_a", sheet_rel, b"sheet-a")
        self.write_mod_file("mod_b", sheet_rel, b"sheet-b")
        self.write_mod_file("mod_a", anm2_rel, b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="shared/test.png"/></Spritesheets></Content></AnimatedActor>""")
        self.write_mod_file("mod_c", anm2_rel, b"""<AnimatedActor><Info Fps="24"/><Content><Spritesheets><Spritesheet Id="0" Path="shared/test.png"/></Spritesheets></Content></AnimatedActor>""")
        result = scan_mods(self.mods, self.catalog)
        report = audit_selections(result, {
            "gfx/effects/test.anm2": "mod:mod_a",
            "gfx/shared/test.png": "mod:mod_b",
        })
        self.assertTrue(any(issue["code"] == "dependency_mix" for issue in report["issues"]))
        matched = audit_selections(result, {
            "gfx/effects/test.anm2": "mod:mod_a",
            "gfx/shared/test.png": "mod:mod_a",
        })
        self.assertFalse(any(issue["code"] == "dependency_mix" for issue in matched["issues"]))

    def test_anm2_layer_referencing_missing_sheet_is_error(self):
        rel = "resources/gfx/effects/test.anm2"
        for mod, fps in (("mod_a", 30), ("mod_b", 24)):
            self.write_mod_file(mod, rel, f"""<AnimatedActor><Info Fps="{fps}"/><Content><Layers><Layer Name="Broken" Id="0" SpritesheetId="9"/></Layers></Content></AnimatedActor>""".encode())
        result = scan_mods(self.mods, self.catalog)
        source = next(source for source in result.slots_by_path["gfx/effects/test.anm2"]["sources"] if source["id"] == "mod:mod_a")
        self.assertTrue(any(issue["code"] == "missing_layer_sheet" for issue in source["dependency_issues"]))
        self.assertFalse(audit_selections(result, {"gfx/effects/test.anm2": "mod:mod_a"})["ok"])

    def test_anm2_and_spritesheet_have_bidirectional_related_paths(self):
        anm2_rel = "resources/gfx/effects/test.anm2"
        sheet_rel = "resources/gfx/effects/sheet.png"
        self.write_mod_file("mod_a", sheet_rel, b"sheet-a")
        self.write_mod_file("mod_b", sheet_rel, b"sheet-b")
        self.write_mod_file("mod_a", anm2_rel, b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="./effects/sheet.png"/></Spritesheets></Content></AnimatedActor>""")
        self.write_mod_file("mod_c", anm2_rel, b"""<AnimatedActor><Info Fps="24"/><Content><Spritesheets><Spritesheet Id="0" Path="./effects/sheet.png"/></Spritesheets></Content></AnimatedActor>""")
        result = scan_mods(self.mods, self.catalog)
        anm2_slot = result.slots_by_path["gfx/effects/test.anm2"]
        sheet_slot = result.slots_by_path["gfx/effects/sheet.png"]
        self.assertIn("gfx/effects/sheet.png", anm2_slot["related_paths"])
        self.assertIn("gfx/effects/test.anm2", sheet_slot["related_anm2_paths"])

    def test_effective_source_follows_mod_load_order(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        result = scan_mods(self.mods, self.catalog, mod_order=["mod_a", "mod_b"])
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["effective_source_id"], "mod:mod_b")
        self.assertTrue(next(source for source in slot["sources"] if source["id"] == "mod:mod_b")["is_effective"])
        reversed_result = scan_mods(self.mods, self.catalog, mod_order=["mod_b", "mod_a"])
        self.assertEqual(reversed_result.slots_by_path[slot["path"]]["effective_source_id"], "mod:mod_a")

    def test_effective_source_prefers_dlc_namespace_within_mod(self):
        self.write_mod_file("mod_a", "resources/gfx/items/collectibles/collectibles_001_test.png", b"base")
        self.write_mod_file("mod_a", "resources-dlc3/gfx/items/collectibles/collectibles_001_test.png", b"dlc")
        result = scan_mods(self.mods, self.catalog, mod_order=["mod_a"])
        slot = result.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]
        self.assertEqual(slot["conflict_type"], "intra_mod_dlc_fallback")
        self.assertTrue(slot["effective_source_id"].startswith("mod:mod_a"))
        effective = next(source for source in slot["sources"] if source["is_effective"])
        self.assertTrue(effective["target_rel"].startswith("resources-dlc3/"))

    def test_backup_dependency_errors_do_not_count_until_selected(self):
        anm2_rel = "resources/gfx/effects/test.anm2"
        backup = self.root / "backup"
        backup_anm2 = backup / "mod_a" / anm2_rel
        backup_anm2.parent.mkdir(parents=True)
        backup_anm2.write_bytes(b"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="effects/missing.png"/></Spritesheets></Content></AnimatedActor>""")
        result = scan_mods(self.mods, self.catalog, backup_dir=backup)
        self.assertEqual(result.stats["anm2_dependency_errors"], 0)
        slot = result.slots_by_path["gfx/effects/test.anm2"]
        source = next(source for source in slot["sources"] if source["is_backup"])
        self.assertTrue(any(issue["code"] == "missing_dependency" for issue in source["dependency_issues"]))
        report = audit_selections(result, {slot["path"]: source["id"]})
        self.assertFalse(report["ok"])

    def test_incremental_scan_reuses_unchanged_files(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        first = scan_mods(self.mods, self.catalog)
        with patch("itm.scanner.file_hash", side_effect=AssertionError("unchanged file was hashed")):
            second = scan_mods(self.mods, self.catalog, previous=first)
        self.assertEqual(second.stats["files_scanned"], 0)
        self.assertGreaterEqual(second.stats["files_reused"], 2)
        self.assertTrue(second.stats["incremental_hit"])
        self.assertEqual(second.stats["conflict_paths"], 1)

    def test_targeted_rescan_preserves_unused_vanilla_cache(self):
        item_rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        costume_rel = "resources/gfx/characters/costumes/costume_001_test.png"
        self.write_mod_file("mod_a", item_rel, b"a")
        self.write_mod_file("mod_b", item_rel, b"b")
        self.write_mod_file("mod_a", costume_rel, b"ca")
        self.write_mod_file("mod_b", costume_rel, b"cb")
        first = scan_mods(self.mods, self.catalog)
        vanilla_keys = {key for key, item in first.file_cache.items() if item.get("scope") == "vanilla"}
        self.assertGreaterEqual(len(vanilla_keys), 2)
        targeted = scan_mods(
            self.mods,
            self.catalog,
            previous=first,
            changed_paths={str(self.mods / "mod_a" / item_rel)},
            affected_logicals={"gfx/items/collectibles/collectibles_001_test.png"},
        )
        targeted_vanilla_keys = {key for key, item in targeted.file_cache.items() if item.get("scope") == "vanilla"}
        self.assertTrue(vanilla_keys.issubset(targeted_vanilla_keys))

    def test_incremental_scan_detects_external_modification(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"aaa")
        self.write_mod_file("mod_b", rel, b"bbb")
        first = scan_mods(self.mods, self.catalog)
        self.write_mod_file("mod_a", rel, b"ccc")
        second = scan_mods(self.mods, self.catalog, previous=first)
        source = next(source for source in second.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]["sources"] if source["id"] == "mod:mod_a")
        self.assertEqual(source["hash"], hashlib.sha256(b"ccc").hexdigest())
        self.assertGreaterEqual(second.stats["files_scanned"], 1)

    def test_incremental_scan_detects_external_deletion(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        first = scan_mods(self.mods, self.catalog)
        (self.mods / "mod_b" / rel).unlink()
        second = scan_mods(self.mods, self.catalog, previous=first)
        self.assertEqual(second.stats["conflict_paths"], 0)
        self.assertNotIn(str((self.mods / "mod_b" / rel).resolve()), second.file_cache)

    def test_incremental_scan_detects_copy2_replacement_with_same_size_and_mtime(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"aaa")
        self.write_mod_file("mod_b", rel, b"bbb")
        first = scan_mods(self.mods, self.catalog)
        target = self.mods / "mod_a" / rel
        old_stat = target.stat()
        shutil.copy2(self.mods / "mod_b" / rel, target)
        os.utime(target, ns=(old_stat.st_atime_ns, old_stat.st_mtime_ns))
        second = scan_mods(self.mods, self.catalog, previous=first)
        sources = second.slots_by_path["gfx/items/collectibles/collectibles_001_test.png"]["sources"]
        hashes = {source["hash"] for source in sources if not source["is_vanilla"]}
        self.assertEqual(hashes, {hashlib.sha256(b"bbb").hexdigest()})
        self.assertGreaterEqual(second.stats["files_scanned"], 1)

    def test_targeted_rescan_matches_full_scan_after_selection_apply(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        other_rel = "resources/gfx/items/collectibles/collectibles_002_other.png"
        self.write_mod_file("mod_c", other_rel, b"other")
        self.write_mod_file("mod_d", other_rel, b"other2")
        first = scan_mods(self.mods, self.catalog)
        self.write_mod_file("mod_a", rel, b"chosen")
        (self.mods / "mod_b" / rel).unlink()
        targeted = scan_mods(
            self.mods,
            self.catalog,
            previous=first,
            changed_paths={str(self.mods / "mod_a" / rel), str(self.mods / "mod_b" / rel)},
            affected_logicals={"gfx/items/collectibles/collectibles_001_test.png"},
        )
        full = scan_mods(self.mods, self.catalog)
        self.assertEqual(
            {slot["path"]: slot for slot in targeted.slots_by_path.values()},
            {slot["path"]: slot for slot in full.slots_by_path.values()},
        )
        volatile = {"files_scanned", "files_reused", "incremental_hit"}
        self.assertEqual(
            {key: value for key, value in targeted.stats.items() if key not in volatile},
            {key: value for key, value in full.stats.items() if key not in volatile},
        )
        other_path = "gfx/items/collectibles/collectibles_002_other.png"
        self.assertIs(targeted.slots_by_path[other_path], first.slots_by_path[other_path])

    def test_targeted_rescan_rebuilds_external_changes_outside_apply_manifest(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        other_rel = "resources/gfx/items/collectibles/collectibles_002_other.png"
        self.write_mod_file("mod_c", other_rel, b"other")
        self.write_mod_file("mod_d", other_rel, b"other2")
        first = scan_mods(self.mods, self.catalog)
        self.write_mod_file("mod_a", rel, b"chosen")
        self.write_mod_file("mod_c", other_rel, b"external-edit")
        targeted = scan_mods(
            self.mods,
            self.catalog,
            previous=first,
            changed_paths={str(self.mods / "mod_a" / rel)},
            affected_logicals={"gfx/items/collectibles/collectibles_001_test.png"},
        )
        full = scan_mods(self.mods, self.catalog)
        self.assertEqual(
            {slot["path"]: slot for slot in targeted.slots_by_path.values()},
            {slot["path"]: slot for slot in full.slots_by_path.values()},
        )
        other = targeted.slots_by_path["gfx/items/collectibles/collectibles_002_other.png"]
        source = next(source for source in other["sources"] if source["id"] == "mod:mod_c")
        self.assertEqual(source["hash"], hashlib.sha256(b"external-edit").hexdigest())
        self.assertIsNot(other, first.slots_by_path["gfx/items/collectibles/collectibles_002_other.png"])

    def test_force_scan_rehashes_all_files(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        first = scan_mods(self.mods, self.catalog)
        second = scan_mods(self.mods, self.catalog, previous=first, force=True)
        self.assertGreaterEqual(second.stats["files_scanned"], 3)
        self.assertEqual(second.stats["files_reused"], 0)

    def test_file_cache_is_json_serializable(self):
        rel = "resources/gfx/items/collectibles/collectibles_001_test.png"
        self.write_mod_file("mod_a", rel, b"a")
        self.write_mod_file("mod_b", rel, b"b")
        result = scan_mods(self.mods, self.catalog)
        restored = json.loads(json.dumps(result.file_cache))
        self.assertEqual(set(restored), set(result.file_cache))

    def test_boss_sprite_and_portrait_share_boss_id_group(self):
        maps = {
            "entities": {("45", "0"): {"name": "#MOM", "boss": "1", "bossID": "6"}},
            "boss_ids_by_name": {"mom": "6"},
        }
        sprite = classify_asset("gfx/bosses/classic/boss_054_mom.png", maps)
        portrait = classify_asset("gfx/ui/boss/portrait_45.0_mom.png", maps)
        self.assertEqual(sprite[1], "boss:6:mom")
        self.assertEqual(portrait[1], "boss:6:mom")


    def _write_edit_anm2s(self, target_with_tag=False):
        target = """<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="target.png"/></Spritesheets><Layers><Layer Name="Base" Id="0" SpritesheetId="0"/>%s</Layers></Content><Animations><Animation Name="Idle"><LayerAnimations><LayerAnimation LayerId="0"><Frame XCrop="0" YCrop="0" Width="10" Height="10"/></LayerAnimation>%s</LayerAnimations></Animation></Animations></AnimatedActor>""" % (
            '<Layer Name="Tag" Id="4" SpritesheetId="0"/>' if target_with_tag else "",
            '<LayerAnimation LayerId="4"><Frame XCrop="20" YCrop="0" Width="10" Height="10"/></LayerAnimation>' if target_with_tag else "",
        )
        source = """<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="source.png"/></Spritesheets><Layers><Layer Name="Base" Id="0" SpritesheetId="0"/><Layer Name="Tag" Id="4" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle"><LayerAnimations><LayerAnimation LayerId="0"><Frame XCrop="0" YCrop="0" Width="10" Height="10"/></LayerAnimation><LayerAnimation LayerId="4"><Frame XCrop="20" YCrop="0" Width="10" Height="10"/></LayerAnimation></LayerAnimations></Animation></Animations></AnimatedActor>"""
        rel = "resources/gfx/006.005_devil.anm2"
        self.write_mod_file("mod_a", rel, target.encode())
        self.write_mod_file("mod_b", rel, target.encode())
        self.write_mod_file("mod_a", "resources/gfx/target.png", b"png")
        self.write_mod_file("mod_b", "resources/gfx/target.png", b"png")
        source_rel = "resources/gfx/006.004_beggar.anm2"
        self.write_mod_file("mod_a", source_rel, source.encode())
        self.write_mod_file("mod_a", "resources/gfx/source.png", b"png")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/006.005_devil.anm2"]
        source_info = next(item for item in slot["sources"] if item["id"] == "mod:mod_a")
        return result, slot, source_info, self.mods / "mod_a" / source_rel

    def test_export_applies_added_anm2_layer(self):
        result, slot, source_info, source_file = self._write_edit_anm2s()
        edits = {
            "gfx/006.005_devil.anm2": {
                "target_source_id": source_info["id"],
                "operations": [{
                    "op": "add",
                    "source_file": str(source_file),
                    "layers": [{"id": "4", "name": "Tag"}],
                }],
            }
        }
        report = audit_selections(result, {"gfx/006.005_devil.anm2": source_info["id"]}, {}, edits)
        self.assertTrue(report["ok"], report)
        output = self.root / "out"
        export_cleaned_mods(self.mods, output, result, {"gfx/006.005_devil.anm2": source_info["id"]}, anm2_edits=edits)
        root = ET.parse(output / "mod_a" / "resources/gfx/006.005_devil.anm2").getroot()
        layers = {layer.get("Name"): layer.get("Id") for layer in root.findall("./Content/Layers/Layer")}
        tracks = {track.get("LayerId") for track in root.findall("./Animations/Animation/LayerAnimations/LayerAnimation")}
        self.assertIn("Tag", layers)
        self.assertIn(layers["Tag"], tracks)
        self.assertFalse((output / "mod_b" / "resources/gfx/006.005_devil.anm2").exists())

    def _write_animation_anm2s(self, target_has_extra=False):
        target_anims = '<Animation Name="Extra"><LayerAnimations><LayerAnimation LayerId="0"><Frame XCrop="20" YCrop="0" Width="10" Height="10"/></LayerAnimation></LayerAnimations></Animation>' if target_has_extra else ""
        target = f"""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="target.png"/></Spritesheets><Layers><Layer Name="Base" Id="0" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle"><LayerAnimations><LayerAnimation LayerId="0"><Frame XCrop="0" YCrop="0" Width="10" Height="10"/></LayerAnimation></LayerAnimations></Animation>{target_anims}</Animations></AnimatedActor>"""
        source = """<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="source.png"/></Spritesheets><Layers><Layer Name="Base" Id="0" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle"><LayerAnimations><LayerAnimation LayerId="0"><Frame XCrop="0" YCrop="0" Width="10" Height="10"/></LayerAnimation></LayerAnimations></Animation><Animation Name="Extra" FrameNum="12"><LayerAnimations><LayerAnimation LayerId="0"><Frame XCrop="20" YCrop="0" Width="10" Height="10"/></LayerAnimation></LayerAnimations></Animation></Animations></AnimatedActor>"""
        rel = "resources/gfx/006.005_devil.anm2"
        self.write_mod_file("mod_a", rel, target.encode())
        self.write_mod_file("mod_b", rel, target.encode())
        self.write_mod_file("mod_a", "resources/gfx/target.png", b"png")
        self.write_mod_file("mod_b", "resources/gfx/target.png", b"png")
        source_rel = "resources/gfx/006.006_extra.anm2"
        self.write_mod_file("mod_a", source_rel, source.encode())
        self.write_mod_file("mod_a", "resources/gfx/source.png", b"png")
        result = scan_mods(self.mods, self.catalog)
        slot = result.slots_by_path["gfx/006.005_devil.anm2"]
        source_info = next(item for item in slot["sources"] if item["id"] == "mod:mod_a")
        return result, source_info, self.mods / "mod_a" / source_rel

    def test_export_applies_added_animation(self):
        result, source_info, source_file = self._write_animation_anm2s()
        edits = {
            "gfx/006.005_devil.anm2": {
                "target_source_id": source_info["id"],
                "operations": [{
                    "op": "add_animation",
                    "source_file": str(source_file),
                    "animations": [{"name": "Extra"}],
                }],
            }
        }
        report = audit_selections(result, {"gfx/006.005_devil.anm2": source_info["id"]}, {}, edits)
        self.assertTrue(report["ok"], report)
        output = self.root / "out_anim"
        export_cleaned_mods(self.mods, output, result, {"gfx/006.005_devil.anm2": source_info["id"]}, anm2_edits=edits)
        root = ET.parse(output / "mod_a" / "resources/gfx/006.005_devil.anm2").getroot()
        animations = {animation.get("Name") for animation in root.findall("./Animations/Animation")}
        self.assertIn("Extra", animations)
        self.assertIn("Idle", animations)

    def test_export_applies_removed_animation(self):
        result, source_info, _ = self._write_animation_anm2s(target_has_extra=True)
        edits = {
            "gfx/006.005_devil.anm2": {
                "target_source_id": source_info["id"],
                "operations": [{"op": "remove_animation", "animations": [{"name": "Extra"}]}],
            }
        }
        report = audit_selections(result, {"gfx/006.005_devil.anm2": source_info["id"]}, {}, edits)
        self.assertTrue(report["ok"], report)
        output = self.root / "out_anim_remove"
        export_cleaned_mods(self.mods, output, result, {"gfx/006.005_devil.anm2": source_info["id"]}, anm2_edits=edits)
        root = ET.parse(output / "mod_a" / "resources/gfx/006.005_devil.anm2").getroot()
        animations = {animation.get("Name") for animation in root.findall("./Animations/Animation")}
        self.assertNotIn("Extra", animations)
        self.assertIn("Idle", animations)

    def test_anm2_sheet_path_with_parent_segments_resolves(self):
        from itm.scanner import anm2_spritesheet_details

        anm2_rel = "resources-dlc3/gfx/006.018_test.anm2"
        self.write_mod_file(
            "mod_a",
            anm2_rel,
            b'<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="..\\\\..\\\\resources-dlc3\\\\gfx\\\\items\\\\slots\\\\x.png"/></Spritesheets></Content></AnimatedActor>',
        )
        self.write_mod_file("mod_a", "resources-dlc3/gfx/items/slots/x.png", b"png")
        details = anm2_spritesheet_details(self.mods / "mod_a" / anm2_rel)
        self.assertTrue(details[0]["exists"])
        self.assertEqual(details[0]["logical"], "items/slots/x.png")

    def test_export_copies_and_repoints_spritesheet(self):
        result, source_info, _ = self._write_animation_anm2s()
        texture_rel = "resources/gfx/items/slots/new_texture.png"
        self.write_mod_file("mod_b", texture_rel, b"new-texture")
        texture_file = self.mods / "mod_b" / texture_rel
        edits = {
            "gfx/006.005_devil.anm2": {
                "target_source_id": source_info["id"],
                "operations": [{
                    "op": "set_sheet",
                    "sheet_id": "0",
                    "source_file": str(texture_file),
                    "source_logical": "gfx/items/slots/new_texture.png",
                }],
            }
        }
        report = audit_selections(result, {"gfx/006.005_devil.anm2": source_info["id"]}, {}, edits)
        self.assertTrue(report["ok"], report)
        output = self.root / "out_sheet"
        export_cleaned_mods(self.mods, output, result, {"gfx/006.005_devil.anm2": source_info["id"]}, anm2_edits=edits)
        root = ET.parse(output / "mod_a" / "resources/gfx/006.005_devil.anm2").getroot()
        sheet = root.find("./Content/Spritesheets/Spritesheet")
        self.assertEqual(sheet.get("Path"), "items\\slots\\new_texture.png")
        copied = output / "mod_a" / "resources/gfx/items/slots/new_texture.png"
        self.assertEqual(copied.read_bytes(), b"new-texture")

    def test_layer_edit_reports_missing_target_animation(self):
        from itm.anm2_edit import analyze_anm2_edit

        target = self.root / "target.anm2"
        source = self.root / "source.anm2"
        target.write_text("""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="target.png"/></Spritesheets><Layers><Layer Name="Base" Id="0" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle"><LayerAnimations><LayerAnimation LayerId="0"/></LayerAnimations></Animation></Animations></AnimatedActor>""", encoding="utf-8")
        source.write_text("""<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="source.png"/></Spritesheets><Layers><Layer Name="Base" Id="0" SpritesheetId="0"/><Layer Name="Tag" Id="4" SpritesheetId="0"/></Layers></Content><Animations><Animation Name="Idle"><LayerAnimations><LayerAnimation LayerId="4"><Frame XCrop="0" YCrop="0" Width="10" Height="10"/></LayerAnimation></LayerAnimations></Animation><Animation Name="Extra"><LayerAnimations><LayerAnimation LayerId="4"><Frame XCrop="10" YCrop="0" Width="10" Height="10"/></LayerAnimation></LayerAnimations></Animation></Animations></AnimatedActor>""", encoding="utf-8")
        analysis = analyze_anm2_edit(target, {
            "operations": [{"op": "add", "source_file": str(source), "layers": [{"id": "4", "name": "Tag"}]}]
        })
        self.assertTrue(analysis["ok"])
        self.assertTrue(any(issue["code"] == "edit_animation_missing" for issue in analysis["warnings"]))
        self.assertEqual(analysis["additions"][0]["skipped_animations"], ["Extra"])

    def test_export_applies_removed_anm2_layer(self):
        result, slot, source_info, _ = self._write_edit_anm2s(target_with_tag=True)
        edits = {
            "gfx/006.005_devil.anm2": {
                "target_source_id": source_info["id"],
                "operations": [{"op": "remove", "layers": [{"id": "4", "name": "Tag"}]}],
            }
        }
        report = audit_selections(result, {"gfx/006.005_devil.anm2": source_info["id"]}, {}, edits)
        self.assertTrue(report["ok"], report)
        output = self.root / "out_remove"
        export_cleaned_mods(self.mods, output, result, {"gfx/006.005_devil.anm2": source_info["id"]}, anm2_edits=edits)
        root = ET.parse(output / "mod_a" / "resources/gfx/006.005_devil.anm2").getroot()
        layers = {layer.get("Name") for layer in root.findall("./Content/Layers/Layer")}
        tracks = {track.get("LayerId") for track in root.findall("./Animations/Animation/LayerAnimations/LayerAnimation")}
        self.assertNotIn("Tag", layers)
        self.assertNotIn("4", tracks)


class SelectionCacheTests(unittest.TestCase):
    def test_old_scan_cache_version_is_ignored(self):
        from itm.app import AppState

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            config_path = root / "last_config.json"
            cache_path = root / "scan_cache.json"
            selection_path = root / "selection_cache.json"
            config_path.write_text(json.dumps({"mods_dir": str(root / "mods"), "game_dir": str(root / "game"), "vanilla_dir": "", "backup_compare_dir": ""}), encoding="utf-8")
            cache_path.write_text(json.dumps({"mods_dir": str(root / "mods"), "game_dir": str(root / "game"), "vanilla_dir": "", "backup_compare_dir": "", "groups": [], "stats": {}}), encoding="utf-8")
            with patch("itm.app.CONFIG_PATH", config_path), patch("itm.app.CACHE_PATH", cache_path), patch("itm.app.SELECTION_PATH", selection_path):
                state = AppState()
                self.assertIsNone(state.scan_result)

    def test_scan_file_cache_survives_state_reload(self):
        from itm.app import AppState
        from itm.scanner import ScanResult

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            config_path = root / "last_config.json"
            cache_path = root / "scan_cache.json"
            selection_path = root / "selection_cache.json"
            config_path.write_text(json.dumps({"mods_dir": str(root / "mods"), "game_dir": str(root / "game"), "vanilla_dir": "", "backup_compare_dir": ""}), encoding="utf-8")
            file_cache = {"mod-file": {"signature": {"size": 3}, "hash": "abc", "scope": "mod", "anm2_specs": []}}
            with patch("itm.app.CONFIG_PATH", config_path), patch("itm.app.CACHE_PATH", cache_path), patch("itm.app.SELECTION_PATH", selection_path):
                state = AppState()
                state.scan_result = ScanResult(str(root / "mods"), str(root / "game"), [], {}, file_cache=file_cache)
                state.save_cache()
                restored = AppState()
                self.assertEqual(restored.scan_result.file_cache, {})
                restored.ensure_file_cache()
                self.assertEqual(restored.scan_result.file_cache, file_cache)

    def test_anm2_edits_survive_dirty_selection_cache(self):
        from itm.app import AppState

        with tempfile.TemporaryDirectory() as temp:
            selection_path = Path(temp) / "selection_cache.json"
            edits = {
                "gfx/test.anm2": {
                    "target_source_id": "mod:a",
                    "operations": [{"op": "remove", "layers": [{"id": "4", "name": "Tag"}]}],
                }
            }
            with patch("itm.app.SELECTION_PATH", selection_path):
                state = AppState()
                state.save_selections({"gfx/test.anm2": "mod:a"}, {}, "key", {}, anm2_edits=edits)
                restored = AppState()
                self.assertEqual(restored.anm2_edits, edits)

    def test_applied_selection_cache_is_not_restored(self):
        from itm.app import AppState

        with tempfile.TemporaryDirectory() as temp:
            selection_path = Path(temp) / "selection_cache.json"
            with patch("itm.app.SELECTION_PATH", selection_path):
                state = AppState()
                state.save_selections({"gfx/test.png": "mod:a"}, {"group": "note"}, "key", {}, dirty=False)
                restored = AppState()
                self.assertEqual(restored.selections, {})
                self.assertEqual(restored.mixes, {})
                self.assertEqual(restored.notes, {"group": "note"})

    def test_legacy_selection_cache_without_dirty_is_ignored(self):
        from itm.app import AppState

        with tempfile.TemporaryDirectory() as temp:
            selection_path = Path(temp) / "selection_cache.json"
            selection_path.write_text(json.dumps({"selection_key": "key", "selections": {"gfx/test.png": "mod:a"}, "mixes": {}, "notes": {}}), encoding="utf-8")
            with patch("itm.app.SELECTION_PATH", selection_path):
                restored = AppState()
                self.assertEqual(restored.selections, {})
                self.assertEqual(restored.mixes, {})

    def test_backup_settings_survive_state_reload(self):
        from itm.app import AppState

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            config_path = root / "last_config.json"
            with patch("itm.app.CONFIG_PATH", config_path), patch("itm.app.CACHE_PATH", root / "scan_cache.json"), patch("itm.app.SELECTION_PATH", root / "selection_cache.json"):
                state = AppState()
                state.mods_dir = root / "mods"
                state.game_dir = root / "game"
                state.backup_dir = root / "backups"
                state.backup_enabled = True
                state.ui_options = {"applyVisibleOnly": False, "syncBaseToDlc": True, "autoNextSlot": True}
                state.save_config()
                restored = AppState()
                self.assertEqual(restored.backup_dir, root / "backups")
                self.assertTrue(restored.backup_enabled)
                self.assertEqual(restored.ui_options, state.ui_options)

    def test_selections_and_notes_survive_state_reload(self):
        from itm.app import AppState

        with tempfile.TemporaryDirectory() as temp:
            cache_path = Path(temp) / "selection_cache.json"
            with patch("itm.app.SELECTION_PATH", cache_path):
                state = AppState()
                state.save_selections(
                    {"gfx/test.png": "mod:test"},
                    {"boss:test": "保留动画"},
                    "itm:game:mods",
                    {"gfx/test.anm2": {"base_source_id": "mod:a", "sheet_sources": {"0": "mod:b"}}},
                )
                restored = AppState()
                self.assertEqual(restored.selections, {"gfx/test.png": "mod:test"})
                self.assertEqual(restored.notes, {"boss:test": "保留动画"})
                self.assertEqual(restored.mixes, {"gfx/test.anm2": {"base_source_id": "mod:a", "sheet_sources": {"0": "mod:b"}}})
                self.assertEqual(restored.selection_key, "itm:game:mods")

if __name__ == "__main__":
    unittest.main()

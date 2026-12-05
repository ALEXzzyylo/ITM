import unittest

from itm.scanner_relations import finalize_slots
from itm.scanner_rules import (
    conflict_type_for,
    is_vanilla_only,
    should_include_slot,
    slot_is_vanilla_only,
    summarize_entries,
)


def entry(mod, digest, prefix="resources", copy=False):
    return {
        "mod": mod,
        "hash": digest,
        "is_copy": copy,
        "target_rel": f"{prefix}/gfx/test.png",
        "original_rel": f"{prefix}/gfx/test{'(2)' if copy else ''}.png",
    }


class ScannerRulesTests(unittest.TestCase):
    def test_two_mods_are_real_conflict(self):
        summary = summarize_entries([entry("a", "1"), entry("b", "2")])
        self.assertTrue(summary.actual_conflict)
        self.assertFalse(summary.same_content_only)
        self.assertEqual(conflict_type_for(summary), "cross_mod_same_namespace")
        self.assertTrue(should_include_slot(summary, False, False, False, None))

    def test_cross_namespace_has_dlc_type(self):
        summary = summarize_entries([entry("a", "1"), entry("b", "2", prefix="resources-dlc3")])
        self.assertEqual(conflict_type_for(summary), "cross_mod_dlc_override")

    def test_same_mod_dlc_fallback(self):
        summary = summarize_entries(
            [
                entry("a", "1", prefix="resources"),
                entry("a", "2", prefix="resources-dlc3"),
            ]
        )
        self.assertEqual(conflict_type_for(summary), "intra_mod_dlc_fallback")

    def test_backup_only_requires_flag(self):
        summary = summarize_entries([entry("备份/a", "1")])
        self.assertTrue(summary.backup_only)
        self.assertFalse(should_include_slot(summary, False, False, True, None))
        self.assertTrue(should_include_slot(summary, False, True, True, None))
        self.assertEqual(conflict_type_for(summary), "backup_only")

    def test_vanilla_only_rules(self):
        summary = summarize_entries([entry("a", "mod-hash")])
        self.assertFalse(summary.actual_conflict)
        self.assertFalse(is_vanilla_only(summary, False, "vanilla-hash"))
        self.assertTrue(is_vanilla_only(summary, True, "vanilla-hash"))
        self.assertTrue(should_include_slot(summary, True, False, False, "vanilla-hash"))
        self.assertFalse(should_include_slot(summary, False, False, False, "vanilla-hash"))
        self.assertFalse(is_vanilla_only(summary, True, "mod-hash"))

    def test_slot_level_vanilla_only_matches_entries(self):
        slot = {
            "sources": [
                {"is_vanilla": True, "is_backup": False, "is_copy": False, "hash": "v", "mods": ["Vanilla"]},
                {"is_vanilla": False, "is_backup": False, "is_copy": False, "hash": "m", "mods": ["a"], "target_rel": "resources/gfx/test.png"},
            ],
            "backup_only": False,
            "backup_compare": False,
        }
        self.assertTrue(slot_is_vanilla_only(slot, True))
        self.assertFalse(slot_is_vanilla_only(slot, False))

    def test_finalize_slots_sets_naming_variants_and_groups(self):
        slots = [
            {"path": "gfx/characters/costumes/costume_1_foo bar.png", "group_key": "item:1", "display_name": "Foo", "category": "Costume", "kind": "Costume sprite", "sources": []},
            {"path": "gfx/characters/costumes/costume_1_foo_bar.png", "group_key": "item:1", "display_name": "Foo", "category": "Costume", "kind": "Costume sprite", "sources": []},
        ]
        groups, index = finalize_slots(slots)
        self.assertEqual(len(groups), 1)
        self.assertEqual(len(groups[0]["slots"]), 2)
        self.assertEqual(
            index["gfx/characters/costumes/costume_1_foo bar.png"]["naming_variants"],
            ["gfx/characters/costumes/costume_1_foo_bar.png"],
        )
        self.assertEqual(index["gfx/characters/costumes/costume_1_foo bar.png"]["naming_references"], [])


if __name__ == "__main__":
    unittest.main()

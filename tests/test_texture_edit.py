import tempfile
import unittest
from pathlib import Path

from PIL import Image

from itm.catalog import VanillaCatalog
from itm.compat import audit_selections
from itm.exporter import apply_cleaned_mods, export_cleaned_mods
from itm.scanner import scan_mods


class TextureEditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.mods = self.root / "mods"
        self.mods.mkdir()
        self.catalog = VanillaCatalog(self.root / "catalog.db")
        self.rel = "resources/gfx/test.png"
        self.target_path = self.mods / "mod_a" / self.rel
        self.source_path = self.mods / "mod_b" / self.rel
        self._write_png(self.target_path, (255, 0, 0, 255))
        self._write_png(
            self.source_path,
            (0, 255, 0, 255),
            transparent={(0, 0), (2, 2)},
        )
        self.result = scan_mods(self.mods, self.catalog)
        slot = self.result.slots_by_path["gfx/test.png"]
        self.target_source = next(source for source in slot["sources"] if source["id"] == "mod:mod_a")
        self.source_source = next(source for source in slot["sources"] if source["id"] == "mod:mod_b")
        self.selections = {"gfx/test.png": self.target_source["id"]}
        self.texture_edits = {
            "gfx/test.png": {
                "target_source_id": self.target_source["id"],
                "operations": [
                    {
                        "source_id": self.source_source["id"],
                        "regions": [
                            {"x": 0, "y": 0, "width": 1, "height": 1, "mode": "opaque"},
                            {"x": 1, "y": 1, "width": 1, "height": 1, "mode": "replace"},
                            {"x": 2, "y": 2, "width": 1, "height": 1, "mode": "replace"},
                        ],
                    }
                ],
            }
        }

    def tearDown(self):
        self.catalog.close()
        self.temp.cleanup()

    def _write_png(self, path, color, transparent=None):
        path.parent.mkdir(parents=True, exist_ok=True)
        image = Image.new("RGBA", (4, 4), color)
        for point in transparent or ():
            image.putpixel(point, (0, 0, 0, 0))
        image.save(path)

    def test_audit_accepts_valid_texture_edit(self):
        report = audit_selections(
            self.result,
            self.selections,
            texture_edits=self.texture_edits,
        )
        self.assertTrue(report["ok"], report)

    def test_apply_copies_regions_with_alpha_modes(self):
        manifest = apply_cleaned_mods(
            self.mods,
            self.result,
            self.selections,
            texture_edits=self.texture_edits,
        )
        self.assertTrue(any(Path(path).as_posix().endswith("resources/gfx/test.png") for path in manifest["texture_edited"]))
        with Image.open(self.target_path) as image:
            self.assertEqual(image.getpixel((0, 0)), (255, 0, 0, 255))
            self.assertEqual(image.getpixel((1, 1)), (0, 255, 0, 255))
            self.assertEqual(image.getpixel((2, 2))[3], 0)

    def test_export_applies_texture_edit_to_output(self):
        output = self.root / "exported"
        manifest = export_cleaned_mods(
            self.mods,
            output,
            self.result,
            self.selections,
            texture_edits=self.texture_edits,
        )
        self.assertTrue(any(Path(path).as_posix().endswith("resources/gfx/test.png") for path in manifest["texture_edited"]))
        with Image.open(output / "mod_a" / self.rel) as image:
            self.assertEqual(image.getpixel((1, 1)), (0, 255, 0, 255))
            self.assertEqual(image.getpixel((2, 2))[3], 0)

    def test_inverse_replaces_outside_selection(self):
        inverse_edit = {
            "gfx/test.png": {
                "target_source_id": self.target_source["id"],
                "operations": [
                    {
                        "source_id": self.source_source["id"],
                        "invert": True,
                        "mode": "replace",
                        "regions": [{"x": 1, "y": 1, "width": 1, "height": 1, "mode": "replace"}],
                    }
                ],
            }
        }
        apply_cleaned_mods(
            self.mods,
            self.result,
            self.selections,
            texture_edits=inverse_edit,
        )
        with Image.open(self.target_path) as image:
            self.assertEqual(image.getpixel((1, 1)), (255, 0, 0, 255))
            self.assertEqual(image.getpixel((3, 3)), (0, 255, 0, 255))
            self.assertEqual(image.getpixel((0, 0))[3], 0)

    def test_audit_rejects_region_out_of_bounds(self):
        edit = {
            "gfx/test.png": {
                "target_source_id": self.target_source["id"],
                "operations": [
                    {
                        "source_id": self.source_source["id"],
                        "regions": [{"x": 3, "y": 3, "width": 2, "height": 2}],
                    }
                ],
            }
        }
        report = audit_selections(self.result, self.selections, texture_edits=edit)
        self.assertFalse(report["ok"])
        self.assertTrue(any(issue["code"] == "texture_region_source_out_of_bounds" for issue in report["issues"]))

    def test_audit_requires_target_source_to_be_selected(self):
        report = audit_selections(
            self.result,
            {"gfx/test.png": self.source_source["id"]},
            texture_edits=self.texture_edits,
        )
        self.assertFalse(report["ok"])
        self.assertTrue(any(issue["code"] == "texture_target_not_selected" for issue in report["issues"]))

    def test_audit_reports_missing_texture_source(self):
        edit = {
            "gfx/test.png": {
                "target_source_id": self.target_source["id"],
                "operations": [
                    {
                        "source_id": "mod:missing",
                        "regions": [{"x": 0, "y": 0, "width": 1, "height": 1}],
                    }
                ],
            }
        }
        report = audit_selections(self.result, self.selections, texture_edits=edit)
        self.assertFalse(report["ok"])
        self.assertTrue(any(issue["code"] == "texture_source_missing" for issue in report["issues"]))


if __name__ == "__main__":
    unittest.main()

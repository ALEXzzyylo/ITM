import tempfile
import unittest
from pathlib import Path

from itm.anm2 import describe_anm2
from itm.scanner import anm2_dependencies


class Anm2Tests(unittest.TestCase):
    def test_describe_animation_and_spritesheet(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            gfx = root / "resources" / "gfx"
            gfx.mkdir(parents=True)
            (gfx / "test.png").write_bytes(b"png")
            anm2 = gfx / "test.anm2"
            anm2.write_text(
                """<AnimatedActor>
<Info Fps="30"/>
<Content><Spritesheets><Spritesheet Id="0" Path="test.png"/></Spritesheets>
<Layers><Layer Id="0" Name="body" SpritesheetId="0"/></Layers></Content>
<Animations DefaultAnimation="Idle"><Animation Name="Idle" FrameNum="1" Loop="true">
<LayerAnimations><LayerAnimation LayerId="0"><Frame Delay="1" XCrop="0" YCrop="0" Width="32" Height="32"/></LayerAnimation></LayerAnimations>
</Animation></Animations></AnimatedActor>""",
                encoding="utf-8",
            )
            desc = describe_anm2(anm2)
            self.assertEqual(desc["default_animation"], "Idle")
            self.assertTrue(desc["spritesheets"][0]["exists"])
            self.assertEqual(desc["animations"][0]["tracks"][0]["frames"][0]["width"], 32)

    def test_relative_spritesheet_path_resolves_from_anm2_directory(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            sheet = root / "resources/gfx/characters/costumes/test.png"
            sheet.parent.mkdir(parents=True)
            sheet.write_bytes(b"png")
            anm2 = root / "resources/gfx/characters/test.anm2"
            anm2.write_text(
                """<AnimatedActor><Content><Spritesheets><Spritesheet Id="0" Path="costumes/test.png"/></Spritesheets></Content></AnimatedActor>""",
                encoding="utf-8",
            )
            desc = describe_anm2(anm2)
            self.assertTrue(desc["spritesheets"][0]["exists"])
            self.assertEqual(desc["spritesheets"][0]["logical"], "characters/costumes/test.png")
            self.assertEqual(anm2_dependencies(anm2), ["characters/costumes/test.png"])

    def test_explicit_pivot_is_preserved(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            anm2 = root / "test.anm2"
            anm2.write_text(
                """<AnimatedActor><Animations><Animation Name="Idle"><LayerAnimations><LayerAnimation LayerId="0">
<Frame Delay="1" Width="32" Height="32" XPivot="16" YPivot="32"/></LayerAnimation></LayerAnimations></Animation></Animations></AnimatedActor>""",
                encoding="utf-8",
            )
            frame = describe_anm2(anm2)["animations"][0]["tracks"][0]["frames"][0]
            self.assertEqual((frame["pivot_x"], frame["pivot_y"]), (16, 32))


if __name__ == "__main__":
    unittest.main()

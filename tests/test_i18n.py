import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from itm import i18n


class I18nTests(unittest.TestCase):
    def setUp(self):
        self._original = i18n.current_language()

    def tearDown(self):
        i18n.set_language(self._original)
        i18n.reload_locales()

    def test_locales_share_the_same_keys(self):
        english = i18n._table("en")
        chinese = i18n._table("zh-CN")
        self.assertTrue(english)
        self.assertEqual(set(english), set(chinese))

    def test_interpolation_and_fallback(self):
        i18n.set_language("zh-CN")
        self.assertEqual(
            i18n.tr("compat.messagePrefix", label="A", message="B"),
            "A：B",
        )
        i18n.set_language("fr")
        self.assertEqual(i18n.current_language(), "fr")
        self.assertEqual(i18n.tr("backend.progress.apply"), "Applying resource selections")
        i18n.set_language("not a code")
        self.assertEqual(i18n.current_language(), "en")

    def test_missing_key_returns_key(self):
        i18n.set_language("en")
        self.assertEqual(i18n.tr("missing.key"), "missing.key")

    def test_available_languages_include_builtins(self):
        codes = [item["code"] for item in i18n.available_languages()]
        self.assertEqual(codes[0], "en")
        self.assertIn("zh-CN", codes)
        self.assertNotIn("local.example", codes)

    def test_locale_directory_env_override(self):
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.dict(os.environ, {"ITM_LOCALES_DIR": tmp}):
                self.assertEqual(i18n._builtin_dir(), Path(tmp))
                self.assertEqual(i18n.external_locales_dir(), Path(tmp))

    def test_external_folder_overrides_and_extends(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "en.json").write_text(
                json.dumps({"_meta": {"nativeName": "English"}, "backend.progress.apply": "FROM EXTERNAL"}),
                encoding="utf-8",
            )
            (root / "xx.json").write_text(
                json.dumps({"_meta": {"nativeName": "Test Language"}}),
                encoding="utf-8",
            )
            with mock.patch.object(i18n, "external_locales_dir", return_value=root):
                i18n.reload_locales()
                i18n.set_language("en")
                self.assertEqual(i18n.tr("backend.progress.apply"), "FROM EXTERNAL")
                self.assertEqual(i18n.tr("toast.scanDone"), "Scan complete.")
                languages = {item["code"]: item["name"] for item in i18n.available_languages()}
                self.assertEqual(languages["xx"], "Test Language")
                self.assertIn("zh-CN", languages)


if __name__ == "__main__":
    unittest.main()

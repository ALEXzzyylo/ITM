from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

FALLBACK_LANGUAGE = "en"
LANGUAGE_CODE = re.compile(r"^[A-Za-z0-9_-]+$")

_language = FALLBACK_LANGUAGE
_tables: dict[str, dict] = {}


def _builtin_dir() -> Path:
    configured = os.environ.get("ITM_LOCALES_DIR")
    candidates = [Path(configured)] if configured else [Path(__file__).resolve().parent / "locales"]
    if getattr(sys, "frozen", False):
        candidates.append(Path(sys.executable).resolve().parent / "locales")
    bundle = getattr(sys, "_MEIPASS", None)
    if bundle:
        candidates.append(Path(bundle) / "itm" / "locales")
        candidates.append(Path(bundle) / "locales")
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return candidates[0]


def external_locales_dir() -> Path:
    configured = os.environ.get("ITM_LOCALES_DIR")
    if configured:
        return Path(configured)
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent / "locales"
    return Path(__file__).resolve().parents[2] / "locales"


def _sources() -> list[Path]:
    external = external_locales_dir()
    builtin = _builtin_dir()
    if external == builtin:
        return [builtin]
    return [external, builtin]


def reload_locales() -> None:
    _tables.clear()


def _read(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def available_languages() -> list[dict]:
    entries: dict[str, dict] = {}
    for directory in reversed(_sources()):
        if not directory.exists():
            continue
        for path in sorted(directory.glob("*.json")):
            code = path.stem
            if not LANGUAGE_CODE.fullmatch(code):
                continue
            data = _read(path) or {}
            meta = data.get("_meta") or {}
            entries[code] = {
                "code": code,
                "name": str(meta.get("nativeName") or meta.get("name") or code),
            }
    return sorted(
        entries.values(),
        key=lambda item: (item["code"] != FALLBACK_LANGUAGE, item["name"].lower()),
    )


def locale_payload(language: str) -> dict | None:
    if not LANGUAGE_CODE.fullmatch(language or ""):
        return None
    builtin = _read(_builtin_dir() / f"{language}.json") or {}
    external = _read(external_locales_dir() / f"{language}.json") or {}
    merged = {**builtin, **external}
    return merged or None


def _table(language: str) -> dict:
    if language not in _tables:
        _tables[language] = locale_payload(language) or {}
    return _tables[language]


def normalize(language: str | None) -> str:
    value = (language or "").strip()
    if not value or not LANGUAGE_CODE.fullmatch(value):
        return FALLBACK_LANGUAGE
    if value.lower().startswith("zh"):
        return "zh-CN"
    return value


def set_language(language: str | None) -> None:
    global _language
    _language = normalize(language)


def current_language() -> str:
    return _language


def tr(key: str, **params) -> str:
    text = _table(_language).get(key)
    if text is None:
        text = _table(FALLBACK_LANGUAGE).get(key, key)
    for name, value in params.items():
        text = text.replace("{" + name + "}", str(value))
    return text

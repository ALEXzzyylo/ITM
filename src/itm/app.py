from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import sys
import threading
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from . import __version__, i18n
from .anm2 import describe_anm2
from .catalog import VanillaCatalog, build_catalog
from .compat import audit_selections
from .exporter import apply_cleaned_mods, export_cleaned_mods
from .scanner import ScanResult, scan_mods

APP_DIR = Path(__file__).resolve().parent


def _source_data_dir() -> Path:
    return APP_DIR.parent.parent / "dist" / ".private" / "dev-data"


if os.environ.get("ITM_DATA_DIR"):
    DATA_DIR = Path(os.environ["ITM_DATA_DIR"]).expanduser()
elif getattr(sys, "frozen", False):
    DATA_DIR = Path(sys.executable).resolve().parent / "data"
else:
    DATA_DIR = _source_data_dir()
DATA_DIR.mkdir(parents=True, exist_ok=True)
CONFIG_PATH = DATA_DIR / "last_config.json"
CACHE_PATH = DATA_DIR / "scan_cache.json"
SELECTION_PATH = DATA_DIR / "selection_cache.json"
CACHE_VERSION = 28
_RE_VANILLA_ROOT = re.compile(r"(?i)^.*?[\\/]vanilla_resources(?=[\\/]|$)")


def _rebase_value(value, old_root: Path, new_root: Path):
    old = str(old_root).rstrip("\\/")
    new = str(new_root).rstrip("\\/")
    old_folded = os.path.normcase(old)

    def rebase_text(text: str) -> str:
        folded = os.path.normcase(text)
        if folded == old_folded:
            return new
        if folded.startswith(old_folded + os.sep):
            return new + text[len(old):]
        return text

    if isinstance(value, dict):
        return {_rebase_value(key, old_root, new_root): _rebase_value(item, old_root, new_root) for key, item in value.items()}
    if isinstance(value, list):
        return [_rebase_value(item, old_root, new_root) for item in value]
    if isinstance(value, str):
        return rebase_text(value)
    return value


def _rebase_vanilla_value(value, new_root: Path):
    replacement = str(new_root).rstrip("\\/")
    if isinstance(value, dict):
        return {_rebase_vanilla_value(key, new_root): _rebase_vanilla_value(item, new_root) for key, item in value.items()}
    if isinstance(value, list):
        return [_rebase_vanilla_value(item, new_root) for item in value]
    if isinstance(value, str):
        return _RE_VANILLA_ROOT.sub(lambda _match: replacement, value)
    return value


def _rebase_cache_data(data, cached_vanilla: str, current_vanilla: Path | None):
    if not current_vanilla or not current_vanilla.exists():
        return data
    if str(current_vanilla) == cached_vanilla:
        return data
    data = _rebase_vanilla_value(data, current_vanilla)
    cached_vanilla_path = Path(cached_vanilla) if cached_vanilla else None
    if cached_vanilla_path is None or not cached_vanilla_path.exists():
        data = _rebase_value(data, cached_vanilla_path, current_vanilla)
    return data


def _rebase_scan_result(result: ScanResult | None, new_root: Path | None):
    if result is None or new_root is None:
        return
    result.groups = _rebase_vanilla_value(result.groups, new_root)
    result.file_cache = _rebase_vanilla_value(result.file_cache, new_root)
    result.slots_by_path = {slot["path"]: slot for group in result.groups for slot in group["slots"]}


def resolve_vanilla_source(raw_path: str) -> Path | None:
    raw = Path(raw_path).expanduser() if raw_path else None
    if raw is None:
        return None
    raw = raw.resolve()
    if raw.is_file() and raw.suffix.lower() == ".zip":
        target = DATA_DIR / "vanilla_resources"
        if not (target / "resources" / "gfx").exists():
            target.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(raw) as archive:
                for info in archive.infolist():
                    name = info.filename.replace("\\", "/")
                    if name.startswith("/") or ".." in Path(name).parts:
                        raise RuntimeError(i18n.tr("backend.error.unsafeZip"))
                archive.extractall(target)
        return target
    return raw


def detect_mod_order(game_dir: Path | None = None) -> list[str]:
    candidates = [Path.home() / "Documents" / "My Games" / "Binding of Isaac Repentance+" / "log.txt"]
    if game_dir:
        candidates.append(game_dir / "log.txt")
    order: list[str] = []
    for log_path in candidates:
        if not log_path.exists():
            continue
        try:
            lines = log_path.read_text(encoding="utf-8", errors="ignore").splitlines()
        except OSError:
            continue
        for line in lines:
            match = re.search(r"LOADED MOD\s+.*[\\/]mods[\\/]([^\\/]+)[\\/]", line, re.IGNORECASE)
            if not match:
                continue
            name = match.group(1)
            if name in order:
                order.remove(name)
            order.append(name)
        if order:
            break
    return order


def static_dir() -> Path:
    configured = os.environ.get("ITM_STATIC_DIR")
    candidates = [
        Path(configured) if configured else None,
        APP_DIR / "static",
        Path(sys.executable).resolve().parent / "static" if getattr(sys, "frozen", False) else APP_DIR / "static",
        Path(getattr(sys, "_MEIPASS", APP_DIR)) / "itm" / "static",
        Path(getattr(sys, "_MEIPASS", APP_DIR)) / "static",
    ]
    for candidate in candidates:
        if candidate and candidate.exists():
            return candidate
    return Path(configured) if configured else APP_DIR / "static"


class AppState:
    def __init__(self):
        self.mods_dir: Path | None = None
        self.game_dir: Path | None = None
        self.vanilla_dir: Path | None = None
        self.backup_compare_dir: Path | None = None
        self.backup_dir: Path | None = None
        self.backup_enabled = False
        self.language = ""
        self.ui_options: dict = {}
        self.catalog: VanillaCatalog | None = None
        self.scan_result: ScanResult | None = None
        self.cache_time = ""
        self.selections: dict = {}
        self.notes: dict = {}
        self.mixes: dict = {}
        self.anm2_edits: dict = {}
        self.texture_edits: dict = {}
        self.selection_key = ""
        self.carried_file_cache: dict = {}
        self.file_cache_loaded = False
        self.db_path = DATA_DIR / "asset_catalog.db"
        self._load_config()
        if self._discard_stale_auto_vanilla():
            self.save_config()
        self._load_cache()
        self._load_selections()

    def _discard_stale_auto_vanilla(self) -> bool:
        path = self.vanilla_dir
        if not path or path.name.lower() != "vanilla_resources":
            return False
        has_gfx = any((path / name / "gfx").exists() for name in ("resources", "resources-dlc3"))
        if has_gfx:
            return False
        self.vanilla_dir = None
        return True

    def _load_config(self):
        if not CONFIG_PATH.exists():
            return
        try:
            data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            self.mods_dir = Path(data["mods_dir"]) if data.get("mods_dir") else None
            self.game_dir = Path(data["game_dir"]) if data.get("game_dir") else None
            self.vanilla_dir = Path(data["vanilla_dir"]) if data.get("vanilla_dir") else None
            self.backup_compare_dir = Path(data["backup_compare_dir"]) if data.get("backup_compare_dir") else None
            self.backup_dir = Path(data["backup_dir"]) if data.get("backup_dir") else None
            self.backup_enabled = bool(data.get("backup_enabled", False))
            self.language = str(data.get("language", "") or "")
            self.ui_options = data.get("ui_options", {})
        except Exception:
            pass

    def save_config(self):
        CONFIG_PATH.write_text(
            json.dumps(
                {
                    "mods_dir": str(self.mods_dir) if self.mods_dir else "",
                    "game_dir": str(self.game_dir) if self.game_dir else "",
                    "vanilla_dir": str(self.vanilla_dir) if self.vanilla_dir else "",
                    "backup_compare_dir": str(self.backup_compare_dir) if self.backup_compare_dir else "",
                    "backup_dir": str(self.backup_dir) if self.backup_dir else "",
                    "backup_enabled": self.backup_enabled,
                    "language": self.language,
                    "ui_options": self.ui_options,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

    def _file_cache_path(self) -> Path:
        return CACHE_PATH.with_name("file_cache.json")

    def save_cache(self):
        if not self.scan_result:
            return
        self.ensure_file_cache()
        from datetime import datetime
        self.cache_time = datetime.now().isoformat(timespec="seconds")
        self._file_cache_path().write_text(
            json.dumps(
                {
                    "version": CACHE_VERSION,
                    "vanilla_dir": str(self.vanilla_dir),
                    "file_cache": self.scan_result.file_cache,
                },
                ensure_ascii=False,
                separators=(",", ":"),
            ),
            encoding="utf-8",
        )
        CACHE_PATH.write_text(
            json.dumps(
                {
                    "version": CACHE_VERSION,
                    "mods_dir": str(self.mods_dir),
                    "game_dir": str(self.game_dir),
                    "vanilla_dir": str(self.vanilla_dir),
                    "backup_compare_dir": str(self.backup_compare_dir),
                    "cached_at": self.cache_time,
                    "groups": self.scan_result.groups,
                    "stats": self.scan_result.stats,
                },
                ensure_ascii=False,
                separators=(",", ":"),
            ),
            encoding="utf-8",
        )

    def ensure_file_cache(self):
        if self.file_cache_loaded or self.scan_result is None:
            return
        self.file_cache_loaded = True
        path = self._file_cache_path()
        if not path.exists():
            return
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if data.get("version") != CACHE_VERSION:
                return
            self.scan_result.file_cache = _rebase_cache_data(
                data.get("file_cache", {}),
                data.get("vanilla_dir", ""),
                self.vanilla_dir,
            )
        except Exception:
            pass

    def set_scan_result(self, result: ScanResult):
        self.scan_result = result
        self.file_cache_loaded = True

    def _load_cache(self):
        if not CACHE_PATH.exists():
            return
        try:
            data = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            cached_vanilla = data.get("vanilla_dir", "")
            data = _rebase_cache_data(data, cached_vanilla, self.vanilla_dir)
            if str(self.mods_dir) != data.get("mods_dir") or str(self.game_dir) != data.get("game_dir") or str(self.vanilla_dir) != data.get("vanilla_dir") or str(self.backup_compare_dir) != data.get("backup_compare_dir"):
                return
            if data.get("version") != CACHE_VERSION:
                self.carried_file_cache = data.get("file_cache", {})
                return
            self.scan_result = ScanResult(
                data["mods_dir"],
                data["game_dir"],
                data.get("groups", []),
                data.get("stats", {}),
            )
            self.scan_result.slots_by_path = {slot["path"]: slot for group in self.scan_result.groups for slot in group["slots"]}
            self.cache_time = data.get("cached_at", "")
            self.file_cache_loaded = False
            if self.db_path.exists():
                self.catalog = VanillaCatalog(self.db_path)
                if self.vanilla_dir:
                    self.catalog.rebase_vanilla_paths(self.vanilla_dir)
        except Exception:
            self.scan_result = None

    def _load_selections(self):
        if not SELECTION_PATH.exists():
            return
        try:
            data = json.loads(SELECTION_PATH.read_text(encoding="utf-8"))
            self.notes = data.get("notes", {})
            self.selection_key = data.get("selection_key", "")
            if data.get("dirty", False):
                self.selections = data.get("selections", {})
                self.mixes = data.get("mixes", {})
                self.anm2_edits = data.get("anm2_edits", {})
                self.texture_edits = data.get("texture_edits", {})
            else:
                self.selections = {}
                self.mixes = {}
                self.anm2_edits = {}
                self.texture_edits = {}
        except Exception:
            self.selections = {}
            self.notes = {}
            self.mixes = {}
            self.anm2_edits = {}
            self.texture_edits = {}

    def save_selections(
        self,
        selections: dict,
        notes: dict,
        selection_key: str = "",
        mixes: dict | None = None,
        dirty: bool = True,
        anm2_edits: dict | None = None,
        texture_edits: dict | None = None,
    ):
        self.selections = selections
        self.notes = notes
        self.mixes = mixes or {}
        self.anm2_edits = anm2_edits or {}
        self.texture_edits = texture_edits or {}
        self.selection_key = selection_key
        SELECTION_PATH.write_text(
            json.dumps(
                {
                    "selection_key": selection_key,
                    "selections": selections,
                    "notes": notes,
                    "mixes": self.mixes,
                    "anm2_edits": self.anm2_edits,
                    "texture_edits": self.texture_edits,
                    "dirty": dirty,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

    def status(self) -> dict:
        return {
            "version": __version__,
            "mods_dir": str(self.mods_dir) if self.mods_dir else "",
            "game_dir": str(self.game_dir) if self.game_dir else "",
            "vanilla_dir": str(self.vanilla_dir) if self.vanilla_dir else "",
            "backup_compare_dir": str(self.backup_compare_dir) if self.backup_compare_dir else "",
            "backup_dir": str(self.backup_dir) if self.backup_dir else "",
            "backup_enabled": self.backup_enabled,
            "language": self.language,
            "ui_options": self.ui_options,
            "catalog_assets": self.catalog.count() if self.catalog else 0,
            "scan_stats": self.scan_result.stats if self.scan_result else {},
            "cache_time": self.cache_time,
            "selections": self.selections,
            "notes": self.notes,
            "mixes": self.mixes,
            "anm2_edits": self.anm2_edits,
            "texture_edits": self.texture_edits,
            "selection_key": self.selection_key,
        }


STATE = AppState()
JOB_LOCK = threading.Lock()
JOB_STATE = {
    "id": "",
    "kind": "",
    "status": "idle",
    "progress": 0,
    "message": "",
    "result": None,
    "error": "",
}


def _update_job(**changes):
    with JOB_LOCK:
        JOB_STATE.update(changes)


def _job_progress_callback(job_id: str):
    def callback(stage: str, current: int, total: int):
        if stage in ("copy", "backup"):
            base, span = 0, 35
        elif stage == "apply":
            base, span = 35, 55
        else:
            base, span = 90, 10
        ratio = current / total if total else 1
        label = i18n.tr(f"backend.progress.{stage}")
        with JOB_LOCK:
            if JOB_STATE["id"] != job_id:
                return
            JOB_STATE["progress"] = min(99, int(base + span * ratio))
            JOB_STATE["message"] = f"{label} {current}/{total}" if total else label

    return callback


def _run_job(job_id: str, worker, language: str = ""):
    if language:
        i18n.set_language(language)
    try:
        result = worker(job_id)
        _update_job(status="done", progress=100, message=i18n.tr("backend.progress.done"), result=result, error="")
    except Exception as exc:
        _update_job(status="error", message=i18n.tr("backend.progress.failed"), error=str(exc), result=None)


def _start_job(kind: str, worker, language: str = "") -> str:
    with JOB_LOCK:
        if JOB_STATE["status"] == "running":
            raise RuntimeError(i18n.tr("backend.error.jobRunning"))
        job_id = uuid.uuid4().hex
        JOB_STATE.update(
            id=job_id,
            kind=kind,
            status="running",
            progress=0,
            message=i18n.tr("backend.progress.preparing"),
            result=None,
            error="",
        )
    threading.Thread(target=_run_job, args=(job_id, worker, language), daemon=True).start()
    return job_id


def _export_job(job_id: str, data: dict):
    if not STATE.scan_result or not STATE.mods_dir:
        raise RuntimeError(i18n.tr("backend.error.scanFirst"))
    output_dir = Path(data["output_dir"]).expanduser().resolve()
    compatibility = audit_selections(
        STATE.scan_result,
        data.get("selections", {}),
        data.get("mixes", {}),
        data.get("anm2_edits", {}),
        data.get("texture_edits", {}),
    )
    if not compatibility["ok"]:
        raise RuntimeError(i18n.tr("backend.error.preflightExport", count=compatibility["summary"]["errors"]))
    manifest = export_cleaned_mods(
        STATE.mods_dir,
        output_dir,
        STATE.scan_result,
        data.get("selections", {}),
        sync_base_to_dlc=bool(data.get("sync_base_to_dlc", True)),
        progress_callback=_job_progress_callback(job_id),
        clear_copies=bool(data.get("clear_redundancies", False)),
        mixes=data.get("mixes", {}),
        anm2_edits=data.get("anm2_edits", {}),
        texture_edits=data.get("texture_edits", {}),
    )
    _update_job(progress=92, message=i18n.tr("backend.progress.rescanExport"))
    remaining = scan_mods(
        output_dir,
        STATE.catalog,
        include_vanilla_only=bool(data.get("include_vanilla_only", False)),
    )
    remaining.game_dir = str(STATE.game_dir)
    manifest["compatibility"] = compatibility
    manifest["remaining_stats"] = remaining.stats
    manifest_path = output_dir.parent / f"{output_dir.name}_selection_manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"output_dir": str(output_dir), "manifest": manifest, "stats": remaining.stats}


def _apply_job(job_id: str, data: dict):
    if not STATE.scan_result or not STATE.mods_dir:
        raise RuntimeError(i18n.tr("backend.error.scanFirst"))
    backup_raw = data.get("backup_dir", "").strip()
    backup_dir = Path(backup_raw).expanduser().resolve() if backup_raw else None
    compatibility = audit_selections(
        STATE.scan_result,
        data.get("selections", {}),
        data.get("mixes", {}),
        data.get("anm2_edits", {}),
        data.get("texture_edits", {}),
    )
    if not compatibility["ok"]:
        raise RuntimeError(i18n.tr("backend.error.preflightApply", count=compatibility["summary"]["errors"]))
    manifest = apply_cleaned_mods(
        STATE.mods_dir,
        STATE.scan_result,
        data.get("selections", {}),
        backup_dir=backup_dir,
        sync_base_to_dlc=bool(data.get("sync_base_to_dlc", True)),
        progress_callback=_job_progress_callback(job_id),
        clear_copies=bool(data.get("clear_redundancies", False)),
        mixes=data.get("mixes", {}),
        anm2_edits=data.get("anm2_edits", {}),
        texture_edits=data.get("texture_edits", {}),
    )
    _update_job(progress=92, message=i18n.tr("backend.progress.rescanApply"))
    changed_paths = {
        str(STATE.mods_dir / rel)
        for key in ("copied", "mirrored", "removed", "mixed", "anm2_edited", "texture_edited")
        for rel in manifest.get(key, [])
    }
    STATE.ensure_file_cache()
    result = scan_mods(
        STATE.mods_dir,
        STATE.catalog,
        include_vanilla_only=bool(data.get("include_vanilla_only", False)),
        backup_dir=STATE.backup_compare_dir,
        previous=STATE.scan_result,
        include_backup_only=bool(data.get("include_backup_only", True)),
        include_backup_compare=bool(data.get("include_backup_compare", True)),
        mod_order=detect_mod_order(STATE.game_dir),
        changed_paths=changed_paths if not backup_dir else None,
        affected_logicals=set(data.get("selections", {})) | set(data.get("mixes", {})) | set(data.get("anm2_edits", {})) | set(data.get("texture_edits", {})),
    )
    result.game_dir = str(STATE.game_dir)
    STATE.set_scan_result(result)
    STATE.save_cache()
    STATE.save_selections({}, STATE.notes, STATE.selection_key, {}, dirty=False, anm2_edits={}, texture_edits={})
    manifest["compatibility"] = compatibility
    return {"manifest": manifest, "stats": STATE.scan_result.stats}


def _resolve_preview_dependency(anm2_path: Path, raw: str, logicals: list[str]):
    mod_roots = [root for root in (STATE.mods_dir, STATE.backup_compare_dir) if root and root.exists()]
    source_mod = next((mod for root in mod_roots for mod in root.iterdir() if mod.is_dir() and mod in anm2_path.parents), None)
    prefixes = ("resources-dlc3", "resources", "content")
    for logical in logicals:
        if source_mod:
            for prefix in prefixes:
                candidate = source_mod / prefix / "gfx" / logical
                if candidate.exists():
                    return logical, candidate
        for root in mod_roots:
            for mod in sorted((path for path in root.iterdir() if path.is_dir()), key=lambda path: path.name.lower()):
                if mod == source_mod:
                    continue
                for prefix in prefixes:
                    candidate = mod / prefix / "gfx" / logical
                    if candidate.exists():
                        return logical, candidate
        if STATE.catalog:
            catalog_path = logical if logical.lower().startswith("gfx/") else "gfx/" + logical
            record = STATE.catalog.get(catalog_path)
            if record and Path(record.abs_path).exists():
                return logical, Path(record.abs_path)
        if STATE.game_dir:
            for prefix in prefixes:
                candidate = STATE.game_dir / prefix / "gfx" / logical
                if candidate.exists():
                    return logical, candidate
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "ITMManager/" + __version__

    def _send_json(self, data, status: int = 200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path: Path):
        if not path.exists() or not path.is_file():
            self.send_error(404)
            return
        body = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(str(path))[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def _request_language(self) -> str:
        return self.headers.get("X-ITM-Language", "") or STATE.language or "en"

    def do_GET(self):
        i18n.set_language(self._request_language())
        parsed = urlparse(self.path)
        if parsed.path == "/":
            self._send_file(static_dir() / "index.html")
            return
        if parsed.path.startswith("/static/"):
            rel = unquote(parsed.path[len("/static/"):])
            target = (static_dir() / rel).resolve()
            try:
                target.relative_to(static_dir().resolve())
            except ValueError:
                self.send_error(403)
                return
            self._send_file(target)
            return
        if parsed.path == "/favicon.svg" or parsed.path.startswith("/assets/"):
            rel = unquote(parsed.path.lstrip("/"))
            target = (static_dir() / rel).resolve()
            try:
                target.relative_to(static_dir().resolve())
            except ValueError:
                self.send_error(403)
                return
            self._send_file(target)
            return
        if parsed.path == "/api/status":
            self._send_json(STATE.status())
            return
        if parsed.path == "/api/locales":
            i18n.reload_locales()
            self._send_json({
                "languages": i18n.available_languages(),
                "external_dir": str(i18n.external_locales_dir()),
            })
            return
        if parsed.path == "/api/locale":
            query = parse_qs(parsed.query)
            language = query.get("lang", [""])[0]
            payload = i18n.locale_payload(language)
            if payload is None:
                self._send_json({"error": i18n.tr("backend.error.localeMissing", language=language)}, 404)
                return
            self._send_json(payload)
            return
        if parsed.path == "/api/conflicts":
            if not STATE.scan_result:
                self._send_json({"groups": [], "stats": {}})
                return
            self._send_json({"groups": STATE.scan_result.groups, "stats": STATE.scan_result.stats})
            return
        if parsed.path == "/api/progress":
            query = parse_qs(parsed.query)
            job_id = query.get("id", [""])[0]
            with JOB_LOCK:
                job = dict(JOB_STATE)
            if not job_id or job["id"] != job_id:
                self._send_json({"error": i18n.tr("backend.error.jobMissing")}, 404)
                return
            self._send_json(job)
            return
        if parsed.path == "/api/image":
            query = parse_qs(parsed.query)
            raw = query.get("path", [""])[0]
            target = Path(raw).resolve()
            allowed = [STATE.mods_dir, STATE.game_dir, STATE.vanilla_dir, STATE.backup_compare_dir, DATA_DIR]
            if not any(root and (target == root or root in target.parents) for root in allowed):
                self.send_error(403)
                return
            self._send_file(target)
            return
        if parsed.path == "/api/anm2":
            query = parse_qs(parsed.query)
            raw = query.get("path", [""])[0]
            target = Path(raw).resolve()
            allowed = [STATE.mods_dir, STATE.game_dir, STATE.vanilla_dir, STATE.backup_compare_dir, DATA_DIR]
            if not any(root and (target == root or root in target.parents) for root in allowed):
                self.send_error(403)
                return
            self._send_json(describe_anm2(target, resolver=lambda raw, logicals: _resolve_preview_dependency(target, raw, logicals)))
            return
        self.send_error(404)

    def do_POST(self):
        i18n.set_language(self._request_language())
        parsed = urlparse(self.path)
        try:
            data = self._read_json()
            if parsed.path == "/api/scan":
                return self._handle_scan(data)
            if parsed.path == "/api/export":
                job_id = _start_job("export", lambda current_job_id: _export_job(current_job_id, data), self._request_language())
                self._send_json({"job_id": job_id})
                return
            if parsed.path == "/api/apply":
                job_id = _start_job("apply", lambda current_job_id: _apply_job(current_job_id, data), self._request_language())
                self._send_json({"job_id": job_id})
                return
            if parsed.path == "/api/audit":
                return self._handle_audit(data)
            if parsed.path == "/api/config":
                return self._handle_config(data)
            if parsed.path == "/api/choose_folder":
                return self._handle_choose_folder(data)
            if parsed.path == "/api/choose_file":
                return self._handle_choose_file(data)
            if parsed.path == "/api/save_json":
                return self._handle_save_json(data)
            if parsed.path == "/api/selections":
                texture_edits = data["texture_edits"] if "texture_edits" in data else STATE.texture_edits
                STATE.save_selections(
                    data.get("selections", {}),
                    data.get("notes", {}),
                    data.get("selection_key", ""),
                    data.get("mixes", {}),
                    anm2_edits=data.get("anm2_edits", {}),
                    texture_edits=texture_edits,
                )
                self._send_json({"ok": True})
                return
        except Exception as exc:
            self._send_json({"error": str(exc)}, 500)
            return
        self.send_error(404)

    def _handle_audit(self, data: dict):
        if not STATE.scan_result:
            raise RuntimeError(i18n.tr("backend.error.scanFirst"))
        report = audit_selections(
            STATE.scan_result,
            data.get("selections", {}),
            data.get("mixes", {}),
            data.get("anm2_edits", {}),
            data.get("texture_edits", {}),
        )
        self._send_json(report)

    def _handle_config(self, data: dict):
        if "backup_dir" in data:
            raw = str(data.get("backup_dir", "")).strip()
            STATE.backup_dir = Path(raw).expanduser().resolve() if raw else None
        if "backup_enabled" in data:
            STATE.backup_enabled = bool(data.get("backup_enabled"))
        if "language" in data:
            STATE.language = str(data.get("language", "") or "")
            i18n.set_language(STATE.language or self._request_language())
        if "ui_options" in data:
            STATE.ui_options = data.get("ui_options", {})
        STATE.save_config()
        self._send_json({"ok": True, "backup_dir": str(STATE.backup_dir) if STATE.backup_dir else "", "backup_enabled": STATE.backup_enabled, "language": STATE.language, "ui_options": STATE.ui_options})

    def _handle_scan(self, data: dict):
        mods_dir = Path(data["mods_dir"]).expanduser().resolve()
        if not mods_dir.exists():
            raise RuntimeError(i18n.tr("backend.error.modsMissing"))
        game_raw = data.get("game_dir", "").strip()
        game_dir = Path(game_raw).expanduser().resolve() if game_raw else mods_dir.parent
        if not game_dir.exists():
            raise RuntimeError(i18n.tr("backend.error.gameMissing"))
        rebuild = bool(data.get("rebuild_catalog", False))
        vanilla_raw = data.get("vanilla_dir", "").strip()
        if not vanilla_raw and STATE.vanilla_dir:
            vanilla_raw = str(STATE.vanilla_dir)
        vanilla_dir = resolve_vanilla_source(vanilla_raw)
        if vanilla_dir and not vanilla_dir.exists():
            raise RuntimeError(i18n.tr("backend.error.vanillaMissing"))
        source_changed = STATE.vanilla_dir != vanilla_dir
        if rebuild or source_changed or not STATE.db_path.exists() or STATE.catalog is None:
            STATE.catalog = VanillaCatalog(STATE.db_path)
        if rebuild or source_changed or STATE.catalog.count() == 0:
            build_catalog(game_dir, STATE.db_path, DATA_DIR, vanilla_dir)
            STATE.catalog.close()
            STATE.catalog = VanillaCatalog(STATE.db_path)
        STATE.game_dir = game_dir
        STATE.mods_dir = mods_dir
        STATE.vanilla_dir = vanilla_dir
        backup_raw = data.get("backup_compare_dir", "").strip()
        if "backup_compare_dir" not in data and STATE.backup_compare_dir:
            backup_raw = str(STATE.backup_compare_dir)
        STATE.backup_compare_dir = Path(backup_raw).expanduser().resolve() if backup_raw else None
        if STATE.backup_compare_dir and not STATE.backup_compare_dir.exists():
            raise RuntimeError(i18n.tr("backend.error.backupMissing"))
        previous = STATE.scan_result if not source_changed else None
        if previous is not None:
            STATE.ensure_file_cache()
        if previous is None and not source_changed and STATE.carried_file_cache:
            previous = ScanResult(str(mods_dir), str(game_dir), [], {}, file_cache=STATE.carried_file_cache)
        _rebase_scan_result(previous, vanilla_dir)
        result = scan_mods(
            mods_dir,
            STATE.catalog,
            include_vanilla_only=bool(data.get("include_vanilla_only", False)),
            backup_dir=STATE.backup_compare_dir,
            previous=previous,
            force=bool(data.get("force_scan", False)),
            include_backup_only=bool(data.get("include_backup_only", True)),
            include_backup_compare=bool(data.get("include_backup_compare", True)),
            mod_order=detect_mod_order(game_dir),
        )
        STATE.carried_file_cache = {}
        result.game_dir = str(game_dir)
        STATE.set_scan_result(result)
        STATE.save_config()
        STATE.save_cache()
        self._send_json({"status": STATE.status(), "stats": STATE.scan_result.stats})

    def _handle_save_json(self, data: dict):
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        try:
            path = filedialog.asksaveasfilename(
                title=i18n.tr("backend.dialog.saveJsonTitle"),
                defaultextension=".json",
                filetypes=[(i18n.tr("backend.dialog.jsonFilter"), "*.json"), (i18n.tr("backend.dialog.allFilter"), "*.*")],
                initialfile="itm_selections.json",
            )
        finally:
            root.destroy()
        if not path:
            self._send_json({"cancelled": True})
            return
        target = Path(path).expanduser().resolve()
        target.write_text(json.dumps(data.get("payload", {}), ensure_ascii=False, indent=2), encoding="utf-8")
        self._send_json({"path": str(target)})

    def _handle_choose_folder(self, data: dict):
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        path = filedialog.askdirectory(title=data.get("title") or i18n.tr("backend.dialog.chooseFolder"))
        root.destroy()
        self._send_json({"path": path})

    def _handle_choose_file(self, data: dict):
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        extensions = data.get("extensions") if isinstance(data.get("extensions"), list) else []
        patterns = " ".join(f"*.{item}" for item in extensions if isinstance(item, str) and item.isalnum()) or "*.*"
        path = filedialog.askopenfilename(
            title=data.get("title") or i18n.tr("backend.dialog.chooseFolder"),
            filetypes=[(i18n.tr("backend.dialog.allFilter"), patterns)],
        )
        root.destroy()
        self._send_json({"path": path})


def main():
    parser = argparse.ArgumentParser(description="ITM - Isaac texture conflict organizer")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    url = f"http://{args.host}:{args.port}"
    print(f"ITM {__version__} 已启动：{url}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()

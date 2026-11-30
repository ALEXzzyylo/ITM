from __future__ import annotations

import ctypes
import hashlib
import json
import os
import posixpath
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

from .anm2_profile import diff_anm2_profiles, png_size, profile_anm2, validate_crops
from .catalog import VanillaCatalog, VISUAL_EXTS

RESOURCE_PREFIXES = ("content/", "resources/", "resources-dlc3/", "resources.zh/")


def logical_path(rel: str) -> str:
    rel = rel.replace("\\", "/")
    lower = rel.lower()
    for prefix in RESOURCE_PREFIXES:
        if lower.startswith(prefix):
            return rel[len(prefix):]
    return rel


def canonical_logical_path(path: str) -> str:
    path = path.replace("\\", "/")
    p = Path(path)
    match = re.match(r"^(.*?)\s*\(\d+\)$", p.stem)
    if not match:
        return path
    return p.with_name(match.group(1) + p.suffix).as_posix()


def file_hash(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _windows_change_time_ns(path: Path) -> int:
    from ctypes import wintypes

    class FileBasicInfo(ctypes.Structure):
        _fields_ = [
            ("CreationTime", ctypes.c_longlong),
            ("LastAccessTime", ctypes.c_longlong),
            ("LastWriteTime", ctypes.c_longlong),
            ("ChangeTime", ctypes.c_longlong),
            ("FileAttributes", wintypes.DWORD),
        ]

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateFileW.argtypes = [
        wintypes.LPCWSTR,
        wintypes.DWORD,
        wintypes.DWORD,
        ctypes.c_void_p,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.HANDLE,
    ]
    kernel32.CreateFileW.restype = wintypes.HANDLE
    kernel32.GetFileInformationByHandleEx.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel32.GetFileInformationByHandleEx.restype = wintypes.BOOL
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel32.CreateFileW(str(path), 0x80, 0x07, None, 3, 0x02000000, None)
    if handle == -1:
        return 0
    try:
        info = FileBasicInfo()
        if not kernel32.GetFileInformationByHandleEx(handle, 0, ctypes.byref(info), ctypes.sizeof(info)):
            return 0
        return info.ChangeTime * 100
    finally:
        kernel32.CloseHandle(handle)


def file_signature(path: Path) -> dict:
    stat = path.stat()
    change_time = _windows_change_time_ns(path) if os.name == "nt" else stat.st_ctime_ns
    sample_size = 4096
    if stat.st_size <= sample_size * 3:
        sample = path.read_bytes()
    else:
        parts = []
        with path.open("rb") as handle:
            for offset in (0, max(0, stat.st_size // 2 - sample_size // 2), max(0, stat.st_size - sample_size)):
                handle.seek(offset)
                parts.append(handle.read(sample_size))
        sample = b"".join(parts)
    return {
        "size": stat.st_size,
        "mtime_ns": stat.st_mtime_ns,
        "change_time_ns": change_time,
        "inode": stat.st_ino,
        "device": stat.st_dev,
        "sample_hash": hashlib.blake2b(sample, digest_size=16).hexdigest(),
    }


def find_gfx_root(file_path: Path) -> Optional[Path]:
    for parent in file_path.parents:
        if parent.name.lower() == "gfx":
            return parent
    return None


DependencyResolver = Callable[[str, list[str]], tuple[str, Path] | None]


def _anm2_specs_from_root(root: ET.Element, file_path: Path) -> list[dict]:
    gfx_root = find_gfx_root(file_path)
    parent_rel = ""
    if gfx_root:
        try:
            parent_rel = file_path.parent.relative_to(gfx_root).as_posix()
        except ValueError:
            pass
    specs = []
    for sheet in root.findall("./Content/Spritesheets/Spritesheet"):
        raw = sheet.get("Path", "").replace("\\", "/")
        if not raw or raw.startswith("/") or Path(raw).is_absolute() or ".." in Path(raw).parts:
            continue
        raw = posixpath.normpath(raw)
        if raw.lower().startswith("gfx/"):
            logicals = [raw[4:]]
        else:
            logicals = []
            if parent_rel:
                logicals.append(f"{parent_rel}/{raw}")
            logicals.append(raw)
        logicals = list(dict.fromkeys(posixpath.normpath(item) for item in logicals))
        candidates = [(logical, (gfx_root / logical if gfx_root else file_path.parent / raw)) for logical in logicals]
        specs.append({"id": sheet.get("Id", ""), "raw": raw, "logical": logicals[0], "candidates": candidates})
    return specs


def load_anm2_specs(file_path: Path) -> list[dict]:
    if file_path.suffix.lower() != ".anm2":
        return []
    try:
        root = ET.parse(file_path).getroot()
    except Exception:
        return []
    return _anm2_specs_from_root(root, file_path)


def anm2_dependency_specs(file_path: Path) -> list[dict]:
    return load_anm2_specs(file_path)


def resolve_anm2_dependency(spec: dict, resolver: DependencyResolver | None = None) -> tuple[str, Path]:
    for logical, candidate in spec["candidates"]:
        if candidate.exists():
            return logical, candidate
    if resolver:
        resolved = resolver(spec["raw"], [logical for logical, _ in spec["candidates"]])
        if resolved:
            return resolved
    return spec["logical"], spec["candidates"][0][1]


def anm2_dependency_details_from_specs(specs: list[dict], resolver: DependencyResolver | None = None) -> list[tuple[str, Path]]:
    return [resolve_anm2_dependency(spec, resolver) for spec in specs]


def anm2_dependency_details(file_path: Path, resolver: DependencyResolver | None = None) -> list[tuple[str, Path]]:
    return anm2_dependency_details_from_specs(anm2_dependency_specs(file_path), resolver)


def anm2_dependencies(file_path: Path, resolver: DependencyResolver | None = None) -> list[str]:
    return [logical for logical, _ in anm2_dependency_details(file_path, resolver)]


def anm2_spritesheet_details_from_specs(specs: list[dict], resolver: DependencyResolver | None = None) -> list[dict]:
    details = []
    for spec in specs:
        logical, candidate = resolve_anm2_dependency(spec, resolver)
        details.append({
            "id": spec["id"],
            "logical": logical,
            "path": str(candidate.resolve()),
            "exists": candidate.exists(),
        })
    return details


def anm2_spritesheet_details(file_path: Path, resolver: DependencyResolver | None = None) -> list[dict]:
    return anm2_spritesheet_details_from_specs(anm2_dependency_specs(file_path), resolver)


def preview_images_from_specs(specs: list[dict], max_images: int = 8, resolver: DependencyResolver | None = None) -> list[str]:
    images = []
    for _, candidate in anm2_dependency_details_from_specs(specs, resolver):
        if candidate.exists() and candidate.suffix.lower() in {".png", ".jpg", ".jpeg"}:
            images.append(str(candidate))
        if len(images) >= max_images:
            break
    return images


def preview_images(file_path: Path, max_images: int = 8, resolver: DependencyResolver | None = None) -> list[str]:
    return preview_images_for_file(file_path, anm2_dependency_specs(file_path), max_images, resolver)


def preview_images_for_file(file_path: Path, specs: list[dict], max_images: int = 8, resolver: DependencyResolver | None = None) -> list[str]:
    if file_path.suffix.lower() in {".png", ".jpg", ".jpeg"}:
        return [str(file_path)]
    if file_path.suffix.lower() != ".anm2":
        return []
    return preview_images_from_specs(specs, max_images, resolver)


def serialize_anm2_specs(specs: list[dict]) -> list[dict]:
    return [
        {
            "id": spec["id"],
            "raw": spec["raw"],
            "logical": spec["logical"],
            "candidates": [[logical, str(candidate)] for logical, candidate in spec["candidates"]],
        }
        for spec in specs
    ]


def deserialize_anm2_specs(data: list[dict] | None, file_path: Path) -> list[dict]:
    return [
        {
            "id": item.get("id", ""),
            "raw": item.get("raw", ""),
            "logical": item.get("logical", ""),
            "candidates": [(logical, Path(path)) for logical, path in item.get("candidates", [])],
        }
        for item in (data or [])
    ]


def resource_kind(path: str) -> str:
    lower = path.lower()
    if lower.endswith(".anm2"):
        return "Animation"
    if "bosshp_icons" in lower:
        return "Boss bar icon"
    if "/ui/boss/" in lower and "portrait" in lower:
        return "Portrait"
    if "/items/collectibles/" in lower or "/items/slots/" in lower:
        return "Item icon"
    if "/characters/costumes/" in lower:
        return "Costume sprite"
    if "/bosses/" in lower:
        return "Boss sprite"
    if "/monsters/" in lower:
        return "Enemy sprite"
    if "/familiar/" in lower:
        return "Familiar sprite"
    if "/ui/" in lower:
        return "UI sprite"
    return "Sprite"


@dataclass
class ScanResult:
    mods_dir: str
    game_dir: str
    groups: list[dict] = field(default_factory=list)
    stats: dict = field(default_factory=dict)
    slots_by_path: dict[str, dict] = field(default_factory=dict)
    file_cache: dict[str, dict] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "mods_dir": self.mods_dir,
            "game_dir": self.game_dir,
            "groups": self.groups,
            "stats": self.stats,
            "file_cache": self.file_cache,
        }


def scan_mods(
    mods_dir: Path,
    catalog: VanillaCatalog,
    include_vanilla_only: bool = False,
    backup_dir: Path | None = None,
    previous: ScanResult | None = None,
    force: bool = False,
    include_backup_only: bool = True,
    mod_order: list[str] | None = None,
) -> ScanResult:
    occurrences: dict[str, list[dict]] = defaultdict(list)
    logical_display: dict[str, str] = {}
    mod_dirs = [p for p in mods_dir.iterdir() if p.is_dir()]
    ordered_mod_names = mod_order if mod_order is not None else [path.name for path in mod_dirs]
    mod_rank = {name: index for index, name in enumerate(ordered_mod_names)}
    backup_mod_dirs = [p for p in backup_dir.iterdir() if p.is_dir()] if backup_dir and backup_dir.exists() else []
    roots = [(mods_dir, "")]
    if backup_dir and backup_dir.exists():
        roots.append((backup_dir, "备份/"))
    visual_files = 0
    backup_visual_files = 0
    copy_suffix_files = 0
    previous_cache = previous.file_cache if previous and not force else {}
    file_cache: dict[str, dict] = {}
    file_data_memo: dict[str, tuple[str, list[dict], dict | None]] = {}
    scanned_files = 0
    reused_files = 0

    def get_file_data(path: Path, scope: str = "mod"):
        nonlocal scanned_files, reused_files
        key = str(path.resolve())
        if key in file_data_memo:
            return file_data_memo[key]
        signature = file_signature(path)
        cached = previous_cache.get(key)
        if cached and cached.get("signature") == signature and cached.get("scope") == scope and "anm2_profile" in cached:
            specs = deserialize_anm2_specs(cached.get("anm2_specs"), path)
            profile = cached.get("anm2_profile")
            file_cache[key] = cached
            reused_files += 1
            result = (cached["hash"], specs, profile)
        else:
            digest = file_hash(path)
            specs = load_anm2_specs(path)
            profile = profile_anm2(path) if path.suffix.lower() == ".anm2" else None
            file_cache[key] = {
                "signature": signature,
                "hash": digest,
                "scope": scope,
                "anm2_specs": serialize_anm2_specs(specs),
                "anm2_profile": profile,
            }
            scanned_files += 1
            result = (digest, specs, profile)
        file_data_memo[key] = result
        return result

    for root, label_prefix in roots:
        for mod in [p for p in root.iterdir() if p.is_dir()]:
            for file in mod.rglob("*"):
                if not file.is_file() or file.suffix.lower() not in VISUAL_EXTS:
                    continue
                original_rel = file.relative_to(mod).as_posix()
                if re.match(r"^resources\.[^/]+/", original_rel, re.IGNORECASE):
                    continue
                logical = logical_path(original_rel)
                if not logical.lower().startswith("gfx/"):
                    continue
                canonical = canonical_logical_path(logical)
                key = canonical
                is_copy = canonical != logical
                if label_prefix:
                    backup_visual_files += 1
                else:
                    visual_files += 1
                if is_copy:
                    copy_suffix_files += 1
                else:
                    logical_display.setdefault(key, canonical)
                target_rel = Path(original_rel).with_name(Path(canonical).name).as_posix()
                digest, specs, profile = get_file_data(file)
                occurrences[key].append(
                    {
                        "mod": label_prefix + mod.name,
                        "target_mod": mod.name,
                        "file": str(file),
                        "original_rel": original_rel,
                        "target_rel": target_rel,
                        "logical": canonical,
                        "is_copy": is_copy,
                        "hash": digest,
                        "anm2_specs": specs,
                        "anm2_profile": profile,
                    }
                )

    current_mod_keys = {key for key, item in file_cache.items() if item.get("scope") == "mod"}
    previous_mod_keys = {key for key, item in previous_cache.items() if item.get("scope") == "mod"}
    if (
        previous
        and not force
        and scanned_files == 0
        and current_mod_keys == previous_mod_keys
        and previous.stats.get("include_vanilla_only") == include_vanilla_only
        and previous.stats.get("include_backup_only") == include_backup_only
        and previous.stats.get("mod_order") == ordered_mod_names
    ):
        stats = {
            **previous.stats,
            "files_scanned": 0,
            "files_reused": len(current_mod_keys),
            "incremental_hit": True,
        }
        result = ScanResult(previous.mods_dir, previous.game_dir, previous.groups, stats, file_cache=previous.file_cache)
        result.slots_by_path = previous.slots_by_path
        return result

    slots = []
    vanilla_only_paths = 0
    backup_only_paths = 0
    backup_compare_paths = 0
    case_variants = defaultdict(list)

    def resolve_dependency(source_file: Path, raw: str, logicals: list[str]):
        source_mod = next((mod.name for mod in mod_dirs if mod == source_file or mod in source_file.parents), "")
        source_is_backup = not source_mod and any(mod == source_file or mod in source_file.parents for mod in backup_mod_dirs)
        if source_is_backup:
            source_mod = next((mod.name for mod in backup_mod_dirs if mod == source_file or mod in source_file.parents), "")
        source_label = ("备份/" if source_is_backup else "") + source_mod
        for logical in logicals:
            catalog_path = logical if logical.lower().startswith("gfx/") else "gfx/" + logical
            entries = occurrences.get(catalog_path, [])
            if not entries:
                entries = [entry for key, items in occurrences.items() if key.lower() == catalog_path.lower() for entry in items]
            entries = sorted(
                entries,
                key=lambda entry: (
                    entry["mod"].startswith("备份/") != source_is_backup,
                    entry["is_copy"],
                    entry["mod"] != source_label,
                    entry["mod"].lower(),
                    entry["original_rel"].lower(),
                ),
            )
            for entry in entries:
                candidate = Path(entry["file"])
                if candidate.exists():
                    return logical, candidate
            record = catalog.get(catalog_path)
            if record and Path(record.abs_path).exists():
                return logical, Path(record.abs_path)
        return None

    def dependency_data(file_path: Path, specs: list[dict] | None = None):
        specs = specs if specs is not None else load_anm2_specs(file_path)
        details = anm2_dependency_details_from_specs(specs, lambda raw, logicals: resolve_dependency(file_path, raw, logicals))
        return (
            [logical for logical, _ in details],
            {logical: str(candidate) for logical, candidate in details if candidate.exists()},
        )

    for key, items in occurrences.items():
        logical = logical_display.get(key, items[0]["logical"])
        case_variants[logical.lower()].append(logical)

    path_to_mod = {
        str(Path(entry["file"]).resolve()): entry["mod"]
        for items in occurrences.values()
        for entry in items
    }

    def analyze_dependencies(source_label: str, profile: dict | None, spritesheets: list[dict]) -> list[dict]:
        issues = []
        sheet_sizes = {}
        for sheet in spritesheets:
            sheet_id = sheet.get("id", "")
            if not sheet.get("exists"):
                issues.append({
                    "code": "missing_dependency",
                    "message": f"缺少精灵表 {sheet_id}：{sheet.get('logical', '')}",
                })
                continue
            size = png_size(Path(sheet["path"]))
            if size:
                sheet_sizes[sheet_id] = size
            dep_mod = path_to_mod.get(str(Path(sheet["path"]).resolve()))
            if source_label != "Vanilla" and dep_mod and dep_mod != source_label:
                issues.append({
                    "code": "cross_mod_dependency",
                    "message": f"精灵表 {sheet_id} 来自 {dep_mod}，与 ANM2 来源 {source_label} 混用",
                })
        if profile:
            if not profile.get("valid"):
                issues.append({"code": "invalid_anm2", "message": "ANM2 无法解析"})
            else:
                sheet_ids = {sheet.get("id", "") for sheet in profile.get("spritesheets", [])}
                layer_ids = {layer.get("id", "") for layer in profile.get("layers", [])}
                for layer in profile.get("layers", []):
                    if layer.get("spritesheet_id", "") not in sheet_ids:
                        issues.append({
                            "code": "missing_layer_sheet",
                            "message": f"图层 {layer.get('name') or layer.get('id')} 引用了不存在的精灵表 {layer.get('spritesheet_id')}",
                        })
                for anim in profile.get("animations", []):
                    for layer_id in anim.get("layer_ids", []):
                        if layer_id not in layer_ids:
                            issues.append({
                                "code": "missing_animation_layer",
                                "message": f"动画 {anim.get('name')} 引用了不存在的图层 {layer_id}",
                            })
                issues.extend(validate_crops(profile, sheet_sizes))
        return issues

    for key, items in occurrences.items():
        logical = logical_display.get(key, items[0]["logical"])
        has_copies = any(item["is_copy"] for item in items)
        by_hash: dict[str, list[dict]] = defaultdict(list)
        for item in items:
            by_hash[item["hash"]].append(item)
        vanilla = catalog.get(logical)
        vanilla_hash = None
        vanilla_specs: list[dict] = []
        vanilla_profile: dict | None = None
        if vanilla:
            vanilla_hash, vanilla_specs, vanilla_profile = get_file_data(Path(vanilla.abs_path), scope="vanilla")
        mod_hash_count = len(by_hash)
        current_entries = [item for item in items if not item["mod"].startswith("备份/")]
        backup_entries = [item for item in items if item["mod"].startswith("备份/")]
        backup_only = not current_entries and bool(backup_entries)
        runtime_entries = [entry for entry in current_entries if not entry["is_copy"]]
        runtime_mod_names = {entry["mod"] for entry in runtime_entries}
        runtime_prefixes = {entry["target_rel"].split("/", 1)[0].lower() for entry in runtime_entries}
        current_hashes = {entry["hash"] for entry in current_entries}
        has_current_copies = any(entry["is_copy"] for entry in current_entries)
        actual_conflict = (
            len(runtime_mod_names) > 1
            or len(runtime_prefixes) > 1
            or len(current_hashes) > 1
            or has_current_copies
        )
        backup_compare = bool(current_entries and backup_entries and not actual_conflict)
        if backup_only:
            backup_only_paths += 1
            if not include_backup_only:
                continue
        elif not actual_conflict:
            if backup_compare:
                backup_compare_paths += 1
            elif include_vanilla_only and vanilla_hash and vanilla_hash not in current_hashes:
                vanilla_only_paths += 1
            else:
                continue
        if vanilla_hash:
            by_hash[vanilla_hash]  # ensure key exists

        record = vanilla
        if record:
            category = record.category
            group_key = record.group_key
            display_name = record.display_name
        else:
            category, group_key, display_name, _, _, _ = catalog.classify(logical)

        sources = []
        vanilla_dependencies, vanilla_dependency_paths = dependency_data(Path(vanilla.abs_path), vanilla_specs) if vanilla else ([], {})
        vanilla_spritesheets = anm2_spritesheet_details_from_specs(vanilla_specs, resolver=lambda raw, logicals: resolve_dependency(Path(vanilla.abs_path), raw, logicals)) if vanilla else []
        vanilla_dependency_issues = analyze_dependencies("Vanilla", vanilla_profile, vanilla_spritesheets)
        if vanilla and vanilla_hash:
            sources.append(
                {
                    "id": "vanilla",
                    "label": "原版",
                    "mods": ["Vanilla"],
                    "is_vanilla": True,
                    "is_copy": False,
                    "is_backup": False,
                    "is_current": backup_only,
                    "is_effective": False,
                    "hash": vanilla_hash,
                    "file": vanilla.abs_path,
                    "original_rel": vanilla.path,
                    "target_rel": vanilla.path,
                    "anm2_path": vanilla.abs_path if Path(vanilla.abs_path).suffix.lower() == ".anm2" else None,
                    "previews": preview_images_for_file(Path(vanilla.abs_path), vanilla_specs, resolver=lambda raw, logicals: resolve_dependency(Path(vanilla.abs_path), raw, logicals)),
                    "dependencies": vanilla_dependencies,
                    "dependency_paths": vanilla_dependency_paths,
                    "spritesheets": vanilla_spritesheets,
                    "anm2_profile": vanilla_profile,
                    "structure_diff": {},
                    "dependency_issues": vanilla_dependency_issues,
                }
            )
        ordered = sorted(items, key=lambda entry: (entry["is_copy"], entry["mod"].lower(), entry["original_rel"].lower()))

        def base_source_id(entry):
            source_id = "mod:" + entry["mod"]
            if entry["is_copy"]:
                source_id += ":copy:" + Path(entry["original_rel"]).name
            return source_id

        id_counts = Counter(base_source_id(entry) for entry in ordered)
        for entry in ordered:
            matches_vanilla = bool(vanilla and entry["hash"] == vanilla_hash)
            dependencies, dependency_paths = dependency_data(Path(entry["file"]), entry["anm2_specs"])
            spritesheets = anm2_spritesheet_details_from_specs(entry["anm2_specs"], resolver=lambda raw, logicals: resolve_dependency(Path(entry["file"]), raw, logicals))
            dependency_issues = analyze_dependencies(entry["mod"], entry["anm2_profile"], spritesheets)
            structure_diff = diff_anm2_profiles(vanilla_profile or {}, entry["anm2_profile"] or {}) if vanilla_profile and entry["anm2_profile"] and entry["hash"] != vanilla_hash else {}
            label = entry["mod"] if not entry["is_copy"] else entry["mod"] + " - " + Path(entry["original_rel"]).name
            if matches_vanilla:
                label += "（与原版相同）"
            source_id = base_source_id(entry)
            if id_counts[source_id] > 1:
                source_id += ":path:" + entry["original_rel"]
            sources.append(
                {
                    "id": source_id,
                    "label": label,
                    "mods": [entry["mod"]],
                    "target_mod": entry["target_mod"],
                    "is_vanilla": False,
                    "is_copy": entry["is_copy"],
                    "is_backup": entry["mod"].startswith("备份/"),
                    "is_current": not entry["mod"].startswith("备份/"),
                    "is_effective": False,
                    "matches_vanilla": matches_vanilla,
                    "hash": entry["hash"],
                    "file": entry["file"],
                    "original_rel": entry["original_rel"],
                    "target_rel": entry["target_rel"],
                    "anm2_path": entry["file"] if Path(entry["file"]).suffix.lower() == ".anm2" else None,
                    "previews": preview_images_for_file(Path(entry["file"]), entry["anm2_specs"], resolver=lambda raw, logicals: resolve_dependency(Path(entry["file"]), raw, logicals)),
                    "dependencies": dependencies,
                    "dependency_paths": dependency_paths,
                    "spritesheets": spritesheets,
                    "anm2_profile": entry["anm2_profile"],
                    "structure_diff": structure_diff,
                    "dependency_issues": dependency_issues,
                }
            )
        sources.sort(key=lambda s: (0 if s["is_vanilla"] else 1, s["label"].lower()))
        runtime_sources = [
            source for source in sources
            if not source["is_vanilla"] and not source["is_backup"] and not source["is_copy"]
        ]
        vanilla_source = next((source for source in sources if source["is_vanilla"]), None)
        effective_source = None
        if runtime_sources:
            def runtime_priority(source):
                mod_name = source.get("mods", [""])[0]
                prefix = source.get("target_rel", "").split("/", 1)[0].lower()
                prefix_rank = {"resources-dlc3": 3, "resources": 2, "content": 1}.get(prefix, 0)
                return (mod_rank.get(mod_name, len(mod_rank)), prefix_rank)
            effective_source = max(runtime_sources, key=runtime_priority)
        elif vanilla_source:
            effective_source = vanilla_source
        for source in sources:
            source["is_effective"] = source is effective_source
        effective_source_id = effective_source["id"] if effective_source else None
        mod_sources = [s for s in sources if not s["is_vanilla"]]
        runtime_entries = [entry for entry in current_entries if not entry["is_copy"]]
        runtime_mod_names = {entry["mod"] for entry in runtime_entries}
        runtime_prefixes = {entry["target_rel"].split("/", 1)[0].lower() for entry in runtime_entries}
        same_content_only = len(runtime_mod_names) > 1 and len({entry["hash"] for entry in runtime_entries}) == 1
        if backup_only:
            conflict_type = "backup_only"
        elif backup_compare:
            conflict_type = "backup_compare"
        elif len(runtime_mod_names) <= 1 and len(runtime_prefixes) <= 1:
            conflict_type = "redundant_copies" if has_copies else "intra_mod_override"
        elif len(runtime_mod_names) <= 1:
            conflict_type = "intra_mod_dlc_fallback" if {"resources", "resources-dlc3"}.issubset(runtime_prefixes) else "intra_mod_override"
        elif len(runtime_prefixes) > 1:
            conflict_type = "cross_mod_dlc_override"
        else:
            conflict_type = "cross_mod_same_namespace"
        dlc_sources = [s for s in mod_sources if not s["is_copy"] and not s["is_backup"] and s["target_rel"].lower().startswith("resources-dlc3/")]
        slot = {
            "path": logical,
            "folded_path": logical.lower(),
            "kind": resource_kind(logical),
            "category": category,
            "group_key": group_key,
            "display_name": display_name,
            "conflict_type": conflict_type,
            "has_copies": has_copies,
            "same_content_only": same_content_only,
            "backup_only": backup_only,
            "backup_compare": backup_compare,
            "has_current_mod": bool(current_entries),
            "effective_source_id": effective_source_id,
            "dlc_priority_source": dlc_sources[0]["id"] if dlc_sources else None,
            "sources": sources,
        }
        slots.append(slot)

    slot_paths = {slot["path"] for slot in slots}
    slot_paths_folded = {path.lower(): path for path in slot_paths}
    related_paths: dict[str, set[str]] = defaultdict(set)
    for slot in slots:
        for source in slot["sources"]:
            for dep in source.get("dependencies", []):
                dep_path = dep if dep.lower().startswith("gfx/") else "gfx/" + dep
                dep_path = slot_paths_folded.get(dep_path.lower(), dep_path)
                if dep_path in slot_paths and dep_path != slot["path"]:
                    related_paths[slot["path"]].add(dep_path)
                    related_paths[dep_path].add(slot["path"])
    for slot in slots:
        slot["related_paths"] = sorted(related_paths.get(slot["path"], set()))
        slot["related_anm2_paths"] = [path for path in slot["related_paths"] if path.lower().endswith(".anm2")]

    grouped: dict[str, dict] = {}
    for slot in slots:
        group = grouped.setdefault(
            slot["group_key"],
            {
                "group_key": slot["group_key"],
                "title": slot["display_name"],
                "category": slot["category"],
                "slots": [],
            },
        )
        group["slots"].append(slot)

    groups = sorted(grouped.values(), key=lambda g: (g["category"], g["title"].lower(), g["group_key"]))
    for group in groups:
        group["slots"].sort(key=lambda s: (s["kind"], s["path"]))

    case_conflicts = [paths for paths in case_variants.values() if len(paths) > 1]
    all_sources = [source for slot in slots for source in slot["sources"] if not source.get("is_backup")]
    dependency_error_count = sum(
        1 for source in all_sources for issue in source.get("dependency_issues", [])
        if issue.get("code") not in {"cross_mod_dependency", "crop_out_of_bounds"}
    )
    dependency_mix_count = sum(
        1 for source in all_sources for issue in source.get("dependency_issues", [])
        if issue.get("code") == "cross_mod_dependency"
    )
    crop_hint_count = sum(
        1 for source in all_sources for issue in source.get("dependency_issues", [])
        if issue.get("code") == "crop_out_of_bounds"
    )
    structure_diff_count = sum(
        1 for source in all_sources
        if source.get("structure_diff", {}).get("missing_layers") or source.get("structure_diff", {}).get("missing_animations")
    )
    stats = {
        "mod_dirs": len(mod_dirs),
        "visual_files": visual_files,
        "backup_visual_files": backup_visual_files,
        "conflict_paths": len(slots),
        "conflict_groups": len(groups),
        "vanilla_only_paths": vanilla_only_paths,
        "backup_only_paths": backup_only_paths,
        "backup_compare_paths": backup_compare_paths,
        "case_variant_paths": len(case_conflicts),
        "copy_suffix_files": copy_suffix_files,
        "redundant_paths": sum(1 for s in slots if s.get("conflict_type") == "redundant_copies"),
        "same_content_conflicts": sum(1 for s in slots if s.get("same_content_only")),
        "source_options": sum(len(s["sources"]) for s in slots),
        "conflict_types": dict(Counter(s["conflict_type"] for s in slots)),
        "files_scanned": scanned_files,
        "files_reused": reused_files,
        "include_vanilla_only": include_vanilla_only,
        "include_backup_only": include_backup_only,
        "mod_order": ordered_mod_names,
        "incremental_hit": False,
        "anm2_dependency_errors": dependency_error_count,
        "anm2_dependency_mixes": dependency_mix_count,
        "anm2_crop_hints": crop_hint_count,
        "anm2_structure_diffs": structure_diff_count,
    }
    result = ScanResult(str(mods_dir), "", groups, stats)
    result.slots_by_path = {s["path"]: s for s in slots}
    result.file_cache = file_cache
    return result

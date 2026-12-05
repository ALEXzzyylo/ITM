from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from typing import Callable

from .anm2_edit import apply_anm2_edit
from .i18n import tr
from .models import Slot
from .scanner import ScanResult, canonical_logical_path, find_gfx_root, logical_path
from .texture_edit import apply_texture_edit

ProgressCallback = Callable[[str, int, int], None]


def _iter_mod_files(base_dir: Path):
    for mod in base_dir.iterdir():
        if not mod.is_dir():
            continue
        for file in mod.rglob("*"):
            if file.is_file():
                yield mod.name, file


def _report(callback: ProgressCallback | None, stage: str, current: int, total: int):
    if callback:
        callback(stage, current, total)


def _copy_tree(source: Path, target: Path, stage: str, callback: ProgressCallback | None):
    total = sum(1 for path in source.rglob("*") if path.is_file())
    copied = 0

    def copy_file(src: str, dst: str):
        nonlocal copied
        shutil.copy2(src, dst)
        copied += 1
        _report(callback, stage, copied, total)

    shutil.copytree(source, target, copy_function=copy_file)
    _report(callback, stage, copied, total)


def _apply_selections(
    source_mods_dir: Path,
    target_dir: Path,
    scan_result: ScanResult,
    selections: dict[str, str],
    sync_base_to_dlc: bool,
    progress_callback: ProgressCallback | None = None,
    clear_copies: bool = False,
    mixes: dict | None = None,
    anm2_edits: dict | None = None,
    texture_edits: dict | None = None,
) -> dict:
    removed = []
    copied = []
    mirrored = []
    mixed = []
    edited = []
    texture_edited = []
    stale_sources = []
    mixes = mixes or {}
    anm2_edits = anm2_edits or {}
    texture_edits = texture_edits or {}
    file_index = defaultdict(list)

    def index_file(mod_name: str, file: Path):
        rel = logical_path(file.relative_to(target_dir / mod_name).as_posix())
        key = canonical_logical_path(rel)
        if not any(indexed_file == file for _, indexed_file, _ in file_index[key]):
            file_index[key].append((mod_name, file, rel))

    def unindex_file(file: Path):
        try:
            relative = file.relative_to(target_dir)
        except ValueError:
            return
        mod_name = relative.parts[0]
        rel = logical_path(file.relative_to(target_dir / mod_name).as_posix())
        key = canonical_logical_path(rel)
        file_index[key] = [(name, path, item_rel) for name, path, item_rel in file_index[key] if path != file]

    for mod_name, file in _iter_mod_files(target_dir):
        index_file(mod_name, file)

    texture_temp = tempfile.TemporaryDirectory() if texture_edits else None
    texture_source_files: dict[tuple[str, str], Path] = {}
    texture_source_copies: dict[tuple[str, str], Path] = {}
    if texture_temp:
        for logical, edit in texture_edits.items():
            slot = scan_result.slots_by_path.get(logical)
            for operation in edit.get("operations", []):
                source_id = str(operation.get("source_id", ""))
                source = next((item for item in (slot or {}).get("sources", []) if item["id"] == source_id), None)
                if source and source.get("file"):
                    texture_source_files[(logical, source_id)] = Path(source["file"])
        for index, ((logical, source_id), source_file) in enumerate(texture_source_files.items()):
            suffix = source_file.suffix.lower() or ".png"
            copy_path = Path(texture_temp.name) / f"texture_source_{index}{suffix}"
            shutil.copy2(source_file, copy_path)
            texture_source_copies[(logical, source_id)] = copy_path

    def remove_logical(logical: str, keep_path: Path | None = None, include_copies: bool = False):
        for _, file, rel in list(file_index.get(logical, [])):
            if not include_copies and canonical_logical_path(rel) != rel:
                continue
            if keep_path and file.resolve() == keep_path.resolve():
                continue
            file.unlink()
            removed.append(str(file.relative_to(target_dir)))
            unindex_file(file)

    def remove_copies(logical: str):
        for _, file, rel in list(file_index.get(logical, [])):
            if canonical_logical_path(rel) != rel:
                file.unlink()
                removed.append(str(file.relative_to(target_dir)))
                unindex_file(file)

    def copy_source(source_file: Path, original_rel: str, logical: str, mod_name: str, slot: Slot):
        prefix = original_rel.split("/", 1)[0]
        dest = target_dir / mod_name / (prefix + "/" + logical)
        if dest.resolve() == source_file.resolve():
            return
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source_file, dest)
        copied.append(str(dest.relative_to(target_dir)))
        index_file(mod_name, dest)
        if target_dir.resolve() in source_file.resolve().parents:
            source_file.unlink()
            removed.append(str(source_file.relative_to(target_dir)))
            unindex_file(source_file)
        prefix = prefix.lower()
        if sync_base_to_dlc and slot.get("conflict_type") == "cross_mod_dlc_override" and prefix == "resources":
            alt_dest = target_dir / mod_name / ("resources-dlc3/" + logical)
            alt_dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(dest, alt_dest)
            mirrored.append(str(alt_dest.relative_to(target_dir)))
            index_file(mod_name, alt_dest)

    def write_anm2_mix(base_source: dict, recipe: dict, logical: str, slot: Slot):
        if base_source.get("is_vanilla") or base_source.get("is_copy"):
            raise RuntimeError(tr("backend.error.mixBaseMustBeMod"))
        mod_name = base_source.get("target_mod", base_source["mods"][0])
        original_rel = base_source.get("target_rel", base_source["original_rel"])
        prefix = original_rel.split("/", 1)[0]
        dest = target_dir / mod_name / (prefix + "/" + logical)
        mix_dir = dest.parent / f"{dest.stem}__itm_mix"
        tree = ET.parse(Path(base_source["file"]))
        for sheet in tree.getroot().findall("./Content/Spritesheets/Spritesheet"):
            sheet_id = sheet.get("Id", "")
            chosen_id = recipe.get("sheet_sources", {}).get(sheet_id, base_source["id"])
            chosen = next((source for source in slot["sources"] if source["id"] == chosen_id), None)
            if not chosen:
                raise RuntimeError(tr("backend.error.mixSourceInvalid", sheet=sheet_id, source=chosen_id))
            sheet_info = next((item for item in chosen.get("spritesheets", []) if item.get("id") == sheet_id), None)
            if not sheet_info or not sheet_info.get("exists"):
                raise RuntimeError(tr("backend.error.mixSourceMissingSheet", sheet=sheet_id, label=chosen["label"]))
            source_image = Path(sheet_info["path"])
            mix_dir.mkdir(parents=True, exist_ok=True)
            safe_id = re.sub(r"[^A-Za-z0-9_.-]+", "_", sheet_id) or "sheet"
            asset_dest = mix_dir / f"sheet_{safe_id}{source_image.suffix.lower()}"
            shutil.copy2(source_image, asset_dest)
            sheet.set("Path", asset_dest.relative_to(dest.parent).as_posix())
        remove_logical(logical)
        dest.parent.mkdir(parents=True, exist_ok=True)
        tree.write(dest, encoding="utf-8", xml_declaration=True)
        copied.append(str(dest.relative_to(target_dir)))
        mixed.append(str(dest.relative_to(target_dir)))
        index_file(mod_name, dest)

    selected = [(logical, slot) for logical, slot in scan_result.slots_by_path.items() if selections.get(logical)]
    if clear_copies:
        for logical, slot in scan_result.slots_by_path.items():
            if slot.get("conflict_type") == "redundant_copies" and logical not in selections:
                selected.append((logical, slot))
    for index, (logical, slot) in enumerate(selected, start=1):
        _report(progress_callback, "apply", index - 1, len(selected))
        source_id = selections.get(logical, "__remove_copies__")
        if source_id == "__remove_copies__":
            remove_copies(logical)
        elif source_id == "__mix_anm2__":
            recipe = mixes.get(logical)
            if not recipe:
                raise RuntimeError(tr("backend.error.mixRecipeMissing", path=logical))
            base_source = next((source for source in slot["sources"] if source["id"] == recipe.get("base_source_id")), None)
            if not base_source:
                stale_sources.append({"path": logical, "source_id": recipe.get("base_source_id", "")})
                _report(progress_callback, "apply", index, len(selected))
                continue
            write_anm2_mix(base_source, recipe, logical, slot)
        else:
            source = next((s for s in slot["sources"] if s["id"] == source_id), None)
            if not source:
                stale_sources.append({"path": logical, "source_id": source_id})
                _report(progress_callback, "apply", index, len(selected))
                continue
            remove_logical(logical, Path(source["file"]))
            if not source["is_vanilla"]:
                mod_name = source.get("target_mod", source["mods"][0])
                copy_source(Path(source["file"]), source.get("target_rel", source["original_rel"]), logical, mod_name, slot)
                if source["is_copy"]:
                    selected_copy = target_dir / mod_name / source["original_rel"]
                    if selected_copy.exists():
                        selected_copy.unlink()
                        removed.append(str(selected_copy.relative_to(target_dir)))
                        unindex_file(selected_copy)

                if Path(source["file"]).suffix.lower() == ".anm2":
                    gfx_root = find_gfx_root(Path(source["file"]))
                    prefix = source.get("target_rel", source["original_rel"]).split("/", 1)[0] + "/"
                    for dep in source.get("dependencies", []):
                        dep_logical = dep if dep.lower().startswith("gfx/") else "gfx/" + dep
                        if dep_logical in selections:
                            continue
                        fallback = gfx_root / dep if gfx_root else Path(source["file"]).parent / dep
                        dep_source = Path(source.get("dependency_paths", {}).get(dep, fallback))
                        if not dep_source.exists():
                            continue
                        remove_logical(dep_logical, dep_source)
                        copy_source(dep_source, prefix + dep, dep_logical, mod_name, slot)
        if clear_copies and slot.get("has_copies"):
            remove_copies(logical)
        _report(progress_callback, "apply", index, len(selected))

    for logical, edit in anm2_edits.items():
        slot = scan_result.slots_by_path.get(logical)
        target_id = edit.get("target_source_id", "")
        source = next((item for item in (slot or {}).get("sources", []) if item["id"] == target_id), None)
        if (
            not source
            or source.get("is_vanilla")
            or source.get("is_copy")
            or source.get("is_backup")
            or selections.get(logical) != source["id"]
        ):
            stale_sources.append({"path": logical, "source_id": target_id, "reason": "edit"})
            continue
        mod_name = source.get("target_mod", source["mods"][0])
        original_rel = source.get("target_rel", source["original_rel"])
        prefix = original_rel.split("/", 1)[0]
        dest = target_dir / mod_name / (prefix + "/" + logical)
        if not dest.exists():
            stale_sources.append({"path": logical, "source_id": target_id, "reason": "edit"})
            continue

        def copy_sheet(operation: dict, target_file: Path):
            source_file = Path(operation.get("source_file", ""))
            sheet_logical = operation.get("source_logical", "").replace("\\", "/")
            if not sheet_logical:
                return ""
            if not sheet_logical.lower().startswith("gfx/"):
                sheet_logical = "gfx/" + sheet_logical
            sheet_dest = target_dir / mod_name / (prefix + "/" + sheet_logical)
            sheet_dest.parent.mkdir(parents=True, exist_ok=True)
            if sheet_dest.resolve() != source_file.resolve():
                shutil.copy2(source_file, sheet_dest)
                copied.append(str(sheet_dest.relative_to(target_dir)))
            return os.path.relpath(sheet_dest, target_file.parent).replace("/", "\\")

        apply_anm2_edit(dest, edit, sheet_copier=copy_sheet)
        edited.append(str(dest.relative_to(target_dir)))

    for logical, edit in texture_edits.items():
        slot = scan_result.slots_by_path.get(logical)
        target_id = edit.get("target_source_id", "")
        target_source = next((item for item in (slot or {}).get("sources", []) if item["id"] == target_id), None)
        if (
            not target_source
            or target_source.get("is_vanilla")
            or selections.get(logical) != target_id
        ):
            stale_sources.append({"path": logical, "source_id": target_id, "reason": "texture"})
            continue
        mod_name = target_source.get("target_mod", target_source["mods"][0])
        original_rel = target_source.get("target_rel", target_source["original_rel"])
        prefix = original_rel.split("/", 1)[0]
        dest = target_dir / mod_name / (prefix + "/" + logical)
        if not dest.exists():
            stale_sources.append({"path": logical, "source_id": target_id, "reason": "texture"})
            continue
        source_files = {
            source_id: texture_source_copies[(logical, source_id)]
            for operation in edit.get("operations", [])
            for source_id in [str(operation.get("source_id", ""))]
            if (logical, source_id) in texture_source_copies
        }
        apply_texture_edit(dest, edit, source_files)
        texture_edited.append(str(dest.relative_to(target_dir)))
    if texture_temp:
        texture_temp.cleanup()

    return {
        "copied": copied,
        "mirrored": mirrored,
        "removed": removed,
        "mixed": mixed,
        "anm2_edited": edited,
        "texture_edited": texture_edited,
        "stale_sources": stale_sources,
        "processed": len(selected) - len(stale_sources),
        "unselected": max(0, len(scan_result.slots_by_path) - len(selected)),
    }


def export_cleaned_mods(
    mods_dir: Path,
    output_dir: Path,
    scan_result: ScanResult,
    selections: dict[str, str],
    sync_base_to_dlc: bool = True,
    progress_callback: ProgressCallback | None = None,
    clear_copies: bool = False,
    mixes: dict | None = None,
    anm2_edits: dict | None = None,
    texture_edits: dict | None = None,
) -> dict:
    if output_dir.exists():
        raise RuntimeError(tr("backend.error.outputExists", path=output_dir))
    output_dir.parent.mkdir(parents=True, exist_ok=True)
    _copy_tree(mods_dir, output_dir, "copy", progress_callback)
    result = _apply_selections(mods_dir, output_dir, scan_result, selections, sync_base_to_dlc, progress_callback, clear_copies, mixes, anm2_edits, texture_edits)
    manifest = {
        "source_mods": str(mods_dir),
        "output_mods": str(output_dir),
        "selections": selections,
        **result,
    }
    (output_dir.parent / f"{output_dir.name}_selection_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return manifest


def apply_cleaned_mods(
    mods_dir: Path,
    scan_result: ScanResult,
    selections: dict[str, str],
    backup_dir: Path | None = None,
    sync_base_to_dlc: bool = True,
    progress_callback: ProgressCallback | None = None,
    clear_copies: bool = False,
    mixes: dict | None = None,
    anm2_edits: dict | None = None,
    texture_edits: dict | None = None,
) -> dict:
    if backup_dir:
        if backup_dir.exists():
            raise RuntimeError(tr("backend.error.backupExists", path=backup_dir))
        backup_dir.parent.mkdir(parents=True, exist_ok=True)
        _copy_tree(mods_dir, backup_dir, "backup", progress_callback)
    result = _apply_selections(mods_dir, mods_dir, scan_result, selections, sync_base_to_dlc, progress_callback, clear_copies, mixes, anm2_edits, texture_edits)
    return {
        "source_mods": str(mods_dir),
        "backup_dir": str(backup_dir) if backup_dir else "",
        "selections": selections,
        **result,
    }

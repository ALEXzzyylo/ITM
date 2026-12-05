from __future__ import annotations

import posixpath
from pathlib import Path

from .anm2_edit import analyze_anm2_edit
from .models import Source
from .texture_edit import analyze_texture_edit


def _dependency_path(logical: str) -> str:
    logical = logical.replace("\\", "/")
    if not logical.lower().startswith("gfx/"):
        logical = "gfx/" + logical
    return posixpath.normpath(logical)


def audit_selections(
    scan_result,
    selections: dict,
    mixes: dict | None = None,
    anm2_edits: dict | None = None,
    texture_edits: dict | None = None,
) -> dict:
    mixes = mixes or {}
    anm2_edits = anm2_edits or {}
    texture_edits = texture_edits or {}
    issues = []

    def add(path: str, source_id: str, severity: str, code: str, message: str, source_label: str = ""):
        issues.append({
            "path": path,
            "source_id": source_id,
            "source_label": source_label,
            "severity": severity,
            "code": code,
            "message": message,
        })

    def add_source_issues(path: str, source: Source):
        for issue in source.get("dependency_issues", []):
            severity = "info" if issue.get("code") in {"cross_mod_dependency", "crop_out_of_bounds"} else "error"
            add(path, source.get("id", ""), severity, issue.get("code", "dependency"), issue.get("message", ""), source.get("label", ""))
        diff = source.get("structure_diff", {})
        missing_layers = diff.get("missing_layers", [])
        missing_animations = diff.get("missing_animations", [])
        if missing_layers or missing_animations:
            parts = []
            if missing_layers:
                parts.append("缺少图层 " + ", ".join(missing_layers))
            if missing_animations:
                parts.append("缺少动画 " + ", ".join(missing_animations))
            add(path, source.get("id", ""), "info", "structure_diff", "；".join(parts), source.get("label", ""))

    def check_dependency_mix(path: str, source: Source):
        for dep in source.get("dependencies", []):
            dep_path = _dependency_path(dep)
            dep_slot = scan_result.slots_by_path.get(dep_path)
            if not dep_slot:
                dep_path = next((path for path in scan_result.slots_by_path if path.lower() == dep_path.lower()), dep_path)
                dep_slot = scan_result.slots_by_path.get(dep_path)
            if not dep_slot or dep_path not in selections:
                continue
            selected = next((item for item in dep_slot["sources"] if item["id"] == selections[dep_path]), None)
            expected_path = source.get("dependency_paths", {}).get(dep)
            expected = next(
                (item for item in dep_slot["sources"] if expected_path and Path(item["file"]).resolve() == Path(expected_path).resolve()),
                None,
            )
            if selected and expected and selected["id"] != expected["id"]:
                add(
                    path,
                    source.get("id", ""),
                    "info",
                    "dependency_mix",
                    f"依赖 {dep_path} 已选 {selected.get('label', selected['id'])}，与该 ANM2 原本配套的 {expected.get('label', expected['id'])} 不同",
                    source.get("label", ""),
                )

    for path, source_id in selections.items():
        if source_id == "__remove_copies__":
            continue
        slot = scan_result.slots_by_path.get(path)
        if not slot:
            continue
        if source_id == "__mix_anm2__":
            recipe = mixes.get(path, {})
            base = next((source for source in slot["sources"] if source["id"] == recipe.get("base_source_id")), None)
            if not base:
                add(path, source_id, "error", "missing_mix_base", "混搭基础来源无效")
                continue
            add_source_issues(path, base)
            for sheet_id, chosen_id in (recipe.get("sheet_sources") or {}).items():
                chosen = next((source for source in slot["sources"] if source["id"] == chosen_id), None)
                if not chosen:
                    add(path, chosen_id, "error", "missing_mix_sheet", f"混搭精灵表 {sheet_id} 的来源无效")
                    continue
                sheet = next((item for item in chosen.get("spritesheets", []) if item.get("id") == sheet_id), None)
                if not sheet or not sheet.get("exists"):
                    add(path, chosen_id, "error", "missing_mix_sheet", f"来源缺少精灵表 {sheet_id}：{chosen.get('label', '')}", chosen.get("label", ""))
            continue
        source = next((item for item in slot["sources"] if item["id"] == source_id), None)
        if not source:
            continue
        add_source_issues(path, source)
        check_dependency_mix(path, source)

    for path, edit in anm2_edits.items():
        slot = scan_result.slots_by_path.get(path)
        target_id = edit.get("target_source_id", "")
        source = next((item for item in (slot or {}).get("sources", []) if item["id"] == target_id), None)
        if not source:
            add(path, target_id, "error", "edit_target_missing", "图层编辑目标来源无效")
            continue
        if source.get("is_vanilla") or source.get("is_copy") or source.get("is_backup"):
            add(path, target_id, "error", "edit_target_invalid", "图层编辑目标必须是 Mod 正式来源", source.get("label", ""))
            continue
        if selections.get(path) != target_id:
            add(path, target_id, "error", "edit_target_not_selected", "图层编辑目标不是当前选中的来源", source.get("label", ""))
            continue
        analysis = analyze_anm2_edit(Path(source["file"]), edit)
        for issue in analysis["errors"]:
            add(path, target_id, "error", issue["code"], issue["message"], source.get("label", ""))
        for issue in analysis["warnings"]:
            add(path, target_id, "warning", issue["code"], issue["message"], source.get("label", ""))

    for path, edit in texture_edits.items():
        slot = scan_result.slots_by_path.get(path)
        target_id = edit.get("target_source_id", "")
        target = next((item for item in (slot or {}).get("sources", []) if item["id"] == target_id), None)
        if not target:
            add(path, target_id, "error", "texture_target_missing", "贴图编辑目标来源无效")
            continue
        if target.get("is_vanilla"):
            add(path, target_id, "error", "texture_target_invalid", "贴图编辑目标不能是原版来源", target.get("label", ""))
            continue
        if selections.get(path) != target_id:
            add(path, target_id, "error", "texture_target_not_selected", "贴图编辑目标不是当前选中的来源", target.get("label", ""))
            continue
        source_files = {}
        for operation in edit.get("operations", []):
            source_id = str(operation.get("source_id", ""))
            source = next((item for item in (slot or {}).get("sources", []) if item["id"] == source_id), None)
            if source and source.get("file"):
                source_files[source_id] = Path(source["file"])
        analysis = analyze_texture_edit(Path(target["file"]), edit, source_files)
        for issue in analysis["errors"]:
            add(path, target_id, "error", issue["code"], issue["message"], target.get("label", ""))
        for issue in analysis["warnings"]:
            add(path, target_id, "warning", issue["code"], issue["message"], target.get("label", ""))

    errors = sum(1 for issue in issues if issue["severity"] == "error")
    warnings = sum(1 for issue in issues if issue["severity"] == "warning")
    infos = sum(1 for issue in issues if issue["severity"] == "info")
    return {
        "issues": issues,
        "summary": {"errors": errors, "warnings": warnings, "infos": infos, "total": len(issues)},
        "ok": errors == 0,
    }

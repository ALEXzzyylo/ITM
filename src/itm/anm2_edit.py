from __future__ import annotations

import copy
import xml.etree.ElementTree as ET
from pathlib import Path

from .anm2_profile import png_size
from .scanner import anm2_dependency_specs, resolve_anm2_dependency


def _layer_map(root: ET.Element) -> dict[str, ET.Element]:
    return {layer.get("Id", ""): layer for layer in root.findall("./Content/Layers/Layer")}


def _animation_map(root: ET.Element) -> dict[str, ET.Element]:
    return {anim.get("Name", ""): anim for anim in root.findall("./Animations/Animation")}


def _null_map(root: ET.Element) -> dict[str, str]:
    return {item.get("Id", ""): item.get("Name", "") for item in root.findall("./Content/Nulls/Null")}


def _layers_by_name(root: ET.Element) -> dict[str, str]:
    return {layer.get("Name", ""): layer.get("Id", "") for layer in root.findall("./Content/Layers/Layer")}


def _nulls_by_name(root: ET.Element) -> dict[str, str]:
    return {name: null_id for null_id, name in _null_map(root).items()}


def _animations_for_layer(root: ET.Element, layer_id: str) -> list[str]:
    names = []
    for anim in root.findall("./Animations/Animation"):
        for track in anim.findall("./LayerAnimations/LayerAnimation"):
            if track.get("LayerId", "") == layer_id:
                names.append(anim.get("Name", ""))
                break
    return names


def _next_layer_id(root: ET.Element, used: set[str] | None = None) -> str:
    used = set(used or ())
    for layer in root.findall("./Content/Layers/Layer"):
        used.add(layer.get("Id", ""))
    numeric = [int(value) for value in used if value.isdigit()]
    candidate = max(numeric, default=-1) + 1
    while str(candidate) in used:
        candidate += 1
    return str(candidate)


def _target_sheet_sizes(target_file: Path) -> dict[str, tuple[int, int] | None]:
    sizes = {}
    for spec in anm2_dependency_specs(target_file):
        _, candidate = resolve_anm2_dependency(spec)
        sizes[spec["id"]] = png_size(candidate) if candidate.exists() else None
    return sizes


def _frame_bounds(track: ET.Element) -> list[tuple[float, float, float, float]]:
    bounds = []
    for frame in track.findall("Frame"):
        try:
            bounds.append((
                float(frame.get("XCrop", 0)),
                float(frame.get("YCrop", 0)),
                float(frame.get("Width", 0)),
                float(frame.get("Height", 0)),
            ))
        except (TypeError, ValueError):
            continue
    return bounds


def _load_root(path: Path) -> ET.Element:
    return ET.parse(path).getroot()


def analyze_anm2_edit(target_file: Path, edit: dict) -> dict:
    errors: list[dict] = []
    warnings: list[dict] = []
    additions: list[dict] = []
    removals: list[dict] = []
    animation_additions: list[dict] = []
    animation_removals: list[dict] = []
    sheet_updates: list[dict] = []

    def error(code: str, message: str):
        errors.append({"code": code, "message": message})

    def warning(code: str, message: str):
        warnings.append({"code": code, "message": message})

    try:
        target_root = _load_root(target_file)
    except Exception:
        error("invalid_target_anm2", "目标 ANM2 无法解析")
        return {"ok": False, "errors": errors, "warnings": warnings, "additions": additions, "removals": removals}

    target_layers = _layer_map(target_root)
    target_animations = set(_animation_map(target_root))
    target_sheet_ids = {sheet.get("Id", "") for sheet in target_root.findall("./Content/Spritesheets/Spritesheet")}
    target_sheet_sizes = _target_sheet_sizes(target_file)
    used_ids = set(target_layers)

    for operation in edit.get("operations", []):
        kind = operation.get("op", "")
        if kind == "remove":
            for layer in operation.get("layers", []):
                layer_id = str(layer.get("id", ""))
                element = target_layers.get(layer_id)
                if element is None:
                    error("edit_layer_missing", f"目标 ANM2 已没有图层 {layer.get('name') or layer_id}")
                    continue
                animations = _animations_for_layer(target_root, layer_id)
                removals.append({
                    "id": layer_id,
                    "name": element.get("Name", ""),
                    "animations": animations,
                })
        elif kind == "add":
            source_path = Path(operation.get("source_file", ""))
            if not source_path.exists():
                error("edit_source_missing", f"源 ANM2 不存在：{source_path}")
                continue
            try:
                source_root = _load_root(source_path)
            except Exception:
                error("invalid_source_anm2", f"源 ANM2 无法解析：{source_path}")
                continue
            source_layers = _layer_map(source_root)
            source_animations = _animation_map(source_root)
            source_sheet_sizes = _target_sheet_sizes(source_path)
            for layer in operation.get("layers", []):
                source_layer_id = str(layer.get("id", ""))
                source_layer = source_layers.get(source_layer_id)
                if source_layer is None:
                    error("edit_source_layer_missing", f"源 ANM2 已没有图层 {layer.get('name') or source_layer_id}")
                    continue
                name = source_layer.get("Name", "")
                if any(item.get("Name", "") == name for item in target_layers.values()):
                    warning("edit_layer_name_duplicate", f"目标已存在同名图层 {name}，将保留两个同名层")
                sheet_id = source_layer.get("SpritesheetId", "")
                if sheet_id not in target_sheet_ids:
                    error("edit_sheet_missing", f"目标缺少图层 {name} 使用的精灵表 {sheet_id}")
                    continue
                source_size = source_sheet_sizes.get(sheet_id)
                target_size = target_sheet_sizes.get(sheet_id)
                if source_size and target_size and source_size != target_size:
                    warning(
                        "edit_sheet_size_mismatch",
                        f"图层 {name} 的源精灵表尺寸 {source_size[0]}×{source_size[1]} 与目标 {target_size[0]}×{target_size[1]} 不一致",
                    )
                matched = []
                skipped = []
                for anim_name, source_anim in source_animations.items():
                    track = next(
                        (item for item in source_anim.findall("./LayerAnimations/LayerAnimation")
                         if item.get("LayerId", "") == source_layer_id),
                        None,
                    )
                    if track is None:
                        continue
                    if anim_name in target_animations:
                        matched.append(anim_name)
                    else:
                        skipped.append(anim_name)
                    size = target_sheet_sizes.get(sheet_id)
                    if size:
                        for x, y, width, height in _frame_bounds(track):
                            if x < 0 or y < 0 or x + width > size[0] or y + height > size[1]:
                                warning(
                                    "edit_frame_out_of_bounds",
                                    f"图层 {name} 在动画 {anim_name} 的裁切区域超出目标精灵表",
                                )
                                break
                if skipped:
                    warning(
                        "edit_animation_missing",
                        f"图层 {name} 将跳过目标缺少的动画：{', '.join(skipped)}",
                    )
                new_id = _next_layer_id(target_root, used_ids)
                used_ids.add(new_id)
                additions.append({
                    "source_layer_id": source_layer_id,
                    "new_id": new_id,
                    "name": name,
                    "sheet_id": sheet_id,
                    "matched_animations": matched,
                    "skipped_animations": skipped,
                })
        elif kind == "add_animation":
            source_path = Path(operation.get("source_file", ""))
            if not source_path.exists():
                error("edit_source_missing", f"源 ANM2 不存在：{source_path}")
                continue
            try:
                source_root = _load_root(source_path)
            except Exception:
                error("invalid_source_anm2", f"源 ANM2 无法解析：{source_path}")
                continue
            source_animations = _animation_map(source_root)
            source_layers = _layer_map(source_root)
            source_null_names = _null_map(source_root)
            target_null_names = _nulls_by_name(target_root)
            target_layer_names = _layers_by_name(target_root)
            for entry in operation.get("animations", []):
                name = str(entry.get("name", ""))
                if name in target_animations:
                    warning("edit_animation_exists", f"目标已存在动画 {name}，将跳过")
                    continue
                source_anim = source_animations.get(name)
                if source_anim is None:
                    error("edit_source_animation_missing", f"源 ANM2 已没有动画 {name}")
                    continue
                missing_layers = []
                for track in source_anim.findall("./LayerAnimations/LayerAnimation"):
                    source_layer = source_layers.get(track.get("LayerId", ""))
                    layer_name = source_layer.get("Name", "") if source_layer is not None else ""
                    if not layer_name or layer_name not in target_layer_names:
                        missing_layers.append(layer_name or track.get("LayerId", ""))
                missing_nulls = []
                for null_anim in source_anim.findall("./NullAnimations/NullAnimation"):
                    null_name = source_null_names.get(null_anim.get("NullId", ""), "")
                    if not null_name or null_name not in target_null_names:
                        missing_nulls.append(null_name or null_anim.get("NullId", ""))
                has_triggers = source_anim.find("./Triggers/Trigger") is not None
                animation_additions.append({
                    "name": name,
                    "frame_num": int(source_anim.get("FrameNum", "1") or 1),
                    "missing_layers": missing_layers,
                    "missing_nulls": missing_nulls,
                    "has_triggers": has_triggers,
                })
                if missing_layers:
                    warning(
                        "edit_animation_layer_missing",
                        f"动画 {name} 引用了目标缺少的图层：{', '.join(missing_layers)}，对应轨道会跳过",
                    )
                if missing_nulls:
                    warning(
                        "edit_animation_null_missing",
                        f"动画 {name} 引用了目标缺少的 Null：{', '.join(missing_nulls)}",
                    )
                if has_triggers:
                    warning("edit_animation_triggers", f"动画 {name} 含触发器，目标事件是否匹配无法静态验证")
        elif kind == "set_sheet":
            sheet_id = str(operation.get("sheet_id", ""))
            source_path = Path(operation.get("source_file", ""))
            sheet = next((item for item in target_root.findall("./Content/Spritesheets/Spritesheet") if item.get("Id", "") == sheet_id), None)
            if sheet is None:
                error("edit_sheet_missing", f"目标 ANM2 已没有精灵表 {sheet_id}")
                continue
            if not source_path.exists():
                error("edit_texture_missing", f"贴图来源不存在：{source_path}")
                continue
            sheet_updates.append({
                "sheet_id": sheet_id,
                "path": sheet.get("Path", ""),
                "source_file": str(source_path),
                "source_logical": operation.get("source_logical", ""),
            })
        elif kind == "remove_animation":
            target_anim_map = _animation_map(target_root)
            for entry in operation.get("animations", []):
                name = str(entry.get("name", "")) if isinstance(entry, dict) else str(entry)
                element = target_anim_map.get(name)
                if element is None:
                    error("edit_target_animation_missing", f"目标 ANM2 已没有动画 {name}")
                    continue
                animations_node = target_root.find("Animations")
                default_animation = animations_node.get("DefaultAnimation", "") if animations_node is not None else ""
                if name == default_animation:
                    warning("edit_default_animation", f"{name} 是默认动画，删除后游戏可能没有可用动画")
                animation_removals.append({
                    "name": name,
                    "frame_num": int(element.get("FrameNum", "1") or 1),
                    "layers": len(element.findall("./LayerAnimations/LayerAnimation")),
                })
        else:
            error("edit_operation_unknown", f"未知的图层操作：{kind}")

    return {
        "ok": not errors,
        "errors": errors,
        "warnings": warnings,
        "additions": additions,
        "removals": removals,
        "animation_additions": animation_additions,
        "animation_removals": animation_removals,
        "sheet_updates": sheet_updates,
    }


def apply_anm2_edit(target_file: Path, edit: dict, sheet_copier=None) -> dict:
    tree = ET.parse(target_file)
    root = tree.getroot()
    removed = []
    added = []
    added_animations = []
    removed_animations = []
    sheet_updates = []
    used_ids = set(_layer_map(root))

    for operation in edit.get("operations", []):
        kind = operation.get("op", "")
        if kind == "remove":
            for layer in operation.get("layers", []):
                layer_id = str(layer.get("id", ""))
                element = _layer_map(root).get(layer_id)
                if element is None:
                    continue
                layers_node = root.find("./Content/Layers")
                if layers_node is not None:
                    layers_node.remove(element)
                for anim in root.findall("./Animations/Animation"):
                    tracks = anim.find("./LayerAnimations")
                    if tracks is None:
                        continue
                    for track in list(tracks.findall("LayerAnimation")):
                        if track.get("LayerId", "") == layer_id:
                            tracks.remove(track)
                removed.append({"id": layer_id, "name": element.get("Name", "")})
        elif kind == "add":
            source_path = Path(operation.get("source_file", ""))
            if not source_path.exists():
                continue
            source_root = _load_root(source_path)
            source_layers = _layer_map(source_root)
            source_animations = _animation_map(source_root)
            layers_node = root.find("./Content/Layers")
            if layers_node is None:
                continue
            for layer in operation.get("layers", []):
                source_layer_id = str(layer.get("id", ""))
                source_layer = source_layers.get(source_layer_id)
                if source_layer is None:
                    continue
                new_id = _next_layer_id(root, used_ids)
                used_ids.add(new_id)
                new_layer = copy.deepcopy(source_layer)
                new_layer.set("Id", new_id)
                layers_node.append(new_layer)
                copied_animations = []
                for anim_name, source_anim in source_animations.items():
                    track = next(
                        (item for item in source_anim.findall("./LayerAnimations/LayerAnimation")
                         if item.get("LayerId", "") == source_layer_id),
                        None,
                    )
                    if track is None:
                        continue
                    target_anim = next(
                        (item for item in root.findall("./Animations/Animation") if item.get("Name", "") == anim_name),
                        None,
                    )
                    if target_anim is None:
                        continue
                    tracks_node = target_anim.find("./LayerAnimations")
                    if tracks_node is None:
                        tracks_node = ET.SubElement(target_anim, "LayerAnimations")
                    new_track = copy.deepcopy(track)
                    new_track.set("LayerId", new_id)
                    tracks_node.append(new_track)
                    copied_animations.append(anim_name)
                added.append({
                    "id": new_id,
                    "name": new_layer.get("Name", ""),
                    "animations": copied_animations,
                })
        elif kind == "add_animation":
            source_path = Path(operation.get("source_file", ""))
            if not source_path.exists():
                continue
            source_root = _load_root(source_path)
            source_animations = _animation_map(source_root)
            source_layers = _layer_map(source_root)
            source_null_names = _null_map(source_root)
            target_layers_by_name = _layers_by_name(root)
            target_nulls_by_name = _nulls_by_name(root)
            animations_node = root.find("Animations")
            if animations_node is None:
                continue
            existing_names = set(_animation_map(root))
            for entry in operation.get("animations", []):
                name = str(entry.get("name", "")) if isinstance(entry, dict) else str(entry)
                if name in existing_names:
                    continue
                source_anim = source_animations.get(name)
                if source_anim is None:
                    continue
                new_anim = copy.deepcopy(source_anim)
                skipped_layers = []
                tracks_node = new_anim.find("./LayerAnimations")
                if tracks_node is not None:
                    for track in list(tracks_node.findall("LayerAnimation")):
                        source_layer = source_layers.get(track.get("LayerId", ""))
                        layer_name = source_layer.get("Name", "") if source_layer is not None else ""
                        target_id = target_layers_by_name.get(layer_name)
                        if not target_id:
                            tracks_node.remove(track)
                            skipped_layers.append(layer_name or track.get("LayerId", ""))
                            continue
                        track.set("LayerId", target_id)
                skipped_nulls = []
                nulls_node = new_anim.find("./NullAnimations")
                if nulls_node is not None:
                    for null_anim in list(nulls_node.findall("NullAnimation")):
                        source_null_name = source_null_names.get(null_anim.get("NullId", ""), "")
                        target_id = target_nulls_by_name.get(source_null_name)
                        if not target_id:
                            nulls_node.remove(null_anim)
                            skipped_nulls.append(source_null_name or null_anim.get("NullId", ""))
                            continue
                        null_anim.set("NullId", target_id)
                animations_node.append(new_anim)
                existing_names.add(name)
                added_animations.append({
                    "name": name,
                    "skipped_layers": skipped_layers,
                    "skipped_nulls": skipped_nulls,
                })
        elif kind == "set_sheet":
            sheet_id = str(operation.get("sheet_id", ""))
            sheet = next((item for item in root.findall("./Content/Spritesheets/Spritesheet") if item.get("Id", "") == sheet_id), None)
            source_path = Path(operation.get("source_file", ""))
            if sheet is None or not source_path.exists():
                continue
            new_path = sheet_copier(operation, target_file) if sheet_copier else operation.get("path", "")
            if not new_path:
                continue
            sheet.set("Path", new_path)
            sheet_updates.append({"sheet_id": sheet_id, "path": new_path})
        elif kind == "remove_animation":
            animations_node = root.find("Animations")
            if animations_node is not None:
                for entry in operation.get("animations", []):
                    name = str(entry.get("name", "")) if isinstance(entry, dict) else str(entry)
                    element = next(
                        (anim for anim in animations_node.findall("Animation") if anim.get("Name", "") == name),
                        None,
                    )
                    if element is None:
                        continue
                    animations_node.remove(element)
                    removed_animations.append({"name": name})

    if removed or added or added_animations or removed_animations or sheet_updates:
        tree.write(target_file, encoding="utf-8", xml_declaration=True)
    return {
        "removed": removed,
        "added": added,
        "animation_added": added_animations,
        "animation_removed": removed_animations,
        "sheets_updated": sheet_updates,
    }

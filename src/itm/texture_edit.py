from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageChops


def _region_values(region: dict):
    try:
        x = int(region.get("x", 0))
        y = int(region.get("y", 0))
        width = int(region.get("width", 0))
        height = int(region.get("height", 0))
    except (TypeError, ValueError):
        return None
    if width <= 0 or height <= 0:
        return None
    return x, y, width, height


def _operation_mode(operation: dict) -> str:
    mode = str(operation.get("mode", "replace")).lower()
    return mode if mode in {"opaque", "replace"} else "replace"


def analyze_texture_edit(target_file: Path, edit: dict, source_files: dict[str, Path]) -> dict:
    errors: list[dict] = []
    warnings: list[dict] = []
    operations = edit.get("operations", [])

    def error(code: str, message: str):
        errors.append({"code": code, "message": message})

    def warning(code: str, message: str):
        warnings.append({"code": code, "message": message})

    if target_file.suffix.lower() != ".png":
        error("texture_target_not_png", "区域替换目前只支持 PNG 目标贴图")
    try:
        with Image.open(target_file) as target:
            target.load()
            target_width, target_height = target.size
    except Exception:
        error("texture_target_invalid", "目标贴图无法读取")
        return {"ok": False, "errors": errors, "warnings": warnings, "operations": []}

    if not operations:
        error("texture_operations_empty", "没有可应用的区域替换操作")
        return {"ok": False, "errors": errors, "warnings": warnings, "operations": []}
    results = []
    for op_index, operation in enumerate(operations, start=1):
        source_id = str(operation.get("source_id", ""))
        source_file = source_files.get(source_id)
        if not source_file:
            error("texture_source_missing", f"操作 {op_index} 的来源不存在：{source_id or '(空)'}")
            continue
        try:
            with Image.open(source_file) as source:
                source.load()
                source_width, source_height = source.size
        except Exception:
            error("texture_source_invalid", f"操作 {op_index} 的来源贴图无法读取")
            continue
        mode = _operation_mode(operation)
        invert = bool(operation.get("invert", False))
        regions = operation.get("regions", [])
        if not regions:
            warning("texture_operation_empty", f"操作 {op_index} 没有区域，将跳过")
            continue
        checked = []
        for region_index, region in enumerate(regions, start=1):
            values = _region_values(region)
            if values is None:
                error(
                    "texture_region_invalid",
                    f"操作 {op_index} 的区域 {region_index} 坐标或尺寸无效",
                )
                continue
            x, y, width, height = values
            if x < 0 or y < 0 or x + width > source_width or y + height > source_height:
                error(
                    "texture_region_source_out_of_bounds",
                    f"操作 {op_index} 的区域 {region_index} 超出源贴图范围",
                )
                continue
            if x + width > target_width or y + height > target_height:
                error(
                    "texture_region_target_out_of_bounds",
                    f"操作 {op_index} 的区域 {region_index} 超出目标贴图范围",
                )
                continue
            region_mode = str(region.get("mode", mode)).lower()
            if region_mode not in {"opaque", "replace"}:
                error(
                    "texture_mode_invalid",
                    f"操作 {op_index} 的区域 {region_index} 使用了未知透明度模式 {region_mode}",
                )
                continue
            checked.append({"x": x, "y": y, "width": width, "height": height, "mode": region_mode})
        if checked:
            results.append({"source_id": source_id, "mode": mode, "invert": invert, "regions": checked})
    return {
        "ok": not errors,
        "errors": errors,
        "warnings": warnings,
        "operations": results,
    }


def apply_texture_edit(target_file: Path, edit: dict, source_files: dict[str, Path]) -> dict:
    target_file = Path(target_file)
    analysis = analyze_texture_edit(target_file, edit, source_files)
    if not analysis["ok"]:
        messages = "；".join(issue["message"] for issue in analysis["errors"])
        raise ValueError(messages or "贴图区域替换校验失败")
    target = Image.open(target_file).convert("RGBA")
    source_cache: dict[str, Image.Image] = {}
    region_count = 0
    try:
        for operation in analysis["operations"]:
            source_id = operation["source_id"]
            source = source_cache.get(source_id)
            if source is None:
                source = Image.open(source_files[source_id]).convert("RGBA")
                source_cache[source_id] = source
            if operation.get("invert"):
                source_canvas = Image.new("RGBA", target.size, (0, 0, 0, 0))
                source_canvas.paste(source, (0, 0))
                mask = Image.new("L", target.size, 0)
                # Only the part covered by the source can be replaced.
                mask.paste(255, (0, 0, min(source.width, target.width), min(source.height, target.height)))
                for region in operation["regions"]:
                    mask.paste(0, (region["x"], region["y"], region["x"] + region["width"], region["y"] + region["height"]))
                if operation["mode"] == "replace":
                    target = Image.composite(source_canvas, target, mask)
                else:
                    alpha = source_canvas.getchannel("A")
                    target.paste(source_canvas, (0, 0), ImageChops.multiply(mask, alpha))
                region_count += len(operation["regions"])
                continue
            for region in operation["regions"]:
                box = (region["x"], region["y"], region["x"] + region["width"], region["y"] + region["height"])
                crop = source.crop(box)
                if region["mode"] == "replace":
                    target.paste(crop, (region["x"], region["y"]))
                else:
                    # Use the source alpha as the mask so transparent pixels keep the target.
                    target.paste(crop, (region["x"], region["y"]), crop)
                region_count += 1
        target.save(target_file, format="PNG")
    finally:
        for image in source_cache.values():
            image.close()
        target.close()
    return {"operations": len(analysis["operations"]), "regions": region_count}

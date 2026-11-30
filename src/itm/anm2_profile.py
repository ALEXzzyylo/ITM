from __future__ import annotations

import hashlib
import json
import struct
import xml.etree.ElementTree as ET
from pathlib import Path


def _number(value, default=0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def profile_anm2(path: Path) -> dict:
    try:
        root = ET.parse(path).getroot()
    except Exception:
        return {"valid": False, "spritesheets": [], "layers": [], "animations": [], "crops": []}
    spritesheets = [
        {"id": sheet.get("Id", ""), "path": sheet.get("Path", "").replace("\\", "/")}
        for sheet in root.findall("./Content/Spritesheets/Spritesheet")
    ]
    layers = [
        {
            "id": layer.get("Id", ""),
            "name": layer.get("Name", ""),
            "spritesheet_id": layer.get("SpritesheetId", ""),
        }
        for layer in root.findall("./Content/Layers/Layer")
    ]
    animations = []
    crops = []
    for anim in root.findall("./Animations/Animation"):
        layer_ids = []
        for layer_anim in anim.findall("./LayerAnimations/LayerAnimation"):
            layer_id = layer_anim.get("LayerId", "")
            layer_ids.append(layer_id)
            for frame in layer_anim.findall("./Frame"):
                crops.append({
                    "layer_id": layer_id,
                    "x": _number(frame.get("XCrop")),
                    "y": _number(frame.get("YCrop")),
                    "width": _number(frame.get("Width")),
                    "height": _number(frame.get("Height")),
                })
        animations.append({
            "name": anim.get("Name", ""),
            "frame_num": int(_number(anim.get("FrameNum"), 1)),
            "layer_ids": sorted(set(layer_ids)),
        })
    return {
        "valid": True,
        "spritesheets": spritesheets,
        "layers": layers,
        "animations": animations,
        "crops": crops,
    }


def profile_signature(profile: dict) -> str:
    payload = {
        "spritesheets": profile.get("spritesheets", []),
        "layers": profile.get("layers", []),
        "animations": profile.get("animations", []),
    }
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()


def diff_anm2_profiles(base: dict, candidate: dict) -> dict:
    if not base.get("valid") or not candidate.get("valid"):
        return {}
    base_layers = {layer.get("name", "").lower(): layer.get("name", "") for layer in base.get("layers", [])}
    candidate_layers = {layer.get("name", "").lower(): layer.get("name", "") for layer in candidate.get("layers", [])}
    base_animations = {anim.get("name", "").lower(): anim.get("name", "") for anim in base.get("animations", [])}
    candidate_animations = {anim.get("name", "").lower(): anim.get("name", "") for anim in candidate.get("animations", [])}
    base_sheets = {sheet.get("id", "") for sheet in base.get("spritesheets", [])}
    candidate_sheets = {sheet.get("id", "") for sheet in candidate.get("spritesheets", [])}
    return {
        "missing_layers": sorted(base_layers[key] for key in base_layers.keys() - candidate_layers.keys()),
        "added_layers": sorted(candidate_layers[key] for key in candidate_layers.keys() - base_layers.keys()),
        "missing_animations": sorted(base_animations[key] for key in base_animations.keys() - candidate_animations.keys()),
        "added_animations": sorted(candidate_animations[key] for key in candidate_animations.keys() - base_animations.keys()),
        "missing_spritesheet_ids": sorted(base_sheets - candidate_sheets),
        "added_spritesheet_ids": sorted(candidate_sheets - base_sheets),
    }


def png_size(path: Path) -> tuple[int, int] | None:
    try:
        with path.open("rb") as handle:
            header = handle.read(24)
        if len(header) < 24 or header[:8] != b"\x89PNG\r\n\x1a\n":
            return None
        return struct.unpack(">II", header[16:24])
    except OSError:
        return None


def validate_crops(profile: dict, sheet_sizes: dict[str, tuple[int, int]]) -> list[dict]:
    issues = []
    layer_sheets = {layer.get("id", ""): layer.get("spritesheet_id", "") for layer in profile.get("layers", [])}
    seen = set()
    for crop in profile.get("crops", []):
        sheet_id = layer_sheets.get(crop.get("layer_id", ""), "")
        size = sheet_sizes.get(sheet_id)
        if not size:
            continue
        width, height = size
        x = crop.get("x", 0)
        y = crop.get("y", 0)
        crop_width = crop.get("width", 0)
        crop_height = crop.get("height", 0)
        if x + crop_width > width + 1 or y + crop_height > height + 1:
            key = (sheet_id, x, y, crop_width, crop_height)
            if key in seen:
                continue
            seen.add(key)
            issues.append({
                "code": "crop_out_of_bounds",
                "message": f"精灵表 {sheet_id} 的裁切区域超出图片范围（{int(x)},{int(y)} {int(crop_width)}×{int(crop_height)} / {width}×{height}）",
            })
    return issues

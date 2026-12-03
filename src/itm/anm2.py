from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

from .anm2_profile import png_size
from .scanner import anm2_dependency_specs, resolve_anm2_dependency


def _number(value, default=0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def describe_anm2(path: Path, resolver=None) -> dict:
    root = ET.parse(path).getroot()
    info = root.find("Info")
    fps = _number(info.get("Fps") if info is not None else "30", 30) or 30

    spritesheets = []
    for spec in anm2_dependency_specs(path):
        logical, candidate = resolve_anm2_dependency(spec, resolver)
        exists = candidate.exists()
        size = png_size(candidate) if exists else None
        spritesheets.append({
            "id": spec["id"],
            "logical": logical,
            "path": str(candidate.resolve()),
            "exists": exists,
            "width": size[0] if size else 0,
            "height": size[1] if size else 0,
        })

    layers = []
    for layer in root.findall("./Content/Layers/Layer"):
        layers.append({
            "id": layer.get("Id", ""),
            "name": layer.get("Name", ""),
            "spritesheet_id": layer.get("SpritesheetId", ""),
        })

    animations = []
    animations_node = root.find("Animations")
    default_animation = animations_node.get("DefaultAnimation", "") if animations_node is not None else ""
    for anim in root.findall("./Animations/Animation"):
        layer_tracks = []
        for layer_anim in anim.findall("./LayerAnimations/LayerAnimation"):
            frames = []
            for frame in layer_anim.findall("Frame"):
                width = _number(frame.get("Width"))
                height = _number(frame.get("Height"))
                frames.append({
                    "delay": max(1, int(_number(frame.get("Delay"), 1))),
                    "visible": frame.get("Visible", "true").lower() != "false",
                    "interpolated": frame.get("Interpolated", "false").lower() == "true",
                    "x": _number(frame.get("XPosition")),
                    "y": _number(frame.get("YPosition")),
                    "scale_x": _number(frame.get("XScale"), 100) / 100,
                    "scale_y": _number(frame.get("YScale"), 100) / 100,
                    "rotation": _number(frame.get("Rotation")),
                    "shear_x": _number(frame.get("ShearX")),
                    "shear_y": _number(frame.get("ShearY")),
                    "alpha": _number(frame.get("AlphaTint"), 255) / 255,
                    "crop_x": _number(frame.get("XCrop")),
                    "crop_y": _number(frame.get("YCrop")),
                    "width": width,
                    "height": height,
                    "pivot_x": _number(frame.get("XPivot"), width / 2),
                    "pivot_y": _number(frame.get("YPivot"), height / 2),
                })
            if frames:
                layer_tracks.append({"layer_id": layer_anim.get("LayerId", ""), "frames": frames})
        if layer_tracks:
            animations.append({
                "name": anim.get("Name", ""),
                "frame_num": int(_number(anim.get("FrameNum"), 1)),
                "loop": anim.get("Loop", "false").lower() == "true",
                "tracks": layer_tracks,
            })

    return {
        "fps": fps,
        "default_animation": default_animation,
        "spritesheets": spritesheets,
        "layers": layers,
        "animations": animations,
    }

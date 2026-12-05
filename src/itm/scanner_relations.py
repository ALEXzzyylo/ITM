from __future__ import annotations

import re
from collections import defaultdict
from pathlib import Path

from .models import Group, Slot

COSTUME_DIR = "gfx/characters/costumes/"


def costume_naming_key(path: str) -> str:
    directory, _, filename = path.replace("\\", "/").rpartition("/")
    stem, dot, ext = filename.rpartition(".")
    if not dot:
        stem, ext = filename, ""
    normalized = re.sub(r"[\s_-]+", "_", stem)
    suffix = f".{ext.lower()}" if dot else ""
    return f"{directory}/{normalized}{suffix}"


def attach_naming_groups(slots: list[Slot], slot_by_path: dict[str, Slot]) -> dict[str, str]:
    naming_groups: dict[str, list[str]] = defaultdict(list)
    for slot in slots:
        if slot["path"].startswith(COSTUME_DIR):
            naming_groups[costume_naming_key(slot["path"])].append(slot["path"])
    for paths in naming_groups.values():
        if len(paths) < 2:
            continue
        for path in paths:
            slot_by_path[path]["naming_variants"] = sorted(other for other in paths if other != path)
    return {
        path.lower(): path
        for paths in naming_groups.values()
        for path in paths
    }


def attach_naming_references(slots: list[Slot], variant_paths: dict[str, str]) -> None:
    reference_map: dict[str, list[dict]] = defaultdict(list)
    for slot in slots:
        for source in slot["sources"]:
            if not source.get("is_effective") or Path(source["file"]).suffix.lower() != ".anm2":
                continue
            mod_label = source.get("mods", [source.get("label", "")])[0]
            for dep in source.get("dependencies", []):
                dep_path = dep if dep.lower().startswith("gfx/") else "gfx/" + dep
                variant = variant_paths.get(dep_path.lower())
                if variant:
                    reference_map[variant].append({"mod": mod_label, "anm2": slot["path"]})
    for slot in slots:
        seen = set()
        unique = []
        for entry in reference_map.get(slot["path"], []):
            marker = (entry["mod"], entry["anm2"])
            if marker in seen:
                continue
            seen.add(marker)
            unique.append(entry)
        slot["naming_references"] = unique


def attach_related_paths(slots: list[Slot]) -> None:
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
        slot["related_anm2_paths"] = [
            path for path in slot["related_paths"] if path.lower().endswith(".anm2")
        ]


def build_groups(slots: list[Slot]) -> list[Group]:
    grouped: dict[str, Group] = {}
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
    groups = sorted(grouped.values(), key=lambda group: (group["category"], group["title"].lower(), group["group_key"]))
    for group in groups:
        group["slots"].sort(key=lambda slot: (slot["kind"], slot["path"]))
    return groups


def finalize_slots(slots: list[Slot]) -> tuple[list[Group], dict[str, Slot]]:
    slot_by_path = {slot["path"]: slot for slot in slots}
    variant_paths = attach_naming_groups(slots, slot_by_path)
    attach_naming_references(slots, variant_paths)
    attach_related_paths(slots)
    return build_groups(slots), slot_by_path

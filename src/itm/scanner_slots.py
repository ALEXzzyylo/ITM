from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .anm2_profile import diff_anm2_profiles
from .catalog import VanillaCatalog
from .models import Source, Slot
from .scanner_rules import (
    BACKUP_LABEL_PREFIX,
    conflict_type_for,
    effective_source_rank,
    is_vanilla_only,
    should_include_slot,
    summarize_entries,
)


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
class SlotBuildContext:
    catalog: VanillaCatalog
    catalog_record: Callable[[str], object | None]
    get_file_data: Callable[[Path, str], tuple]
    dependency_data: Callable
    resolve_dependency: Callable
    spritesheet_details: Callable
    preview_images: Callable
    analyze_dependencies: Callable
    exists_cache: dict[str, bool]
    mod_rank: dict[str, int]
    include_vanilla_only: bool
    include_backup_only: bool
    include_backup_compare: bool


class SlotBuilder:
    def __init__(self, context: SlotBuildContext):
        self.ctx = context

    def build(self, logical: str, items: list[dict]) -> tuple[Slot | None, bool]:
        summary = summarize_entries(items)
        vanilla = self.ctx.catalog_record(logical)
        vanilla_hash = None
        vanilla_specs: list[dict] = []
        vanilla_profile: dict | None = None
        if vanilla:
            vanilla_hash, vanilla_specs, vanilla_profile = self.ctx.get_file_data(Path(vanilla.abs_path), scope="vanilla")
        if not should_include_slot(
            summary,
            self.ctx.include_vanilla_only,
            self.ctx.include_backup_only,
            self.ctx.include_backup_compare,
            vanilla_hash,
        ):
            return None, summary.backup_only
        vanilla_only = is_vanilla_only(summary, self.ctx.include_vanilla_only, vanilla_hash)

        if vanilla:
            category = vanilla.category
            group_key = vanilla.group_key
            display_name = vanilla.display_name
        else:
            category, group_key, display_name, _, _, _ = self.ctx.catalog.classify(logical)

        sources: list[Source] = []
        if vanilla and vanilla_hash:
            sources.append(self._vanilla_source(vanilla, vanilla_hash, vanilla_specs, vanilla_profile, summary.backup_only))
        ordered = sorted(items, key=lambda entry: (entry["is_copy"], entry["mod"].lower(), entry["original_rel"].lower()))
        id_counts = Counter(self._base_source_id(entry) for entry in ordered)
        for entry in ordered:
            sources.append(
                self._mod_source(
                    entry,
                    vanilla,
                    vanilla_hash,
                    vanilla_profile,
                    id_counts,
                )
            )
        sources.sort(key=lambda source: (0 if source["is_vanilla"] else 1, source["label"].lower()))
        runtime_sources = [
            source
            for source in sources
            if not source["is_vanilla"] and not source["is_backup"] and not source["is_copy"]
        ]
        vanilla_source = next((source for source in sources if source["is_vanilla"]), None)
        if runtime_sources:
            effective_source = max(runtime_sources, key=lambda source: effective_source_rank(source, self.ctx.mod_rank))
        else:
            effective_source = vanilla_source
        for source in sources:
            source["is_effective"] = source is effective_source
        effective_source_id = effective_source["id"] if effective_source else None
        mod_sources = [source for source in sources if not source["is_vanilla"]]
        dlc_sources = [
            source
            for source in mod_sources
            if not source["is_copy"]
            and not source["is_backup"]
            and source["target_rel"].lower().startswith("resources-dlc3/")
        ]
        return (
            {
                "path": logical,
                "folded_path": logical.lower(),
                "kind": resource_kind(logical),
                "category": category,
                "group_key": group_key,
                "display_name": display_name,
                "conflict_type": conflict_type_for(summary),
                "has_copies": summary.has_copies,
                "same_content_only": summary.same_content_only,
                "backup_only": summary.backup_only,
                "backup_compare": summary.backup_compare,
                "vanilla_only": vanilla_only,
                "has_current_mod": bool(summary.current_entries),
                "effective_source_id": effective_source_id,
                "dlc_priority_source": dlc_sources[0]["id"] if dlc_sources else None,
                "sources": sources,
            },
            False,
        )

    @staticmethod
    def _base_source_id(entry: dict) -> str:
        source_id = "mod:" + entry["mod"]
        if entry["is_copy"]:
            source_id += ":copy:" + Path(entry["original_rel"]).name
        return source_id

    def _details(self, file_path: Path, specs: list[dict], profile: dict | None, label: str):
        dependencies, dependency_paths = self.ctx.dependency_data(file_path, specs)
        spritesheets = self.ctx.spritesheet_details(
            specs,
            resolver=lambda raw, logicals: self.ctx.resolve_dependency(file_path, raw, logicals),
            exists_cache=self.ctx.exists_cache,
        )
        issues = self.ctx.analyze_dependencies(label, profile, spritesheets)
        return dependencies, dependency_paths, spritesheets, issues

    def _previews(self, file_path: Path, specs: list[dict]) -> list[str]:
        return self.ctx.preview_images(
            file_path,
            specs,
            resolver=lambda raw, logicals: self.ctx.resolve_dependency(file_path, raw, logicals),
            exists_cache=self.ctx.exists_cache,
        )

    def _vanilla_source(self, vanilla, vanilla_hash: str, specs: list[dict], profile: dict | None, backup_only: bool) -> Source:
        file_path = Path(vanilla.abs_path)
        dependencies, dependency_paths, spritesheets, issues = self._details(file_path, specs, profile, "Vanilla")
        # Vanilla ANM2s may reference unused layer ids; the game ignores them.
        issues = [issue for issue in issues if issue.get("code") != "missing_animation_layer"]
        return {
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
            "anm2_path": vanilla.abs_path if file_path.suffix.lower() == ".anm2" else None,
            "previews": self._previews(file_path, specs),
            "dependencies": dependencies,
            "dependency_paths": dependency_paths,
            "spritesheets": spritesheets,
            "anm2_profile": profile,
            "structure_diff": {},
            "dependency_issues": issues,
        }

    def _mod_source(
        self,
        entry: dict,
        vanilla,
        vanilla_hash: str | None,
        vanilla_profile: dict | None,
        id_counts: Counter,
    ) -> Source:
        file_path = Path(entry["file"])
        matches_vanilla = bool(vanilla and entry["hash"] == vanilla_hash)
        dependencies, dependency_paths, spritesheets, issues = self._details(
            file_path,
            entry["anm2_specs"],
            entry["anm2_profile"],
            entry["mod"],
        )
        if vanilla_profile and entry["anm2_profile"] and entry["hash"] != vanilla_hash:
            structure_diff = diff_anm2_profiles(vanilla_profile, entry["anm2_profile"])
        else:
            structure_diff = {}
        label = entry["mod"] if not entry["is_copy"] else entry["mod"] + " - " + Path(entry["original_rel"]).name
        if matches_vanilla:
            label += "（与原版相同）"
        source_id = self._base_source_id(entry)
        if id_counts[source_id] > 1:
            source_id += ":path:" + entry["original_rel"]
        return {
            "id": source_id,
            "label": label,
            "mods": [entry["mod"]],
            "target_mod": entry["target_mod"],
            "is_vanilla": False,
            "is_copy": entry["is_copy"],
            "is_backup": entry["mod"].startswith(BACKUP_LABEL_PREFIX),
            "is_current": not entry["mod"].startswith(BACKUP_LABEL_PREFIX),
            "is_effective": False,
            "matches_vanilla": matches_vanilla,
            "hash": entry["hash"],
            "file": entry["file"],
            "original_rel": entry["original_rel"],
            "target_rel": entry["target_rel"],
            "anm2_path": entry["file"] if file_path.suffix.lower() == ".anm2" else None,
            "previews": self._previews(file_path, entry["anm2_specs"]),
            "dependencies": dependencies,
            "dependency_paths": dependency_paths,
            "spritesheets": spritesheets,
            "anm2_profile": entry["anm2_profile"],
            "structure_diff": structure_diff,
            "dependency_issues": issues,
        }

from __future__ import annotations

from typing import TypedDict


class DependencyIssue(TypedDict, total=False):
    code: str
    message: str


class SpritesheetInfo(TypedDict, total=False):
    id: str
    raw: str
    logical: str
    path: str
    exists: bool
    width: int
    height: int


class Source(TypedDict, total=False):
    id: str
    label: str
    mods: list[str]
    target_mod: str
    is_vanilla: bool
    is_copy: bool
    is_backup: bool
    is_current: bool
    is_effective: bool
    matches_vanilla: bool
    hash: str
    file: str
    original_rel: str
    target_rel: str
    anm2_path: str | None
    previews: list[str]
    dependencies: list[str]
    dependency_paths: dict[str, str]
    spritesheets: list[SpritesheetInfo]
    anm2_profile: dict | None
    structure_diff: dict
    dependency_issues: list[DependencyIssue]


class Slot(TypedDict, total=False):
    path: str
    folded_path: str
    kind: str
    category: str
    group_key: str
    display_name: str
    conflict_type: str
    has_copies: bool
    same_content_only: bool
    backup_only: bool
    backup_compare: bool
    vanilla_only: bool
    has_current_mod: bool
    effective_source_id: str | None
    dlc_priority_source: str | None
    sources: list[Source]
    naming_variants: list[str]
    naming_references: list[dict]
    related_paths: list[str]
    related_anm2_paths: list[str]


class Group(TypedDict, total=False):
    group_key: str
    title: str
    category: str
    slots: list[Slot]


class ScanStats(TypedDict, total=False):
    mod_dirs: int
    visual_files: int
    backup_visual_files: int
    conflict_paths: int
    conflict_groups: int
    vanilla_only_paths: int
    backup_only_paths: int
    backup_compare_paths: int
    case_variant_paths: int
    copy_suffix_files: int
    redundant_paths: int
    same_content_conflicts: int
    source_options: int
    conflict_types: dict[str, int]
    files_scanned: int
    files_reused: int
    include_vanilla_only: bool
    include_backup_only: bool
    include_backup_compare: bool
    mod_order: list[str]
    incremental_hit: bool
    anm2_dependency_errors: int
    anm2_dependency_mixes: int
    anm2_crop_hints: int
    anm2_structure_diffs: int


class TextureRegion(TypedDict, total=False):
    x: int
    y: int
    width: int
    height: int
    mode: str


class TextureOperation(TypedDict, total=False):
    source_id: str
    mode: str
    invert: bool
    regions: list[TextureRegion]


class TextureEdit(TypedDict, total=False):
    target_source_id: str
    operations: list[TextureOperation]


class FileSignature(TypedDict, total=False):
    size: int
    mtime_ns: int
    change_time_ns: int
    inode: int
    device: int
    sample_hash: str

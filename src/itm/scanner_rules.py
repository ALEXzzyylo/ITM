from __future__ import annotations

from dataclasses import dataclass

from .models import Slot

BACKUP_LABEL_PREFIX = "备份/"


@dataclass(frozen=True)
class EntrySummary:
    has_copies: bool
    current_entries: list[dict]
    backup_entries: list[dict]
    backup_only: bool
    runtime_entries: list[dict]
    runtime_mod_names: set[str]
    runtime_prefixes: set[str]
    current_hashes: set[str]
    actual_conflict: bool
    backup_compare: bool
    same_content_only: bool


def summarize_entries(items: list[dict]) -> EntrySummary:
    has_copies = any(item["is_copy"] for item in items)
    current_entries = [item for item in items if not item["mod"].startswith(BACKUP_LABEL_PREFIX)]
    backup_entries = [item for item in items if item["mod"].startswith(BACKUP_LABEL_PREFIX)]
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
    same_content_only = (
        len(runtime_mod_names) > 1
        and len({entry["hash"] for entry in runtime_entries}) == 1
    )
    return EntrySummary(
        has_copies=has_copies,
        current_entries=current_entries,
        backup_entries=backup_entries,
        backup_only=backup_only,
        runtime_entries=runtime_entries,
        runtime_mod_names=runtime_mod_names,
        runtime_prefixes=runtime_prefixes,
        current_hashes=current_hashes,
        actual_conflict=actual_conflict,
        backup_compare=backup_compare,
        same_content_only=same_content_only,
    )


def is_vanilla_only(
    summary: EntrySummary,
    include_vanilla_only: bool,
    vanilla_hash: str | None,
) -> bool:
    return bool(
        include_vanilla_only
        and not summary.backup_only
        and not summary.backup_compare
        and not summary.actual_conflict
        and vanilla_hash
        and vanilla_hash not in summary.current_hashes
    )


def should_include_slot(
    summary: EntrySummary,
    include_vanilla_only: bool,
    include_backup_only: bool,
    include_backup_compare: bool,
    vanilla_hash: str | None,
) -> bool:
    if summary.backup_only:
        return include_backup_only
    if summary.actual_conflict:
        return True
    if summary.backup_compare:
        return include_backup_compare
    return is_vanilla_only(summary, include_vanilla_only, vanilla_hash)


def conflict_type_for(summary: EntrySummary) -> str:
    if summary.backup_only:
        return "backup_only"
    if summary.backup_compare:
        return "backup_compare"
    if len(summary.runtime_mod_names) <= 1 and len(summary.runtime_prefixes) <= 1:
        return "redundant_copies" if summary.has_copies else "intra_mod_override"
    if len(summary.runtime_mod_names) <= 1:
        if {"resources", "resources-dlc3"}.issubset(summary.runtime_prefixes):
            return "intra_mod_dlc_fallback"
        return "intra_mod_override"
    if len(summary.runtime_prefixes) > 1:
        return "cross_mod_dlc_override"
    return "cross_mod_same_namespace"


def effective_source_rank(source: dict, mod_rank: dict[str, int]) -> tuple[int, int]:
    mod_name = source.get("mods", [""])[0]
    prefix = source.get("target_rel", "").split("/", 1)[0].lower()
    prefix_rank = {"resources-dlc3": 3, "resources": 2, "content": 1}.get(prefix, 0)
    return (mod_rank.get(mod_name, len(mod_rank)), prefix_rank)


def slot_is_vanilla_only(slot: Slot, include_vanilla_only: bool) -> bool:
    if not include_vanilla_only or slot.get("backup_only") or slot.get("backup_compare"):
        return False
    current = [
        source
        for source in slot.get("sources", [])
        if not source.get("is_vanilla") and not source.get("is_backup")
    ]
    vanilla = next((source for source in slot.get("sources", []) if source.get("is_vanilla")), None)
    if not current or not vanilla or not vanilla.get("hash"):
        return False
    runtime = [source for source in current if not source.get("is_copy")]
    runtime_mods = {(source.get("mods") or [""])[0] for source in runtime}
    runtime_prefixes = {(source.get("target_rel") or "").split("/", 1)[0].lower() for source in runtime}
    current_hashes = {source.get("hash") for source in current}
    actual_conflict = (
        len(runtime_mods) > 1
        or len(runtime_prefixes) > 1
        or len(current_hashes) > 1
        or any(source.get("is_copy") for source in current)
    )
    return not actual_conflict and vanilla.get("hash") not in current_hashes

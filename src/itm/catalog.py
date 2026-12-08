from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import subprocess
import threading
from dataclasses import dataclass, asdict
from functools import lru_cache
from pathlib import Path
from typing import Optional

from .i18n import tr

VISUAL_EXTS = {".png", ".anm2", ".jpg", ".jpeg"}
CATALOG_VERSION = 3
CHARACTER_VARIANT_TOKENS = {
    "black", "blue", "green", "grey", "gray", "red", "white", "yellow", "purple", "orange", "pink", "brown",
    "cyan", "magenta", "lime", "teal", "gold", "golden", "silver", "bronze", "copper", "rainbow", "shadow",
    "dark", "light", "pale", "neon", "pastel", "transparent", "ghostly", "bloody", "rotten", "void", "holy",
    "unholy", "angel", "demon", "pony", "body", "head", "hair", "hand", "mask", "wing", "wings", "tail", "horn",
    "aura", "effect", "effects", "overlay", "glow", "silhouette", "outline", "back", "front", "side", "left",
    "right", "top", "bottom", "open", "closed", "idle", "walk", "running", "run", "jump", "falling", "fall",
    "attack", "hurt", "death", "charge", "dash", "appear", "disappearance", "hole", "small", "big", "giant",
    "tiny", "mini", "mega", "super", "ultra", "alternate", "alt", "variant", "form", "state", "empty", "full",
    "normal", "default", "base", "spirit", "astral", "cosmic", "lunar", "solar", "eclipse", "corrupted", "pure",
    "shiny", "matte", "metallic", "wooden", "stone", "iron", "steel", "bone", "flesh", "blood", "fire", "water",
    "earth", "air", "lightning", "ice", "poison", "toxic", "decayed", "ancient", "futuristic", "tech", "mechanical",
    "cyber", "quantum", "candy", "toy", "plush", "pixel", "retro", "classic", "modern", "festive", "holiday",
    "winter", "summer", "spring", "autumn", "valentine", "halloween", "christmas", "birthday", "anniversary",
    "special", "limited", "secret", "hidden", "unused", "old", "new", "test", "wip", "debug", "half", "chewed",
}


_RE_LEADING_HASH = re.compile(r"^#")
_RE_NAME_SUFFIX = re.compile(r"_name$", re.IGNORECASE)
_RE_NON_ALNUM = re.compile(r"[^a-z0-9]+")
_RE_CHAR_PREFIX = re.compile(r"^(?:character|costume|animated)\s+", re.IGNORECASE)
_RE_ANIMATED_PREFIX = re.compile(r"^animated(?=[a-z])", re.IGNORECASE)
_RE_ID_PREFIX = re.compile(r"^\d{3}[a-z]?\s*", re.IGNORECASE)
_RE_SINGLE_LETTER_PREFIX = re.compile(r"^[a-z]\s+", re.IGNORECASE)
_RE_MEGA_SATAN_HEAD = re.compile(r"\bmega[\s_-]*satan2?head\b")
_RE_MEGA_SATAN_EFFECTS = re.compile(r"\bmega[\s_-]*satan2?[\s_-]*effects?\b")
_RE_MEGA_SATAN = re.compile(r"\bmega[\s_-]*satan2?\b")
_RE_MOMS = re.compile(r"\bmoms\b")
_RE_BOSS_PREFIX = re.compile(r"^(boss|monster)\s+")
_RE_WORD_REMOVALS = {
    word: re.compile(rf"\b{word}\b")
    for word in ("boss", "monster", "portrait", "bossname", "playername", "achievement", "effect", "effects")
}
_RE_FOOT_STOMP = re.compile(r"\bfoot stomp\b")
_RE_HAND = re.compile(r"\b(?:left|right) hand\b")
_RE_PHASE = re.compile(r"\bphase\s*\d+\b")
_RE_DIGITS = re.compile(r"\b\d+\b")
_RE_CLEAN_ENTITY = re.compile(r"^\d{3}\.\d{3}[_\s-]*")
_RE_CLEAN_ID = re.compile(r"^\d{3}[_\s-]*")
_RE_CLEAN_PREFIX = re.compile(r"^(collectibles_|costume_|portrait_|bossname_|playername_|achievement_|boss_|monster_)")
_RE_CLEAN_SUFFIX = re.compile(r"_\d+$")


@lru_cache(maxsize=131072)
def semantic_norm(value: str) -> str:
    value = _RE_LEADING_HASH.sub("", value.strip())
    value = _RE_NAME_SUFFIX.sub("", value)
    return norm_name(value)


@lru_cache(maxsize=65536)
def character_key_norm(value: str) -> str:
    return _RE_NON_ALNUM.sub(" ", value.lower()).strip()


@lru_cache(maxsize=131072)
def character_base_name(path: str) -> str:
    name = clean_stem(Path(path).name)
    name = _RE_CHAR_PREFIX.sub("", name)
    name = _RE_ANIMATED_PREFIX.sub("", name)
    name = _RE_ID_PREFIX.sub("", name)
    name = _RE_SINGLE_LETTER_PREFIX.sub("", name)
    lowered = name.lower().replace("whitepony", "white pony").replace("halfchewedpony", "half chewed pony")
    tokens = lowered.split()
    while len(tokens) > 1 and tokens[-1] in CHARACTER_VARIANT_TOKENS:
        tokens.pop()
    return " ".join(tokens).strip().title() or clean_stem(Path(path).name)


@lru_cache(maxsize=131072)
def norm_name(value: str) -> str:
    value = value.lower().replace("&", " and ")
    value = value.replace("'", "").replace("’", "")
    value = _RE_MEGA_SATAN_HEAD.sub("megasatan", value)
    value = _RE_MEGA_SATAN_EFFECTS.sub("megasatan", value)
    value = _RE_MEGA_SATAN.sub("megasatan", value)
    value = _RE_MOMS.sub("mom", value)
    value = _RE_BOSS_PREFIX.sub("", value)
    for word, pattern in _RE_WORD_REMOVALS.items():
        value = pattern.sub(" ", value)
    value = _RE_FOOT_STOMP.sub(" ", value)
    value = _RE_HAND.sub(" ", value)
    value = _RE_PHASE.sub(" ", value)
    value = _RE_DIGITS.sub(" ", value)
    value = _RE_NON_ALNUM.sub(" ", value)
    tokens = [t for t in value.split() if t not in {"head", "body", "leg", "hand", "the", "ii", "iii", "iv"}]
    return " ".join(tokens).strip()


@lru_cache(maxsize=131072)
def clean_stem(path: str) -> str:
    name = Path(path).stem
    name = _RE_CLEAN_ENTITY.sub("", name)
    name = _RE_CLEAN_ID.sub("", name)
    name = _RE_CLEAN_PREFIX.sub("", name)
    name = _RE_CLEAN_SUFFIX.sub("", name)
    return name.replace("_", " ").strip().title() or Path(path).stem


@dataclass
class AssetRecord:
    path: str
    category: str
    group_key: str
    display_name: str
    abs_path: str
    entity_id: str = ""
    variant: str = ""
    item_id: str = ""
    metadata: str = "{}"

    def to_dict(self) -> dict:
        return asdict(self)


class VanillaCatalog:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        self.item_maps = {}
        self._maps = {"items": self.item_maps}
        self._classify_cache: dict[str, tuple] = {}
        self._init()

    def close(self):
        self.conn.close()

    def _init(self):
        self.conn.execute(
            """
            CREATE TABLE IF NOT EXISTS assets (
                path TEXT PRIMARY KEY,
                path_folded TEXT NOT NULL,
                category TEXT NOT NULL,
                group_key TEXT NOT NULL,
                display_name TEXT NOT NULL,
                abs_path TEXT NOT NULL,
                entity_id TEXT,
                variant TEXT,
                item_id TEXT,
                metadata TEXT
            )
            """
        )
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_assets_group ON assets(group_key)")
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_assets_folded ON assets(path_folded)")
        self.conn.execute("CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        version = self.conn.execute("PRAGMA user_version").fetchone()[0]
        if version != CATALOG_VERSION:
            self.clear()
            self.conn.execute(f"PRAGMA user_version = {CATALOG_VERSION}")
        self.conn.commit()
        row = self.conn.execute("SELECT value FROM metadata WHERE key = 'item_maps'").fetchone()
        if row:
            try:
                self.item_maps = json.loads(row[0])
            except (TypeError, ValueError):
                self.item_maps = {}
            self._maps = {"items": self.item_maps}
            self._classify_cache.clear()

    def clear(self):
        with self.lock:
            self.conn.execute("DELETE FROM assets")
            self.conn.execute("DELETE FROM metadata")
            self.item_maps = {}
            self._maps = {"items": self.item_maps}
            self._classify_cache.clear()
            self.conn.commit()

    def set_item_maps(self, item_maps: dict):
        with self.lock:
            self.item_maps = item_maps
            self._maps = {"items": self.item_maps}
            self._classify_cache.clear()
            self.conn.execute(
                "INSERT OR REPLACE INTO metadata (key, value) VALUES ('item_maps', ?)",
                (json.dumps(item_maps, ensure_ascii=False),),
            )
            self.conn.commit()

    def classify(self, path: str):
        cached = self._classify_cache.get(path)
        if cached is None:
            cached = classify_asset(path, self._maps)
            self._classify_cache[path] = cached
        return cached

    def add(self, record: AssetRecord):
        with self.lock:
            self.conn.execute(
                """
                INSERT OR REPLACE INTO assets
                (path, path_folded, category, group_key, display_name, abs_path, entity_id, variant, item_id, metadata)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.path,
                    record.path.lower(),
                    record.category,
                    record.group_key,
                    record.display_name,
                    record.abs_path,
                    record.entity_id,
                    record.variant,
                    record.item_id,
                    record.metadata,
                ),
            )

    def commit(self):
        with self.lock:
            self.conn.commit()

    def get(self, path: str) -> Optional[AssetRecord]:
        with self.lock:
            row = self.conn.execute("SELECT * FROM assets WHERE path = ?", (path,)).fetchone()
            if not row:
                row = self.conn.execute("SELECT * FROM assets WHERE path_folded = ?", (path.lower(),)).fetchone()
            if not row:
                return None
            data = dict(row)
            data.pop("path_folded", None)
            return AssetRecord(**data)

    def count(self) -> int:
        with self.lock:
            return self.conn.execute("SELECT COUNT(*) FROM assets").fetchone()[0]

    def rebase_paths(self, old_root: Path, new_root: Path):
        old = os.path.abspath(os.fspath(old_root))
        new = os.path.abspath(os.fspath(new_root))
        old_folded = os.path.normcase(old)
        updates = []
        with self.lock:
            rows = self.conn.execute("SELECT path, abs_path FROM assets").fetchall()
            for row in rows:
                absolute = row["abs_path"]
                folded = os.path.normcase(absolute)
                if folded == old_folded or folded.startswith(old_folded + os.sep):
                    updates.append((new + absolute[len(old):], row["path"]))
            if updates:
                self.conn.executemany("UPDATE assets SET abs_path = ? WHERE path = ?", updates)
                self.conn.commit()

    def rebase_vanilla_paths(self, new_root: Path):
        replacement = os.path.abspath(os.fspath(new_root))
        updates = []
        with self.lock:
            rows = self.conn.execute("SELECT path, abs_path FROM assets").fetchall()
            for row in rows:
                rebased = _RE_VANILLA_ROOT.sub(lambda _match: replacement, row["abs_path"])
                if rebased != row["abs_path"]:
                    updates.append((rebased, row["path"]))
            if updates:
                self.conn.executemany("UPDATE assets SET abs_path = ? WHERE path = ?", updates)
                self.conn.commit()

    def costume_records(self) -> list["AssetRecord"]:
        with self.lock:
            rows = self.conn.execute(
                "SELECT path, category, group_key, display_name, abs_path, "
                "entity_id, variant, item_id, metadata FROM assets "
                "WHERE path LIKE 'gfx/characters/costumes/%'"
            ).fetchall()
        return [
            AssetRecord(
                path=row["path"],
                category=row["category"],
                group_key=row["group_key"],
                display_name=row["display_name"],
                abs_path=row["abs_path"],
                entity_id=row["entity_id"],
                variant=row["variant"],
                item_id=row["item_id"],
                metadata=row["metadata"],
            )
            for row in rows
        ]


def _parse_xml_maps(roots: list[Path]) -> dict:
    entities: dict[tuple[str, str], dict] = {}
    boss_ids_by_name: dict[str, str] = {}
    items: dict[str, dict] = {}
    players: dict[str, dict] = {}
    costumes: dict[str, dict] = {}

    for root in roots:
        for rel in ("entities2.xml", "items.xml", "players.xml", "costumes2.xml"):
            path = root / rel
            if not path.exists():
                continue
            try:
                import xml.etree.ElementTree as ET
                tree = ET.parse(path)
            except Exception:
                continue
            if rel == "entities2.xml":
                for node in tree.getroot().findall("entity"):
                    key = (node.get("id", ""), node.get("variant", ""))
                    entities[key] = {
                        "name": node.get("name", ""),
                        "anm2path": node.get("anm2path", ""),
                        "boss": node.get("boss", "0"),
                        "bossID": node.get("bossID", ""),
                    }
                    if node.get("boss") == "1" and node.get("bossID"):
                        boss_ids_by_name[norm_name(node.get("name", ""))] = node.get("bossID")
            elif rel == "items.xml":
                for node in tree.getroot():
                    if node.get("id"):
                        items[node.get("id")] = {
                            "name": node.get("name", ""),
                            "gfx": node.get("gfx", ""),
                            "type": node.tag,
                        }
            elif rel == "players.xml":
                for node in tree.getroot().findall("player"):
                    players[node.get("name", "")] = dict(node.attrib)
            elif rel == "costumes2.xml":
                for node in tree.getroot().findall("costume"):
                    costumes[node.get("anm2path", "")] = dict(node.attrib)

    return {"entities": entities, "boss_ids_by_name": boss_ids_by_name, "items": items, "players": players, "costumes": costumes}


_RE_CLASSIFY_COLLECTIBLES = re.compile(r"collectibles_(\d+)_")
_RE_CLASSIFY_COSTUME = re.compile(r"costume_(\d+)_")
_RE_CLASSIFY_CHAR_ITEM = re.compile(r"characters/(\d+)_")
_RE_CLASSIFY_ENTITY = re.compile(r"(?:^|/)(\d{3})\.(\d{3})[_-]")
_RE_CLASSIFY_PORTRAIT = re.compile(r"portrait_(\d+)\.(\d+)_")
_RE_CLASSIFY_BOSSNAME = re.compile(r"bossname_(\d+)\.(\d+)_")
_RE_CLASSIFY_BOSS_SPRITE = re.compile(r"boss_(\d+)_(.+)\.png$")
_RE_CLASSIFY_MONSTER = re.compile(r"monster_(\d+)_(.+)\.png$")
_RE_VANILLA_ROOT = re.compile(r"(?i)^.*?[\\/]vanilla_resources(?=[\\/]|$)")


def _normalized_items(maps: dict) -> list[tuple[str, str, dict]]:
    cached = maps.get("_normalized_items")
    if cached is None:
        cached = []
        for item_id, info in maps.get("items", {}).items():
            normalized = semantic_norm(info.get("name", ""))
            if normalized:
                cached.append((normalized, item_id, info))
        maps["_normalized_items"] = cached
    return cached


def classify_asset(path: str, maps: Optional[dict] = None) -> tuple[str, str, str, str, str, str]:
    maps = maps or {}
    lower = path.lower()
    display = clean_stem(path)

    item_match = _RE_CLASSIFY_COLLECTIBLES.search(lower)
    costume_match = _RE_CLASSIFY_COSTUME.search(lower)
    char_item_match = _RE_CLASSIFY_CHAR_ITEM.search(lower)
    if item_match or costume_match or char_item_match:
        item_id = str(int((item_match or costume_match or char_item_match).group(1)))
        info = maps.get("items", {}).get(item_id, {})
        name = info.get("name") or display
        category = "Costume" if costume_match or "/characters/" in lower else "Item"
        return category, f"item:{item_id}", name, "", "", item_id

    entity_match = _RE_CLASSIFY_ENTITY.search(lower)
    portrait_match = _RE_CLASSIFY_PORTRAIT.search(lower)
    bossname_match = _RE_CLASSIFY_BOSSNAME.search(lower)
    if entity_match or portrait_match or bossname_match:
        match = entity_match or portrait_match or bossname_match
        entity_id, variant = match.group(1), match.group(2)
        info = maps.get("entities", {}).get((entity_id, variant), {})
        name = info.get("name") or display
        if info.get("boss") == "1" or "/bosses/" in lower or "/ui/boss/" in lower or "bosshp" in lower:
            boss_id = info.get("bossID") or maps.get("boss_ids_by_name", {}).get(norm_name(name), "")
            key = f"boss:{boss_id}:{norm_name(name)}" if boss_id else f"boss:{norm_name(name)}"
            return "Boss", key, name, entity_id, variant, ""
        if entity_id == "3":
            return "Familiar", f"familiar:{norm_name(name)}", name, entity_id, variant, ""
        return "Entity", f"entity:{entity_id}:{variant}", name, entity_id, variant, ""

    boss_sprite = _RE_CLASSIFY_BOSS_SPRITE.search(lower)
    if boss_sprite:
        name = clean_stem(Path(path).name)
        boss_id = maps.get("boss_ids_by_name", {}).get(norm_name(name), "")
        key = f"boss:{boss_id}:{norm_name(name)}" if boss_id else f"boss:{norm_name(name)}"
        return "Boss", key, name, boss_sprite.group(1), "", ""

    monster_match = _RE_CLASSIFY_MONSTER.search(lower)
    if monster_match:
        name = clean_stem(Path(path).name)
        return "Enemy", f"entity:{monster_match.group(1)}:{norm_name(name)}", name, monster_match.group(1), "", ""

    if "familiar" in lower:
        name = clean_stem(Path(path).name)
        return "Familiar", f"familiar:{norm_name(name)}", name, "3", "", ""

    if "/characters/" in lower:
        name = character_base_name(path)
        base_norm = norm_name(name)
        for item_norm, item_id, info in _normalized_items(maps):
            if base_norm == item_norm or base_norm.startswith(item_norm + " ") or base_norm.endswith(" " + item_norm):
                display_name = info.get("name") or name
                if display_name.startswith("#"):
                    display_name = name
                return "Costume", f"item:{item_id}", display_name, "", "", item_id
        return "Character", f"character:{character_key_norm(name)}", name, "", "", ""

    if "/ui/boss/" in lower or "bosshp_icons" in lower:
        name = clean_stem(Path(path).name)
        boss_id = maps.get("boss_ids_by_name", {}).get(norm_name(name), "")
        key = f"boss:{boss_id}:{norm_name(name)}" if boss_id else f"boss:{norm_name(name)}"
        return "Boss UI", key, name, "", "", ""

    if "/items/" in lower or "/pickups/" in lower:
        name = clean_stem(Path(path).name)
        return "Item", f"itemname:{norm_name(name)}", name, "", "", ""

    if "/ui/" in lower:
        name = clean_stem(Path(path).name)
        return "UI", f"ui:{norm_name(name)}", name, "", "", ""

    if "/grid/" in lower:
        name = clean_stem(Path(path).name)
        return "Environment", f"grid:{norm_name(name)}", name, "", "", ""

    if "/effects/" in lower:
        name = clean_stem(Path(path).name)
        return "Effect", f"effect:{norm_name(name)}", name, "", "", ""

    name = clean_stem(Path(path).name)
    return "Other", f"other:{norm_name(name)}", name, "", "", ""


def ensure_vanilla_roots(game_dir: Path | None, work_dir: Path) -> list[Path]:
    if game_dir is None:
        raise RuntimeError(tr("backend.catalog.pickVanilla"))
    roots = []
    for name in ("resources", "resources-dlc3"):
        root = game_dir / name
        if (root / "gfx").exists():
            roots.append(root)
    if roots:
        return roots

    extractor = game_dir / "tools" / "ResourceExtractor" / "ResourceExtractor.exe"
    if not extractor.exists():
        raise RuntimeError(tr("backend.catalog.extractorMissing"))
    output = work_dir / "vanilla_resources"
    output.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [str(extractor), str(game_dir), str(output)],
        cwd=str(extractor.parent),
        check=True,
    )
    for name in ("resources", "resources-dlc3"):
        root = output / name
        if (root / "gfx").exists():
            roots.append(root)
    if not roots:
        raise RuntimeError(tr("backend.catalog.extractNoGfx"))
    return roots


def build_catalog(game_dir: Path | None, db_path: Path, work_dir: Path, vanilla_dir: Path | None = None) -> dict:
    if vanilla_dir:
        roots = []
        for name in ("resources", "resources-dlc3"):
            root = vanilla_dir / name
            if (root / "gfx").exists():
                roots.append(root)
        if not roots:
            raise RuntimeError(tr("backend.catalog.gfxMissing"))
    else:
        roots = ensure_vanilla_roots(game_dir, work_dir)
    maps = _parse_xml_maps(roots)
    catalog = VanillaCatalog(db_path)
    catalog.clear()
    catalog.set_item_maps(maps.get("items", {}))
    count = 0
    for root in roots:
        for file in root.rglob("*"):
            if not file.is_file() or file.suffix.lower() not in VISUAL_EXTS:
                continue
            rel = file.relative_to(root).as_posix()
            category, group_key, display_name, entity_id, variant, item_id = classify_asset(rel, maps)
            catalog.add(
                AssetRecord(
                    path=rel,
                    category=category,
                    group_key=group_key,
                    display_name=display_name,
                    abs_path=str(file),
                    entity_id=entity_id,
                    variant=variant,
                    item_id=item_id,
                    metadata=json.dumps({"root": root.name}, ensure_ascii=False),
                )
            )
            count += 1
    catalog.commit()
    catalog.close()
    return {"assets": count, "roots": [str(r) for r in roots], "db": str(db_path)}

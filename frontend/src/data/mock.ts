import type {
  Anm2Description,
  AuditIssue,
  AuditResult,
  ConflictType,
  Group,
  ScanStats,
  Slot,
  Source,
  Status,
} from "../types";
import { sheetUri, specimenUri } from "../lib/pixel";

const GAME = "E:\\Games\\The Binding of Isaac Rebirth";
const MODS = `${GAME}\\mods`;
const VANILLA = "E:\\Games\\ITM_vanilla_resources";
const BACKUP = `${GAME}\\mods_backup\\mods_backup_2026-11-28_1841`;


interface SourceOptions {
  effective?: boolean;
  current?: boolean;
  vanilla?: boolean;
  backup?: boolean;
  copy?: boolean;
  sprite?: string;
  tone?: string;
  hash?: string;
  deps?: string[];
  sheetName?: string;
  sheets?: number;
  structure?: Source["structure_diff"];
  issues?: Source["dependency_issues"];
  matchesVanilla?: boolean;
}

function mkSource(label: string, path: string, opts: SourceOptions = {}): Source {
  const vanilla = !!opts.vanilla;
  const backup = !!opts.backup;
  const copy = !!opts.copy;
  const clean = label.replace(/\s+/g, "-");
  const id = vanilla
    ? "vanilla"
    : `mod:${clean}${backup ? ":backup" : ""}${copy ? ":copy:file (2)" : ""}`;
  const root = vanilla ? `${GAME}\\resources` : backup ? BACKUP : `${MODS}\\${label}`;
  const file = `${root}\\resources\\${path.replace(/\//g, "\\")}`;
  const sheet = opts.sheetName ?? path.replace(/\.anm2$/i, ".png");
  return {
    id,
    label: backup ? `${label} · 备份` : label,
    mods: vanilla ? ["Vanilla"] : [label],
    target_mod: vanilla ? null : label,
    is_vanilla: vanilla,
    is_copy: copy,
    is_backup: backup,
    is_current: opts.current ?? (!vanilla && !backup),
    is_effective: opts.effective ?? false,
    matches_vanilla: opts.matchesVanilla ?? null,
    hash: opts.hash ?? (vanilla ? "vanilla" : `sha256-${clean}-${path.length}`),
    file,
    original_rel: `resources/${path}`,
    target_rel: path,
    anm2_path: /\.anm2$/i.test(path) ? file : null,
    previews: [specimenUri(opts.sprite ?? "imp", opts.tone ?? "blood")],
    dependencies: opts.deps ?? [],
    dependency_paths: Object.fromEntries(
      (opts.deps ?? []).map((d) => [d, `${root}\\resources\\gfx\\${d.replace(/\//g, "\\")}`]),
    ),
    spritesheets: /\.anm2$/i.test(path)
      ? Array.from({ length: opts.sheets ?? 1 }, (_, i) => ({
          id: String(i),
          logical: i === 0 ? sheet : sheet.replace(/\.png$/i, `_${i}.png`),
          path: `${root}\\resources\\${(i === 0 ? sheet : sheet.replace(/\.png$/i, `_${i}.png`)).replace(/\//g, "\\")}`,
          exists: true,
        }))
      : [],
    structure_diff: opts.structure ?? {},
    dependency_issues: opts.issues ?? [],
  };
}

interface SlotOptions {
  copies?: boolean;
  sameContent?: boolean;
  backupOnly?: boolean;
  backupCompare?: boolean;
  related?: string[];
  variants?: string[];
  references?: { mod: string; anm2: string }[];
}

function mkSlot(
  path: string,
  kind: string,
  category: string,
  groupKey: string,
  displayName: string,
  conflictType: ConflictType,
  sources: Source[],
  opts: SlotOptions = {},
): Slot {
  const effective = sources.find((s) => s.is_effective);
  return {
    path,
    folded_path: path.toLowerCase(),
    kind,
    category,
    group_key: groupKey,
    display_name: displayName,
    conflict_type: conflictType,
    has_copies: !!opts.copies,
    same_content_only: !!opts.sameContent,
    backup_only: !!opts.backupOnly,
    backup_compare: !!opts.backupCompare,
    has_current_mod: sources.some((s) => s.is_current),
    effective_source_id: effective ? effective.id : null,
    dlc_priority_source: null,
    sources,
    related_paths: opts.related ?? [],
    naming_variants: opts.variants,
    naming_references: opts.references,
  };
}

const spriteFor: Record<string, [string, string]> = {
  "costume": ["imp", "blood"],
  "character": ["horn", "bone"],
  "boss": ["skull", "bone"],
  "familiar": ["eye", "blood"],
  "pickup": ["heart", "blood"],
  "ui": ["crown", "bone"],
  "item": ["d6", "ember"],
  "enemy": ["skull", "ash"],
  "effect": ["tear", "blood"],
};

function slotVisual(path: string): [string, string] {
  const k = Object.keys(spriteFor).find((key) => path.includes(key));
  return k ? spriteFor[k] : ["imp", "blood"];
}

function pair(path: string, groupKey: string, displayName: string, spriteKey: keyof typeof spriteFor): Slot[] {
  const [sprite, tone] = spriteFor[spriteKey];
  const sheet = path.replace(/\.anm2$/i, ".png");
  const anm2 = path.endsWith(".anm2") ? path : `${path.replace(/\.png$/i, "")}.anm2`;
  const png = path.endsWith(".png") ? path : sheet;
  const deps = [sheet.replace(/^gfx\//, "")];

  return [
    mkSlot(anm2, "Animation", categoryOf(groupKey), groupKey, displayName, "cross_mod_same_namespace", [
      mkSource("Vestibule", anm2, { effective: true, sprite, tone, deps }),
      mkSource("Saint's Wardrobe", anm2, { sprite, tone, deps }),
      mkSource("Vanilla", anm2, { vanilla: true, sprite, tone, deps }),
    ], { related: [png] }),
    mkSlot(png, "Costume sprite", categoryOf(groupKey), groupKey, displayName, "cross_mod_same_namespace", [
      mkSource("Vestibule", png, { effective: true, sprite, tone }),
      mkSource("Saint's Wardrobe", png, { sprite, tone }),
      mkSource("Vanilla", png, { vanilla: true, sprite, tone }),
    ], { related: [anm2] }),
  ];
}

function categoryOf(groupKey: string): string {
  const map: Record<string, string> = {
    "item:194": "Item · Costume",
    "character:isaac": "Character",
    "boss:monstro": "Boss",
    "familiar:incubus": "Familiar",
    "pickup:hearts": "Pickup",
    "ui:hud": "UI",
    "item:105": "Item",
    "enemy:gaper": "Enemy",
    "item:33": "Item",
    "fx:tears": "Effect",
  };
  return map[groupKey] ?? "Resource";
}

function buildGroups(): Group[] {
  const item194 = pair(
    "gfx/characters/costumes/194_magic 8 ball.anm2",
    "item:194",
    "Magic 8 Ball · Costume",
    "costume",
  );

  const isaacAnm2 = "gfx/characters/costumes/character_001_isaac.anm2";
  const isaacPng = "gfx/characters/costumes/character_001_isaac.png";
  const isaac: Slot[] = [
    mkSlot(isaacAnm2, "Animation", "Character", "character:isaac", "Isaac · Body", "cross_mod_dlc_override", [
      mkSource("Saint's Wardrobe", isaacAnm2, {
        effective: true,
        sprite: "horn",
        tone: "bone",
        sheets: 2,
        deps: ["characters/costumes/character_001_isaac.png"],
        structure: { missing_layers: ["HairOverlay"], extra_animations: ["Float"] },
        issues: [{ code: "structure_diff", message: "缺少原版图层 HairOverlay；可能是 Mod 的有意设计。" }],
      }),
      mkSource("Basement Bloom", isaacAnm2, {
        sprite: "horn",
        tone: "bone",
        sheets: 2,
        deps: ["characters/costumes/character_001_isaac.png"],
      }),
      mkSource("Vanilla", isaacAnm2, {
        vanilla: true,
        sprite: "horn",
        tone: "bone",
        sheets: 2,
        deps: ["characters/costumes/character_001_isaac.png"],
      }),
      mkSource("Basement Bloom", isaacAnm2, {
        backup: true,
        sprite: "horn",
        tone: "ash",
        sheets: 2,
        deps: ["characters/costumes/character_001_isaac.png"],
      }),
    ], { related: [isaacPng] }),
    mkSlot(isaacPng, "Costume sprite", "Character", "character:isaac", "Isaac · Body", "cross_mod_dlc_override", [
      mkSource("Saint's Wardrobe", isaacPng, { effective: true, sprite: "horn", tone: "bone" }),
      mkSource("Basement Bloom", isaacPng, { sprite: "horn", tone: "bone" }),
      mkSource("Vanilla", isaacPng, { vanilla: true, sprite: "horn", tone: "bone" }),
    ], { related: [isaacAnm2] }),
  ];

  const monstro = "gfx/bosses/monstro/body.anm2";
  const bossPng = "gfx/bosses/monstro/body.png";
  const boss: Slot[] = [
    mkSlot(monstro, "Animation", "Boss", "boss:monstro", "Monstro · Body", "intra_mod_override", [
      mkSource("Basement Bloom", monstro, {
        effective: true,
        sprite: "skull",
        tone: "bone",
        deps: ["bosses/monstro/body.png"],
      }),
      mkSource("Basement Bloom", monstro, {
        sprite: "skull",
        tone: "ash",
        copy: true,
        deps: ["bosses/monstro/body.png"],
      }),
      mkSource("Vanilla", monstro, { vanilla: true, sprite: "skull", tone: "bone", deps: ["bosses/monstro/body.png"] }),
    ], { copies: true, related: [bossPng] }),
    mkSlot(bossPng, "Boss sprite", "Boss", "boss:monstro", "Monstro · Body", "intra_mod_override", [
      mkSource("Basement Bloom", bossPng, { effective: true, sprite: "skull", tone: "bone" }),
      mkSource("Vanilla", bossPng, { vanilla: true, sprite: "skull", tone: "bone" }),
    ], { related: [monstro] }),
  ];

  const incubusPng = "gfx/familiars/incubus/incubus.png";
  const familiar: Slot[] = [
    mkSlot(incubusPng, "Familiar sprite", "Familiar", "familiar:incubus", "Incubus · Sprite", "backup_compare", [
      mkSource("Gilded Rot", incubusPng, { effective: true, sprite: "eye", tone: "blood" }),
      mkSource("Gilded Rot", incubusPng, {
        backup: true,
        sprite: "eye",
        tone: "ash",
        matchesVanilla: false,
      }),
    ], { backupCompare: true }),
  ];

  const heart = "gfx/items/pick ups/heart.png";
  const heartHalf = "gfx/items/pick ups/heart_half.png";
  const pickups: Slot[] = [
    mkSlot(heart, "Pickup sprite", "Pickup", "pickup:hearts", "Heart · Full", "redundant_copies", [
      mkSource("Cellar Kit", heart, { effective: true, sprite: "heart", tone: "blood" }),
      mkSource("Cellar Kit", heart, { sprite: "heart", tone: "blood", copy: true }),
    ], { copies: true, related: [heartHalf] }),
    mkSlot(heartHalf, "Pickup sprite", "Pickup", "pickup:hearts", "Heart · Half", "cross_mod_same_namespace", [
      mkSource("Cellar Kit", heartHalf, { effective: true, sprite: "heart", tone: "blood" }),
      mkSource("Saint's Wardrobe", heartHalf, { sprite: "heart", tone: "ember" }),
      mkSource("Vanilla", heartHalf, { vanilla: true, sprite: "heart", tone: "blood" }),
    ], { related: [heart] }),
  ];

  const hudPng = "gfx/ui/hud.png";
  const hudAnm2 = "gfx/ui/main menu.anm2";
  const ui: Slot[] = [
    mkSlot(hudPng, "UI sprite", "UI", "ui:hud", "HUD · Frame", "cross_mod_dlc_override", [
      mkSource("Cellar Kit", hudPng, { effective: true, sprite: "crown", tone: "bone" }),
      mkSource("Vanilla", hudPng, { vanilla: true, sprite: "crown", tone: "bone" }),
    ], { related: [hudAnm2] }),
    mkSlot(hudAnm2, "Animation", "UI", "ui:hud", "Main Menu · Title", "cross_mod_dlc_override", [
      mkSource("Cellar Kit", hudAnm2, {
        effective: true,
        sprite: "crown",
        tone: "bone",
        deps: ["ui/main menu.png"],
        issues: [{ code: "missing_spritesheet", message: "找不到精灵表 gfx/ui/main menu.png。" }],
        structure: { missing_layers: ["TitleGlow"] },
      }),
      mkSource("Vanilla", hudAnm2, {
        vanilla: true,
        sprite: "crown",
        tone: "bone",
        deps: ["ui/main menu.png"],
      }),
    ], { related: [hudPng] }),
  ];

  const d6 = "gfx/items/collectibles/collectibles_105_d6.png";
  const d6Anm2 = "gfx/items/collectibles/collectibles_105_d6.anm2";
  const d6Group: Slot[] = [
    mkSlot(d6, "Item icon", "Item", "item:105", "The D6 · Icon", "cross_mod_same_namespace", [
      mkSource("Vestibule", d6, { effective: true, sprite: "d6", tone: "ember" }),
      mkSource("Gilded Rot", d6, { sprite: "d6", tone: "blood" }),
      mkSource("Vanilla", d6, { vanilla: true, sprite: "d6", tone: "ember" }),
    ], { sameContent: true, related: [d6Anm2] }),
    mkSlot(d6Anm2, "Animation", "Item", "item:105", "The D6 · Float", "cross_mod_same_namespace", [
      mkSource("Vestibule", d6Anm2, {
        effective: true,
        sprite: "d6",
        tone: "ember",
        deps: ["items/collectibles/collectibles_105_d6.png"],
      }),
      mkSource("Gilded Rot", d6Anm2, {
        sprite: "d6",
        tone: "blood",
        deps: ["items/collectibles/collectibles_105_d6.png"],
      }),
      mkSource("Vanilla", d6Anm2, {
        vanilla: true,
        sprite: "d6",
        tone: "ember",
        deps: ["items/collectibles/collectibles_105_d6.png"],
      }),
    ], { sameContent: true, related: [d6] }),
  ];

  const gaper = "gfx/enemies/gaper/gaper.png";
  const gaperGroup: Slot[] = [
    mkSlot(gaper, "Enemy sprite", "Enemy", "enemy:gaper", "Gaper · Body", "backup_only", [
      mkSource("Vanilla", gaper, { vanilla: true, sprite: "skull", tone: "ash" }),
      mkSource("Vestibule", gaper, { backup: true, sprite: "skull", tone: "blood" }),
    ], { backupOnly: true }),
  ];

  const bible = "gfx/items/collectibles/collectibles_033_bible.png";
  const bibleGroup: Slot[] = [
    mkSlot(bible, "Item icon", "Item", "item:33", "The Bible · Icon", "backup_compare", [
      mkSource("Gilded Rot", bible, { effective: true, sprite: "candle", tone: "bone" }),
      mkSource("Gilded Rot", bible, {
        backup: true,
        sprite: "candle",
        tone: "ash",
        matchesVanilla: false,
      }),
    ], { backupCompare: true }),
  ];

  const tearFx = "gfx/effects/tear_impact.anm2";
  const tearFxPng = "gfx/effects/tear_impact.png";
  const fx: Slot[] = [
    mkSlot(tearFx, "Animation", "Effect", "fx:tears", "Tear Impact · FX", "cross_mod_same_namespace", [
      mkSource("Basement Bloom", tearFx, {
        effective: true,
        sprite: "tear",
        tone: "blood",
        deps: ["effects/tear_impact.png"],
        issues: [{ code: "missing_dependency", message: "依赖贴图缺失：gfx/effects/tear_impact.png。" }],
        structure: { missing_layers: ["Splash"] },
      }),
      mkSource("Vanilla", tearFx, {
        vanilla: true,
        sprite: "tear",
        tone: "blood",
        deps: ["effects/tear_impact.png"],
      }),
    ], { related: [tearFxPng] }),
    mkSlot(tearFxPng, "Effect sprite", "Effect", "fx:tears", "Tear Impact · Sheet", "cross_mod_same_namespace", [
      mkSource("Basement Bloom", tearFxPng, { effective: true, sprite: "tear", tone: "blood" }),
      mkSource("Vanilla", tearFxPng, { vanilla: true, sprite: "tear", tone: "blood" }),
    ], { related: [tearFx] }),
  ];

  // fix the paths for the two mock item sprites that were built with a generic slot visual
  void slotVisual;

  return [
    { group_key: "item:194", title: "#MAGIC_8_BALL_NAME", category: "Item · Costume", slots: item194, thumb: specimenUri("imp", "blood") },
    { group_key: "character:isaac", title: "Isaac · Body & Head", category: "Character", slots: isaac, thumb: specimenUri("horn", "bone") },
    { group_key: "ui:hud", title: "HUD & Main Menu", category: "UI", slots: ui, thumb: specimenUri("crown", "bone") },
    { group_key: "boss:monstro", title: "Monstro", category: "Boss", slots: boss, thumb: specimenUri("skull", "bone") },
    { group_key: "item:105", title: "The D6", category: "Item", slots: d6Group, thumb: specimenUri("d6", "ember") },
    { group_key: "familiar:incubus", title: "Incubus", category: "Familiar", slots: familiar, thumb: specimenUri("eye", "blood") },
    { group_key: "pickup:hearts", title: "Hearts", category: "Pickup", slots: pickups, thumb: specimenUri("heart", "blood") },
    { group_key: "fx:tears", title: "Tear Impact", category: "Effect", slots: fx, thumb: specimenUri("tear", "blood") },
    { group_key: "enemy:gaper", title: "Gaper", category: "Enemy", slots: gaperGroup, thumb: specimenUri("skull", "ash") },
    { group_key: "item:33", title: "The Bible", category: "Item", slots: bibleGroup, thumb: specimenUri("candle", "bone") },
  ];
}

const DEFAULT_SELECTIONS: Record<string, string> = {
  "gfx/characters/costumes/194_magic 8 ball.anm2": "mod:Vestibule",
  "gfx/characters/costumes/194_magic 8 ball.png": "mod:Vestibule",
  "gfx/characters/costumes/character_001_isaac.anm2": "mod:Saint's-Wardrobe",
  "gfx/characters/costumes/character_001_isaac.png": "vanilla",
  "gfx/bosses/monstro/body.anm2": "mod:Basement-Bloom",
  "gfx/ui/main menu.anm2": "mod:Cellar-Kit",
  "gfx/ui/hud.png": "mod:Cellar-Kit",
  "gfx/items/collectibles/collectibles_105_d6.png": "mod:Vestibule",
};

export function computeStats(groups: Group[]): ScanStats {
  const slots = groups.flatMap((g) => g.slots);
  const types: Partial<Record<ConflictType, number>> = {};
  for (const s of slots) types[s.conflict_type] = (types[s.conflict_type] ?? 0) + 1;
  return {
    mod_dirs: 5,
    visual_files: 3128,
    backup_visual_files: 904,
    conflict_paths: slots.length,
    conflict_groups: groups.length,
    vanilla_only_paths: 0,
    backup_only_paths: slots.filter((s) => s.conflict_type === "backup_only").length,
    backup_compare_paths: slots.filter((s) => s.conflict_type === "backup_compare").length,
    case_variant_paths: 3,
    copy_suffix_files: 6,
    redundant_paths: slots.filter((s) => s.conflict_type === "redundant_copies").length,
    same_content_conflicts: slots.filter((s) => s.same_content_only).length,
    source_options: slots.reduce((n, s) => n + s.sources.length, 0),
    conflict_types: types,
    files_scanned: 412,
    files_reused: 2716,
    mod_order: ["Vestibule", "Saint's Wardrobe", "Basement Bloom", "Cellar Kit", "Gilded Rot"],
    incremental_hit: false,
    anm2_dependency_errors: 1,
    anm2_dependency_mixes: 2,
    anm2_crop_hints: 1,
    anm2_structure_diffs: 2,
  };
}

export const mockGroups: Group[] = buildGroups();
export const mockStats: ScanStats = computeStats(mockGroups);

export const mockStatus: Status = {
  version: "0.2.0b2",
  mods_dir: MODS,
  game_dir: GAME,
  vanilla_dir: VANILLA,
  backup_compare_dir: BACKUP,
  backup_dir: `${GAME}\\mods_backup`,
  backup_enabled: true,
  language: "",
  ui_options: {
    rebuildCatalog: false,
    includeVanillaOnly: false,
    includeBackupOnly: true,
    includeBackupCompare: true,
    autoNextSlot: true,
    applyVisibleOnly: true,
    syncBaseToDlc: true,
    clearRedundanciesOnApply: false,
    backupEnabled: true,
  },
  catalog_assets: 1842,
  scan_stats: mockStats,
  cache_time: "2026-12-05 18:42:11",
  selections: DEFAULT_SELECTIONS,
  notes: {
    "item:194": "Costume 本体来自 Vestibule；DLC 副本跟随本体。",
    "character:isaac": "Saint's Wardrobe 的头部图层需要保留。",
  },
  mixes: {},
  anm2_edits: {},
  texture_edits: {},
  selection_key: `itm:${GAME}:${MODS}`,
};

let currentStatus: Status = structuredClone(mockStatus);

export function mockAnm2(path: string): Anm2Description {
  const normalized = path.replace(/\\/g, "/");
  const key = normalized.includes("gfx/") ? normalized.slice(normalized.indexOf("gfx/") + 4) : normalized;
  const sprite = /monstro|boss/i.test(key)
    ? "skull"
    : /isaac/i.test(key)
      ? "horn"
      : /main menu|hud|ui/i.test(key)
        ? "crown"
        : /collectibles_105|d6/i.test(key)
          ? "d6"
          : /tear|effect/i.test(key)
            ? "tear"
            : "fiend";
  const tone = /monstro|boss/i.test(key) ? "bone" : /isaac/i.test(key) ? "bone" : /main menu|hud|ui/i.test(key) ? "bone" : /collectibles_105|d6/i.test(key) ? "ember" : "blood";
  const twoSheets = /isaac/i.test(key);
  const sheet = sheetUri(4, 32, sprite, tone);
  const sheet2 = sheetUri(4, 32, "imp", "blood");
  const frames = (anim: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      delay: 6,
      visible: true,
      interpolated: false,
      x: 0,
      y: anim === 1 ? Math.sin((i / count) * Math.PI * 2) * 1.5 : 0,
      scale_x: 1,
      scale_y: 1,
      rotation: 0,
      shear_x: 0,
      shear_y: 0,
      alpha: 1,
      crop_x: i * 32,
      crop_y: 0,
      width: 32,
      height: 32,
      pivot_x: 16,
      pivot_y: 16,
    }));
  const headFrames = (anim: number, count: number) =>
    frames(anim, count).map((f) => ({ ...f, y: f.y - 10, alpha: 0.95 }));
  return {
    fps: 30,
    default_animation: "Idle",
    spritesheets: twoSheets
      ? [
          { id: "0", logical: "mock/sheet.png", path: sheet, exists: true, width: 128, height: 32 },
          { id: "1", logical: "mock/sheet_1.png", path: sheet2, exists: true, width: 128, height: 32 },
        ]
      : [{ id: "0", logical: "mock/sheet.png", path: sheet, exists: true, width: 128, height: 32 }],
    layers: twoSheets
      ? [
          { id: "0", name: "Body", spritesheet_id: "0" },
          { id: "1", name: "Head", spritesheet_id: "1" },
        ]
      : [
          { id: "0", name: "Body", spritesheet_id: "0" },
          { id: "1", name: "Aura", spritesheet_id: "0" },
        ],
    animations: [
      {
        name: "Idle",
        frame_num: 4,
        loop: true,
        tracks: [
          { layer_id: "0", frames: frames(0, 4) },
          twoSheets
            ? { layer_id: "1", frames: headFrames(0, 4) }
            : { layer_id: "1", frames: frames(0, 4).map((f) => ({ ...f, alpha: 0.12, scale_x: 1.12, scale_y: 1.12 })) },
        ],
      },
      {
        name: "Float",
        frame_num: 4,
        loop: true,
        tracks: [
          { layer_id: "0", frames: frames(1, 4) },
          twoSheets
            ? { layer_id: "1", frames: headFrames(1, 4) }
            : { layer_id: "1", frames: frames(1, 4).map((f) => ({ ...f, alpha: 0.08, scale_x: 1.16, scale_y: 1.16 })) },
        ],
      },
    ],
  };
}

export function mockAudit(selections: Record<string, string>): AuditResult {
  const issues: AuditIssue[] = [];
  for (const group of mockGroups) {
    for (const slot of group.slots) {
      const chosen = selections[slot.path];
      if (!chosen) continue;
      const source = slot.sources.find((s) => s.id === chosen);
      if (!source) continue;
      for (const issue of source.dependency_issues ?? []) {
        const error = issue.code === "missing_dependency" || issue.code === "missing_spritesheet";
        issues.push({
          path: slot.path,
          source_id: source.id,
          source_label: source.label,
          severity: error ? "error" : "warning",
          code: issue.code,
          message: issue.message,
        });
      }
      if (
        source.structure_diff?.missing_layers?.length &&
        !source.dependency_issues?.some((i) => i.code === "structure_diff")
      ) {
        issues.push({
          path: slot.path,
          source_id: source.id,
          source_label: source.label,
          severity: "warning",
          code: "structure_diff",
          message: `与原版结构不同：缺少图层 ${source.structure_diff.missing_layers.join(", ")}。`,
        });
      }
    }
  }
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  return {
    issues,
    summary: { errors, warnings, infos: 0, total: issues.length },
    ok: errors === 0,
  };
}

export function setMockDraft(patch: Partial<Pick<Status, "selections" | "notes" | "mixes" | "anm2_edits" | "texture_edits">>) {
  currentStatus = { ...currentStatus, ...patch };
}

export function setMockStatus(patch: Partial<Status>) {
  currentStatus = { ...currentStatus, ...patch };
}

export function getMockStatus(): Status {
  return structuredClone(currentStatus);
}

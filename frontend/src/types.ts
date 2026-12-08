export type ConflictType =
  | "cross_mod_same_namespace"
  | "cross_mod_dlc_override"
  | "intra_mod_dlc_fallback"
  | "intra_mod_override"
  | "redundant_copies"
  | "backup_only"
  | "backup_compare";

export interface DependencyIssue {
  code: string;
  message: string;
}

export interface SpritesheetRef {
  id: string;
  logical: string;
  path: string;
  exists: boolean;
}

export interface Source {
  id: string;
  label: string;
  mods: string[];
  target_mod?: string | null;
  is_vanilla: boolean;
  is_copy: boolean;
  is_backup: boolean;
  is_current: boolean;
  is_effective: boolean;
  matches_vanilla?: boolean | null;
  hash: string;
  file: string;
  original_rel: string;
  target_rel: string;
  anm2_path?: string | null;
  previews: string[];
  dependencies: string[];
  dependency_paths: Record<string, string>;
  spritesheets: SpritesheetRef[];
  anm2_profile?: unknown;
  structure_diff?: {
    missing_layers?: string[];
    extra_layers?: string[];
    missing_animations?: string[];
    extra_animations?: string[];
  };
  dependency_issues: DependencyIssue[];
}

export interface NamingReference {
  mod: string;
  anm2: string;
}

export interface Slot {
  path: string;
  folded_path: string;
  kind: string;
  category: string;
  group_key: string;
  display_name: string;
  conflict_type: ConflictType;
  has_copies: boolean;
  same_content_only: boolean;
  backup_only: boolean;
  backup_compare: boolean;
  vanilla_only?: boolean;
  has_current_mod: boolean;
  effective_source_id: string | null;
  dlc_priority_source: string | null;
  sources: Source[];
  naming_variants?: string[];
  naming_references?: NamingReference[];
  related_paths?: string[];
  related_anm2_paths?: string[];
}

export interface Group {
  group_key: string;
  title: string;
  category: string;
  slots: Slot[];
  thumb?: string;
}

export interface ScanStats {
  mod_dirs?: number;
  visual_files?: number;
  backup_visual_files?: number;
  conflict_paths?: number;
  conflict_groups?: number;
  vanilla_only_paths?: number;
  backup_only_paths?: number;
  backup_compare_paths?: number;
  case_variant_paths?: number;
  copy_suffix_files?: number;
  redundant_paths?: number;
  same_content_conflicts?: number;
  source_options?: number;
  conflict_types?: Partial<Record<ConflictType, number>>;
  files_scanned?: number;
  files_reused?: number;
  mod_order?: string[];
  incremental_hit?: boolean;
  anm2_dependency_errors?: number;
  anm2_dependency_mixes?: number;
  anm2_crop_hints?: number;
  anm2_structure_diffs?: number;
}

export interface Anm2LayerRef {
  id: string;
  name: string;
}

export type Anm2EditOperation =
  | { op: "remove"; layers: Anm2LayerRef[] }
  | {
      op: "add";
      source_file: string;
      layers: Anm2LayerRef[];
      source_id: string;
      source_label: string;
      force?: boolean;
    }
  | {
      op: "add_animation";
      source_file: string;
      animations: { name: string }[];
      source_id: string;
      source_label: string;
      force?: boolean;
    }
  | { op: "remove_animation"; animations: { name: string }[] }
  | {
      op: "set_sheet";
      sheet_id: string;
      source_file: string;
      source_logical: string;
      source_id: string;
      source_label: string;
    };

export interface Anm2Edit {
  target_source_id: string;
  operations: Anm2EditOperation[];
}

export interface TextureRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  mode?: "replace" | "opaque";
}

export interface TextureEditOperation {
  source_id: string;
  mode: "replace" | "opaque";
  invert: boolean;
  regions: TextureRegion[];
}

export interface TextureEdit {
  target_source_id: string;
  operations: TextureEditOperation[];
}

export interface Status {
  version: string;
  mods_dir: string;
  game_dir: string;
  vanilla_dir: string;
  backup_compare_dir: string;
  backup_dir: string;
  backup_enabled: boolean;
  language: string;
  ui_options: Record<string, unknown>;
  catalog_assets: number;
  scan_stats: ScanStats;
  cache_time: string;
  selections: Record<string, string>;
  notes: Record<string, string>;
  mixes: Record<string, MixRecipe>;
  anm2_edits: Record<string, Anm2Edit>;
  texture_edits: Record<string, TextureEdit>;
  selection_key: string;
}

export interface MixRecipe {
  base_source_id: string;
  sheet_sources: Record<string, string>;
}

export interface ScanRequest {
  mods_dir: string;
  game_dir?: string;
  vanilla_dir?: string;
  backup_compare_dir?: string;
  rebuild_catalog?: boolean;
  include_vanilla_only?: boolean;
  include_backup_only?: boolean;
  include_backup_compare?: boolean;
  force_scan?: boolean;
}

export interface AuditIssue {
  path: string;
  source_id: string;
  source_label: string;
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
}

export interface AuditResult {
  issues: AuditIssue[];
  summary: { errors: number; warnings: number; infos: number; total: number };
  ok: boolean;
}

export interface Job {
  id: string;
  kind: "apply" | "export";
  status: "idle" | "running" | "done" | "error";
  progress: number;
  message: string;
  result: unknown;
  error: string;
}

export interface Anm2Frame {
  delay: number;
  visible: boolean;
  interpolated: boolean;
  x: number;
  y: number;
  scale_x: number;
  scale_y: number;
  rotation: number;
  shear_x: number;
  shear_y: number;
  alpha: number;
  crop_x: number;
  crop_y: number;
  width: number;
  height: number;
  pivot_x: number;
  pivot_y: number;
}

export interface Anm2Track {
  layer_id: string;
  frames: Anm2Frame[];
}

export interface Anm2Animation {
  name: string;
  frame_num: number;
  loop: boolean;
  tracks: Anm2Track[];
}

export interface Anm2Sheet {
  id: string;
  logical: string;
  path: string;
  exists: boolean;
  width: number;
  height: number;
}

export interface Anm2Description {
  fps: number;
  default_animation: string;
  spritesheets: Anm2Sheet[];
  layers: { id: string; name: string; spritesheet_id: string }[];
  animations: Anm2Animation[];
}

export type OverlayKind =
  | "settings"
  | "palette"
  | "apply"
  | "export"
  | "audit"
  | "image"
  | "anm2edit"
  | "textureedit";

export interface OverlayState {
  kind: OverlayKind;
  path?: string;
  src?: string;
}

export interface UiOptions {
  includeVanillaOnly: boolean;
  includeBackupOnly: boolean;
  includeBackupCompare: boolean;
  rebuildCatalog: boolean;
  autoNextSlot: boolean;
  applyVisibleOnly: boolean;
  syncBaseToDlc: boolean;
  clearRedundanciesOnApply: boolean;
  backupEnabled: boolean;
}

export interface Filters {
  query: string;
  category: string;
  types: ConflictType[];
  compat: string;
  onlySelected: boolean;
  onlyUnselected: boolean;
  hideSameContent: boolean;
}

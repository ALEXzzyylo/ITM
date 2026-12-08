import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import type {
  Anm2Edit,
  AuditResult,
  ConflictType,
  Filters,
  Group,
  Job,
  MixRecipe,
  OverlayKind,
  OverlayState,
  ScanRequest,
  ScanStats,
  Slot,
  Status,
  TextureEdit,
  UiOptions,
} from "../types";

const DEFAULT_FILTERS: Filters = {
  query: "",
  category: "",
  types: [
    "cross_mod_same_namespace",
    "cross_mod_dlc_override",
    "intra_mod_dlc_fallback",
    "intra_mod_override",
  ],
  compat: "",
  onlySelected: false,
  onlyUnselected: false,
  hideSameContent: true,
};

const DEFAULT_OPTIONS: UiOptions = {
  includeVanillaOnly: false,
  includeBackupOnly: true,
  includeBackupCompare: true,
  rebuildCatalog: false,
  autoNextSlot: true,
  applyVisibleOnly: true,
  syncBaseToDlc: true,
  clearRedundanciesOnApply: false,
  backupEnabled: true,
};

export const REAL_CONFLICTS: ConflictType[] = [
  "cross_mod_same_namespace",
  "cross_mod_dlc_override",
  "intra_mod_dlc_fallback",
  "intra_mod_override",
];

export const ALL_TYPES: ConflictType[] = [
  ...REAL_CONFLICTS,
  "redundant_copies",
  "backup_only",
  "backup_compare",
];

function filterGroups(groups: Group[], filters: Filters, selections: Record<string, string>): Group[] {
  const q = filters.query.trim().toLowerCase();
  const out: Group[] = [];
  for (const group of groups) {
    if (filters.category && group.category !== filters.category) continue;
    const slots = group.slots.filter((slot) => {
      if (filters.hideSameContent && slot.same_content_only) return false;
      if (filters.types.length && !filters.types.includes(slot.conflict_type)) return false;
      if (filters.onlySelected && !selections[slot.path]) return false;
      if (filters.onlyUnselected && selections[slot.path]) return false;
      const source = slot.sources.find((s) => s.id === selections[slot.path]);
      if (filters.compat === "selected_issues") {
        if (!source?.dependency_issues?.length && !source?.structure_diff?.missing_layers?.length) return false;
      }
      if (filters.compat === "structure_diff" && !source?.structure_diff?.missing_layers?.length) return false;
      if (
        filters.compat === "dependency_error" &&
        !source?.dependency_issues?.some((i) => i.code === "missing_dependency" || i.code === "missing_spritesheet")
      )
        return false;
      if (
        filters.compat === "dependency_warning" &&
        !source?.dependency_issues?.some((i) => i.code !== "missing_dependency" && i.code !== "missing_spritesheet")
      )
        return false;
      if (filters.compat === "crop_warning" && !source?.dependency_issues?.some((i) => i.code === "crop")) return false;
      if (!q) return true;
      const haystack = [
        group.title,
        group.group_key,
        group.category,
        slot.path,
        slot.kind,
        slot.display_name,
        ...slot.sources.flatMap((s) => [s.label, ...s.mods]),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
    if (slots.length) out.push({ ...group, slots });
  }
  return out;
}

interface Toast {
  id: number;
  message: string;
  kind: "info" | "success" | "danger";
}

interface PendingConfirm {
  title: string;
  detail: string;
  danger?: boolean;
  action: () => void;
}

interface AppContextValue {
  ready: boolean;
  hasScanned: boolean;
  status: Status | null;
  groups: Group[];
  stats: ScanStats;
  selections: Record<string, string>;
  notes: Record<string, string>;
  mixes: Record<string, MixRecipe>;
  anm2Edits: Record<string, Anm2Edit>;
  textureEdits: Record<string, TextureEdit>;
  options: UiOptions;
  setOption: (key: keyof UiOptions, value: boolean) => void;
  filters: Filters;
  filtered: Group[];
  activeGroupKey: string | null;
  activeSlotPath: string | null;
  activeGroup: Group | null;
  activeSlot: Slot | null;
  overridePath: string | null;
  focus: boolean;
  setFocus: (on: boolean) => void;
  overlay: OverlayState | null;
  setOverlay: (overlay: OverlayState | null) => void;
  openOverlay: (kind: OverlayKind, payload?: { path?: string; src?: string }) => void;
  openEditor: (kind: "anm2edit" | "textureedit", path: string) => void;
  pendingConfirm: PendingConfirm | null;
  askConfirm: (title: string, detail: string, action: () => void, danger?: boolean) => void;
  resolveConfirm: (ok: boolean) => void;
  audit: AuditResult | null;
  auditLoading: boolean;
  job: Job | null;
  scanning: boolean;
  scanProgress: number;
  scanLabel: string;
  categories: string[];
  counts: {
    slots: number;
    real: number;
    selected: number;
    visible: number;
    errorSlots: number;
    warningSlots: number;
    sameContent: number;
    redundant: number;
    pendingEdits: number;
  };
  toast: Toast | null;
  setFilters: (patch: Partial<Filters>) => void;
  resetFilters: () => void;
  setActiveGroup: (key: string) => void;
  setActiveSlot: (path: string) => void;
  jumpToSlot: (path: string) => void;
  selectSource: (slotPath: string, sourceId: string) => void;
  clearSlot: (slotPath: string) => void;
  clearGroup: (groupKey: string) => void;
  setGroupSources: (groupKey: string, mode: "vanilla" | "first") => void;
  clearAllSelections: () => void;
  mergeSameContent: () => void;
  clearRedundancies: () => void;
  setNote: (groupKey: string, value: string) => void;
  setMix: (slotPath: string, recipe: MixRecipe) => void;
  clearMix: (slotPath: string) => void;
  setAnm2Edit: (slotPath: string, edit: Anm2Edit | null) => void;
  setTextureEdit: (slotPath: string, edit: TextureEdit | null) => void;
  runScan: (partial?: Partial<ScanRequest>) => Promise<void>;
  saveSettings: (patch: { backup_dir?: string; backup_enabled?: boolean; language?: string }) => Promise<void>;
  chooseFolder: (which: "mods" | "vanilla" | "backupCompare" | "backup", fileExtensions?: string[]) => Promise<string | null>;
  applySelections: (mode: "apply" | "export") => void;
  runAudit: () => Promise<void>;
  runScopedAudit: () => Promise<AuditResult | null>;
  confirmJob: (mode: "apply" | "export", outputDir?: string) => Promise<void>;
  closeJob: () => void;
  notify: (message: string, kind?: Toast["kind"]) => void;
  nextUnselected: () => void;
  saveDraftJson: () => Promise<void>;
  importDraftJson: (file: File) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp outside provider");
  return ctx;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [stats, setStats] = useState<ScanStats>({});
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [mixes, setMixes] = useState<Record<string, MixRecipe>>({});
  const [anm2Edits, setAnm2Edits] = useState<Record<string, Anm2Edit>>({});
  const [textureEdits, setTextureEdits] = useState<Record<string, TextureEdit>>({});
  const [options, setOptions] = useState<UiOptions>(DEFAULT_OPTIONS);
  const [filters, setFiltersState] = useState<Filters>(DEFAULT_FILTERS);
  const [activeGroupKey, setActiveGroupKey] = useState<string | null>(null);
  const [activeSlotPath, setActiveSlotPath] = useState<string | null>(null);
  const [overridePath, setOverridePath] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  const [overlay, setOverlay] = useState<OverlayState | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanLabel, setScanLabel] = useState("正在建立索引…");
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);
  const pollTimer = useRef<number | null>(null);

  const notify = useCallback((message: string, kind: Toast["kind"] = "info") => {
    setToast({ id: Date.now(), message, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const applyStatus = useCallback((next: Status) => {
    setStatus(next);
    const expectedKey = `itm:${next.game_dir}:${next.mods_dir}`;
    const keyMatches = !next.selection_key || next.selection_key === expectedKey;
    setSelections(keyMatches ? (next.selections ?? {}) : {});
    setNotes(keyMatches ? (next.notes ?? {}) : {});
    setMixes(keyMatches ? (next.mixes ?? {}) : {});
    setAnm2Edits(keyMatches ? (next.anm2_edits ?? {}) : {});
    setTextureEdits(keyMatches ? (next.texture_edits ?? {}) : {});
    const rawOptions = next.ui_options ?? {};
    setOptions((prev) => ({
      includeVanillaOnly: Boolean(rawOptions.includeVanillaOnly ?? prev.includeVanillaOnly),
      includeBackupOnly: Boolean(rawOptions.includeBackupOnly ?? prev.includeBackupOnly),
      includeBackupCompare: Boolean(rawOptions.includeBackupCompare ?? prev.includeBackupCompare),
      rebuildCatalog: Boolean(rawOptions.rebuildCatalog ?? prev.rebuildCatalog),
      autoNextSlot: Boolean(rawOptions.autoNextSlot ?? prev.autoNextSlot),
      applyVisibleOnly: Boolean(rawOptions.applyVisibleOnly ?? prev.applyVisibleOnly),
      syncBaseToDlc: Boolean(rawOptions.syncBaseToDlc ?? prev.syncBaseToDlc),
      clearRedundanciesOnApply: Boolean(rawOptions.clearRedundanciesOnApply ?? prev.clearRedundanciesOnApply),
      backupEnabled: Boolean(next.backup_enabled ?? rawOptions.backupEnabled ?? prev.backupEnabled),
    }));
  }, []);

  const pruneDrafts = useCallback(
    (
      nextGroups: Group[],
      sel: Record<string, string>,
      mix: Record<string, MixRecipe>,
      edits: Record<string, Anm2Edit>,
      tex: Record<string, TextureEdit>,
    ) => {
      const slotMap = new Map<string, Slot>();
      for (const g of nextGroups) for (const s of g.slots) slotMap.set(s.path, s);
      const nextSel = { ...sel };
      const nextMix = { ...mix };
      const nextEdits = { ...edits };
      const nextTex = { ...tex };
      for (const [path, value] of Object.entries(nextSel)) {
        const slot = slotMap.get(path);
        if (!slot) {
          delete nextSel[path];
          delete nextMix[path];
          delete nextEdits[path];
          delete nextTex[path];
          continue;
        }
        if (value === "__mix_anm2__") {
          const recipe = nextMix[path];
          const ids = new Set(slot.sources.map((s) => s.id));
          if (!recipe || !ids.has(recipe.base_source_id) || Object.values(recipe.sheet_sources).some((id) => !ids.has(id))) {
            delete nextSel[path];
            delete nextMix[path];
          }
          continue;
        }
        if (value === "__remove_copies__") {
          if (!slot.has_copies) delete nextSel[path];
          continue;
        }
        if (!slot.sources.some((s) => s.id === value)) {
          delete nextSel[path];
          continue;
        }
        if (slot.backup_only && value === "vanilla") delete nextSel[path];
      }
      for (const [path, edit] of Object.entries(nextEdits)) {
        const slot = slotMap.get(path);
        if (!slot || !slot.sources.some((s) => s.id === edit.target_source_id)) delete nextEdits[path];
      }
      for (const [path, edit] of Object.entries(nextTex)) {
        const slot = slotMap.get(path);
        if (!slot || !slot.sources.some((s) => s.id === edit.target_source_id)) delete nextTex[path];
      }
      setSelections(nextSel);
      setMixes(nextMix);
      setAnm2Edits(nextEdits);
      setTextureEdits(nextTex);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = await api.status();
        if (cancelled) return;
        applyStatus(next);
        if (next.cache_time) notify(`已加载本地扫描缓存 · ${next.cache_time}`, "info");
        if (next.scan_stats && (next.scan_stats.conflict_paths ?? 0) > 0) {
          const data = await api.conflicts();
          if (cancelled) return;
          setGroups(data.groups);
          setStats(data.stats);
          const expectedKey = `itm:${next.game_dir}:${next.mods_dir}`;
          const keyMatches = !next.selection_key || next.selection_key === expectedKey;
          pruneDrafts(
            data.groups,
            keyMatches ? (next.selections ?? {}) : {},
            keyMatches ? (next.mixes ?? {}) : {},
            keyMatches ? (next.anm2_edits ?? {}) : {},
            keyMatches ? (next.texture_edits ?? {}) : {},
          );
          setActiveGroupKey(data.groups[0]?.group_key ?? null);
          setActiveSlotPath(data.groups[0]?.slots[0]?.path ?? null);
          const params = new URLSearchParams(window.location.search);
          const ov = params.get("overlay");
          if (ov === "settings" || ov === "audit" || ov === "palette") setOverlay({ kind: ov });
          else if (params.get("setup") === "1") setOverlay({ kind: "settings" });
          if (params.get("focus") === "1") setFocus(true);
          const edit = params.get("edit");
          if (edit === "anm2" || edit === "texture") {
            const slots = data.groups.flatMap((g) => g.slots);
            const target =
              edit === "anm2" ? slots.find((s) => /\.anm2$/i.test(s.path)) : slots.find((s) => /\.png$/i.test(s.path));
            if (target) setOverlay({ kind: edit === "anm2" ? "anm2edit" : "textureedit", path: target.path });
          }
          if (params.get("image") === "1") {
            const first = data.groups.flatMap((g) => g.slots).flatMap((s) => s.sources).find((s) => s.previews[0]);
            if (first) setOverlay({ kind: "image", src: first.previews[0] });
          }
        } else {
          setOverlay({ kind: "settings" });
        }
      } catch {
        notify("无法读取本地服务，已进入离线预览。", "danger");
        setOverlay({ kind: "settings" });
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyStatus, notify, pruneDrafts]);

  useEffect(() => {
    if (!status || !ready) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      api
        .saveSelections({
          selections,
          notes,
          mixes,
          anm2_edits: anm2Edits,
          texture_edits: textureEdits,
          selection_key: status.selection_key,
        })
        .catch(() => undefined);
    }, 500);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [selections, notes, mixes, anm2Edits, textureEdits, status, ready]);

  useEffect(() => () => {
    if (pollTimer.current) window.clearInterval(pollTimer.current);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  const optionsBoot = useRef(true);
  const optionsTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!ready || !status) return;
    if (optionsBoot.current) {
      optionsBoot.current = false;
      return;
    }
    if (optionsTimer.current) window.clearTimeout(optionsTimer.current);
    optionsTimer.current = window.setTimeout(() => {
      api.saveConfig({ ui_options: options, backup_enabled: options.backupEnabled }).catch(() => undefined);
    }, 500);
    return () => {
      if (optionsTimer.current) window.clearTimeout(optionsTimer.current);
    };
  }, [options, ready, status]);

  const filtered = useMemo(() => filterGroups(groups, filters, selections), [groups, filters, selections]);

  const categories = useMemo(() => {
    const set = new Set(groups.map((g) => g.category));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [groups]);

  const counts = useMemo(() => {
    const slots = groups.flatMap((g) => g.slots);
    const real = slots.filter((s) => REAL_CONFLICTS.includes(s.conflict_type));
    const slotPaths = new Set(slots.map((s) => s.path));
    const selected = Object.keys(selections).filter((p) => slotPaths.has(p));
    let errorSlots = 0;
    let warningSlots = 0;
    for (const slot of slots) {
      const source = slot.sources.find((s) => s.id === selections[slot.path]);
      if (!source) continue;
      if (source.dependency_issues?.some((i) => i.code === "missing_dependency" || i.code === "missing_spritesheet"))
        errorSlots += 1;
      else if (source.dependency_issues?.length || source.structure_diff?.missing_layers?.length) warningSlots += 1;
    }
    return {
      slots: slots.length,
      real: real.length,
      selected: selected.length,
      visible: filtered.reduce((n, g) => n + g.slots.length, 0),
      errorSlots,
      warningSlots,
      sameContent: slots.filter((s) => s.same_content_only).length,
      redundant: slots.filter((s) => s.conflict_type === "redundant_copies").length,
      pendingEdits: Object.keys(anm2Edits).length + Object.keys(textureEdits).length,
    };
  }, [groups, selections, filtered, anm2Edits, textureEdits]);

  const activeGroup = useMemo(() => {
    if (overridePath) {
      const g = groups.find((x) => x.slots.some((s) => s.path === overridePath));
      if (g) return g;
    }
    return filtered.find((g) => g.group_key === activeGroupKey) ?? filtered[0] ?? null;
  }, [filtered, groups, activeGroupKey, overridePath]);

  const activeSlot = useMemo(() => {
    if (!activeGroup) return null;
    if (overridePath) {
      const s = activeGroup.slots.find((x) => x.path === overridePath);
      if (s) return s;
    }
    return activeGroup.slots.find((s) => s.path === activeSlotPath) ?? activeGroup.slots[0] ?? null;
  }, [activeGroup, activeSlotPath, overridePath]);

  useEffect(() => {
    if (activeSlot && activeSlot.path !== activeSlotPath) setActiveSlotPath(activeSlot.path);
  }, [activeSlot, activeSlotPath]);

  const setFilters = useCallback((patch: Partial<Filters>) => {
    setFiltersState((prev) => ({ ...prev, ...patch }));
    setOverridePath(null);
  }, []);

  const resetFilters = useCallback(() => {
    setFiltersState(DEFAULT_FILTERS);
    setOverridePath(null);
  }, []);

  const setOption = useCallback((key: keyof UiOptions, value: boolean) => {
    setOptions((prev) => ({ ...prev, [key]: value }));
    if (key === "backupEnabled") {
      setStatus((prev) => (prev ? { ...prev, backup_enabled: value } : prev));
    }
  }, []);

  const setActiveGroup = useCallback(
    (key: string) => {
      setOverridePath(null);
      setActiveGroupKey(key);
      const group = groups.find((g) => g.group_key === key);
      if (group?.slots[0]) setActiveSlotPath(group.slots[0].path);
    },
    [groups],
  );

  const setActiveSlot = useCallback(
    (path: string) => {
      setOverridePath(null);
      setActiveSlotPath(path);
      const group = groups.find((g) => g.slots.some((s) => s.path === path));
      if (group) setActiveGroupKey(group.group_key);
    },
    [groups],
  );

  const jumpToSlot = useCallback(
    (path: string) => {
      const group = groups.find((g) => g.slots.some((s) => s.path === path));
      if (!group) {
        notify("目标资源不在当前索引中。", "danger");
        return;
      }
      setActiveGroupKey(group.group_key);
      setActiveSlotPath(path);
      const visible = filtered.some((g) => g.slots.some((s) => s.path === path));
      setOverridePath(visible ? null : path);
    },
    [groups, filtered, notify],
  );

  const nextUnselected = useCallback(() => {
    const slots = filtered.flatMap((g) => g.slots.map((s) => ({ group: g.group_key, path: s.path })));
    if (!slots.length) return;
    const index = slots.findIndex((s) => s.path === activeSlotPath);
    const ordered = [...slots.slice(index + 1), ...slots.slice(0, index + 1)];
    const next = ordered.find((s) => !selections[s.path]);
    if (next) {
      setOverridePath(null);
      setActiveGroupKey(next.group);
      setActiveSlotPath(next.path);
    } else {
      notify("当前筛选下已没有未选择的资源槽。", "info");
    }
  }, [filtered, activeSlotPath, selections, notify]);

  const selectSource = useCallback(
    (slotPath: string, sourceId: string) => {
      const current = selections[slotPath];
      if (current === sourceId) {
        setSelections((prev) => {
          const next = { ...prev };
          delete next[slotPath];
          return next;
        });
        setMixes((prev) => {
          const next = { ...prev };
          delete next[slotPath];
          return next;
        });
        return;
      }
      setSelections((prev) => ({ ...prev, [slotPath]: sourceId }));
      setMixes((prev) => {
        const next = { ...prev };
        delete next[slotPath];
        return next;
      });
      if (options.autoNextSlot) nextUnselected();
    },
    [selections, options.autoNextSlot, nextUnselected],
  );

  const clearSlot = useCallback((slotPath: string) => {
    setSelections((prev) => {
      const next = { ...prev };
      delete next[slotPath];
      return next;
    });
    setMixes((prev) => {
      const next = { ...prev };
      delete next[slotPath];
      return next;
    });
  }, []);

  const clearGroup = useCallback(
    (groupKey: string) => {
      const group = groups.find((g) => g.group_key === groupKey);
      if (!group) return;
      const paths = new Set(group.slots.map((s) => s.path));
      const strip = <T,>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([p]) => !paths.has(p)));
      setSelections((prev) => strip(prev));
      setMixes((prev) => strip(prev));
      setAnm2Edits((prev) => strip(prev));
      setTextureEdits((prev) => strip(prev));
      setNotes((prev) => strip(prev));
      notify(`已清除「${group.title}」的选择与备注。`, "info");
    },
    [groups, notify],
  );

  const setGroupSources = useCallback(
    (groupKey: string, mode: "vanilla" | "first") => {
      const group = groups.find((g) => g.group_key === groupKey);
      if (!group) return;
      let n = 0;
      const nextSel: Record<string, string> = { ...selections };
      const nextMix = { ...mixes };
      const nextEdits = { ...anm2Edits };
      const nextTex = { ...textureEdits };
      for (const slot of group.slots) {
        const candidate =
          mode === "vanilla"
            ? slot.sources.find((s) => s.is_vanilla)
            : slot.sources.find((s) => !s.is_vanilla && !s.is_copy && !s.is_backup);
        if (!candidate) continue;
        if (slot.backup_only && candidate.is_vanilla) continue;
        nextSel[slot.path] = candidate.id;
        delete nextMix[slot.path];
        delete nextEdits[slot.path];
        delete nextTex[slot.path];
        n += 1;
      }
      setSelections(nextSel);
      setMixes(nextMix);
      setAnm2Edits(nextEdits);
      setTextureEdits(nextTex);
      notify(mode === "vanilla" ? `本组 ${n} 个槽已选原版。` : `本组 ${n} 个槽已选第一个 Mod 来源。`, "success");
    },
    [groups, selections, mixes, anm2Edits, textureEdits, notify],
  );

  const clearAllSelections = useCallback(() => {
    setSelections({});
    setMixes({});
    setAnm2Edits({});
    setTextureEdits({});
    notify("已清空所有选择草稿。", "info");
  }, [notify]);

  const mergeSameContent = useCallback(() => {
    let n = 0;
    const nextSel = { ...selections };
    const nextMix = { ...mixes };
    for (const group of groups) {
      for (const slot of group.slots) {
        if (!slot.same_content_only) continue;
        const candidate = slot.sources.find((s) => !s.is_vanilla && !s.is_copy && !s.is_backup);
        if (!candidate) continue;
        nextSel[slot.path] = candidate.id;
        delete nextMix[slot.path];
        n += 1;
      }
    }
    setSelections(nextSel);
    setMixes(nextMix);
    notify(n ? `已自动合并 ${n} 个同内容槽。` : "没有可合并的同内容槽。", n ? "success" : "info");
  }, [groups, selections, mixes, notify]);

  const clearRedundancies = useCallback(() => {
    let n = 0;
    const nextSel = { ...selections };
    for (const group of groups) {
      for (const slot of group.slots) {
        if (slot.conflict_type !== "redundant_copies") continue;
        nextSel[slot.path] = "__remove_copies__";
        n += 1;
      }
    }
    setSelections(nextSel);
    notify(n ? `已标记 ${n} 个冗余槽，应用/导出时清除副本。` : "没有纯冗余槽。", n ? "success" : "info");
  }, [groups, selections, notify]);

  const setNote = useCallback((groupKey: string, value: string) => {
    setNotes((prev) => ({ ...prev, [groupKey]: value }));
  }, []);

  const setMix = useCallback((slotPath: string, recipe: MixRecipe) => {
    setMixes((prev) => ({ ...prev, [slotPath]: recipe }));
    setSelections((prev) => ({ ...prev, [slotPath]: "__mix_anm2__" }));
  }, []);

  const clearMix = useCallback((slotPath: string) => {
    setMixes((prev) => {
      const next = { ...prev };
      delete next[slotPath];
      return next;
    });
    setSelections((prev) => {
      const next = { ...prev };
      delete next[slotPath];
      return next;
    });
  }, []);

  const setAnm2Edit = useCallback((slotPath: string, edit: Anm2Edit | null) => {
    setAnm2Edits((prev) => {
      const next = { ...prev };
      if (edit && edit.operations.length) next[slotPath] = edit;
      else delete next[slotPath];
      return next;
    });
    if (edit && edit.operations.length) {
      setSelections((prev) => ({ ...prev, [slotPath]: edit.target_source_id }));
      setMixes((prev) => {
        const next = { ...prev };
        delete next[slotPath];
        return next;
      });
    }
  }, []);

  const setTextureEdit = useCallback((slotPath: string, edit: TextureEdit | null) => {
    setTextureEdits((prev) => {
      const next = { ...prev };
      if (edit && edit.operations.length) next[slotPath] = edit;
      else delete next[slotPath];
      return next;
    });
    if (edit && edit.operations.length) {
      setSelections((prev) => ({ ...prev, [slotPath]: edit.target_source_id }));
    }
  }, []);

  const openOverlay = useCallback((kind: OverlayKind, payload?: { path?: string; src?: string }) => {
    setOverlay({ kind, ...payload });
  }, []);

  const openEditor = useCallback((kind: "anm2edit" | "textureedit", path: string) => {
    setOverlay((prev) => (prev?.kind === kind && prev.path === path ? null : { kind, path }));
  }, []);

  const askConfirm = useCallback((title: string, detail: string, action: () => void, danger?: boolean) => {
    setPendingConfirm({ title, detail, action, danger });
  }, []);

  const resolveConfirm = useCallback(
    (ok: boolean) => {
      if (ok && pendingConfirm) pendingConfirm.action();
      setPendingConfirm(null);
    },
    [pendingConfirm],
  );

  const runScan = useCallback(
    async (partial: Partial<ScanRequest> = {}) => {
      if (!status || scanning) return;
      setScanning(true);
      setScanProgress(6);
      setScanLabel("正在建立文件签名…");
      const ticks = [
        [22, "正在解析 ANM2 结构…"],
        [43, "正在比对原版数据库…"],
        [64, "正在归组冲突资源…"],
        [82, "正在检查依赖关系…"],
        [94, "正在写入扫描缓存…"],
      ] as const;
      let tick = 0;
      const timer = window.setInterval(() => {
        const entry = ticks[Math.min(tick, ticks.length - 1)];
        setScanProgress(entry[0]);
        setScanLabel(entry[1]);
        tick += 1;
      }, 330);
      try {
        const req: ScanRequest = {
          mods_dir: partial.mods_dir ?? status.mods_dir,
          game_dir: partial.game_dir ?? status.game_dir,
          vanilla_dir: partial.vanilla_dir ?? status.vanilla_dir,
          backup_compare_dir: partial.backup_compare_dir ?? status.backup_compare_dir,
          rebuild_catalog: partial.rebuild_catalog ?? options.rebuildCatalog,
          include_vanilla_only: partial.include_vanilla_only ?? options.includeVanillaOnly,
          include_backup_only: partial.include_backup_only ?? options.includeBackupOnly,
          include_backup_compare: partial.include_backup_compare ?? options.includeBackupCompare,
          force_scan: false,
        };
        const res = await api.scan(req);
        applyStatus(res.status);
        setStats(res.stats);
        const data = await api.conflicts();
        setGroups(data.groups);
        setStats(data.stats);
        setActiveGroupKey(data.groups[0]?.group_key ?? null);
        setActiveSlotPath(data.groups[0]?.slots[0]?.path ?? null);
        setOverridePath(null);
        setScanProgress(100);
        notify("扫描完成，冲突索引已更新。", "success");
      } catch (err) {
        notify(`扫描失败：${(err as Error).message}`, "danger");
      } finally {
        window.clearInterval(timer);
        window.setTimeout(() => setScanning(false), 420);
      }
    },
    [status, scanning, options, applyStatus, notify],
  );

  const saveSettings = useCallback(
    async (patch: { backup_dir?: string; backup_enabled?: boolean; language?: string }) => {
      try {
        await api.saveConfig({ ...patch, ui_options: options });
        setStatus((prev) => (prev ? { ...prev, ...patch } : prev));
        notify("运行配置已保存。", "success");
      } catch (err) {
        notify(`保存失败：${(err as Error).message}`, "danger");
      }
    },
    [options, notify],
  );

  const chooseFolder = useCallback(
    async (which: "mods" | "vanilla" | "backupCompare" | "backup", fileExtensions?: string[]) => {
      const labels: Record<string, string> = {
        mods: "选择 Mods 目录",
        vanilla: "选择原版资源包",
        backupCompare: "选择备份对比目录",
        backup: "选择应用备份父目录",
      };
      try {
        const path = await api.chooseFolder(labels[which], fileExtensions);
        if (!path || !status) return null;
        const key = {
          mods: "mods_dir",
          vanilla: "vanilla_dir",
          backupCompare: "backup_compare_dir",
          backup: "backup_dir",
        }[which] as keyof Status;
        setStatus({ ...status, [key]: path });
        return path;
      } catch (err) {
        notify(`选择文件夹失败：${(err as Error).message}`, "danger");
        return null;
      }
    },
    [status, notify],
  );

  const scopedDrafts = useCallback(() => {
    const visiblePaths = new Set(filtered.flatMap((g) => g.slots.map((s) => s.path)));
    if (!options.applyVisibleOnly) {
      return { selections, mixes, anm2Edits, textureEdits };
    }
    const scope = new Set(visiblePaths);
    for (const [path, edit] of Object.entries(anm2Edits)) {
      if (selections[path] === edit.target_source_id) scope.add(path);
    }
    for (const [path, edit] of Object.entries(textureEdits)) {
      if (selections[path] === edit.target_source_id) scope.add(path);
    }
    const pick = <T,>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([p]) => scope.has(p)));
    const edits = Object.fromEntries(
      Object.entries(anm2Edits).filter(([p, e]) => scope.has(p) && selections[p] === e.target_source_id),
    );
    const tex = Object.fromEntries(
      Object.entries(textureEdits).filter(([p, e]) => scope.has(p) && selections[p] === e.target_source_id),
    );
    return { selections: pick(selections), mixes: pick(mixes), anm2Edits: edits, textureEdits: tex };
  }, [filtered, options.applyVisibleOnly, selections, mixes, anm2Edits, textureEdits]);

  const runAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await api.audit({ selections, mixes, anm2_edits: anm2Edits, texture_edits: textureEdits });
      setAudit(res);
      setOverlay({ kind: "audit" });
      if (res.ok) notify("预检通过：没有阻止操作的问题。", "success");
      else notify(`预检发现 ${res.summary.errors} 个错误，需先处理。`, "danger");
    } catch (err) {
      notify(`预检失败：${(err as Error).message}`, "danger");
    } finally {
      setAuditLoading(false);
    }
  }, [selections, mixes, anm2Edits, textureEdits, notify]);

  const runScopedAudit = useCallback(async (): Promise<AuditResult | null> => {
    setAuditLoading(true);
    try {
      const scoped = scopedDrafts();
      const res = await api.audit({
        selections: scoped.selections,
        mixes: scoped.mixes,
        anm2_edits: scoped.anm2Edits,
        texture_edits: scoped.textureEdits,
      });
      setAudit(res);
      return res;
    } catch (err) {
      notify(`预检失败：${(err as Error).message}`, "danger");
      return null;
    } finally {
      setAuditLoading(false);
    }
  }, [scopedDrafts, notify]);

  const pollJob = useCallback(
    (id: string) => {
      if (pollTimer.current) window.clearInterval(pollTimer.current);
      pollTimer.current = window.setInterval(async () => {
        try {
          const next = await api.progress(id);
          setJob(next);
          if (next.status === "done") {
            if (pollTimer.current) window.clearInterval(pollTimer.current);
            const st = await api.status();
            applyStatus(st);
            const data = await api.conflicts();
            setGroups(data.groups);
            setStats(data.stats);
            if (next.kind === "apply") {
              setSelections({});
              setMixes({});
              setAnm2Edits({});
              setTextureEdits({});
              pruneDrafts(data.groups, {}, {}, {}, {});
            } else {
              pruneDrafts(data.groups, st.selections ?? {}, st.mixes ?? {}, st.anm2_edits ?? {}, st.texture_edits ?? {});
            }
          } else if (next.status === "error") {
            if (pollTimer.current) window.clearInterval(pollTimer.current);
            notify(`任务失败：${next.error}`, "danger");
          }
        } catch {
          if (pollTimer.current) window.clearInterval(pollTimer.current);
          notify("无法读取任务进度。", "danger");
        }
      }, 320);
    },
    [applyStatus, notify, pruneDrafts],
  );

  const confirmJob = useCallback(
    async (mode: "apply" | "export", outputDir?: string) => {
      setOverlay(null);
      try {
        const scoped = scopedDrafts();
        const res = await api.audit({
          selections: scoped.selections,
          mixes: scoped.mixes,
          anm2_edits: scoped.anm2Edits,
          texture_edits: scoped.textureEdits,
        });
        setAudit(res);
        if (!res.ok) {
          setOverlay({ kind: "audit" });
          notify("存在阻止写回的依赖错误，请先处理预检问题。", "danger");
          return;
        }
        const stamp = new Date()
          .toISOString()
          .slice(0, 19)
          .replace(/[-:]/g, "")
          .replace("T", "_");
        const payload: Record<string, unknown> = {
          selections: scoped.selections,
          mixes: scoped.mixes,
          anm2_edits: scoped.anm2Edits,
          texture_edits: scoped.textureEdits,
          backup_dir:
            mode === "apply" && options.backupEnabled && status?.backup_dir
              ? `${status.backup_dir}\\mods_backup_${stamp}`
              : "",
          sync_base_to_dlc: options.syncBaseToDlc,
          clear_redundancies: options.clearRedundanciesOnApply,
          include_vanilla_only: options.includeVanillaOnly,
          include_backup_only: options.includeBackupOnly,
          include_backup_compare: options.includeBackupCompare,
        };
        if (mode === "export") payload.output_dir = outputDir ?? `${status?.mods_dir}_export`;
        const { job_id } = mode === "apply" ? await api.apply(payload) : await api.exportMods(payload);
        setJob({
          id: job_id,
          kind: mode,
          status: "running",
          progress: 0,
          message: mode === "apply" ? "正在准备写入…" : "正在准备导出…",
          result: null,
          error: "",
        });
        pollJob(job_id);
      } catch (err) {
        notify(`任务启动失败：${(err as Error).message}`, "danger");
      }
    },
    [scopedDrafts, options, status, notify, pollJob],
  );

  const applySelections = useCallback((mode: "apply" | "export") => {
    setOverlay({ kind: mode });
  }, []);

  const closeJob = useCallback(() => setJob(null), []);

  const saveDraftJson = useCallback(async () => {
    try {
      const path = await api.saveJson({
        selections,
        notes,
        mixes,
        anm2_edits: anm2Edits,
        texture_edits: textureEdits,
        selection_key: status?.selection_key,
      });
      if (path) notify(`选择草稿已导出：${path}`, "success");
    } catch (err) {
      notify(`导出选择 JSON 失败：${(err as Error).message}`, "danger");
    }
  }, [selections, notes, mixes, anm2Edits, textureEdits, status, notify]);

  const importDraftJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as {
          selections?: Record<string, string>;
          notes?: Record<string, string>;
          mixes?: Record<string, MixRecipe>;
          anm2_edits?: Record<string, Anm2Edit>;
          texture_edits?: Record<string, TextureEdit>;
        };
        if (!parsed || typeof parsed !== "object" || !parsed.selections) {
          notify("文件缺少 selections 字段，无法导入。", "danger");
          return;
        }
        const nextSel = parsed.selections ?? {};
        const nextMix = parsed.mixes ?? {};
        const nextEdits = parsed.anm2_edits ?? {};
        const nextTex = parsed.texture_edits ?? {};
        pruneDrafts(groups, nextSel, nextMix, nextEdits, nextTex);
        if (parsed.notes) setNotes((prev) => ({ ...prev, ...parsed.notes }));
        notify(`已导入 ${Object.keys(nextSel).length} 条选择草稿。`, "success");
      } catch {
        notify("导入失败：不是有效的 JSON 文件。", "danger");
      }
    },
    [groups, pruneDrafts, notify],
  );

  const hasScanned = groups.length > 0 || (stats.conflict_paths ?? 0) > 0;

  const value: AppContextValue = {
    ready,
    hasScanned,
    status,
    groups,
    stats,
    selections,
    notes,
    mixes,
    anm2Edits,
    textureEdits,
    options,
    setOption,
    filters,
    filtered,
    activeGroupKey,
    activeSlotPath: activeSlot?.path ?? activeSlotPath,
    activeGroup,
    activeSlot,
    overridePath,
    focus,
    setFocus,
    overlay,
    setOverlay,
    openOverlay,
    openEditor,
    pendingConfirm,
    askConfirm,
    resolveConfirm,
    audit,
    auditLoading,
    job,
    scanning,
    scanProgress,
    scanLabel,
    categories,
    counts,
    toast,
    setFilters,
    resetFilters,
    setActiveGroup,
    setActiveSlot,
    jumpToSlot,
    selectSource,
    clearSlot,
    clearGroup,
    setGroupSources,
    clearAllSelections,
    mergeSameContent,
    clearRedundancies,
    setNote,
    setMix,
    clearMix,
    setAnm2Edit,
    setTextureEdit,
    runScan,
    saveSettings,
    chooseFolder,
    applySelections,
    runAudit,
    runScopedAudit,
    confirmJob,
    closeJob,
    notify,
    nextUnselected,
    saveDraftJson,
    importDraftJson,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

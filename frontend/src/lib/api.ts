import type {
  Anm2Description,
  Anm2Edit,
  AuditResult,
  Group,
  Job,
  MixRecipe,
  ScanRequest,
  ScanStats,
  Status,
  TextureEdit,
} from "../types";
import {
  getMockStatus,
  mockAnm2,
  mockAudit,
  mockGroups,
  mockStats,
  setMockDraft,
  setMockStatus,
} from "../data/mock";
import { chooseFolderNative, saveJsonNative } from "./native";

const REAL = (import.meta.env.VITE_ITM_MODE as string | undefined) === "real";
const BASE = (import.meta.env.VITE_ITM_API as string | undefined) ?? "";

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      /* plain text error */
    }
    throw new Error(message || `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

const FAST = typeof location !== "undefined" && new URLSearchParams(location.search).has("fast");
const wait = (ms: number) => new Promise((r) => setTimeout(r, FAST ? 0 : ms));

let imageRevision = 0;

interface MockJobRecord {
  kind: "apply" | "export";
  started: number;
  duration: number;
  status: Job["status"];
  result?: unknown;
  error?: string;
}

const mockJobs = new Map<string, MockJobRecord>();
let jobSeq = 0;

function startMockJob(kind: "apply" | "export", total: number): string {
  jobSeq += 1;
  const id = `mock-${kind}-${jobSeq}`;
  mockJobs.set(id, {
    kind,
    started: Date.now(),
    duration: 3200 + Math.min(total, 20) * 90,
    status: "running",
  });
  return id;
}

function pollMockJob(id: string): Job {
  const rec = mockJobs.get(id);
  if (!rec) {
    return { id, kind: "apply", status: "error", progress: 0, message: "", result: null, error: "任务不存在" };
  }
  const elapsed = Date.now() - rec.started;
  const raw = Math.min(1, elapsed / rec.duration);
  const progress = Math.round(raw * 100);
  if (raw >= 1 && rec.status === "running") {
    rec.status = "done";
    const st = getMockStatus();
    rec.result = {
      output_dir: rec.kind === "export" ? `${st.mods_dir}_export` : undefined,
      manifest: {
        source_mods: st.mods_dir,
        output_mods: rec.kind === "export" ? `${st.mods_dir}_export` : undefined,
        backup_dir: rec.kind === "apply" && st.backup_enabled ? `${st.backup_dir}\\mods_backup_${Date.now()}` : "",
        copied: ["gfx/characters/costumes/194_magic 8 ball.png", "gfx/ui/hud.png"],
        mirrored: ["resources-dlc3/gfx/ui/hud.png"],
        removed: ["gfx/items/pick ups/heart (2).png"],
        mixed: [],
        anm2_edited: Object.keys(st.anm2_edits ?? {}),
        texture_edited: Object.keys(st.texture_edits ?? {}),
        stale_sources: [],
        processed: 14,
        unselected: 3,
        compatibility: { errors: 0, warnings: 2, infos: 1 },
      },
      stats: mockStats,
    };
    setMockDraft({ selections: {}, mixes: {}, anm2_edits: {}, texture_edits: {} });
    imageRevision += 1;
  }
  const messages = [
    "正在校验依赖…",
    "正在写入本体资源…",
    "正在同步 DLC 命名空间…",
    "正在清理冗余副本…",
    "正在重新扫描 Mod 目录…",
  ];
  return {
    id,
    kind: rec.kind,
    status: rec.status,
    progress,
    message: rec.status === "done" ? "完成" : messages[Math.min(messages.length - 1, Math.floor(raw * messages.length))],
    result: rec.result ?? null,
    error: rec.error ?? "",
  };
}

export interface DraftPayload {
  selections: Record<string, string>;
  notes: Record<string, string>;
  mixes: Record<string, MixRecipe>;
  anm2_edits: Record<string, Anm2Edit>;
  texture_edits: Record<string, TextureEdit>;
  selection_key?: string;
}

export interface LocaleCatalog {
  languages: { code: string; name: string }[];
  external_dir: string;
}

export const api = {
  mode: REAL ? ("real" as const) : ("mock" as const),

  async status(): Promise<Status> {
    if (REAL) return json<Status>("/api/status");
    await wait(260);
    return getMockStatus();
  },

  async conflicts(): Promise<{ groups: Group[]; stats: ScanStats }> {
    if (REAL) return json<{ groups: Group[]; stats: ScanStats }>("/api/conflicts");
    await wait(240);
    return { groups: structuredClone(mockGroups), stats: getMockStatus().scan_stats };
  },

  async scan(req: ScanRequest): Promise<{ status: Status; stats: ScanStats }> {
    if (REAL) return json<{ status: Status; stats: ScanStats }>("/api/scan", { method: "POST", body: JSON.stringify(req) });
    await wait(2100);
    setMockStatus({
      mods_dir: req.mods_dir || getMockStatus().mods_dir,
      vanilla_dir: req.vanilla_dir || getMockStatus().vanilla_dir,
      backup_compare_dir: req.backup_compare_dir || getMockStatus().backup_compare_dir,
      cache_time: new Date().toLocaleString("zh-CN", { hour12: false }),
      scan_stats: mockStats,
    });
    imageRevision += 1;
    return { status: getMockStatus(), stats: mockStats };
  },

  async audit(payload: {
    selections: Record<string, string>;
    mixes: Record<string, MixRecipe>;
    anm2_edits: Record<string, Anm2Edit>;
    texture_edits: Record<string, TextureEdit>;
  }): Promise<AuditResult> {
    if (REAL) return json<AuditResult>("/api/audit", { method: "POST", body: JSON.stringify(payload) });
    await wait(520);
    return mockAudit(payload.selections);
  },

  async apply(payload: Record<string, unknown>): Promise<{ job_id: string }> {
    if (REAL) return json<{ job_id: string }>("/api/apply", { method: "POST", body: JSON.stringify(payload) });
    await wait(420);
    const selections = (payload.selections as Record<string, string>) ?? {};
    return { job_id: startMockJob("apply", Object.keys(selections).length) };
  },

  async exportMods(payload: Record<string, unknown>): Promise<{ job_id: string }> {
    if (REAL) return json<{ job_id: string }>("/api/export", { method: "POST", body: JSON.stringify(payload) });
    await wait(420);
    const selections = (payload.selections as Record<string, string>) ?? {};
    return { job_id: startMockJob("export", Object.keys(selections).length) };
  },

  async progress(id: string): Promise<Job> {
    if (REAL) return json<Job>(`/api/progress?id=${encodeURIComponent(id)}`);
    return pollMockJob(id);
  },

  async saveSelections(payload: DraftPayload): Promise<{ ok: boolean }> {
    if (REAL) return json<{ ok: boolean }>("/api/selections", { method: "POST", body: JSON.stringify(payload) });
    setMockDraft(payload);
    return { ok: true };
  },

  async saveConfig(payload: Record<string, unknown>): Promise<{ ok: boolean }> {
    if (REAL) return json<{ ok: boolean }>("/api/config", { method: "POST", body: JSON.stringify(payload) });
    await wait(200);
    setMockStatus({
      backup_dir: (payload.backup_dir as string) ?? getMockStatus().backup_dir,
      backup_enabled: (payload.backup_enabled as boolean) ?? getMockStatus().backup_enabled,
      language: (payload.language as string) ?? getMockStatus().language,
    });
    return { ok: true };
  },

  async anm2(path: string): Promise<Anm2Description> {
    if (REAL) return json<Anm2Description>(`/api/anm2?path=${encodeURIComponent(path)}`);
    await wait(180);
    return mockAnm2(path);
  },

  async locales(): Promise<LocaleCatalog> {
    if (REAL) return json<LocaleCatalog>("/api/locales");
    return {
      languages: [
        { code: "en", name: "English" },
        { code: "zh-CN", name: "简体中文" },
      ],
      external_dir: "",
    };
  },

  async locale(language: string): Promise<Record<string, unknown>> {
    if (REAL) return json<Record<string, unknown>>(`/api/locale?lang=${encodeURIComponent(language)}`);
    return {};
  },

  imageSrc(path: string): string {
    if (!path) return "";
    if (path.startsWith("data:") || path.startsWith("http")) return path;
    if (REAL) return `/api/image?path=${encodeURIComponent(path)}&v=${imageRevision}`;
    return path;
  },

  async chooseFolder(title: string, fileExtensions?: string[]): Promise<string | null> {
    if (!REAL) {
      await wait(350);
      const st = getMockStatus();
      if (title.includes("Mods")) return st.mods_dir;
      if (title.includes("原版")) return st.vanilla_dir;
      if (title.includes("对比")) return st.backup_compare_dir;
      if (title.includes("备份")) return st.backup_dir;
      return st.mods_dir;
    }
    const nativePath = await chooseFolderNative(title, fileExtensions);
    if (nativePath !== undefined) return nativePath;
    if (fileExtensions?.length) {
      const file = await json<{ path?: string }>("/api/choose_file", {
        method: "POST",
        body: JSON.stringify({ title, extensions: fileExtensions }),
      });
      return file.path || null;
    }
    const res = await json<{ path?: string }>("/api/choose_folder", {
      method: "POST",
      body: JSON.stringify({ title }),
    });
    return res.path || null;
  },

  async saveJson(payload: unknown): Promise<string | null> {
    if (!REAL) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "itm-selections.json";
      a.click();
      URL.revokeObjectURL(a.href);
      return a.download;
    }
    const nativeResult = await saveJsonNative(payload);
    if (nativeResult !== undefined) return nativeResult.cancelled ? null : (nativeResult.path ?? null);
    const res = await json<{ path?: string; cancelled?: boolean }>("/api/save_json", {
      method: "POST",
      body: JSON.stringify({ payload }),
    });
    return res.cancelled ? null : (res.path ?? null);
  },
};

import { useMemo, useState } from "react";
import { Layers3, X } from "lucide-react";
import type { Slot } from "../types";
import { api } from "../lib/api";
import { useApp } from "../state/store";
import { Anm2Preview } from "./Anm2Preview";
import { Button, IconButton } from "./ui";

function sheetPath(slot: Slot, sourceId: string, sheetId: string): string | null {
  const source = slot.sources.find((s) => s.id === sourceId);
  const sheet = source?.spritesheets?.find((s) => s.id === sheetId);
  return sheet?.path ?? null;
}

export function MixEditor({ slot, onClose }: { slot: Slot; onClose: () => void }) {
  const { mixes, selections, setMix, notify } = useApp();
  const existing = mixes[slot.path];
  const baseCandidates = slot.sources.filter((s) => !s.is_vanilla && !s.is_copy && !s.is_backup && s.anm2_path);
  const normalId = selections[slot.path] !== "__mix_anm2__" ? selections[slot.path] : "";
  const [baseId, setBaseId] = useState(existing?.base_source_id ?? normalId ?? baseCandidates[0]?.id ?? "");

  const sheetIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of slot.sources) for (const sheet of s.spritesheets ?? []) ids.add(sheet.id);
    return [...ids].sort((a, b) => Number(a) - Number(b));
  }, [slot]);

  const [sheetMap, setSheetMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const id of sheetIds) initial[id] = existing?.sheet_sources?.[id] ?? baseId;
    return initial;
  });
  const [activeSheet, setActiveSheet] = useState(sheetIds[0] ?? "0");

  const overrides = useMemo(() => {
    const out: Record<string, string> = {};
    for (const id of sheetIds) {
      const p = sheetPath(slot, sheetMap[id] ?? baseId, id);
      if (p) out[id] = p;
    }
    return out;
  }, [slot, sheetIds, sheetMap, baseId]);

  const baseSource = slot.sources.find((s) => s.id === baseId) ?? null;

  const save = () => {
    if (!baseId || !baseSource) {
      notify("必须选择一个 Mod 正式 ANM2 作为基础结构。", "danger");
      return;
    }
    for (const id of sheetIds) {
      const srcId = sheetMap[id];
      if (!srcId || !sheetPath(slot, srcId, id)) {
        notify(`精灵表 ${id} 尚未选择有效来源。`, "danger");
        return;
      }
    }
    setMix(slot.path, { base_source_id: baseId, sheet_sources: { ...sheetMap } });
    notify("混搭配方已保存，应用或导出时才会合成。", "success");
    onClose();
  };

  return (
    <div className="mix-panel">
      <div className="mix-head">
        <strong>
          <Layers3 size={14} /> ANM2 混搭
        </strong>
        <IconButton label="取消混搭" onClick={onClose}>
          <X size={14} />
        </IconButton>
      </div>
      <p className="mix-hint">实验性：结构来自基础 ANM2，每个精灵表可独立选择来源。配置错误可能导致图层缺失或显示异常。</p>
      <label className="mix-base">
        基础结构
        <select value={baseId} onChange={(e) => setBaseId(e.target.value)}>
          {baseCandidates.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {sheetIds.length > 1 && (
        <div className="mix-tabs" role="tablist" aria-label="精灵表">
          {sheetIds.map((id) => (
            <button key={id} role="tab" aria-selected={activeSheet === id} className={activeSheet === id ? "is-on" : ""} onClick={() => setActiveSheet(id)}>
              表 {id}
            </button>
          ))}
        </div>
      )}
      <div className="mix-grid">
        {slot.sources
          .filter((s) => s.spritesheets?.some((sh) => sh.id === activeSheet))
          .map((s) => {
            const on = (sheetMap[activeSheet] ?? baseId) === s.id;
            const p = sheetPath(slot, s.id, activeSheet);
            return (
              <button key={s.id} className={`mix-card ${on ? "is-on" : ""}`} onClick={() => setSheetMap((prev) => ({ ...prev, [activeSheet]: s.id }))}>
                {p && <img src={api.imageSrc(p)} alt="" className="pixelated" />}
                <strong>{s.label}</strong>
                <span>{on ? "✓ 当前来源" : "点击分配"}</span>
              </button>
            );
          })}
      </div>
      <div className="mix-preview-row">
        {baseSource && <Anm2Preview source={baseSource} compact sheetOverrides={overrides} />}
        <div className="mix-actions">
          <Button variant="primary" size="sm" onClick={save}>
            保存并关闭混搭
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            取消
          </Button>
        </div>
      </div>
    </div>
  );
}

export function MixResult({ slot, onEdit }: { slot: Slot; onEdit: () => void }) {
  const { mixes, clearMix } = useApp();
  const recipe = mixes[slot.path];
  if (!recipe) return null;
  const baseSource = slot.sources.find((s) => s.id === recipe.base_source_id) ?? null;
  const overrides: Record<string, string> = {};
  for (const [id, srcId] of Object.entries(recipe.sheet_sources)) {
    const p = sheetPath(slot, srcId, id);
    if (p) overrides[id] = p;
  }

  return (
    <div className="mix-result">
      <div className="mix-result-head">
        <span>混搭预计结果</span>
        <span style={{ display: "flex", gap: 5 }}>
          <Button variant="ghost" size="sm" onClick={onEdit}>
            编辑混搭
          </Button>
          <Button variant="ghost" size="sm" onClick={() => clearMix(slot.path)}>
            清除配方
          </Button>
        </span>
      </div>
      <p className="mix-hint">
        基础结构：{baseSource?.label ?? recipe.base_source_id} · 仅保存配方，应用或导出时才会合成文件。
      </p>
      <div className="mix-preview-row">
        {baseSource && <Anm2Preview source={baseSource} compact sheetOverrides={overrides} />}
        <div className="mix-result-sheets">
          {Object.entries(recipe.sheet_sources).map(([id, srcId]) => {
            const src = slot.sources.find((s) => s.id === srcId);
            const p = sheetPath(slot, srcId, id);
            return (
              <span className="mix-result-sheet" key={id}>
                {p && <img src={api.imageSrc(p)} alt={`表 ${id}`} className="pixelated" />}
                <b>表 {id}</b>
                <span>{src?.label ?? srcId}</span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
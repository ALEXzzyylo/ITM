import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import type { Anm2Description, Anm2EditOperation, Slot, Source } from "../types";
import { api } from "../lib/api";
import { useApp } from "../state/store";
import { basename, layerColor } from "../lib/labels";
import { Anm2Preview } from "./Anm2Preview";
import { ImageModal } from "./ImageModal";
import { Modal } from "./Modal";
import { StepFlow, StepMark } from "./Motion";
import { Button, Spinner } from "./ui";

type Step =
  | "target"
  | "source"
  | "actions"
  | "layers-add"
  | "layers-remove"
  | "anims-add"
  | "anims-remove"
  | "sheets"
  | "warning";

const STEP_ORDER: readonly string[] = ["target", "source", "actions", "layers-add", "layers-remove", "anims-add", "anims-remove", "sheets", "warning"];

interface PickerEntry {
  groupTitle: string;
  category: string;
  slot: Slot;
  source: Source;
}

function opSummary(op: Anm2EditOperation): string {
  switch (op.op) {
    case "add":
      return `添加图层 ${op.layers.map((l) => l.name).join("、")} ← ${op.source_label}`;
    case "remove":
      return `删除图层 ${op.layers.map((l) => l.name).join("、")}`;
    case "add_animation":
      return `添加动画 ${op.animations.map((a) => a.name).join("、")} ← ${op.source_label}`;
    case "remove_animation":
      return `删除动画 ${op.animations.map((a) => a.name).join("、")}`;
    case "set_sheet":
      return `表 ${op.sheet_id} 贴图 ← ${op.source_label}`;
  }
}

export function Anm2EditModal({ slot }: { slot: Slot }) {
  const { groups, anm2Edits, setAnm2Edit, setOverlay, notify } = useApp();
  const draft = anm2Edits[slot.path];
  const [step, setStep] = useState<Step>(draft ? "actions" : "target");
  const [targetId, setTargetId] = useState(draft?.target_source_id ?? slot.sources.find((s) => !s.is_vanilla)?.id ?? "");
  const [intent, setIntent] = useState<Step>("layers-add");
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerCategory, setPickerCategory] = useState("");
  const [pickedSource, setPickedSource] = useState<PickerEntry | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sheetMap, setSheetMap] = useState<Record<string, string>>({});
  const [targetDesc, setTargetDesc] = useState<Anm2Description | null>(null);
  const [sourceDesc, setSourceDesc] = useState<Anm2Description | null>(null);
  const [loading, setLoading] = useState(false);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);

  const targetSource = slot.sources.find((s) => s.id === targetId) ?? null;
  const operations = draft?.operations ?? [];

  useEffect(() => {
    let disposed = false;
    setTargetDesc(null);
    if (!targetSource?.anm2_path) return;
    api
      .anm2(targetSource.anm2_path)
      .then((d) => !disposed && setTargetDesc(d))
      .catch(() => undefined);
    return () => {
      disposed = true;
    };
  }, [targetSource?.anm2_path]);

  useEffect(() => {
    let disposed = false;
    setSourceDesc(null);
    const file = pickedSource?.source.anm2_path ?? pickedSource?.source.file;
    if (!file) return;
    setLoading(true);
    api
      .anm2(file)
      .then((d) => !disposed && setSourceDesc(d))
      .catch(() => !disposed && notify("无法解析来源 ANM2。", "danger"))
      .finally(() => !disposed && setLoading(false));
    return () => {
      disposed = true;
    };
  }, [pickedSource, notify]);

  const pickerEntries = useMemo<PickerEntry[]>(() => {
    const out: PickerEntry[] = [];
    for (const group of groups) {
      for (const s of group.slots) {
        if (!/\.anm2$/i.test(s.path)) continue;
        for (const source of s.sources) {
          if (source.is_vanilla || source.is_copy) continue;
          out.push({ groupTitle: group.title, category: group.category, slot: s, source });
        }
      }
    }
    return out;
  }, [groups]);

  const pickerCategories = useMemo(() => [...new Set(pickerEntries.map((e) => e.category))].sort(), [pickerEntries]);

  const shownEntries = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return pickerEntries.filter((e) => {
      if (pickerCategory && e.category !== pickerCategory) return false;
      if (!q) return true;
      return `${e.groupTitle} ${e.slot.path} ${e.source.label}`.toLowerCase().includes(q);
    });
  }, [pickerEntries, pickerQuery, pickerCategory]);

  const commit = (op: Anm2EditOperation) => {
    setAnm2Edit(slot.path, {
      target_source_id: targetId,
      operations: [...operations, op],
    });
    setPicked(new Set());
    setStep("actions");
    notify("修改已存入草稿，应用/导出时写入。", "success");
  };

  const removeOp = (index: number) => {
    const next = operations.filter((_, i) => i !== index);
    setAnm2Edit(slot.path, next.length ? { target_source_id: targetId, operations: next } : null);
  };

  const missingForLayers = (layerIds: string[]) => {
    if (!sourceDesc || !targetDesc) return [];
    const targetAnims = new Set(targetDesc.animations.map((a) => a.name));
    const missing = new Set<string>();
    for (const anim of sourceDesc.animations) {
      if (targetAnims.has(anim.name)) continue;
      if (anim.tracks.some((t) => layerIds.includes(t.layer_id))) missing.add(anim.name);
    }
    return [...missing];
  };

  const missingForAnims = (names: string[]) => {
    if (!sourceDesc || !targetDesc) return [];
    const targetLayers = new Set(targetDesc.layers.map((l) => l.id));
    const missing = new Set<string>();
    for (const anim of sourceDesc.animations) {
      if (!names.includes(anim.name)) continue;
      for (const track of anim.tracks) {
        const layer = sourceDesc.layers.find((l) => l.id === track.layer_id);
        if (layer && !targetLayers.has(layer.id)) missing.add(layer.name);
      }
    }
    return [...missing];
  };

  const confirmLayersAdd = () => {
    if (!pickedSource || !sourceDesc) return;
    const layers = sourceDesc.layers.filter((l) => picked.has(l.id)).map((l) => ({ id: l.id, name: l.name }));
    if (!layers.length) return;
    const missing = missingForLayers(layers.map((l) => l.id));
    if (missing.length) {
      setStep("warning");
      return;
    }
    commit({
      op: "add",
      source_file: pickedSource.source.anm2_path ?? pickedSource.source.file,
      layers,
      source_id: pickedSource.source.id,
      source_label: pickedSource.source.label,
    });
  };

  const confirmAnimsAdd = () => {
    if (!pickedSource || !sourceDesc) return;
    const animations = sourceDesc.animations.filter((a) => picked.has(a.name)).map((a) => ({ name: a.name }));
    if (!animations.length) return;
    const missing = missingForAnims(animations.map((a) => a.name));
    if (missing.length) {
      setStep("warning");
      return;
    }
    commit({
      op: "add_animation",
      source_file: pickedSource.source.anm2_path ?? pickedSource.source.file,
      animations,
      source_id: pickedSource.source.id,
      source_label: pickedSource.source.label,
    });
  };

  const forceCommit = () => {
    if (!pickedSource || !sourceDesc) return;
    if (intent === "layers-add") {
      const layers = sourceDesc.layers.filter((l) => picked.has(l.id)).map((l) => ({ id: l.id, name: l.name }));
      commit({
        op: "add",
        source_file: pickedSource.source.anm2_path ?? pickedSource.source.file,
        layers,
        source_id: pickedSource.source.id,
        source_label: pickedSource.source.label,
        force: true,
      });
    } else {
      const animations = sourceDesc.animations.filter((a) => picked.has(a.name)).map((a) => ({ name: a.name }));
      commit({
        op: "add_animation",
        source_file: pickedSource.source.anm2_path ?? pickedSource.source.file,
        animations,
        source_id: pickedSource.source.id,
        source_label: pickedSource.source.label,
        force: true,
      });
    }
  };

  const goSource = (next: Step) => {
    setIntent(next);
    setPicked(new Set());
    setStep("source");
  };

  const stepLabel: Record<Step, string> = {
    target: "选择目标",
    source: "选择来源",
    actions: "编辑操作",
    "layers-add": "添加图层",
    "layers-remove": "删除图层",
    "anims-add": "添加动画",
    "anims-remove": "删除动画",
    sheets: "替换贴图",
    warning: "确认警告",
  };

  const isPicker = step === "source";
  const missing = intent === "layers-add" ? missingForLayers([...picked]) : missingForAnims([...picked]);

  const layerMeta = (layerId: string) => {
    if (!sourceDesc) return "";
    const layer = sourceDesc.layers.find((l) => l.id === layerId);
    const anims = sourceDesc.animations.filter((a) => a.tracks.some((t) => t.layer_id === layerId));
    const frames = anims.flatMap((a) => a.tracks.find((t) => t.layer_id === layerId)?.frames ?? []);
    const bbox = frames.length
      ? `${Math.max(...frames.map((f) => f.width))}×${Math.max(...frames.map((f) => f.height))}`
      : "无帧";
    return `表 ${layer?.spritesheet_id ?? "?"} · ${anims.length} 动画 · ${bbox}`;
  };

  return (
    <Modal
      title="ANM2 图层编辑"
      subtitle={`${slot.display_name} · ${slot.path}`}
      onClose={() => setOverlay(null)}
      size={isPicker ? "modal-xl" : "modal-tall"}
      footer={
        step === "actions" ? (
          <>
            <span className="foot-note">修改只保存为草稿；应用/导出时才写入文件。</span>
            {operations.length > 0 && (
              <Button variant="danger" size="sm" icon={<Trash2 size={13} />} onClick={() => setAnm2Edit(slot.path, null)}>
                清除修改
              </Button>
            )}
            <Button variant="primary" onClick={() => setOverlay(null)}>
              完成
            </Button>
          </>
        ) : step === "warning" ? (
          <>
            <Button variant="ghost" onClick={() => setStep("actions")}>
              取消
            </Button>
            <Button variant="danger" onClick={forceCommit}>
              强制添加
            </Button>
          </>
        ) : step === "target" ? (
          <>
            <Button variant="ghost" onClick={() => setOverlay(null)}>
              取消
            </Button>
            <Button variant="primary" disabled={!targetId} onClick={() => setStep("actions")}>
              下一步
            </Button>
          </>
        ) : step === "source" ? (
          <>
            <Button variant="ghost" icon={<ArrowLeft size={13} />} onClick={() => setStep("actions")}>
              返回
            </Button>
            <Button
              variant="primary"
              disabled={!pickedSource}
              onClick={() => {
                setPicked(new Set());
                setStep(intent);
              }}
            >
              确认来源
            </Button>
          </>
        ) : step === "layers-add" || step === "anims-add" ? (
          <>
            <Button variant="ghost" icon={<ArrowLeft size={13} />} onClick={() => setStep("actions")}>
              返回
            </Button>
            <Button variant="primary" disabled={!picked.size} onClick={step === "layers-add" ? confirmLayersAdd : confirmAnimsAdd}>
              添加所选（{picked.size}）
            </Button>
          </>
        ) : step === "layers-remove" || step === "anims-remove" ? (
          <>
            <Button variant="ghost" icon={<ArrowLeft size={13} />} onClick={() => setStep("actions")}>
              返回
            </Button>
            <Button
              variant="danger"
              disabled={!picked.size}
              onClick={() => {
                if (step === "layers-remove") {
                  const layers = (targetDesc?.layers ?? []).filter((l) => picked.has(l.id)).map((l) => ({ id: l.id, name: l.name }));
                  commit({ op: "remove", layers });
                } else {
                  const animations = (targetDesc?.animations ?? []).filter((a) => picked.has(a.name)).map((a) => ({ name: a.name }));
                  commit({ op: "remove_animation", animations });
                }
              }}
            >
              删除所选（{picked.size}）
            </Button>
          </>
        ) : step === "sheets" ? (
          <>
            <Button variant="ghost" icon={<ArrowLeft size={13} />} onClick={() => setStep("actions")}>
              返回
            </Button>
            <Button
              variant="primary"
              disabled={!Object.values(sheetMap).some(Boolean)}
              onClick={() => {
                const ops: Anm2EditOperation[] = [];
                for (const [sheetId, sourceId] of Object.entries(sheetMap)) {
                  if (!sourceId) continue;
                  const src = slot.sources.find((s) => s.id === sourceId);
                  if (!src) continue;
                  const sheet = src.spritesheets?.find((sh) => sh.id === sheetId);
                  const file = sheet?.path ?? src.previews[0];
                  if (!file) continue;
                  ops.push({
                    op: "set_sheet",
                    sheet_id: sheetId,
                    source_file: file,
                    source_logical: sheet?.logical ?? src.original_rel,
                    source_id: src.id,
                    source_label: src.label,
                  });
                }
                if (ops.length) {
                  setAnm2Edit(slot.path, { target_source_id: targetId, operations: [...operations, ...ops] });
                  notify("贴图替换已存入草稿，应用/导出时写入。", "success");
                }
                setSheetMap({});
                setStep("actions");
              }}
            >
              替换所选贴图
            </Button>
          </>
        ) : null
      }
    >
      <div className="edit-steps" aria-hidden="true">
        {(["target", "actions", step] as Step[])
          .filter((s, i, arr) => arr.indexOf(s) === i)
          .map((s) => (
            <span key={s} className={`step ${step === s ? "is-on" : ""}`}>
              <StepMark id="edit-step-mark" active={step === s} />
              <b>{stepLabel[s]}</b>
            </span>
          ))}
      </div>

      <StepFlow id={step} order={STEP_ORDER}>
      {step === "target" && (
        <>
          <p className="edit-step-hint">选择要修改的目标来源。编辑草稿只在该槽最终选择此来源时生效。</p>
          <div className="edit-layer-list">
            {slot.sources
              .filter((s) => !s.is_vanilla)
              .map((s, i) => (
                <button
                  key={s.id}
                  className={`edit-pick-row rise ${targetId === s.id ? "is-active" : ""}`}
                  style={{ "--i": i } as React.CSSProperties}
                  onClick={() => setTargetId(s.id)}
                >
                  <span className="edit-pick-title">{s.label}</span>
                  <span className="edit-pick-path">{s.file}</span>
                </button>
              ))}
          </div>
          <div className="edit-preview-slot">
            {targetSource ? (
              <Anm2Preview source={targetSource} compact={false} onZoom={setZoomSrc} />
            ) : (
              <p className="edit-preview-empty">选一个来源，这里显示它的动画</p>
            )}
          </div>
        </>
      )}

      {step === "source" && (
        <div className="edit-picker">
          <div className="edit-picker-left">
            <div className="edit-filter-row">
              <input value={pickerQuery} onChange={(e) => setPickerQuery(e.target.value)} placeholder="搜索名称、路径、来源…" aria-label="搜索来源" />
              <select value={pickerCategory} onChange={(e) => setPickerCategory(e.target.value)} aria-label="分类">
                <option value="">全部分类</option>
                {pickerCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <span className="edit-count">
              {shownEntries.length > 300 ? `显示前 300 条，共 ${shownEntries.length} 条` : `${shownEntries.length} 条结果`}
            </span>
            <div className="edit-list">
              {shownEntries.slice(0, 300).map((e) => {
                const active = pickedSource?.slot.path === e.slot.path && pickedSource?.source.id === e.source.id;
                return (
                  <button
                    key={`${e.slot.path}-${e.source.id}`}
                    className={`edit-pick-row ${active ? "is-active" : ""}`}
                    onClick={() => setPickedSource(e)}
                  >
                    <span className="edit-pick-title">{e.groupTitle}</span>
                    <span className="edit-pick-path">{e.slot.path}</span>
                    <span className="edit-pick-source">{e.source.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="edit-preview">
            {pickedSource ? (
              <>
                <div className="edit-preview-head">
                  <strong>{pickedSource.source.label}</strong>
                  <span>{pickedSource.slot.path}</span>
                </div>
                <Anm2Preview source={pickedSource.source} compact={false} onZoom={setZoomSrc} />
              </>
            ) : (
              <p className="edit-step-hint">在左侧选择一个 ANM2 来源，预览后确认。</p>
            )}
          </div>
        </div>
      )}

      {step === "actions" && (
        <>
          <div className="edit-target-card">
            <strong>目标：{targetSource?.label ?? "未选择"}</strong>
            <span>{targetSource?.file}</span>
            <span>
              精灵表：{targetSource?.spritesheets?.map((s) => `${s.id} (${basename(s.logical)})`).join("、") || "无记录"}
            </span>
          </div>

          {operations.length > 0 && (
            <div className="edit-ops">
              {operations.map((op, i) => (
                <div className="edit-op" key={i}>
                  <span>{opSummary(op)}</span>
                  <Button variant="ghost" size="sm" icon={<Trash2 size={12} />} onClick={() => removeOp(i)}>
                    移除
                  </Button>
                </div>
              ))}
            </div>
          )}

          <p className="edit-step-hint">选择一种操作。添加类操作需要先从其他 ANM2 选择来源。</p>
          <div className="edit-actions-grid">
            <Button icon={<Plus size={13} />} onClick={() => goSource("layers-add")}>
              添加图层
            </Button>
            <Button icon={<Trash2 size={13} />} onClick={() => { setPicked(new Set()); setStep("layers-remove"); }} disabled={!targetDesc}>
              删除图层
            </Button>
            <Button icon={<Plus size={13} />} onClick={() => goSource("anims-add")}>
              添加动画
            </Button>
            <Button icon={<Trash2 size={13} />} onClick={() => { setPicked(new Set()); setStep("anims-remove"); }} disabled={!targetDesc}>
              删除动画
            </Button>
            <Button onClick={() => { setSheetMap({}); setStep("sheets"); }} disabled={!targetSource?.spritesheets?.length}>
              替换贴图
            </Button>
            <Button variant="ghost" onClick={() => setStep("target")}>
              更换目标
            </Button>
          </div>
        </>
      )}

      {(step === "layers-add" || step === "layers-remove") && (
        <>
          <p className="edit-step-title">{step === "layers-add" ? `从 ${pickedSource?.source.label ?? ""} 添加图层` : "删除目标中的图层"}</p>
          <p className="edit-step-hint">
            {step === "layers-add"
              ? "勾选要复制进目标的图层。目标缺少的动画会跳过这些图层。"
              : "勾选要从目标移除的图层；应用/导出时生效。"}
          </p>
          {loading && <Spinner size={16} />}
          <div className="edit-layer-list">
            {(step === "layers-add" ? sourceDesc?.layers ?? [] : targetDesc?.layers ?? []).map((layer, i) => {
              const on = picked.has(layer.id);
              const skipAnims = step === "layers-add" ? missingForLayers([layer.id]) : [];
              return (
                <label key={layer.id} className={`edit-layer-row ${on ? "is-active" : ""}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setPicked((prev) => {
                        const next = new Set(prev);
                        if (next.has(layer.id)) next.delete(layer.id);
                        else next.add(layer.id);
                        return next;
                      })
                    }
                  />
                  <i className="edit-swatch" style={{ background: layerColor(i) }} />
                  <span className="edit-layer-name">{layer.name}</span>
                  <span className="edit-layer-meta">{step === "layers-add" ? layerMeta(layer.id) : `表 ${layer.spritesheet_id}`}</span>
                  {skipAnims.length > 0 && <span className="edit-skip">目标缺少动画 {skipAnims.join("、")}，这些动画中的图层将被跳过</span>}
                </label>
              );
            })}
          </div>
        </>
      )}

      {(step === "anims-add" || step === "anims-remove") && (
        <>
          <p className="edit-step-title">{step === "anims-add" ? `从 ${pickedSource?.source.label ?? ""} 添加动画` : "删除目标中的动画"}</p>
          <p className="edit-step-hint">
            {step === "anims-add" ? "目标已存在的同名动画不可重复添加。" : "勾选要从目标移除的动画。"}
          </p>
          <div className="edit-layer-list">
            {(step === "anims-add" ? sourceDesc?.animations ?? [] : targetDesc?.animations ?? []).map((anim) => {
              const exists = step === "anims-add" && targetDesc?.animations.some((a) => a.name === anim.name);
              const on = picked.has(anim.name);
              return (
                <label key={anim.name} className={`edit-layer-row ${exists ? "is-disabled" : ""}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={exists}
                    onChange={() =>
                      setPicked((prev) => {
                        const next = new Set(prev);
                        if (next.has(anim.name)) next.delete(anim.name);
                        else next.add(anim.name);
                        return next;
                      })
                    }
                  />
                  <span className="edit-layer-name">{anim.name}</span>
                  <span className="edit-layer-meta">
                    {anim.frame_num} 帧 · {anim.tracks.length} 图层{exists ? " · 目标已有" : ""}
                  </span>
                </label>
              );
            })}
          </div>
        </>
      )}

      {step === "sheets" && (
        <>
          <p className="edit-step-title">替换精灵表贴图</p>
          <p className="edit-step-hint">为目标的每张精灵表选择新的贴图来源；只替换贴图文件，不改 ANM2 结构。</p>
          {targetSource?.spritesheets?.map((sheet) => (
            <div className="edit-sheet-row" key={sheet.id}>
              <img src={api.imageSrc(sheet.path)} alt="" className="pixelated" />
              <span className="sheet-info">
                <strong>表 {sheet.id}</strong>
                <span>{sheet.logical}</span>
              </span>
              <select
                value={sheetMap[sheet.id] ?? ""}
                onChange={(e) => setSheetMap((prev) => ({ ...prev, [sheet.id]: e.target.value }))}
                aria-label={`表 ${sheet.id} 新来源`}
              >
                <option value="">保持不变</option>
                {slot.sources
                  .filter((s) => s.spritesheets?.some((sh) => sh.id === sheet.id) || s.previews.length)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
              </select>
            </div>
          ))}
        </>
      )}

      {step === "warning" && (
        <div className="edit-warning-box">
          <h4>目标缺少配套内容</h4>
          <p>
            {intent === "layers-add"
              ? `目标缺少动画：${missing.join("、")}。这些动画中的图层将被跳过。`
              : `目标缺少图层：${missing.join("、")}。添加的动画可能无法正常显示。`}
          </p>
          <p>强制添加仍会写入草稿，但后端会跳过目标不存在的结构；建议先补齐或改选来源。</p>
        </div>
      )}
      </StepFlow>
      {zoomSrc && <ImageModal src={zoomSrc} onClose={() => setZoomSrc(null)} />}
    </Modal>
  );
}
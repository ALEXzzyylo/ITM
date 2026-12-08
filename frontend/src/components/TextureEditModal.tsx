import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Maximize, Minus, Plus, Trash2, X } from "lucide-react";
import type { Slot, TextureEditOperation, TextureRegion } from "../types";
import { api } from "../lib/api";
import { useApp } from "../state/store";
import { ImageModal } from "./ImageModal";
import { Modal } from "./Modal";
import { Button, IconButton } from "./ui";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Gesture {
  kind: "draw" | "move" | "resize";
  index: number;
  corner?: string;
  startX: number;
  startY: number;
  orig: TextureRegion;
}

export function TextureEditModal({ slot }: { slot: Slot }) {
  const { textureEdits, selections, setTextureEdit, setOverlay, notify } = useApp();
  const draft = textureEdits[slot.path];

  const targetCandidates = slot.sources.filter((s) => !s.is_vanilla && s.previews.length);
  const [targetId, setTargetId] = useState(
    draft?.target_source_id ??
      (targetCandidates.some((s) => s.id === selections[slot.path]) ? selections[slot.path] : targetCandidates[0]?.id ?? ""),
  );
  const [sourceId, setSourceId] = useState(
    slot.sources.find((s) => s.id !== targetId && s.previews.length)?.id ?? slot.sources[0]?.id ?? "",
  );
  const [mode, setMode] = useState<"replace" | "opaque">("replace");
  const [invert, setInvert] = useState(false);
  const [regions, setRegions] = useState<TextureRegion[]>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [scale, setScale] = useState(1);
  const [white, setWhite] = useState(false);
  const [sync, setSync] = useState(true);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const [targetSize, setTargetSize] = useState({ w: 0, h: 0 });
  const [sourceSize, setSourceSize] = useState({ w: 0, h: 0 });
  const [preview, setPreviewState] = useState<{ index: number; region: TextureRegion } | null>(null);

  const gestureRef = useRef<Gesture | null>(null);
  const previewRef = useRef<{ index: number; region: TextureRegion } | null>(null);
  const targetScrollRef = useRef<HTMLDivElement>(null);
  const sourceScrollRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef(false);

  const targetSource = slot.sources.find((s) => s.id === targetId) ?? null;
  const sourceSource = slot.sources.find((s) => s.id === sourceId) ?? null;
  const targetSrc = targetSource?.previews[0] ? api.imageSrc(targetSource.previews[0]) : "";
  const sourceSrc = sourceSource?.previews[0] ? api.imageSrc(sourceSource.previews[0]) : "";
  const operations = draft?.operations ?? [];

  const maxW = Math.min(targetSize.w || Infinity, sourceSize.w || Infinity);
  const maxH = Math.min(targetSize.h || Infinity, sourceSize.h || Infinity);

  const fitScale = useCallback(() => {
    const el = targetScrollRef.current;
    if (!el || !targetSize.w || !sourceSize.w) return 1;
    const availW = el.clientWidth - 4;
    const availH = window.innerHeight * 0.5;
    return clamp(
      Math.min(availW / targetSize.w, availH / targetSize.h, availW / sourceSize.w, availH / sourceSize.h),
      0.1,
      8,
    );
  }, [targetSize, sourceSize]);

  useEffect(() => {
    if (targetSize.w && sourceSize.w) setScale(fitScale());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetSize.w, sourceSize.w]);

  const syncScroll = (from: "target" | "source") => {
    if (!sync || syncingRef.current) return;
    const a = from === "target" ? targetScrollRef.current : sourceScrollRef.current;
    const b = from === "target" ? sourceScrollRef.current : targetScrollRef.current;
    if (!a || !b) return;
    syncingRef.current = true;
    requestAnimationFrame(() => {
      const rx = a.scrollWidth > a.clientWidth ? a.scrollLeft / (a.scrollWidth - a.clientWidth) : 0;
      const ry = a.scrollHeight > a.clientHeight ? a.scrollTop / (a.scrollHeight - a.clientHeight) : 0;
      b.scrollLeft = rx * (b.scrollWidth - b.clientWidth);
      b.scrollTop = ry * (b.scrollHeight - b.clientHeight);
      syncingRef.current = false;
    });
  };

  const toImagePx = (e: RPointerEvent, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
  };

  const setPreviewBoth = (p: { index: number; region: TextureRegion } | null) => {
    previewRef.current = p;
    setPreviewState(p);
  };

  const onPointerDown = (e: RPointerEvent) => {
    if (!Number.isFinite(maxW) || !Number.isFinite(maxH)) return;
    const overlay = e.currentTarget as HTMLElement;
    try {
      overlay.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointer */
    }
    const { x, y } = toImagePx(e, overlay);
    const tol = 7 / scale;
    for (let i = regions.length - 1; i >= 0; i--) {
      const r = regions[i];
      const corners: [string, number, number][] = [
        ["nw", r.x, r.y],
        ["ne", r.x + r.width, r.y],
        ["sw", r.x, r.y + r.height],
        ["se", r.x + r.width, r.y + r.height],
      ];
      for (const [corner, cx, cy] of corners) {
        if (Math.abs(x - cx) <= tol && Math.abs(y - cy) <= tol) {
          gestureRef.current = { kind: "resize", index: i, corner, startX: x, startY: y, orig: { ...r } };
          setPreviewBoth({ index: i, region: r });
          return;
        }
      }
      if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
        gestureRef.current = { kind: "move", index: i, startX: x, startY: y, orig: { ...r } };
        setPreviewBoth({ index: i, region: r });
        return;
      }
    }
    gestureRef.current = {
      kind: "draw",
      index: -1,
      startX: clamp(x, 0, maxW),
      startY: clamp(y, 0, maxH),
      orig: { x: 0, y: 0, width: 0, height: 0 },
    };
    setPreviewBoth({ index: -1, region: { x: clamp(x, 0, maxW), y: clamp(y, 0, maxH), width: 0, height: 0 } });
  };

  const onPointerMove = (e: RPointerEvent) => {
    const g = gestureRef.current;
    if (!g) return;
    const { x, y } = toImagePx(e, e.currentTarget as HTMLElement);
    if (g.kind === "draw") {
      const cx = clamp(x, 0, maxW);
      const cy = clamp(y, 0, maxH);
      setPreviewBoth({
        index: -1,
        region: {
          x: Math.min(g.startX, cx),
          y: Math.min(g.startY, cy),
          width: Math.abs(cx - g.startX),
          height: Math.abs(cy - g.startY),
        },
      });
    } else if (g.kind === "move") {
      const dx = x - g.startX;
      const dy = y - g.startY;
      setPreviewBoth({
        index: g.index,
        region: {
          ...g.orig,
          x: clamp(g.orig.x + dx, 0, maxW - g.orig.width),
          y: clamp(g.orig.y + dy, 0, maxH - g.orig.height),
        },
      });
    } else if (g.kind === "resize" && g.corner) {
      const cx = clamp(x, 0, maxW);
      const cy = clamp(y, 0, maxH);
      const o = g.orig;
      let nx = o.x;
      let ny = o.y;
      let nw = o.width;
      let nh = o.height;
      if (g.corner.includes("w")) {
        nx = Math.min(cx, o.x + o.width - 2);
        nw = o.x + o.width - nx;
      }
      if (g.corner.includes("e")) {
        nw = Math.max(2, cx - o.x);
      }
      if (g.corner.includes("n")) {
        ny = Math.min(cy, o.y + o.height - 2);
        nh = o.y + o.height - ny;
      }
      if (g.corner.includes("s")) {
        nh = Math.max(2, cy - o.y);
      }
      setPreviewBoth({ index: g.index, region: { ...o, x: nx, y: ny, width: nw, height: nh } });
    }
  };

  const onPointerUp = () => {
    const g = gestureRef.current;
    const p = previewRef.current;
    gestureRef.current = null;
    setPreviewBoth(null);
    if (!g || !p) return;
    const r = { ...p.region, x: Math.round(p.region.x), y: Math.round(p.region.y), width: Math.round(p.region.width), height: Math.round(p.region.height) };
    if (g.kind === "draw") {
      if (r.width >= 2 && r.height >= 2) setRegions((prev) => [...prev, r]);
    } else if (g.index >= 0) {
      setRegions((prev) => prev.map((old, i) => (i === g.index ? r : old)));
    }
  };

  const saveOperation = () => {
    if (!targetId || !targetSource) {
      notify("请选择目标来源（不能是原版）。", "danger");
      return;
    }
    if (!sourceId) {
      notify("请选择来源贴图。", "danger");
      return;
    }
    if (!regions.length) {
      notify("请先在图上框选至少一个区域。", "danger");
      return;
    }
    const op: TextureEditOperation = { source_id: sourceId, mode, invert, regions };
    const next = editingIndex !== null ? operations.map((o, i) => (i === editingIndex ? op : o)) : [...operations, op];
    setTextureEdit(slot.path, { target_source_id: targetId, operations: next });
    notify(editingIndex !== null ? "草稿操作已更新。" : "区域替换已存入草稿，应用/导出时写入。", "success");
    setRegions([]);
    setEditingIndex(null);
    setInvert(false);
  };

  const editOperation = (index: number) => {
    const op = operations[index];
    setSourceId(op.source_id);
    setMode(op.mode);
    setInvert(op.invert);
    setRegions(op.regions.map((r) => ({ ...r })));
    setEditingIndex(index);
  };

  const removeOperation = (index: number) => {
    const next = operations.filter((_, i) => i !== index);
    setTextureEdit(slot.path, next.length ? { target_source_id: targetId, operations: next } : null);
    if (editingIndex === index) {
      setEditingIndex(null);
      setRegions([]);
    } else if (editingIndex !== null && editingIndex > index) {
      setEditingIndex(editingIndex - 1);
    }
  };

  const renderRegions = (side: "target" | "source") => {
    const list = regions.map((r, i) => ({ r, i, preview: false }));
    if (preview) {
      if (preview.index === -1) list.push({ r: preview.region, i: -1, preview: true });
      else {
        const idx = list.findIndex((x) => x.i === preview.index);
        if (idx >= 0) list[idx] = { r: preview.region, i: preview.index, preview: true };
      }
    }
    return list.map(({ r, i, preview: isPreview }) => (
      <div
        key={`${side}-${i}-${isPreview}`}
        className={`tex-region ${side === "source" ? "is-source" : ""} ${isPreview ? "is-preview" : ""}`}
        style={{ left: r.x * scale, top: r.y * scale, width: r.width * scale, height: r.height * scale }}
      >
        {i >= 0 && <span className="tex-region-label">{i + 1}</span>}
        {i >= 0 && !isPreview && (
          <>
            <i className="tex-handle nw" />
            <i className="tex-handle ne" />
            <i className="tex-handle sw" />
            <i className="tex-handle se" />
          </>
        )}
      </div>
    ));
  };

  const panel = (side: "target" | "source") => {
    const src = side === "target" ? targetSrc : sourceSrc;
    const size = side === "target" ? targetSize : sourceSize;
    const label = side === "target" ? targetSource?.label : sourceSource?.label;
    const scrollRef = side === "target" ? targetScrollRef : sourceScrollRef;
    return (
      <div className={`tex-panel rise ${side === "target" ? "is-target" : "is-source"}`}>
        <div className="tex-panel-head">
          <span className={`tex-side ${side === "target" ? "tex-side-target" : "tex-side-source"}`}>
            {side === "target" ? "目标" : "来源"}
          </span>
          <code title={label}>{label ?? "未选择"}</code>
          <button className="btn btn-sm" style={{ marginLeft: "auto", height: 22, fontSize: 11 }} onClick={() => src && setZoomSrc(src)}>
            查看大图
          </button>
        </div>
        <div className="tex-scroll" ref={scrollRef} onScroll={() => syncScroll(side)}>
          {src ? (
            <div className="tex-wrap" style={{ width: size.w * scale || undefined, height: size.h * scale || undefined }}>
              <img
                src={src}
                alt={side === "target" ? "目标贴图" : "来源贴图"}
                style={{ width: size.w * scale || undefined, height: size.h * scale || undefined }}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  const next = { w: img.naturalWidth, h: img.naturalHeight };
                  if (side === "target") setTargetSize(next);
                  else setSourceSize(next);
                }}
                draggable={false}
              />
              <div
                className="tex-overlay"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              >
                {renderRegions(side)}
              </div>
            </div>
          ) : (
            <div className="tex-loading">该来源没有可用预览。</div>
          )}
        </div>
      </div>
    );
  };

  return (
    <Modal
      title="贴图区域编辑"
      subtitle={`${slot.display_name} · ${slot.path}`}
      onClose={() => setOverlay(null)}
      size="modal-xl"
      className={white ? "tex-white" : ""}
      footer={
        <>
          <span className="foot-note">区域坐标为图像像素，需同时落在两张图内；只有目标 PNG 会被写入。</span>
          {draft && (
            <Button variant="danger" size="sm" icon={<Trash2 size={13} />} onClick={() => setTextureEdit(slot.path, null)}>
              清空草稿
            </Button>
          )}
          <Button variant="primary" onClick={saveOperation}>
            {editingIndex !== null ? "更新此操作" : "保存操作"}
          </Button>
        </>
      }
    >
      <div className="tex-toolbar">
        <label>
          目标
          <select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
            {targetCandidates.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          来源
          <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            {slot.sources
              .filter((s) => s.previews.length)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
          </select>
        </label>
        <label>
          模式
          <select value={mode} onChange={(e) => setMode(e.target.value as "replace" | "opaque")}>
            <option value="replace">整块替换</option>
            <option value="opaque">仅不透明像素</option>
          </select>
        </label>
        <label className="check-row" style={{ padding: 0 }}>
          <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
          反选
        </label>
        <label className="check-row" style={{ padding: 0 }}>
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
          同步滚动
        </label>
        <div className="tex-zoom">
          <IconButton label="缩小" onClick={() => setScale((s) => clamp(s * 0.8, 0.1, 16))}>
            <Minus size={13} />
          </IconButton>
          <span style={{ fontSize: 11.5, color: "var(--muted)", minWidth: 40, textAlign: "center" }}>{Math.round(scale * 100)}%</span>
          <IconButton label="放大" onClick={() => setScale((s) => clamp(s * 1.25, 0.1, 16))}>
            <Plus size={13} />
          </IconButton>
          <IconButton label="适应窗口" onClick={() => setScale(fitScale())}>
            <Maximize size={13} />
          </IconButton>
          <button className={`btn btn-sm ${Math.abs(scale - 1) < 0.01 ? "btn-primary" : ""}`} onClick={() => setScale(1)}>
            1:1
          </button>
          <button
            className={`btn btn-sm ${white ? "btn-primary" : ""}`}
            onClick={() => setWhite((v) => !v)}
            aria-pressed={white}
          >
            白底
          </button>
        </div>
      </div>

      <p className="tex-hint">
        在任一图上拖拽框选新区域；拖动区域内部移动，拖动四角缩放。
        {invert ? "反选：替换矩形之外的来源内容。" : ""}
        {mode === "opaque" ? "仅不透明像素：透明区域保留目标内容。" : "整块替换：包括透明像素一并覆盖。"}
      </p>

      <div className="tex-grid">
        {panel("target")}
        {panel("source")}
      </div>

      {regions.length > 0 && (
        <>
          <p className="tex-section-title">当前区域（{regions.length}）</p>
          <div className="tex-regions">
            {regions.map((r, i) => (
              <span className="tex-chip" key={i}>
                #{i + 1} {r.x},{r.y} · {r.width}×{r.height}
                <button onClick={() => setRegions((prev) => prev.filter((_, j) => j !== i))} aria-label={`删除区域 ${i + 1}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        </>
      )}

      {operations.length > 0 && (
        <>
          <p className="tex-section-title">已保存草稿操作（{operations.length}）</p>
          {operations.map((op, i) => {
            const src = slot.sources.find((s) => s.id === op.source_id);
            return (
              <div className="tex-op" key={i}>
                <span>
                  #{i + 1} {src?.label ?? op.source_id} · {op.mode === "opaque" ? "仅不透明" : "整块替换"}
                  {op.invert ? " · 反选" : ""} · {op.regions.length} 区域
                </span>
                <span className="tex-op-actions">
                  <Button variant="ghost" size="sm" onClick={() => editOperation(i)}>
                    编辑
                  </Button>
                  <Button variant="ghost" size="sm" icon={<Trash2 size={12} />} onClick={() => removeOperation(i)}>
                    删除
                  </Button>
                </span>
              </div>
            );
          })}
        </>
      )}

      {zoomSrc && <ImageModal src={zoomSrc} onClose={() => setZoomSrc(null)} />}
    </Modal>
  );
}

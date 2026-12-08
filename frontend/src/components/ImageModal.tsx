import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import { Maximize, Minus, Plus, Square, X } from "lucide-react";
import { useApp } from "../state/store";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function ImageModal({ src, onClose }: { src: string; onClose?: () => void }) {
  const { setOverlay } = useApp();
  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [scale, setScale] = useState(1);
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [white, setWhite] = useState(false);
  const [fitMode, setFitMode] = useState(true);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const close = useCallback(() => (onClose ? onClose() : setOverlay(null)), [onClose, setOverlay]);

  const fit = useCallback(
    (w = natural.w, h = natural.h) => {
      const vp = viewportRef.current;
      if (!vp || !w || !h) return 1;
      return clamp(Math.min((vp.clientWidth - 56) / w, (vp.clientHeight - 92) / h), 0.05, 16);
    },
    [natural],
  );

  const onLoad = () => {
    const img = imgRef.current;
    if (!img) return;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    setNatural({ w, h });
    const f = fit(w, h);
    setScale(f);
    setFitMode(true);
  };

  const zoom = useCallback(
    (factor: number) => {
      setScale((s) => clamp(s * factor, 0.05, 64));
      setFitMode(false);
    },
    [],
  );

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1.2 : 0.8);
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, [zoom]);

  useEffect(() => {
    const onResize = () => {
      if (fitMode) setScale(fit());
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [fitMode, fit, close]);

  const onPointerDown = (e: RPointerEvent) => {
    const vp = viewportRef.current;
    if (!vp) return;
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointer */
    }
    dragRef.current = { x: e.clientX, y: e.clientY, left: vp.scrollLeft, top: vp.scrollTop };
    setDragging(true);
  };

  const onPointerMove = (e: RPointerEvent) => {
    const vp = viewportRef.current;
    const d = dragRef.current;
    if (!vp || !d) return;
    vp.scrollLeft = d.left - (e.clientX - d.x);
    vp.scrollTop = d.top - (e.clientY - d.y);
  };

  const onPointerUp = () => {
    dragRef.current = null;
    setDragging(false);
  };

  return createPortal(
    <div className="image-overlay" role="dialog" aria-modal="true" aria-label="图片预览">
      <div className="image-toolbar">
        <button className="icon-btn" onClick={() => zoom(0.8)} aria-label="缩小" title="缩小">
          <Minus size={14} />
        </button>
        <span className="zoom-label">{Math.round(scale * 100)}%</span>
        <button className="icon-btn" onClick={() => zoom(1.25)} aria-label="放大" title="放大">
          <Plus size={14} />
        </button>
        <button
          className={`btn btn-sm ${fitMode ? "btn-primary" : ""}`}
          onClick={() => {
            setScale(fit());
            setFitMode(true);
          }}
        >
          适应
        </button>
        <button
          className={`btn btn-sm ${!fitMode && Math.abs(scale - 1) < 0.01 ? "btn-primary" : ""}`}
          onClick={() => {
            setScale(1);
            setFitMode(false);
          }}
        >
          1:1
        </button>
        <button className={`btn btn-sm ${white ? "btn-primary" : ""}`} onClick={() => setWhite((v) => !v)} aria-pressed={white}>
          <Square size={12} /> 白底
        </button>
      </div>
      <button className="image-close" onClick={close} aria-label="关闭预览">
        <X size={17} />
      </button>
      <div
        className={`image-viewport ${white ? "is-white" : ""}`}
        ref={viewportRef}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <img
          ref={imgRef}
          src={src}
          alt="放大预览"
          className={dragging ? "is-dragging" : ""}
          style={{ width: natural.w ? natural.w * scale : undefined, height: natural.h ? natural.h * scale : undefined }}
          onLoad={onLoad}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={() => {
            if (fitMode) {
              setScale(1);
              setFitMode(false);
            } else {
              setScale(fit());
              setFitMode(true);
            }
          }}
          draggable={false}
        />
      </div>
      <span style={{ position: "absolute", bottom: 12, left: "50%", transform: "translateX(-50%)", color: "var(--faint)", fontSize: 11 }}>
        <Maximize size={10} style={{ verticalAlign: -1, marginRight: 4 }} />
        滚轮缩放 · 拖拽平移 · 双击切换适应/1:1 · Esc 关闭
      </span>
    </div>,
    document.body,
  );
}
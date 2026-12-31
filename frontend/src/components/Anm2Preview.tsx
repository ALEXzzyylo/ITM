import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Pause, Play, StepBack, StepForward, X } from "lucide-react";
import type { Anm2Animation, Anm2Description, Anm2Frame, Source } from "../types";
import { api } from "../lib/api";
import { useApp } from "../state/store";
import { layerColor } from "../lib/labels";
import { IconButton, Spinner } from "./ui";
import { Tip } from "./Badge";

type Tab = "sheets" | "anim" | "regions";

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpFrame(a: Anm2Frame, b: Anm2Frame, t: number): Anm2Frame {
  return {
    ...a,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    scale_x: lerp(a.scale_x, b.scale_x, t),
    scale_y: lerp(a.scale_y, b.scale_y, t),
    rotation: lerp(a.rotation, b.rotation, t),
    shear_x: lerp(a.shear_x, b.shear_x, t),
    shear_y: lerp(a.shear_y, b.shear_y, t),
    alpha: lerp(a.alpha, b.alpha, t),
    crop_x: lerp(a.crop_x, b.crop_x, t),
    crop_y: lerp(a.crop_y, b.crop_y, t),
    width: lerp(a.width, b.width, t),
    height: lerp(a.height, b.height, t),
    pivot_x: lerp(a.pivot_x, b.pivot_x, t),
    pivot_y: lerp(a.pivot_y, b.pivot_y, t),
  };
}

function frameDelay(frame: Anm2Frame) {
  return Math.max(1, frame.delay || 1);
}

interface TrackTiming {
  track: Anm2Animation["tracks"][number];
  starts: number[];
  ticks: number;
}

interface AnimationTimeline {
  tracks: TrackTiming[];
  ticks: number;
}

function buildTimeline(animation: Anm2Animation | null): AnimationTimeline {
  if (!animation) return { tracks: [], ticks: 1 };
  let ticks = 1;
  const tracks = animation.tracks.map((track) => {
    const starts: number[] = [];
    let acc = 0;
    for (const frame of track.frames) {
      starts.push(acc);
      acc += frameDelay(frame);
    }
    ticks = Math.max(ticks, acc);
    return { track, starts, ticks: acc };
  });
  return { tracks, ticks };
}

function animationTickCount(animation: Anm2Animation) {
  return buildTimeline(animation).ticks;
}

function frameAtTick(timing: TrackTiming, tick: number): { index: number; progress: number } {
  const frames = timing.track.frames;
  if (!frames.length) return { index: -1, progress: 0 };
  for (let index = 0; index < frames.length; index += 1) {
    const start = timing.starts[index];
    const duration = frameDelay(frames[index]);
    if (tick < start + duration) return { index, progress: (tick - start) / duration };
  }
  return { index: frames.length - 1, progress: 1 };
}

function animationBounds(animation: Anm2Animation | null) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const track of animation?.tracks ?? []) {
    for (const frame of track.frames) {
      if (!(frame.width > 0 && frame.height > 0)) continue;
      const pivotX = frame.pivot_x;
      const pivotY = frame.pivot_y;
      minX = Math.min(minX, frame.x - pivotX, frame.x + frame.width - pivotX);
      maxX = Math.max(maxX, frame.x - pivotX, frame.x + frame.width - pivotX);
      minY = Math.min(minY, frame.y - pivotY, frame.y + frame.height - pivotY);
      maxY = Math.max(maxY, frame.y - pivotY, frame.y + frame.height - pivotY);
    }
  }
  if (![minX, maxX, minY, maxY].every(Number.isFinite)) {
    minX = -1;
    maxX = 1;
    minY = -1;
    maxY = 1;
  }
  return { minX, maxX, minY, maxY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

export function Anm2Preview({
  source,
  compact = true,
  sheetOverrides,
  initialTab = "anim",
  initialAnimation = "",
  initialSpeed = 0.25,
  initialInterp = false,
  initialWhite = false,
  canvasSize,
  allowExpand = true,
  onZoom,
}: {
  source: Source | null;
  compact?: boolean;
  sheetOverrides?: Record<string, string>;
  initialTab?: Tab;
  initialAnimation?: string;
  initialSpeed?: number;
  initialInterp?: boolean;
  initialWhite?: boolean;
  canvasSize?: number;
  allowExpand?: boolean;
  onZoom?: (src: string) => void;
}) {
  const { openOverlay } = useApp();
  const zoom = onZoom ?? ((src: string) => openOverlay("image", { src }));
  const [desc, setDesc] = useState<Anm2Description | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [animName, setAnimName] = useState(initialAnimation);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(initialSpeed);
  const [frame, setFrame] = useState(0);
  const [interp, setInterp] = useState(initialInterp);
  const [white, setWhite] = useState(initialWhite);
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [highlight, setHighlight] = useState<string | null>(null);
  const [regionSheet, setRegionSheet] = useState("0");
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(0);
  const tickRef = useRef(0);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  const interpRef = useRef(interp);
  const hiddenRef = useRef(hidden);
  const whiteRef = useRef(white);
  const imagesRef = useRef(images);

  playingRef.current = playing;
  speedRef.current = speed;
  interpRef.current = interp;
  hiddenRef.current = hidden;
  whiteRef.current = white;
  imagesRef.current = images;

  const path = source?.anm2_path ?? (source?.file?.toLowerCase().endsWith(".anm2") ? source.file : null);
  const overrideKey = sheetOverrides ? Object.entries(sheetOverrides).map(([k, v]) => `${k}=${v}`).join("|") : "";

  useEffect(() => {
    let disposed = false;
    setDesc(null);
    setFailed(false);
    setFrame(0);
    frameRef.current = 0;
    setExpanded(false);
    setImages({});
    if (!path) return;
    setLoading(true);
    api
      .anm2(path)
      .then((next) => {
        if (disposed) return;
        setDesc(next);
        const preferred =
          initialAnimation && next.animations.some((item) => item.name === initialAnimation) ? initialAnimation : "";
        setAnimName(preferred || next.default_animation || next.animations[0]?.name || "");
        setRegionSheet(next.spritesheets[0]?.id ?? "0");
        const entries = next.spritesheets.map((sheet) => {
          const src = sheetOverrides?.[sheet.id] ?? sheet.path;
          return [sheet.id, src] as const;
        });
        const loaded: Record<string, HTMLImageElement> = {};
        let pending = entries.length;
        if (!pending) setLoading(false);
        for (const [id, src] of entries) {
          const img = new Image();
          img.onload = () => {
            if (disposed) return;
            loaded[id] = img;
            pending -= 1;
            setImages({ ...loaded });
            if (pending <= 0) setLoading(false);
          };
          img.onerror = () => {
            if (disposed) return;
            pending -= 1;
            if (pending <= 0) setLoading(false);
          };
          img.src = api.imageSrc(src);
        }
      })
      .catch(() => {
        if (!disposed) {
          setFailed(true);
          setLoading(false);
        }
      });
    return () => {
      disposed = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, overrideKey]);

  const animation = useMemo(
    () => desc?.animations.find((a) => a.name === animName) ?? desc?.animations[0] ?? null,
    [desc, animName],
  );
  const timeline = useMemo(() => buildTimeline(animation), [animation]);
  const bounds = useMemo(() => animationBounds(animation), [animation]);

  useEffect(() => {
    setFrame(0);
    frameRef.current = 0;
    tickRef.current = 0;
  }, [animation]);

  const size = canvasSize ?? (compact ? 160 : 300);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || tab !== "anim") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let raf = 0;
    let last = performance.now();
    let disposed = false;

    const drawFrame = () => {
      ctx.clearRect(0, 0, size, size);
      if (whiteRef.current) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size, size);
      }
      if (!timeline.tracks.length) return;
      const totalTicks = Math.max(1, timeline.ticks);
      const tick = ((tickRef.current % totalTicks) + totalTicks) % totalTicks;
      const scale = (size * 0.82) / Math.max(bounds.width, bounds.height, 1);
      const offsetX = size / 2 - ((bounds.minX + bounds.maxX) / 2) * scale;
      const offsetY = size / 2 - ((bounds.minY + bounds.maxY) / 2) * scale;
      ctx.imageSmoothingEnabled = false;
      for (const timing of timeline.tracks) {
        const track = timing.track;
        if (hiddenRef.current.has(track.layer_id)) continue;
        const { index, progress } = frameAtTick(timing, tick);
        if (index < 0) continue;
        const base = track.frames[index];
        if (!base || !base.visible) continue;
        let fr = base;
        if (interpRef.current && base.interpolated && index > 0) {
          fr = lerpFrame(track.frames[index - 1], base, Math.min(1, Math.max(0, progress)));
        }
        const layer = desc?.layers.find((l) => l.id === track.layer_id);
        const img = layer ? imagesRef.current[layer.spritesheet_id] : undefined;
        if (!img) continue;
        const pivotX = fr.pivot_x * scale;
        const pivotY = fr.pivot_y * scale;
        const drawW = Math.max(1, fr.width) * scale;
        const drawH = Math.max(1, fr.height) * scale;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, fr.alpha));
        ctx.translate(offsetX + fr.x * scale, offsetY + fr.y * scale);
        ctx.rotate((fr.rotation * Math.PI) / 180);
        ctx.transform(1, Math.tan((fr.shear_y * Math.PI) / 180), Math.tan((fr.shear_x * Math.PI) / 180), 1, 0, 0);
        ctx.scale(fr.scale_x || 1, fr.scale_y || 1);
        ctx.drawImage(img, fr.crop_x, fr.crop_y, Math.max(1, fr.width), Math.max(1, fr.height), -pivotX, -pivotY, drawW, drawH);
        ctx.restore();
      }
    };

    const loop = (now: number) => {
      if (disposed) return;
      const dt = Math.min(250, Math.max(0, now - last));
      last = now;
      if (playingRef.current && timeline.tracks.length) {
        const fps = desc?.fps || 30;
        const totalTicks = Math.max(1, timeline.ticks);
        let next = tickRef.current + (dt / 1000) * fps * speedRef.current;
        next %= totalTicks;
        if (next < 0) next += totalTicks;
        tickRef.current = next;
        const tick = Math.floor(next);
        if (tick !== frameRef.current) {
          frameRef.current = tick;
          setFrame(tick);
        }
      }
      drawFrame();
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    drawFrame();
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [desc, tab, size, animation, timeline, bounds]);

  if (!path) return null;

  if (loading && !desc) {
    return (
      <div className="anm2">
        <div className="anm2-loading">
          <Spinner size={14} /> 解析 ANM2…
        </div>
      </div>
    );
  }

  if (failed || !desc) {
    return (
      <div className="anm2">
        <div className="anm2-error">无法读取该 ANM2，请选择其他来源。</div>
      </div>
    );
  }

  const total = Math.max(1, timeline.ticks);
  const scrubTo = (tick: number) => {
    playingRef.current = false;
    tickRef.current = tick;
    frameRef.current = tick;
    setFrame(tick);
  };
  const sheets = desc.spritesheets;
  const activeSheet = sheets.find((s) => s.id === regionSheet) ?? sheets[0];
  const activeImg = activeSheet ? images[activeSheet.id] : undefined;

  const regionRects =
    tab === "regions" && animation && activeSheet
      ? animation.tracks
          .map((track) => {
            const layerIndex = desc.layers.findIndex((l) => l.id === track.layer_id);
            const layer = desc.layers[layerIndex];
            if (!layer || layer.spritesheet_id !== activeSheet.id) return null;
            const timing = timeline.tracks.find((item) => item.track.layer_id === track.layer_id);
            const frameIndex = timing ? frameAtTick(timing, frame).index : -1;
            const fr = frameIndex >= 0 ? track.frames[frameIndex] : undefined;
            if (!fr || !fr.visible) return null;
            const img = images[activeSheet.id];
            const w = img?.naturalWidth || activeSheet.width || 1;
            const h = img?.naturalHeight || activeSheet.height || 1;
            const anims = desc.animations.filter((a) => a.tracks.some((t) => t.layer_id === layer.id)).map((a) => a.name);
            return {
              layer,
              layerIndex,
              fr,
              style: {
                left: `${(fr.crop_x / w) * 100}%`,
                top: `${(fr.crop_y / h) * 100}%`,
                width: `${(fr.width / w) * 100}%`,
                height: `${(fr.height / h) * 100}%`,
                "--region-color": layerColor(layerIndex),
                "--region-fill": `hsl(${(layerIndex * 67) % 360} 72% 60% / 0.18)`,
              } as CSSProperties,
              title: `${layer.name} · ${anims.join("、")} · ${Math.round(fr.width)}×${Math.round(fr.height)} @ ${Math.round(fr.crop_x)},${Math.round(fr.crop_y)}`,
            };
          })
          .filter(Boolean)
      : [];

  return (
    <>
    <div className="anm2">
      <div className="anm2-tabs" role="tablist" aria-label="ANM2 预览模式">
        {(
          [
            ["sheets", "贴图"],
            ["anim", "动画"],
            ["regions", "区域"],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="anm2-body">
        {tab === "sheets" && (
          <div className="anm2-sheets">
            {sheets.map((sheet) => (
              <img
                key={sheet.id}
                src={api.imageSrc(sheetOverrides?.[sheet.id] ?? sheet.path)}
                alt={`精灵表 ${sheet.id}`}
                className="pixelated"
                onClick={() => zoom(api.imageSrc(sheetOverrides?.[sheet.id] ?? sheet.path))}
              />
            ))}
            {!sheets.length && <span className="anm2-meta">没有精灵表记录。</span>}
          </div>
        )}

        {tab === "anim" && (
          <>
            <div className={`anm2-canvas-wrap ${white ? "is-white" : ""}`}>
              <canvas
                ref={canvasRef}
                style={{ width: size, height: size }}
                aria-label="ANM2 动画预览"
                onDoubleClick={() => allowExpand && setExpanded(true)}
              />
            </div>
            <div className="anm2-controls">
              <IconButton label="上一帧" onClick={() => { setPlaying(false); scrubTo((frame - 1 + total) % total); }}>
                <StepBack size={13} />
              </IconButton>
              <IconButton label={playing ? "暂停" : "播放"} onClick={() => setPlaying((p) => !p)}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
              </IconButton>
              <IconButton label="下一帧" onClick={() => { setPlaying(false); scrubTo((frame + 1) % total); }}>
                <StepForward size={13} />
              </IconButton>
              <div className="anm2-speed" role="group" aria-label="播放速度">
                {[0.25, 0.5, 1].map((s) => (
                  <button key={s} className={speed === s ? "is-on" : ""} onClick={() => setSpeed(s)}>
                    {s}×
                  </button>
                ))}
              </div>
              {!compact && (
                <input
                  className="anm2-frame-slider"
                  type="range"
                  min={0}
                  max={total - 1}
                  value={frame}
                  onChange={(e) => {
                    setPlaying(false);
                    scrubTo(Number(e.target.value));
                  }}
                  aria-label="动画帧"
                />
              )}
            </div>
            <div className="anm2-controls">
              <select value={animName} onChange={(e) => setAnimName(e.target.value)} aria-label="动画">
                {desc.animations.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name} · {animationTickCount(a)} 帧
                  </option>
                ))}
              </select>
              <Tip text="仅预览：默认逐帧；点击可切换为 ANM2 插值预览。">
                <button className={`btn btn-sm ${interp ? "btn-primary" : ""}`} onClick={() => setInterp((v) => !v)} aria-pressed={interp}>
                  {interp ? "插值" : "逐帧"}
                </button>
              </Tip>
              <button className={`btn btn-sm ${white ? "btn-primary" : ""}`} onClick={() => setWhite((v) => !v)} aria-pressed={white}>
                白底
              </button>
              {allowExpand && (
                <IconButton label="放大预览" onClick={() => setExpanded(true)}>
                  <Maximize2 size={13} />
                </IconButton>
              )}
              <span className="anm2-meta">
                {frame + 1}/{total} · {desc.fps}fps
              </span>
            </div>
          </>
        )}

        {tab === "regions" && (
          <div className="anm2-regions">
            {sheets.length > 1 && (
              <select value={regionSheet} onChange={(e) => setRegionSheet(e.target.value)} aria-label="精灵表" style={{ height: 26, fontSize: 11.5 }}>
                {sheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    表 {s.id} · {s.logical.split("/").pop()}
                  </option>
                ))}
              </select>
            )}
            <div className="region-legend">
              {desc.layers.map((layer, i) => {
                const off = hidden.has(layer.id);
                const anims = desc.animations.filter((a) => a.tracks.some((t) => t.layer_id === layer.id)).length;
                return (
                  <Tip key={layer.id} text="悬停高亮，点击隐藏/显示该图层。">
                    <button
                      className={`region-legend-row ${off ? "is-off" : ""}`}
                      onPointerEnter={() => setHighlight(layer.id)}
                      onPointerLeave={() => setHighlight(null)}
                      onClick={() =>
                        setHidden((prev) => {
                          const next = new Set(prev);
                          if (next.has(layer.id)) next.delete(layer.id);
                          else next.add(layer.id);
                          return next;
                        })
                      }
                      aria-pressed={!off}
                    >
                      <i className="region-swatch" style={{ background: layerColor(i) }} />
                      <span className="region-name">{layer.name}</span>
                      <span className="region-meta">表 {layer.spritesheet_id} · {anims} 动画</span>
                    </button>
                  </Tip>
                );
              })}
            </div>
            {activeImg && (
              <div className="region-sheet">
                <img src={activeImg.src} alt={`精灵表 ${activeSheet?.id}`} />
                {regionRects.map((r) => {
                  const rect = r!;
                  if (hidden.has(rect.layer.id)) return null;
                  return (
                    <div
                      key={rect.layer.id}
                      className={`region-rect ${highlight === rect.layer.id ? "is-highlight" : ""}`}
                      style={rect.style}
                      title={rect.title}
                    />
                  );
                })}
              </div>
            )}
            <p className="region-note">按当前动画帧的裁切矩形着色；坐标为精灵表像素。</p>
          </div>
        )}
      </div>
    </div>
    {expanded &&
      allowExpand &&
      createPortal(
        <div
          className="anim-zoom-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="动画放大预览"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setExpanded(false);
          }}
        >
          <div className="anim-zoom-panel">
            <button className="anim-zoom-close" onClick={() => setExpanded(false)} aria-label="关闭放大预览">
              <X size={16} />
            </button>
            <Anm2Preview
              source={source}
              compact={false}
              canvasSize={520}
              sheetOverrides={sheetOverrides}
              initialTab="anim"
              initialAnimation={animName}
              initialSpeed={speed}
              initialInterp={interp}
              initialWhite={white}
              allowExpand={false}
              onZoom={onZoom}
            />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
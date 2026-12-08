import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Pause, Play, StepBack, StepForward } from "lucide-react";
import type { Anm2Description, Anm2Frame, Source } from "../types";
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

export function Anm2Preview({
  source,
  compact = true,
  sheetOverrides,
  initialTab = "anim",
  onZoom,
}: {
  source: Source | null;
  compact?: boolean;
  sheetOverrides?: Record<string, string>;
  initialTab?: Tab;
  onZoom?: (src: string) => void;
}) {
  const { openOverlay } = useApp();
  const zoom = onZoom ?? ((src: string) => openOverlay("image", { src }));
  const [desc, setDesc] = useState<Anm2Description | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [animName, setAnimName] = useState("");
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [frame, setFrame] = useState(0);
  const [interp, setInterp] = useState(false);
  const [white, setWhite] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [highlight, setHighlight] = useState<string | null>(null);
  const [regionSheet, setRegionSheet] = useState("0");
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(0);
  const fracRef = useRef(0);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  const interpRef = useRef(interp);
  const hiddenRef = useRef(hidden);
  const whiteRef = useRef(white);
  const imagesRef = useRef(images);
  const animRef = useRef<Anm2Description["animations"][number] | null>(null);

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
    setImages({});
    if (!path) return;
    setLoading(true);
    api
      .anm2(path)
      .then((next) => {
        if (disposed) return;
        setDesc(next);
        setAnimName(next.default_animation || next.animations[0]?.name || "");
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

  useEffect(() => {
    animRef.current = animation;
    setFrame(0);
    frameRef.current = 0;
    fracRef.current = 0;
  }, [animation]);

  useEffect(() => {
    frameRef.current = frame;
  }, [frame]);

  const size = compact ? 160 : 300;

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
    let acc = 0;
    let runId = 0;
    const myRun = ++runId;

    const drawFrame = (f: number, frac: number) => {
      const current = animRef.current;
      ctx.clearRect(0, 0, size, size);
      if (whiteRef.current) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size, size);
      }
      if (!current) return;
      const n = Math.max(1, current.frame_num);
      const fi = ((f % n) + n) % n;
      ctx.imageSmoothingEnabled = false;
      for (const track of current.tracks) {
        if (hiddenRef.current.has(track.layer_id)) continue;
        const base = track.frames[Math.min(fi, track.frames.length - 1)];
        if (!base || !base.visible) continue;
        let fr = base;
        if (interpRef.current && base.interpolated && track.frames.length > 1) {
          const next = track.frames[(fi + 1) % track.frames.length];
          fr = lerpFrame(base, next, frac);
        }
        const layer = desc?.layers.find((l) => l.id === track.layer_id);
        const img = imagesRef.current[layer?.spritesheet_id ?? "0"] ?? imagesRef.current["0"];
        if (!img) continue;
        const scale = Math.min(24, (size * 0.82) / Math.max(fr.width, fr.height, 1));
        const drawW = fr.width * scale;
        const drawH = fr.height * scale;
        const offsetX = (fr.width / 2 - fr.pivot_x) * scale;
        const offsetY = (fr.height / 2 - fr.pivot_y) * scale;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, fr.alpha));
        ctx.translate(size / 2 + offsetX + fr.x * scale, size / 2 + offsetY + fr.y * scale);
        ctx.rotate((fr.rotation * Math.PI) / 180);
        ctx.scale(fr.scale_x || 1, fr.scale_y || 1);
        ctx.drawImage(img, fr.crop_x, fr.crop_y, Math.max(1, fr.width), Math.max(1, fr.height), -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }
    };

    const loop = (now: number) => {
      if (myRun !== runId) return;
      const current = animRef.current;
      if (playingRef.current && current) {
        const fps = (desc?.fps || 30) * speedRef.current;
        const delay = Math.max(1, current.tracks[0]?.frames[frameRef.current]?.delay ?? 1);
        const frameMs = (1000 / fps) * delay;
        acc += now - last;
        if (acc >= frameMs) {
          const steps = Math.floor(acc / frameMs);
          acc %= frameMs;
          const n = Math.max(1, current.frame_num);
          const next = frameRef.current + steps;
          const wrapped = current.loop ? next % n : Math.min(n - 1, next);
          frameRef.current = wrapped;
          setFrame(wrapped);
        }
        fracRef.current = Math.min(1, acc / frameMs);
      }
      last = now;
      drawFrame(frameRef.current, fracRef.current);
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    drawFrame(frameRef.current, 0);
    return () => {
      runId += 1;
      cancelAnimationFrame(raf);
    };
  }, [desc, tab, size, animation]);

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

  const total = Math.max(1, animation?.frame_num ?? 1);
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
            const fr = track.frames[Math.min(frame, track.frames.length - 1)];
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
              <canvas ref={canvasRef} style={{ width: size, height: size }} aria-label="ANM2 动画预览" />
            </div>
            <div className="anm2-controls">
              <IconButton label="上一帧" onClick={() => { setPlaying(false); setFrame((f) => (f - 1 + total) % total); }}>
                <StepBack size={13} />
              </IconButton>
              <IconButton label={playing ? "暂停" : "播放"} onClick={() => setPlaying((p) => !p)}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
              </IconButton>
              <IconButton label="下一帧" onClick={() => { setPlaying(false); setFrame((f) => (f + 1) % total); }}>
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
                    setFrame(Number(e.target.value));
                  }}
                  aria-label="动画帧"
                />
              )}
            </div>
            <div className="anm2-controls">
              <select value={animName} onChange={(e) => setAnimName(e.target.value)} aria-label="动画">
                {desc.animations.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name} · {a.frame_num} 帧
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
  );
}
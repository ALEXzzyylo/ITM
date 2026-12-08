import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useApp } from "../state/store";
import { Tip } from "./Badge";
import { Count } from "./ui";

export function StatsBar() {
  const { counts, stats, groups, resetFilters } = useApp();
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  const pct = counts.slots ? Math.round((counts.selected / counts.slots) * 100) : 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const details: [string, number | string][] = [
    ["Mod 目录", stats.mod_dirs ?? 0],
    ["视觉文件", stats.visual_files ?? 0],
    ["备份视觉文件", stats.backup_visual_files ?? 0],
    ["资源槽", stats.conflict_paths ?? 0],
    ["分组", stats.conflict_groups ?? 0],
    ["来源选项", stats.source_options ?? 0],
    ["仅原版差异", stats.vanilla_only_paths ?? 0],
    ["备份回退", stats.backup_only_paths ?? 0],
    ["备份对比", stats.backup_compare_paths ?? 0],
    ["大小写变体", stats.case_variant_paths ?? 0],
    ["编号副本文件", stats.copy_suffix_files ?? 0],
    ["冗余副本槽", stats.redundant_paths ?? 0],
    ["同内容冲突", stats.same_content_conflicts ?? 0],
    ["依赖错误", stats.anm2_dependency_errors ?? 0],
    ["混搭提示", stats.anm2_dependency_mixes ?? 0],
    ["结构差异", stats.anm2_structure_diffs ?? 0],
    ["裁切提示", stats.anm2_crop_hints ?? 0],
    ["本次解析文件", stats.files_scanned ?? 0],
    ["复用缓存文件", stats.files_reused ?? 0],
  ];

  return (
    <section className="statsbar" aria-label="冲突统计" ref={popRef}>
      <div className="stats-items">
        <span className={`stat ${pct === 100 ? "is-good" : ""}`}>
          <b><Count value={counts.selected} /></b>
          <span>/ {counts.slots} 已选</span>
        </span>
        <Tip text="点击清除搜索和筛选，回到默认待处理视图。">
          <button className="stat-link" onClick={resetFilters}>
            <b><Count value={counts.real} /></b>
            <span>真实冲突</span>
          </button>
        </Tip>
        <span className="stat">
          <b><Count value={groups.length} /></b>
          <span>分组</span>
        </span>
        {counts.errorSlots > 0 && (
          <span className="stat is-bad">
            <b><Count value={counts.errorSlots} /></b>
            <span>阻止</span>
          </span>
        )}
        {counts.warningSlots > 0 && (
          <span className="stat is-warn">
            <b><Count value={counts.warningSlots} /></b>
            <span>提示</span>
          </span>
        )}
        {counts.pendingEdits > 0 && (
          <span className="stat">
            <b><Count value={counts.pendingEdits} /></b>
            <span>待应用编辑</span>
          </span>
        )}
      </div>

      <div className="stats-progress">
        <div className={`progress-track ${pct === 100 ? "is-complete" : ""}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="选择进度">
          <span style={{ width: `${pct}%` }} />
        </div>
        <span><Count value={pct} />%</span>
      </div>

      <button className="stats-detail-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        详情
        <ChevronDown size={12} style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform 140ms" }} />
      </button>

      {open && (
        <div className="stats-pop">
          {details.map(([label, value]) => (
            <span className="stats-pop-item" key={label}>
              {label}
              <b>{typeof value === "number" ? value.toLocaleString("en-US") : value}</b>
            </span>
          ))}
          {(stats.mod_order?.length ?? 0) > 0 && (
            <div className="stats-pop-order">
              <span>加载顺序</span>
              {stats.mod_order!.map((mod, i) => (
                <span className="order-chip" key={mod}>
                  {i + 1}. {mod}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
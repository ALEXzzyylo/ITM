import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { useApp, REAL_CONFLICTS, ALL_TYPES } from "../state/store";
import type { ConflictType, Filters } from "../types";
import { FilterPanel } from "./FilterPanel";
import { Badge } from "./Badge";
import { Count, Kbd, ScrollText } from "./ui";

interface ViewDef {
  id: string;
  label: string;
  types: ConflictType[];
  hideSameContent: boolean;
}

const VIEWS: ViewDef[] = [
  { id: "pending", label: "待处理", types: [...REAL_CONFLICTS], hideSameContent: true },
  { id: "all", label: "全部", types: [...ALL_TYPES], hideSameContent: false },
  { id: "backup", label: "备份项", types: ["backup_only", "backup_compare"], hideSameContent: true },
  { id: "redundant", label: "冗余", types: ["redundant_copies"], hideSameContent: true },
];

function sameTypes(a: ConflictType[], b: ConflictType[]) {
  return a.length === b.length && a.every((t) => b.includes(t));
}

function viewOf(filters: Filters): ViewDef | null {
  return (
    VIEWS.find(
      (v) =>
        sameTypes(v.types, filters.types) &&
        v.hideSameContent === filters.hideSameContent &&
        !filters.category &&
        !filters.compat &&
        !filters.onlySelected &&
        !filters.onlyUnselected,
    ) ?? null
  );
}

function countFor(groups: ReturnType<typeof useApp>["groups"], v: ViewDef) {
  let n = 0;
  for (const g of groups)
    for (const s of g.slots) {
      if (v.hideSameContent && s.same_content_only) continue;
      if (!v.types.includes(s.conflict_type)) continue;
      n += 1;
    }
  return n;
}

export function Sidebar() {
  const { filters, setFilters, resetFilters, filtered, groups, activeGroupKey, setActiveGroup, selections, anm2Edits, textureEdits } = useApp();
  const [filterOpen, setFilterOpen] = useState(() => new URLSearchParams(window.location.search).get("filter") === "1");
  const filterRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "Escape" && filterOpen) setFilterOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filterOpen]);

  useEffect(() => {
    if (!activeGroupKey || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-group="${CSS.escape(activeGroupKey)}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeGroupKey]);

  const activeView = viewOf(filters);
  const viewCounts = useMemo(() => VIEWS.map((v) => countFor(groups, v)), [groups]);

  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.query) chips.push({ key: "q", label: `“${filters.query}”`, clear: () => setFilters({ query: "" }) });
  if (filters.category) chips.push({ key: "cat", label: filters.category, clear: () => setFilters({ category: "" }) });
  if (filters.compat)
    chips.push({
      key: "compat",
      label: { selected_issues: "选择有问题", structure_diff: "结构差异", dependency_error: "依赖错误", dependency_warning: "混搭提示", crop_warning: "裁切提示" }[filters.compat] ?? filters.compat,
      clear: () => setFilters({ compat: "" }),
    });
  if (filters.onlyUnselected) chips.push({ key: "unsel", label: "只看未选", clear: () => setFilters({ onlyUnselected: false }) });
  if (filters.onlySelected) chips.push({ key: "sel", label: "只看已选", clear: () => setFilters({ onlySelected: false }) });
  if (!filters.hideSameContent) chips.push({ key: "same", label: "含同内容", clear: () => setFilters({ hideSameContent: true }) });
  if (!activeView && filters.types.length) chips.push({ key: "types", label: `类型 ${filters.types.length}`, clear: () => setFilters({ types: [...REAL_CONFLICTS] }) });

  const activeFilterCount = chips.length;

  return (
    <aside className="sidebar" aria-label="冲突分组">
      <div className="sidebar-tools">
        <div className="search-shell">
          <Search size={14} aria-hidden="true" />
          <input
            ref={searchRef}
            id="global-search"
            type="search"
            value={filters.query}
            onChange={(e) => setFilters({ query: e.target.value })}
            placeholder="搜索角色、道具、路径…"
            aria-label="搜索资源"
            autoComplete="off"
          />
          {filters.query ? (
            <button className="search-clear" onClick={() => setFilters({ query: "" })} aria-label="清除搜索">
              <X size={12} />
            </button>
          ) : (
            <span className="search-hint">
              <Kbd>/</Kbd>
            </span>
          )}
        </div>

        <div className="views-scroll">
          <div className="views" role="tablist" aria-label="视图">
            {VIEWS.map((v, i) => (
              <button
                key={v.id}
                role="tab"
                aria-selected={activeView?.id === v.id}
                className={`view-btn ${activeView?.id === v.id ? "is-on" : ""}`}
                onClick={() =>
                  setFilters({ types: [...v.types], hideSameContent: v.hideSameContent, category: "", compat: "", onlySelected: false, onlyUnselected: false })
                }
              >
                {activeView?.id === v.id && !reduced && <motion.span layoutId="view-hl" className="view-hl" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <ScrollText text={v.label} className="view-label" />
                <em>
                  <Count value={viewCounts[i]} />
                </em>
              </button>
            ))}
          </div>
        </div>

        {chips.length > 0 && (
          <motion.div className="chip-row" initial={reduced ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.16 }}>
              {chips.map((c) => (
                <motion.button
                  key={c.key}
                  className="fchip"
                  initial={reduced ? false : { opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  onClick={c.clear}
                  title={`移除筛选：${c.label}`}
                >
                  {c.label}
                  <X size={11} />
                </motion.button>
              ))}
              {chips.length > 1 && (
                <button className="fchip fchip-clear" onClick={resetFilters}>
                  清除全部
                </button>
              )}
          </motion.div>
        )}

        <div className="filter-row">
          <div className="filter-anchor" ref={filterRef}>
            <button className={`filter-btn ${filterOpen ? "is-open" : ""}`} onClick={() => setFilterOpen((v) => !v)} aria-expanded={filterOpen} aria-haspopup="dialog">
              <SlidersHorizontal size={13} />
              条件
              {activeFilterCount > 0 && <span className="filter-count">{activeFilterCount}</span>}
            </button>
            {filterOpen && <FilterPanel onClose={() => setFilterOpen(false)} />}
          </div>
          {activeFilterCount > 0 && (
            <button className="icon-btn" onClick={resetFilters} title="重置筛选" aria-label="重置筛选">
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="group-list" ref={listRef}>
        {filtered.map((group) => {
          const selected = group.slots.filter((s) => selections[s.path]).length;
          const complete = selected === group.slots.length && selected > 0;
          const pending = group.slots.some((s) => anm2Edits[s.path] || textureEdits[s.path]);
          const active = activeGroupKey === group.group_key;
          return (
            <button
              key={group.group_key}
              data-group={group.group_key}
              className={`group-row ${active ? "is-active" : ""} ${complete ? "is-complete" : ""} ${selected > 0 && !complete ? "has-selection" : ""}`}
              onClick={() => setActiveGroup(group.group_key)}
              aria-current={active ? "true" : undefined}
            >
              {active && !reduced && <motion.span layoutId="group-hl" className="row-hl" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <span className="group-title">
                <span data-i18n-skip>{group.title}</span>
                {pending && <Badge tone="violet" hint="该组有编辑草稿，应用/导出时写入。">待应用</Badge>}
              </span>
              <span className="group-meta">
                {group.category} · {group.slots.length} 个资源槽
              </span>
              <span className="group-state">
                {complete ? "✓ 全部已选" : selected > 0 ? `已选 ${selected}/${group.slots.length}` : "未选择"}
              </span>
            </button>
          );
        })}
        {!filtered.length && (
          <div className="groups-empty">
            <span>{groups.length ? "筛选后没有匹配的分组。" : "尚未扫描，或没有冲突资源。"}</span>
            {groups.length > 0 && (
              <button className="btn btn-sm" onClick={resetFilters}>
                重置筛选
              </button>
            )}
          </div>
        )}
        {filtered.length > 0 && filtered.length < groups.length && (
          <div className="groups-more">
            <span>+{groups.length - filtered.length} 个分组被筛选隐藏</span>
            <button onClick={resetFilters}>显示全部</button>
          </div>
        )}
      </div>
    </aside>
  );
}

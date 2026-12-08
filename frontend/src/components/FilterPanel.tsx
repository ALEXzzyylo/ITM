import { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import type { ConflictType } from "../types";
import { useApp, ALL_TYPES } from "../state/store";
import { CONFLICT_LABEL } from "../lib/labels";
import { Button, InfoDot } from "./ui";

const COMPAT_LABEL: Record<string, string> = {
  selected_issues: "选择有问题",
  structure_diff: "结构差异",
  dependency_error: "依赖错误",
  dependency_warning: "混搭提示",
  crop_warning: "裁切提示",
};

/** One row: a glyph that tells multi from single, a label, a proportion bar, a count. */
function Row({
  multi,
  checked,
  label,
  count,
  max,
  hint,
  onChange,
}: {
  multi: boolean;
  checked: boolean;
  label: string;
  count: number;
  max: number;
  hint?: string;
  onChange: () => void;
}) {
  return (
    <label className="facet-row" title={hint ?? label}>
      <input type={multi ? "checkbox" : "radio"} checked={checked} onChange={onChange} />
      <span className="fname">{label}</span>
      <span className="fbar" style={{ "--f": count / max } as React.CSSProperties} />
      <span className="fcount">{count}</span>
    </label>
  );
}

export function FilterPanel({ onClose }: { onClose: () => void }) {
  const { filters, setFilters, resetFilters, categories, counts, groups, selections } = useApp();

  // One pass over the index: how many slots survive every facet except the one being counted.
  const stats = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    const byType = {} as Record<ConflictType, number>;
    for (const t of ALL_TYPES) byType[t] = 0;
    const byCategory: Record<string, number> = {};
    const byCompat: Record<string, number> = {};
    for (const k of Object.keys(COMPAT_LABEL)) byCompat[k] = 0;

    for (const g of groups) {
      for (const s of g.slots) {
        if (filters.hideSameContent && s.same_content_only) continue;
        if (filters.onlySelected && !selections[s.path]) continue;
        if (filters.onlyUnselected && selections[s.path]) continue;
        if (q) {
          const hay = `${g.title} ${g.group_key} ${s.path} ${s.kind} ${s.display_name} ${s.sources.map((x) => x.label).join(" ")}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        const source = s.sources.find((x) => x.id === selections[s.path]);
        const issues = source?.dependency_issues ?? [];
        const missing = source?.structure_diff?.missing_layers?.length ?? 0;
        const isErr = issues.some((i) => i.code === "missing_dependency" || i.code === "missing_spritesheet");
        const isWarn = issues.some((i) => i.code !== "missing_dependency" && i.code !== "missing_spritesheet");
        const isCrop = issues.some((i) => i.code === "crop");

        if (!filters.category || g.category === filters.category) byType[s.conflict_type] += 1;
        if (!filters.types.length || filters.types.includes(s.conflict_type)) {
          byCategory[g.category] = (byCategory[g.category] ?? 0) + 1;
          if (!filters.compat) {
            if (issues.length || missing) byCompat.selected_issues += 1;
            if (missing) byCompat.structure_diff += 1;
            if (isErr) byCompat.dependency_error += 1;
            if (isWarn) byCompat.dependency_warning += 1;
            if (isCrop) byCompat.crop_warning += 1;
          }
        }
      }
    }
    return { byType, byCategory, byCompat };
  }, [groups, selections, filters]);

  const maxType = Math.max(1, ...Object.values(stats.byType));
  const maxCompat = Math.max(1, ...Object.values(stats.byCompat));
  const maxCategory = Math.max(1, ...Object.values(stats.byCategory));

  const toggleType = (type: ConflictType) => {
    const has = filters.types.includes(type);
    setFilters({ types: has ? filters.types.filter((t) => t !== type) : [...filters.types, type] });
  };

  return (
    <div className="filter-pop facet" role="dialog" aria-label="筛选条件">
      <div className="filter-label">
        <span>
          条件 · 显示 <b>{counts.visible}</b> 槽
        </span>
        <Button variant="ghost" size="sm" icon={<RotateCcw size={12} />} onClick={resetFilters}>
          重置
        </Button>
      </div>

      <div className="facet-grid">
        <section className="facet-col">
          <h4>
            冲突类型
            <small>多选</small>
          </h4>
          {ALL_TYPES.map((t) => (
            <Row
              key={t}
              multi
              checked={filters.types.includes(t)}
              label={CONFLICT_LABEL[t]}
              hint={CONFLICT_LABEL[t]}
              count={stats.byType[t]}
              max={maxType}
              onChange={() => toggleType(t)}
            />
          ))}
        </section>

        <section className="facet-col">
          <h4>
            兼容性
            <small>单选</small>
          </h4>
          <Row multi={false} checked={!filters.compat} label="全部" count={counts.visible} max={Math.max(1, counts.visible)} onChange={() => setFilters({ compat: "" })} />
          {Object.entries(COMPAT_LABEL).map(([v, l]) => (
            <Row
              key={v}
              multi={false}
              checked={filters.compat === v}
              label={l}
              count={stats.byCompat[v]}
              max={maxCompat}
              onChange={() => setFilters({ compat: filters.compat === v ? "" : v })}
            />
          ))}
        </section>

        <section className="facet-col">
          <h4>
            分类
            <small>单选</small>
          </h4>
          <div className="facet-scroll">
            <Row multi={false} checked={!filters.category} label="全部" count={counts.visible} max={Math.max(1, counts.visible)} onChange={() => setFilters({ category: "" })} />
            {categories.map((c) => (
              <Row
                key={c}
                multi={false}
                checked={filters.category === c}
                label={c}
                count={stats.byCategory[c] ?? 0}
                max={maxCategory}
                onChange={() => setFilters({ category: filters.category === c ? "" : c })}
              />
            ))}
          </div>

          <h4>
            状态
            <small>多选</small>
          </h4>
          <Row
            multi
            checked={filters.onlyUnselected}
            label="只看未选"
            count={0}
            max={1}
            onChange={() => setFilters({ onlyUnselected: !filters.onlyUnselected, onlySelected: false })}
          />
          <Row
            multi
            checked={filters.onlySelected}
            label="只看已选"
            count={0}
            max={1}
            onChange={() => setFilters({ onlySelected: !filters.onlySelected, onlyUnselected: false })}
          />
          <label className="facet-row" title="多个 Mod 正式文件哈希相同、仅路径不同的重复项；可在设置中一键自动合并。">
            <input type="checkbox" checked={filters.hideSameContent} onChange={() => setFilters({ hideSameContent: !filters.hideSameContent })} />
            <span className="fname">隐藏同内容</span>
            <InfoDot hint="多个 Mod 正式文件哈希相同、仅路径不同的重复项；可在设置中一键自动合并。" />
          </label>
        </section>
      </div>

      <div className="filter-foot">
        <span className="muted" style={{ fontSize: 11.5, alignSelf: "center" }}>底条 = 该条件覆盖的槽位数</span>
        <Button variant="primary" size="sm" onClick={onClose}>
          完成
        </Button>
      </div>
    </div>
  );
}

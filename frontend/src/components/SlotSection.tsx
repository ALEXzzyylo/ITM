import { useState } from "react";
import { AlertTriangle, ChevronRight, Copy, Layers3, Link2, Scissors, Wand2, X } from "lucide-react";
import type { Slot } from "../types";
import { useApp } from "../state/store";
import { basename, isErrorIssue, issueInfo, slotBadges } from "../lib/labels";
import { Badge, BadgeRow } from "./Badge";
import { Kinetic } from "./Kinetic";
import { SourceCard } from "./SourceCard";
import { MixEditor, MixResult } from "./MixPanel";
import { Button, IconButton } from "./ui";

const INFO_CODES = ["cross_mod_dependency", "dependency_mix", "crop_out_of_bounds", "crop", "structure_diff"];

export function SlotSection({ slot }: { slot: Slot }) {
  const { selections, mixes, anm2Edits, textureEdits, clearSlot, jumpToSlot, openEditor, notify, activeSlot } = useApp();
  const [mixMode, setMixMode] = useState(false);
  const active = activeSlot?.path === slot.path;

  const selectedId = selections[slot.path];
  const isMixed = selectedId === "__mix_anm2__";
  const selectedSource = isMixed
    ? slot.sources.find((s) => s.id === mixes[slot.path]?.base_source_id)
    : slot.sources.find((s) => s.id === selectedId);
  const isAnimation = slot.kind.toLowerCase().includes("animation") || /\.anm2$/i.test(slot.path);
  const isPng = /\.png$/i.test(slot.path);
  const hasEdit = !!anm2Edits[slot.path] || !!textureEdits[slot.path];

  const issues = selectedSource?.dependency_issues ?? [];
  const errors = issues.filter((i) => isErrorIssue(i.code));
  const infos = issues.filter((i) => INFO_CODES.includes(i.code));
  const warnings = issues.filter((i) => !isErrorIssue(i.code) && !INFO_CODES.includes(i.code));
  const structureMissing = selectedSource?.structure_diff?.missing_layers ?? [];
  const candidateIssues = slot.sources.filter(
    (s) => s.id !== selectedSource?.id && s.dependency_issues?.some((i) => isErrorIssue(i.code)),
  );

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(slot.path);
      notify("逻辑路径已复制。", "success");
    } catch {
      notify("无法访问剪贴板。", "danger");
    }
  };

  const badges = slotBadges(slot, { mixed: isMixed, anm2Edit: !!anm2Edits[slot.path], textureEdit: !!textureEdits[slot.path] });

  return (
    <section className={`slot-section ${active ? "is-active" : ""}`} id={`slot-${encodeURIComponent(slot.path)}`} data-slot={slot.path}>
      <header className="slot-head">
        <div style={{ minWidth: 0 }}>
          <div className="slot-badges">
            <Badge tone="gray">{slot.kind}</Badge>
            <BadgeRow specs={badges} />
          </div>
          <h3 className="slot-title">
            {active ? <Kinetic key={slot.path} text={slot.display_name} /> : slot.display_name}
          </h3>
          <div className="slot-path">
            <code>{slot.path}</code>
            <IconButton label="复制路径" onClick={copyPath} style={{ width: 22, height: 22 }}>
              <Copy size={11} />
            </IconButton>
          </div>
        </div>
        <div className="slot-head-actions">
          {(selectedId || isMixed) && (
            <Button variant="ghost" size="sm" icon={<X size={12} />} onClick={() => clearSlot(slot.path)}>
              清除选择
            </Button>
          )}
        </div>
      </header>

      {errors.length > 0 && (
        <div className="compat-panel is-error">
          <span className="compat-head">
            <AlertTriangle size={13} /> 当前选择存在依赖错误，会阻止应用/导出
          </span>
          {errors.map((i) => (
            <span className="compat-item" key={i.code}>
              {issueInfo(i.code).title}：{i.message}
            </span>
          ))}
          <span className="compat-advice">{issueInfo(errors[0].code).advice}</span>
        </div>
      )}

      {errors.length === 0 && (warnings.length > 0 || structureMissing.length > 0) && (
        <div className="compat-panel">
          <span className="compat-head">
            <AlertTriangle size={13} /> 当前选择需要注意
          </span>
          {warnings.map((i) => (
            <span className="compat-item" key={i.code}>
              {issueInfo(i.code).title}：{i.message}
            </span>
          ))}
          {structureMissing.length > 0 && (
            <span className="compat-item">结构差异：缺少图层 {structureMissing.join("、")}。</span>
          )}
          <span className="compat-advice">{issueInfo(warnings[0]?.code ?? "structure_diff").advice}</span>
        </div>
      )}

      {errors.length === 0 && warnings.length === 0 && infos.length > 0 && (
        <details className="compat-fold">
          <summary>
            <ChevronRight size={12} /> 低风险兼容性提示（{infos.length}）
          </summary>
          <div className="compat-fold-body">
            {infos.map((i) => (
              <span key={i.code}>
                {issueInfo(i.code).title}：{i.message} {issueInfo(i.code).advice}
              </span>
            ))}
          </div>
        </details>
      )}

      {candidateIssues.length > 0 && (
        <details className="compat-fold">
          <summary>
            <ChevronRight size={12} /> 候选来源存在依赖问题（{candidateIssues.length}）
          </summary>
          <div className="compat-fold-body">
            {candidateIssues.map((s) => (
              <span key={s.id}>
                {s.label}：{s.dependency_issues.map((i) => i.message).join("；")}
              </span>
            ))}
          </div>
        </details>
      )}

      {(slot.related_paths?.length ?? 0) > 0 && (
        <div className="related-box">
          <span className="related-head">
            <Link2 size={12} /> 关联资源
          </span>
          <div className="related-chips">
            {slot.related_paths!.map((p) => (
              <button key={p} className="path-chip" onClick={() => jumpToSlot(p)} title={p}>
                {basename(p)}
              </button>
            ))}
          </div>
        </div>
      )}

      {(slot.naming_variants?.length ?? 0) > 0 && (
        <div className="related-box">
          <span className="related-head">
            <Link2 size={12} /> 命名变体（大小写 / 空格差异）
          </span>
          <div className="related-chips">
            {slot.naming_variants!.map((p) => (
              <button key={p} className="path-chip" onClick={() => jumpToSlot(p)} title={p}>
                {basename(p)}
              </button>
            ))}
          </div>
          {(slot.naming_references?.length ?? 0) > 0 && (
            <p className="variants-note">
              引用这些变体的生效 ANM2：{slot.naming_references!.map((r) => `${r.mod} / ${basename(r.anm2)}`).join("；")}
            </p>
          )}
          <p className="variants-note">不会自动合并、改名或删除变体文件；请确认游戏内引用后再裁决。</p>
        </div>
      )}

      {!mixMode && (
        <div className="source-grid" role="radiogroup" aria-label={`${slot.display_name} 来源`}>
          {slot.sources.map((source, index) => (
            <SourceCard key={source.id} slot={slot} source={source} index={index} />
          ))}
        </div>
      )}

      {isMixed && !mixMode && <MixResult slot={slot} onEdit={() => setMixMode(true)} />}
      {mixMode && <MixEditor slot={slot} onClose={() => setMixMode(false)} />}

      <div className="slot-tools">
        {isAnimation && !isMixed && !mixMode && (
          <Button variant="ghost" size="sm" icon={<Layers3 size={13} />} onClick={() => setMixMode(true)}>
            混搭精灵表
          </Button>
        )}
        {isAnimation && (
          <Button
            variant={anm2Edits[slot.path] ? "primary" : "outline"}
            size="sm"
            icon={<Wand2 size={13} />}
            onClick={() => openEditor("anm2edit", slot.path)}
          >
            {anm2Edits[slot.path] ? `图层编辑 · ${anm2Edits[slot.path].operations.length} 项草稿` : "ANM2 图层编辑"}
          </Button>
        )}
        {isPng && (
          <Button
            variant={textureEdits[slot.path] ? "primary" : "outline"}
            size="sm"
            icon={<Scissors size={13} />}
            onClick={() => openEditor("textureedit", slot.path)}
          >
            {textureEdits[slot.path] ? `贴图编辑 · ${textureEdits[slot.path].operations.length} 项草稿` : "贴图区域编辑"}
          </Button>
        )}
        {hasEdit && <Badge tone="violet" hint="编辑草稿只在应用/导出时写入文件。">草稿待应用</Badge>}
      </div>
    </section>
  );
}
import { motion } from "framer-motion";
import type { Slot, Source } from "../types";
import { api } from "../lib/api";
import { useApp } from "../state/store";
import { sourceBadges } from "../lib/labels";
import { BadgeRow } from "./Badge";
import { Anm2Preview } from "./Anm2Preview";
import { foilLeave, foilMove } from "./ui";

export function SourceCard({ slot, source, index }: { slot: Slot; source: Source; index: number }) {
  const { selections, selectSource, anm2Edits, textureEdits, openOverlay } = useApp();
  const selected = selections[slot.path] === source.id;
  const disabled = slot.backup_only && source.is_vanilla;
  const isAnimation = /\.anm2$/i.test(source.file) || !!source.anm2_path;
  const badges = sourceBadges(source, slot, {
    anm2: anm2Edits[slot.path]?.target_source_id === source.id,
    texture: textureEdits[slot.path]?.target_source_id === source.id,
  });
  const backupName = source.label.startsWith("备份/") ? source.label.slice(3) : null;

  return (
    <div
      className={`source-card ${selected ? "is-selected" : ""} ${source.is_effective ? "is-effective" : ""} ${disabled ? "is-disabled" : ""}`}
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && selectSource(slot.path, source.id)}
      onPointerMove={foilMove}
      onPointerLeave={foilLeave}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectSource(slot.path, source.id);
        }
      }}
      title={disabled ? undefined : selected ? "再次点击取消选择" : undefined}
    >
      <span className="source-head">
        <span className="source-radio" aria-hidden="true">
          {selected && <motion.i initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 600, damping: 26 }} />}
        </span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className="source-label">
            {source.is_vanilla ? (
              source.label
            ) : backupName !== null ? (
              <>
                备份/<span data-i18n-skip>{backupName}</span>
              </>
            ) : (
              <span data-i18n-skip>{source.label}</span>
            )}
          </span>
          <span className="source-badges">
            <BadgeRow specs={badges} />
          </span>
        </span>
        {index < 9 && !disabled && <kbd className="source-key">{index + 1}</kbd>}
      </span>
      <span className="source-rel">{source.original_rel}</span>
      <span className="source-hash" title={source.file}>
        {source.hash.slice(0, 16)}
      </span>
      <span className="source-media" onClick={(e) => e.stopPropagation()}>
        {isAnimation ? (
          <Anm2Preview source={source} compact />
        ) : (
          source.previews.slice(0, 2).map((p) => (
            <img
              key={p}
              className="source-thumb pixelated"
              src={api.imageSrc(p)}
              alt={`${source.label} 预览`}
              loading="lazy"
              onClick={() => openOverlay("image", { src: api.imageSrc(p) })}
            />
          ))
        )}
      </span>
    </div>
  );
}

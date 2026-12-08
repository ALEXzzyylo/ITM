import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Circle, StickyNote } from "lucide-react";
import { useApp } from "../state/store";
import { basename, isErrorIssue } from "../lib/labels";
import { Kinetic } from "./Kinetic";
import { SlotSection } from "./SlotSection";
import { Button, Empty, IconButton } from "./ui";

export function GroupDetail() {
  const {
    activeGroup,
    activeSlot,
    activeSlotPath,
    filtered,
    selections,
    notes,
    setNote,
    setActiveSlot,
    setGroupSources,
    clearGroup,
    askConfirm,
    overridePath,
  } = useApp();
  const scrollRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  const flatSlots = useMemo(() => filtered.flatMap((g) => g.slots), [filtered]);
  const slotIndex = flatSlots.findIndex((s) => s.path === activeSlotPath);
  const activeIndex = activeGroup ? Math.max(0, activeGroup.slots.findIndex((s) => s.path === activeSlotPath)) : 0;

  // Which way the stage is travelling, so the incoming slot enters from the side it came from.
  const prevIndex = useRef(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  useLayoutEffect(() => {
    setDir(activeIndex >= prevIndex.current ? "next" : "prev");
    prevIndex.current = activeIndex;
  }, [activeIndex]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !activeSlotPath) return;
    const el = container.querySelector(`[data-slot="${CSS.escape(activeSlotPath)}"]`);
    if (!el) return;
    const c = container.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    if (c.height < 80) return;
    const delta = e.top - c.top - (c.height / 2 - Math.min(e.height, c.height) / 2);
    if (Math.abs(delta) > 4) container.scrollBy({ top: delta, behavior: "smooth" });
  }, [activeSlotPath, activeGroup?.group_key]);

  if (!activeGroup) {
    return (
      <section className="detail">
        <Empty title="没有匹配的资源槽" hint="调整搜索或筛选条件，或先完成一次扫描。" />
      </section>
    );
  }

  const selectedCount = activeGroup.slots.filter((s) => selections[s.path]).length;

  const goto = (dir: -1 | 1) => {
    if (!flatSlots.length) return;
    const base = slotIndex >= 0 ? slotIndex : 0;
    const next = flatSlots[(base + dir + flatSlots.length) % flatSlots.length];
    if (next) setActiveSlot(next.path);
  };

  return (
    <section className="detail" aria-label="资源组详情">
      <motion.div
        key={activeGroup.group_key}
        className="detail-inner"
        initial={reduced ? false : { opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
      >
      <header className="detail-head">
        <div className="detail-title">
          <h2 data-i18n-skip>
            <Kinetic key={activeGroup.group_key} text={activeGroup.title} />
          </h2>
          <div className="detail-meta">
            <span>{activeGroup.category}</span>
            <span>·</span>
            <span>{activeGroup.slots.length} 个资源槽</span>
            <span>·</span>
            <span>已选 {selectedCount}/{activeGroup.slots.length}</span>
            {overridePath && <span style={{ color: "var(--amber)" }}>· 跳转定位（被筛选隐藏）</span>}
          </div>
        </div>
        <div className="detail-actions">
          <div className="slot-nav">
            <IconButton label="上一个槽" onClick={() => goto(-1)} disabled={!flatSlots.length}>
              <ChevronLeft size={14} />
            </IconButton>
            <span className="slot-nav-count">
              {slotIndex >= 0 ? slotIndex + 1 : "–"} / {flatSlots.length}
            </span>
            <IconButton label="下一个槽" onClick={() => goto(1)} disabled={!flatSlots.length}>
              <ChevronRight size={14} />
            </IconButton>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setGroupSources(activeGroup.group_key, "vanilla")}>
            全部选原版
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setGroupSources(activeGroup.group_key, "first")}>
            全部选第一个 Mod
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              askConfirm(
                "清除本组选择？",
                `将移除「${activeGroup.title}」的所有选择、混搭、编辑草稿与备注。不会改动磁盘文件。`,
                () => clearGroup(activeGroup.group_key),
              )
            }
          >
            清除本组
          </Button>
        </div>
      </header>

      <div className="detail-split" data-dir={dir}>
        <div className="slot-list" role="listbox" aria-label="资源槽列表">
          {activeGroup.slots.map((slot) => {
            const sel = selections[slot.path];
            const source = slot.sources.find((s) => s.id === sel);
            const hasError = source?.dependency_issues?.some((i) => isErrorIssue(i.code));
            const hasWarn = !hasError && (source?.dependency_issues?.length || source?.structure_diff?.missing_layers?.length);
            const active = activeSlot?.path === slot.path;
            return (
              <button
                key={slot.path}
                role="option"
                aria-selected={active}
                className={`slot-row ${active ? "is-active" : ""} ${sel ? "is-selected" : ""}`}
                onClick={() => setActiveSlot(slot.path)}
              >
                {active && !reduced && <motion.span layoutId="slot-hl" className="row-hl" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <span className="slot-row-top">
                  <span className="slot-state-icon">{sel ? <Check size={12} /> : <Circle size={10} />}</span>
                  <span className="slot-kind">{slot.kind}</span>
                  {hasError && <i className="slot-issue-dot" title="当前选择有依赖错误" />}
                  {hasWarn && <i className="slot-issue-dot is-warn" title="当前选择有提示" />}
                </span>
                <span className="slot-name" title={slot.path}>
                  {basename(slot.path)}
                </span>
                <span className="slot-row-meta">
                  {sel === "__mix_anm2__" ? "已混搭" : sel === "__remove_copies__" ? "清除副本" : source ? source.label : "未选择"} · {slot.sources.length} 来源
                </span>
              </button>
            );
          })}
        </div>

        <div className="slot-rail" aria-hidden="true">
          <b>{String(activeIndex + 1).padStart(2, "0")}</b>
          <i />
          <em>{activeSlot?.kind}</em>
        </div>

        <div className="slot-scroll" ref={scrollRef}>
          {activeGroup.slots.map((slot) => (
            <SlotSection key={slot.path} slot={slot} />
          ))}
          <div className="group-note">
            <label htmlFor="group-note">
              <StickyNote size={13} /> 分组备注
            </label>
            <textarea
              id="group-note"
              value={notes[activeGroup.group_key] ?? ""}
              onChange={(e) => setNote(activeGroup.group_key, e.target.value)}
              placeholder="例如：本体来自 Vestibule；DLC 副本跟随本体。应用成功后备注保留。"
              rows={3}
            />
            <div className="group-note-foot">
              <span>{notes[activeGroup.group_key]?.length ?? 0} 字符</span>
              <span>自动保存到草稿</span>
            </div>
          </div>
        </div>
      </div>
      </motion.div>
    </section>
  );
}
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Command,
  Download,
  Eraser,
  FileJson,
  Maximize2,
  Merge,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { useApp } from "../state/store";
import { Kbd } from "./ui";

interface PalAction {
  id: string;
  label: string;
  hint: string;
  icon: ReactNode;
  run: () => void;
  keys?: string;
  close?: boolean;
}

export function CommandPalette() {
  const {
    setOverlay,
    filtered,
    groups,
    setActiveGroup,
    runScan,
    runAudit,
    applySelections,
    saveDraftJson,
    nextUnselected,
    resetFilters,
    mergeSameContent,
    clearRedundancies,
    clearAllSelections,
    askConfirm,
    counts,
    focus,
    setFocus,
  } = useApp();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const actions: PalAction[] = useMemo(
    () => [
      { id: "scan", label: "重新扫描 Mods", hint: "重建冲突索引", icon: <RefreshCw size={14} />, run: () => runScan(), keys: "S", close: true },
      { id: "audit", label: "运行预检", hint: "依赖 / 结构 / 裁切", icon: <ShieldCheck size={14} />, run: () => runAudit(), keys: "A" },
      { id: "apply", label: "应用选择到 Mods", hint: "原地重写", icon: <Upload size={14} />, run: () => applySelections("apply") },
      { id: "export", label: "导出整理后的 Mods", hint: "生成干净文件夹", icon: <Download size={14} />, run: () => applySelections("export") },
      { id: "settings", label: "运行配置", hint: "路径 / 扫描 / 写回 / 语言 / 草稿", icon: <Settings2 size={14} />, run: () => setOverlay({ kind: "settings" }), keys: "," },
      { id: "json", label: "导出选择 JSON", hint: "本地保存草稿", icon: <FileJson size={14} />, run: () => saveDraftJson(), close: true },
      { id: "next", label: "跳到下一个未选择槽", hint: "流水线裁决", icon: <ArrowRight size={14} />, run: () => nextUnselected(), keys: "J", close: true },
      { id: "focus", label: focus ? "退出专注模式" : "进入专注模式", hint: "收起侧栏与槽位列表，只留来源", icon: <Maximize2 size={14} />, run: () => setFocus(!focus), keys: "F", close: true },
      { id: "merge", label: `自动合并同内容（${counts.sameContent}）`, hint: "同哈希多来源保留一个", icon: <Merge size={14} />, run: () => mergeSameContent(), close: true },
      { id: "redundant", label: `清除全部冗余（${counts.redundant}）`, hint: "标记编号副本待删除", icon: <Eraser size={14} />, run: () => clearRedundancies(), close: true },
      {
        id: "clear",
        label: "清空所有已选",
        hint: "移除全部草稿",
        icon: <X size={14} />,
        run: () => askConfirm("清空所有已选？", "将移除全部选择、混搭与编辑草稿（备注保留）。不会改动任何磁盘文件。", clearAllSelections, true),
      },
      { id: "reset", label: "清空搜索与筛选", hint: "恢复默认待处理视图", icon: <X size={14} />, run: resetFilters, close: true },
    ],
    [runScan, runAudit, applySelections, setOverlay, saveDraftJson, nextUnselected, resetFilters, mergeSameContent, clearRedundancies, clearAllSelections, askConfirm, counts, focus, setFocus],
  );

  const q = query.trim().toLowerCase();
  const shownActions = actions.filter((a) => !q || a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q));
  const shownGroups = filtered.filter((g) => !q || g.title.toLowerCase().includes(q) || g.category.toLowerCase().includes(q)).slice(0, 8);
  const total = shownActions.length + shownGroups.length;

  useEffect(() => {
    setActive(0);
  }, [query]);

  const runAt = (index: number) => {
    if (index < shownActions.length) {
      const action = shownActions[index];
      action.run();
      if (action.close) setOverlay(null);
    } else {
      const group = shownGroups[index - shownActions.length];
      if (group) {
        setActiveGroup(group.group_key);
        setOverlay(null);
      }
    }
  };

  return (
    <div className="overlay" role="presentation" onPointerDown={(e) => e.target === e.currentTarget && setOverlay(null)}>
      <motion.div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        initial={reduced ? false : { opacity: 0, y: -10, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.14, ease: "easeOut" }}
      >
        <div className="palette-input">
          <Command size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => (a + 1) % Math.max(total, 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a - 1 + total) % Math.max(total, 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                runAt(active);
              } else if (e.key === "Escape") {
                setOverlay(null);
              }
            }}
            placeholder="输入命令，或跳转到资源组…"
            aria-label="命令搜索"
          />
          <Kbd>ESC</Kbd>
        </div>

        <div className="palette-body">
          {shownActions.length > 0 && (
            <div className="palette-group">
              <span className="palette-label">动作</span>
              {shownActions.map((action, i) => (
                <motion.button
                  key={action.id}
                  className={`palette-item ${active === i ? "is-active" : ""}`}
                  initial={reduced ? false : { opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, delay: Math.min(i * 0.014, 0.16) }}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => runAt(i)}
                >
                  <span className="palette-icon">{action.icon}</span>
                  <span className="palette-copy">
                    <strong>{action.label}</strong>
                    <em>{action.hint}</em>
                  </span>
                  {action.keys && <Kbd>{action.keys}</Kbd>}
                </motion.button>
              ))}
            </div>
          )}

          {shownGroups.length > 0 && (
            <div className="palette-group">
              <span className="palette-label">
                资源组 · 当前 {filtered.length} / 共 {groups.length}
              </span>
              {shownGroups.map((group, i) => {
                const idx = shownActions.length + i;
                return (
                  <motion.button
                    key={group.group_key}
                    className={`palette-item ${active === idx ? "is-active" : ""}`}
                    initial={reduced ? false : { opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, delay: Math.min((shownActions.length + i) * 0.014, 0.2) }}
                    onPointerEnter={() => setActive(idx)}
                    onClick={() => runAt(idx)}
                  >
                    <span className="palette-icon">
                      <ArrowRight size={13} />
                    </span>
                    <span className="palette-copy">
                      <strong>{group.title}</strong>
                      <em>
                        {group.category} · {group.slots.length} 槽
                      </em>
                    </span>
                  </motion.button>
                );
              })}
            </div>
          )}

          {!total && (
            <div className="palette-empty">
              <Search size={18} />
              <p>没有任何命令或分组匹配 “{query}”。</p>
            </div>
          )}
        </div>

        <footer className="palette-foot">
          <span>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> 导航
          </span>
          <span>
            <Kbd>↵</Kbd> 执行
          </span>
        </footer>
      </motion.div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Archive, Download, FolderOpen, Languages, RefreshCw, ScanLine, Upload, X } from "lucide-react";
import { useApp } from "../state/store";
import { api } from "../lib/api";
import { Badge } from "./Badge";
import { Button, IconButton, InfoDot, ScrollText, Toggle } from "./ui";

type SectionId = "paths" | "scan" | "write" | "lang" | "drafts";

const SECTIONS: { id: SectionId; label: string; icon: typeof FolderOpen }[] = [
  { id: "paths", label: "磁盘路径", icon: FolderOpen },
  { id: "scan", label: "扫描范围", icon: ScanLine },
  { id: "write", label: "裁决写回", icon: Upload },
  { id: "lang", label: "语言", icon: Languages },
  { id: "drafts", label: "草稿批量", icon: Archive },
];

export function SettingsModal() {
  const {
    status,
    options,
    setOption,
    setOverlay,
    saveSettings,
    runScan,
    chooseFolder,
    clearAllSelections,
    mergeSameContent,
    clearRedundancies,
    saveDraftJson,
    importDraftJson,
    askConfirm,
    counts,
  } = useApp();
  const [section, setSection] = useState<SectionId>("paths");
  const [mods, setMods] = useState(status?.mods_dir ?? "");
  const [vanilla, setVanilla] = useState(status?.vanilla_dir ?? "");
  const [backupCompare, setBackupCompare] = useState(status?.backup_compare_dir ?? "");
  const [backup, setBackup] = useState(status?.backup_dir ?? "");
  const [language, setLanguage] = useState(status?.language ?? "");
  const [localLocale, setLocalLocale] = useState<{ code: string; name: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    setMods(status?.mods_dir ?? "");
    setVanilla(status?.vanilla_dir ?? "");
    setBackupCompare(status?.backup_compare_dir ?? "");
    setBackup(status?.backup_dir ?? "");
    setLanguage(status?.language ?? "");
  }, [status]);

  useEffect(() => {
    api.locales()
      .then((catalog) => setLocalLocale(catalog.languages.find((item) => item.code === "local") ?? null))
      .catch(() => setLocalLocale(null));
  }, []);

  const browse = async (which: "mods" | "vanilla" | "backupCompare" | "backup", fileExtensions?: string[]) => {
    const path = await chooseFolder(which, fileExtensions);
    if (!path) return;
    if (which === "mods") setMods(path);
    if (which === "vanilla") setVanilla(path);
    if (which === "backupCompare") setBackupCompare(path);
    if (which === "backup") setBackup(path);
  };

  const saveAndScan = async () => {
    await saveSettings({ backup_dir: backup, backup_enabled: options.backupEnabled, language });
    setOverlay(null);
    await runScan({ mods_dir: mods, vanilla_dir: vanilla, backup_compare_dir: backupCompare });
  };

  const pathField = (
    label: string,
    hint: string,
    value: string,
    set: (v: string) => void,
    which: "mods" | "vanilla" | "backupCompare" | "backup",
    placeholder: string,
    fileExtensions?: string[],
  ) => (
    <label className="field">
      <span className="field-label">
        {label}
        <InfoDot hint={hint} />
      </span>
      <span className="field-inline">
        <input value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} spellCheck={false} />
        <IconButton label={fileExtensions ? "浏览已解包目录" : `浏览${label}`} onClick={() => browse(which)}>
          <FolderOpen size={14} />
        </IconButton>
        {fileExtensions && (
          <IconButton label="选择原版资源 ZIP" onClick={() => browse(which, fileExtensions)}>
            <Archive size={14} />
          </IconButton>
        )}
      </span>
    </label>
  );

  const paneMotion = reduced
    ? {}
    : { initial: { opacity: 0, x: 14 }, animate: { opacity: 1, x: 0 }, transition: { duration: 0.2, ease: "easeOut" as const } };

  return (
    <div
      className="drawer-scrim"
      role="presentation"
      onPointerDown={(e) => e.target === e.currentTarget && setOverlay(null)}
      onClick={(e) => e.target === e.currentTarget && setOverlay(null)}
    >
      <motion.aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="运行配置"
        initial={reduced ? false : { x: 560 }}
        animate={{ x: 0 }}
        exit={reduced ? { opacity: 0 } : { x: 560, opacity: 0, transition: { duration: 0.18 } }}
        transition={{ type: "spring", stiffness: 360, damping: 36 }}
      >
        <header className="drawer-head">
          <h2>运行配置</h2>
          <IconButton label="关闭设置" onClick={() => setOverlay(null)}>
            <X size={16} />
          </IconButton>
        </header>

        <div className="drawer-body">
          <nav className="drawer-rail" aria-label="配置分区">
            {SECTIONS.map((s) => {
              const Icon = s.icon;
              const on = section === s.id;
              return (
                <button key={s.id} className={`rail-btn ${on ? "is-on" : ""}`} onClick={() => setSection(s.id)} aria-current={on ? "true" : undefined}>
                  {on && !reduced && <motion.span layoutId="rail-hl" className="rail-hl" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                  <Icon size={14} />
                  <ScrollText text={s.label} className="rail-label" />
                </button>
              );
            })}
          </nav>

          <motion.div className="drawer-pane" key={section} {...paneMotion}>
            {section === "paths" && (
              <section className="settings-section" style={{ border: 0, padding: 0 }}>
                <div className="settings-fields">
                  {pathField("Mods 目录", "只需选择 Mods 目录，游戏目录自动从父目录推断。", mods, setMods, "mods", "E:\\...\\The Binding of Isaac Rebirth\\mods")}
                  {pathField(
                    "原版资源包 / 已解包目录",
                    "文件夹按钮选择已解包目录，压缩包按钮选择 ZIP。未配置原版资源时不会自动探测其他压缩包。",
                    vanilla,
                    setVanilla,
                    "vanilla",
                    "选择资源包目录或 ZIP",
                    ["zip"],
                  )}
                  {pathField("备份对比目录", "把备份目录作为额外来源参与扫描；留空可关闭对比。", backupCompare, setBackupCompare, "backupCompare", "可选")}
                  {pathField("应用备份父目录", "应用前会在其中自动创建 mods_backup_<时间戳> 子目录。", backup, setBackup, "backup", "选择父文件夹")}
                  <p className="field-hint">路径在点击「保存并重新扫描」时提交；备份父目录随下次应用生效。</p>
                </div>
              </section>
            )}

            {section === "scan" && (
              <section className="settings-section" style={{ border: 0, padding: 0 }}>
                <div className="settings-toggles" style={{ gridTemplateColumns: "1fr" }}>
                  <Toggle checked={options.rebuildCatalog} onChange={(v) => setOption("rebuildCatalog", v)} label="重建原版分类数据库" hint="分类规则升级时会自动重建" />
                  <Toggle checked={options.includeVanillaOnly} onChange={(v) => setOption("includeVanillaOnly", v)} label="显示仅原版差异" hint="单 Mod 覆盖原版、无 Mod 间冲突" />
                  <Toggle checked={options.includeBackupOnly} onChange={(v) => setOption("includeBackupOnly", v)} label="显示备份回退项" hint="当前已恢复原版、备份仍有文件" />
                  <Toggle checked={options.includeBackupCompare} onChange={(v) => setOption("includeBackupCompare", v)} label="显示备份对比项" hint="备份中同路径文件参与比较" />
                </div>
                <p className="field-hint" style={{ marginTop: 10 }}>下次扫描将包含：</p>
                <div className="impact-line">
                  <Badge tone={options.includeVanillaOnly ? "green" : "gray"}>仅原版差异 {options.includeVanillaOnly ? "开" : "关"}</Badge>
                  <Badge tone={options.includeBackupOnly ? "green" : "gray"}>备份回退 {options.includeBackupOnly ? "开" : "关"}</Badge>
                  <Badge tone={options.includeBackupCompare ? "green" : "gray"}>备份对比 {options.includeBackupCompare ? "开" : "关"}</Badge>
                  <Badge tone={options.rebuildCatalog ? "amber" : "gray"}>重建分类 {options.rebuildCatalog ? "开" : "关"}</Badge>
                </div>
              </section>
            )}

            {section === "write" && (
              <section className="settings-section" style={{ border: 0, padding: 0 }}>
                <div className="settings-toggles" style={{ gridTemplateColumns: "1fr" }}>
                  <Toggle checked={options.backupEnabled} onChange={(v) => setOption("backupEnabled", v)} label="每次应用前备份当前 Mods" hint="导出不会修改当前 Mods，无需备份" />
                  <Toggle checked={options.autoNextSlot} onChange={(v) => setOption("autoNextSlot", v)} label="选择后自动下一个" hint="跳到下一个未选择槽，流水线式过冲突" />
                  <Toggle checked={options.applyVisibleOnly} onChange={(v) => setOption("applyVisibleOnly", v)} label="仅应用当前筛选可见项" hint="有编辑草稿的槽始终包含在内" />
                  <Toggle checked={options.syncBaseToDlc} onChange={(v) => setOption("syncBaseToDlc", v)} label="本体选择同步到 DLC" hint="resources → resources-dlc3" />
                  <Toggle checked={options.clearRedundanciesOnApply} onChange={(v) => setOption("clearRedundanciesOnApply", v)} label="应用/导出时清除冗余" hint="处理冲突后一并删除编号副本" />
                </div>
              </section>
            )}

            {section === "lang" && (
              <section className="settings-section" style={{ border: 0, padding: 0 }}>
                <div className="lang-segment" role="group" aria-label="语言">
                  {[
                    { value: "", label: "跟随系统" },
                    { value: "zh-CN", label: "简体中文" },
                    { value: "en", label: "English" },
                    { value: "local", label: localLocale?.name ?? "本地语言包" },
                  ].map((item) => (
                    <button
                      key={item.value}
                      className={language === item.value ? "is-on" : ""}
                      disabled={item.value === "local" && !localLocale}
                      onClick={() => {
                        setLanguage(item.value);
                        saveSettings({ language: item.value });
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <p className="field-hint" style={{ marginTop: 8 }}>语言设置即时保存并刷新界面；用户资源名称、路径与备注保持原文。</p>
                <p className="field-hint" style={{ marginTop: 6 }}>临时本地语言包：把 resources/locales/local.example.json 复制为 local.json，翻译 _ui 中的值，重新打开设置即可选择。</p>
              </section>
            )}

            {section === "drafts" && (
              <section className="settings-section" style={{ border: 0, padding: 0, display: "grid", gap: 12 }}>
                <div className="danger-row">
                  <Button size="sm" icon={<Download size={13} />} onClick={saveDraftJson}>
                    导出选择 JSON
                  </Button>
                  <Button size="sm" icon={<Upload size={13} />} onClick={() => fileRef.current?.click()}>
                    导入选择 JSON
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) importDraftJson(file);
                      e.target.value = "";
                    }}
                  />
                </div>
                <div className="danger-row">
                  <Button size="sm" onClick={mergeSameContent} disabled={!counts.sameContent}>
                    自动合并同内容（{counts.sameContent}）
                  </Button>
                  <Button size="sm" onClick={clearRedundancies} disabled={!counts.redundant}>
                    清除全部冗余（{counts.redundant}）
                  </Button>
                </div>
                <p className="field-hint">自动合并：同哈希多 Mod 正式文件保留第一个 Mod 来源。清除冗余：标记纯冗余槽，应用/导出时删除编号副本。</p>
                <div className="danger-card">
                  <strong style={{ fontSize: 12.5, color: "var(--red)" }}>不可撤销的草稿操作</strong>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      askConfirm("清空所有已选？", "将移除全部选择、混搭与编辑草稿（备注保留）。不会改动任何磁盘文件。", clearAllSelections, true)
                    }
                  >
                    清空所有已选
                  </Button>
                </div>
              </section>
            )}
          </motion.div>
        </div>

        <footer className="drawer-foot">
          <span className="foot-note">开关即时保存 · 路径随重新扫描提交</span>
          <div className="drawer-foot-actions">
            <Button size="sm" onClick={() => setOverlay(null)}>关闭</Button>
            <Button variant="primary" icon={<RefreshCw size={14} />} onClick={saveAndScan}>
              保存并重新扫描
            </Button>
          </div>
        </footer>
      </motion.aside>
    </div>
  );
}

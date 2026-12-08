import { Command, Loader2, Moon, Settings2, ShieldCheck, Sun } from "lucide-react";
import { useApp } from "../state/store";
import { useTheme } from "../lib/theme";
import { IconButton, Kbd } from "./ui";
import { WindowControls } from "./WindowControls";

export function TopBar() {
  const { status, counts, runAudit, auditLoading, openOverlay, hasScanned } = useApp();
  const { theme, toggle } = useTheme();

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <span className="brand-mark">ITM</span>
        <span className="brand-sub">Isaac Texture Manager</span>
      </div>

      <div className="topbar-path" title={status?.mods_dir}>
        <i className={`status-dot ${counts.errorSlots ? "is-warn" : hasScanned ? "" : "is-idle"}`} aria-hidden="true" />
        <code>{status?.mods_dir || "未配置 Mods 目录"}</code>
      </div>

      <div className="topbar-actions">
        <button className="tool-btn" onClick={runAudit} disabled={auditLoading || !hasScanned} title="应用/导出前检查依赖、结构与裁切">
          {auditLoading ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}
          <span>预检</span>
          {counts.errorSlots > 0 && <em className="is-bad">{counts.errorSlots}</em>}
        </button>
        <button className="tool-btn" onClick={() => openOverlay("settings")} title="路径 / 扫描范围 / 裁决写回 / 语言 / 草稿">
          <Settings2 size={14} />
          <span>运行配置</span>
          <Kbd>,</Kbd>
        </button>
        <IconButton label="命令面板" onClick={() => openOverlay("palette")} title="命令面板">
          <Command size={15} />
        </IconButton>
        <IconButton label={theme === "dark" ? "切换到浅色" : "切换到深色"} onClick={toggle} title={theme === "dark" ? "浅色模式" : "深色模式"}>
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </IconButton>
      </div>
      <WindowControls />
    </header>
  );
}

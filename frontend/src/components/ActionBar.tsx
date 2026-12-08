import { Download, ShieldCheck, Upload } from "lucide-react";
import { useApp } from "../state/store";
import { Button } from "./ui";

export function ActionBar() {
  const { counts, applySelections, runAudit, auditLoading, options, hasScanned } = useApp();

  return (
    <footer className="actionbar" aria-label="操作栏">
      <div className="actionbar-left">
        <span>
          已选 <b>{counts.selected}</b> / {counts.slots} · 当前可见 <b>{counts.visible}</b>
        </span>
        <span className="actionbar-backup">
          {options.backupEnabled ? "应用前自动备份" : "备份已关闭"}
          {options.applyVisibleOnly ? " · 仅应用可见项" : " · 应用全部已选"}
        </span>
      </div>
      <div className="actionbar-right">
        <Button variant="ghost" icon={<ShieldCheck size={14} />} loading={auditLoading} onClick={runAudit} disabled={!hasScanned}>
          预检
        </Button>
        <Button variant="outline" icon={<Upload size={14} />} onClick={() => applySelections("apply")} disabled={!counts.selected}>
          直接应用
        </Button>
        <Button variant="primary" icon={<Download size={14} />} onClick={() => applySelections("export")} disabled={!counts.selected}>
          导出整理后的 Mod 文件夹
        </Button>
      </div>
    </footer>
  );
}
import { Loader2, RefreshCw, Settings2 } from "lucide-react";
import { useApp } from "../state/store";
import { Button } from "./ui";

export function ScanBar() {
  const { status, runScan, scanning, scanProgress, scanLabel, hasScanned, openOverlay } = useApp();
  const mods = status?.mods_dir ?? "";

  return (
    <section className="scanbar" aria-label="扫描状态">
      <div className="scanbar-info">
        <span className="scanbar-label">扫描</span>
        <code className="scanbar-path" title={mods}>
          {mods || "尚未设置 Mods 目录"}
        </code>
        <span className="scanbar-meta">
          {scanning ? scanLabel : hasScanned && status?.cache_time ? `上次扫描 ${status.cache_time}` : "未扫描"}
        </span>
      </div>
      <div className="scanbar-actions">
        <Button variant="ghost" size="sm" icon={<Settings2 size={13} />} onClick={() => openOverlay("settings")}>
          路径与配置
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => runScan()}
          disabled={!mods.trim() || scanning}
          icon={scanning ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
        >
          {scanning ? "扫描中…" : "扫描 / 刷新缓存"}
        </Button>
      </div>
      {scanning && (
        <div className="scanbar-beam" role="status" aria-live="polite">
          <span style={{ width: `${scanProgress}%` }} />
        </div>
      )}
    </section>
  );
}
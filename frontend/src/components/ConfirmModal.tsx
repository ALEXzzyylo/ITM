import { useEffect, useState } from "react";
import { AlertTriangle, Archive, ArrowUpRight, Download, HardDrive, Info, ShieldAlert } from "lucide-react";
import { useApp } from "../state/store";
import { Modal } from "./Modal";
import { Button, Spinner, Toggle } from "./ui";

export function ConfirmModal({ mode }: { mode: "apply" | "export" }) {
  const { setOverlay, selections, filtered, counts, options, setOption, status, confirmJob, runScopedAudit, audit, auditLoading, jumpToSlot } = useApp();
  const selected = Object.keys(selections).length;
  const visiblePaths = new Set(filtered.flatMap((group) => group.slots.map((slot) => slot.path)));
  const scopedSelected = options.applyVisibleOnly
    ? Object.keys(selections).filter((path) => visiblePaths.has(path)).length
    : selected;
  const [output, setOutput] = useState(`${status?.mods_dir ?? "E:\\mods"}_export`);
  const [busy, setBusy] = useState(false);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "_");

  useEffect(() => {
    runScopedAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const errors = audit?.issues.filter((i) => i.severity === "error") ?? [];
  const warnings = audit?.issues.filter((i) => i.severity === "warning") ?? [];
  const blocked = !!audit && !audit.ok;

  const run = async () => {
    setBusy(true);
    await confirmJob(mode, mode === "export" ? output : undefined);
    setBusy(false);
  };

  const locate = (path: string) => {
    setOverlay(null);
    jumpToSlot(path);
  };

  return (
    <Modal
      title={mode === "apply" ? "应用选择到 Mods？" : "导出整理后的 Mod 文件夹？"}
      subtitle={
        mode === "apply"
          ? "按当前选择原地重写 Mods 目录中的冲突文件；成功后重新扫描并清空选择草稿。"
          : "不修改当前 Mods；整理后的文件写入一个全新文件夹，并生成 selection manifest。"
      }
      onClose={() => setOverlay(null)}
      size="modal-md"
      footer={
        <>
          <Button variant="ghost" onClick={() => setOverlay(null)}>
            取消
          </Button>
          <Button
            variant={mode === "apply" ? "danger" : "primary"}
            icon={<ArrowUpRight size={14} />}
            loading={busy}
            disabled={blocked || auditLoading || !scopedSelected}
            onClick={run}
          >
            {mode === "apply" ? "确认应用" : "确认导出"}
          </Button>
        </>
      }
    >
      <div className="confirm-stats">
        <div className="confirm-stat">
          <span>本次已选</span>
          <b>{scopedSelected}</b>
        </div>
        <div className="confirm-stat">
          <span>未选</span>
          <b>{Math.max(0, (options.applyVisibleOnly ? counts.visible : counts.slots) - scopedSelected)}</b>
        </div>
        <div className="confirm-stat">
          <span>阻止</span>
          <b className={counts.errorSlots ? "is-bad" : ""}>{audit ? audit.summary.errors : counts.errorSlots}</b>
        </div>
        <div className="confirm-stat">
          <span>当前可见</span>
          <b>{counts.visible}</b>
        </div>
      </div>

      {auditLoading && !audit && (
        <p className="muted" style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, marginBottom: 10 }}>
          <Spinner size={14} /> 正在运行写回前预检…
        </p>
      )}

      {audit && (
        <div className={`audit-verdict ${audit.ok ? "is-clear" : "is-blocked"}`} style={{ marginBottom: 12 }}>
          {audit.ok ? <Info size={15} /> : <ShieldAlert size={15} />}
          {audit.ok
            ? `预检通过${audit.summary.warnings + audit.summary.infos > 0 ? `：${audit.summary.warnings} 条提示、${audit.summary.infos} 条信息不阻止写回` : ""}`
            : `预检发现 ${audit.summary.errors} 个错误，写回已被阻止`}
        </div>
      )}

      {errors.length > 0 && (
        <div className="confirm-audit">
          {errors.slice(0, 5).map((i, idx) => (
            <div className="audit-row sev-error" key={`${i.path}-${idx}`}>
              <div className="audit-copy">
                <div className="audit-path">
                  <code>{i.path}</code>
                </div>
                <p>{i.message}</p>
              </div>
              <button className="audit-locate" onClick={() => locate(i.path)}>
                定位
              </button>
            </div>
          ))}
          {errors.length > 5 && <p className="field-hint">另有 {errors.length - 5} 个错误，可在预检面板查看全部。</p>}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="confirm-warning">
          <AlertTriangle size={14} />
          <span>
            {warnings.length} 条警告不阻止写回：
            {warnings.slice(0, 3).map((w) => ` ${w.path.split("/").pop()}（${w.message}）`).join("；")}
            {warnings.length > 3 ? ` 等 ${warnings.length} 条` : ""}
          </span>
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        {mode === "apply" ? (
          <>
            <div className="confirm-path">
              <Archive size={14} />
              <span className="path-label">目标</span>
              <code>{status?.mods_dir}</code>
            </div>
            <div className="confirm-path">
              <HardDrive size={14} />
              <span className="path-label">备份</span>
              <code>{options.backupEnabled && status?.backup_dir ? `${status.backup_dir}\\mods_backup_${stamp}` : "不备份 · 直接覆盖"}</code>
            </div>
            <Toggle checked={options.backupEnabled} onChange={(v) => setOption("backupEnabled", v)} label="应用前备份当前 Mods" />
            <div className="confirm-warning">
              <ShieldAlert size={14} />
              <span>这是高影响操作：会复制、删除并镜像文件。若不确定，请先使用导出检查结果，或开启应用前备份。</span>
            </div>
          </>
        ) : (
          <>
            <label className="field">
              <span className="field-label">导出目录（必须不存在）</span>
              <input value={output} onChange={(e) => setOutput(e.target.value)} spellCheck={false} />
            </label>
            <div className="confirm-path">
              <Download size={14} />
              <span className="path-label">写入</span>
              <code>{output}</code>
            </div>
            <div className="confirm-warning is-info">
              <Info size={14} />
              <span>导出完成后会重新扫描输出目录，并写入 *_selection_manifest.json。</span>
            </div>
          </>
        )}
      </div>

      <div className="confirm-options">
        <span>同步 DLC：{options.syncBaseToDlc ? "开" : "关"}</span>
        <span>清除冗余：{options.clearRedundanciesOnApply ? "开" : "关"}</span>
        <span>仅可见项：{options.applyVisibleOnly ? "开" : "关"}</span>
      </div>
    </Modal>
  );
}

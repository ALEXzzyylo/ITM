import { useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, ArrowUpRight, CheckCircle2, Info, Play, ShieldAlert } from "lucide-react";
import { useApp } from "../state/store";
import { Modal } from "./Modal";
import { Badge } from "./Badge";
import { Button, Empty } from "./ui";

const SEVERITY = {
  error: { label: "错误", icon: AlertCircle },
  warning: { label: "提示", icon: AlertTriangle },
  info: { label: "信息", icon: Info },
};

export function AuditModal() {
  const { audit, auditLoading, runAudit, setOverlay, selections, jumpToSlot } = useApp();
  const [severity, setSeverity] = useState<"all" | "error" | "warning" | "info">("all");

  const issues = useMemo(
    () => (audit?.issues ?? []).filter((i) => severity === "all" || i.severity === severity),
    [audit, severity],
  );

  const locate = (path: string) => {
    setOverlay(null);
    jumpToSlot(path);
  };

  return (
    <Modal
      title="写回前预检"
      subtitle="错误会阻止应用/导出；提示与信息不阻止，但可能代表有意的 Mod 设计。"
      onClose={() => setOverlay(null)}
      size="modal-md"
      footer={
        <>
          <Button variant="ghost" icon={<Play size={13} />} loading={auditLoading} onClick={runAudit}>
            重新预检
          </Button>
          <Button variant="primary" onClick={() => setOverlay(null)}>
            完成
          </Button>
        </>
      }
    >
      <div className="audit-summary">
        <div className={`audit-count ${audit && audit.summary.errors ? "is-bad" : ""}`}>
          <span>错误 · 阻止写回</span>
          <b>{audit?.summary.errors ?? 0}</b>
        </div>
        <div className={`audit-count ${audit && audit.summary.warnings ? "is-warn" : ""}`}>
          <span>提示 · 不阻止</span>
          <b>{audit?.summary.warnings ?? 0}</b>
        </div>
        <div className="audit-count">
          <span>信息 · 结构/裁切</span>
          <b>{audit?.summary.infos ?? 0}</b>
        </div>
      </div>

      {audit && (
        <div className={`audit-verdict ${audit.ok ? "is-clear" : "is-blocked"}`}>
          {audit.ok ? <CheckCircle2 size={15} /> : <ShieldAlert size={15} />}
          {audit.ok ? "预检通过：当前选择可以写回。" : "预检阻止：先处理错误来源，或改选其他来源。"}
        </div>
      )}

      <div className="severity-tabs" role="tablist" aria-label="严重级别">
        {(["all", "error", "warning", "info"] as const).map((s) => (
          <button key={s} role="tab" aria-selected={severity === s} className={severity === s ? "is-on" : ""} onClick={() => setSeverity(s)}>
            {s === "all" ? "全部" : SEVERITY[s].label}
            <em>
              {s === "all" ? audit?.summary.total ?? 0 : s === "error" ? audit?.summary.errors ?? 0 : s === "warning" ? audit?.summary.warnings ?? 0 : audit?.summary.infos ?? 0}
            </em>
          </button>
        ))}
      </div>

      <div className="audit-list">
        {issues.map((issue, i) => {
          const meta = SEVERITY[issue.severity];
          const Icon = meta.icon;
          return (
            <div key={`${issue.path}-${issue.code}-${i}`} className={`audit-row sev-${issue.severity}`}>
              <span className="audit-sev">
                <Icon size={13} />
                {meta.label}
              </span>
              <div className="audit-copy">
                <div className="audit-path">
                  <code>{issue.path}</code>
                  {selections[issue.path] === issue.source_id && <Badge tone="accent">当前选择</Badge>}
                </div>
                <p>{issue.message}</p>
                <span className="audit-meta">
                  {issue.source_label} · {issue.code}
                </span>
              </div>
              <button className="audit-locate" onClick={() => locate(issue.path)}>
                定位 <ArrowUpRight size={11} />
              </button>
            </div>
          );
        })}
        {audit && !issues.length && (
          <Empty title={severity === "all" ? "预检没有发现问题" : "该级别没有记录"} hint="可以继续导出或应用；信息提示不会阻止操作。" />
        )}
        {!audit && !auditLoading && (
          <Empty
            title="尚未运行预检"
            hint="预检会检查 ANM2 依赖、图层结构、跨来源混搭与裁切越界。"
            action={
              <Button variant="primary" size="sm" icon={<Play size={13} />} onClick={runAudit}>
                运行预检
              </Button>
            }
          />
        )}
      </div>
    </Modal>
  );
}
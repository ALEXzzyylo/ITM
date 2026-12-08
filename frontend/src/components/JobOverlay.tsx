import { motion, useReducedMotion } from "framer-motion";
import { Check, RotateCcw, ShieldCheck } from "lucide-react";
import { useApp } from "../state/store";
import { Button } from "./ui";

interface ManifestShape {
  copied?: unknown;
  mirrored?: unknown;
  removed?: unknown;
  mixed?: unknown;
  anm2_edited?: unknown;
  texture_edited?: unknown;
  processed?: unknown;
  unselected?: unknown;
  output_mods?: string;
  backup_dir?: string;
}

function count(v: unknown): number {
  if (Array.isArray(v)) return v.length;
  if (typeof v === "number") return v;
  return 0;
}

export function JobOverlay() {
  const { job, closeJob, runAudit } = useApp();
  const reduced = useReducedMotion();
  if (!job) return null;

  const result = job.result as { manifest?: ManifestShape; output_dir?: string } | null;
  const manifest = result?.manifest;
  const done = job.status === "done";
  const failed = job.status === "error";
  const pct = Math.round(job.progress);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="任务进度">
      <motion.div
        className="modal job-panel"
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
      >
        <header className="modal-head">
          <div>
            <h2>{done ? (job.kind === "apply" ? "应用完成" : "导出完成") : failed ? "任务失败" : job.kind === "apply" ? "正在应用" : "正在导出"}</h2>
          </div>
          {done && <Check size={18} style={{ color: "var(--green)" }} />}
        </header>
        <div className="modal-body">
          <div className="job-main">
            <span className="job-pct">
              {pct}
              <span>%</span>
            </span>
            <span className="job-message">{failed ? job.error || "任务失败" : job.message || "…"}</span>
          </div>
          <div className={`job-bar ${done ? "is-done" : failed ? "is-bad" : ""}`}>
            <span style={{ width: `${pct}%` }} />
          </div>

          {done && manifest && (
            <div className="job-manifest">
              <span className="manifest-row">
                处理槽位 <b>{count(manifest.processed)}</b>
              </span>
              <span className="manifest-row">
                复制 / 写入 <b>{count(manifest.copied)}</b>
              </span>
              <span className="manifest-row">
                同步 DLC <b>{count(manifest.mirrored)}</b>
              </span>
              <span className="manifest-row">
                删除冗余 <b>{count(manifest.removed)}</b>
              </span>
              {count(manifest.mixed) > 0 && (
                <span className="manifest-row">
                  混搭写出 <b>{count(manifest.mixed)}</b>
                </span>
              )}
              {count(manifest.anm2_edited) > 0 && (
                <span className="manifest-row">
                  ANM2 编辑 <b>{count(manifest.anm2_edited)}</b>
                </span>
              )}
              {count(manifest.texture_edited) > 0 && (
                <span className="manifest-row">
                  贴图区域替换 <b>{count(manifest.texture_edited)}</b>
                </span>
              )}
              <span className="manifest-row">
                未处理 <b>{count(manifest.unselected)}</b>
              </span>
              {(job.kind === "export" ? result?.output_dir ?? manifest.output_mods : manifest.backup_dir) && (
                <code className="manifest-path">
                  {job.kind === "export" ? result?.output_dir ?? manifest.output_mods : manifest.backup_dir}
                </code>
              )}
            </div>
          )}

          {failed && <div className="job-error">{job.error || "任务失败，请检查路径与权限后重试。"}</div>}
        </div>
        <footer className="modal-foot">
          {done ? (
            <Button variant="primary" icon={<RotateCcw size={14} />} onClick={closeJob}>
              继续裁决
            </Button>
          ) : failed ? (
            <>
              <Button variant="ghost" onClick={closeJob}>
                关闭
              </Button>
              <Button
                variant="outline"
                icon={<ShieldCheck size={14} />}
                onClick={() => {
                  closeJob();
                  runAudit();
                }}
              >
                运行预检
              </Button>
            </>
          ) : (
            <span className="job-running-note">正在写入文件 · 请勿关闭程序</span>
          )}
        </footer>
      </motion.div>
    </div>
  );
}
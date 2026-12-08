import { useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Settings2 } from "lucide-react";
import { AppProvider, useApp } from "./state/store";
import { TopBar } from "./components/TopBar";
import { ScanBar } from "./components/ScanBar";
import { StatsBar } from "./components/StatsBar";
import { Sidebar } from "./components/Sidebar";
import { GroupDetail } from "./components/GroupDetail";
import { ActionBar } from "./components/ActionBar";
import { CommandPalette } from "./components/CommandPalette";
import { SettingsModal } from "./components/SettingsModal";
import { ConfirmModal } from "./components/ConfirmModal";
import { AuditModal } from "./components/AuditModal";
import { ImageModal } from "./components/ImageModal";
import { Anm2EditModal } from "./components/Anm2EditModal";
import { TextureEditModal } from "./components/TextureEditModal";
import { JobOverlay } from "./components/JobOverlay";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Toast } from "./components/Toast";
import { applyLanguage } from "./lib/i18n";
import { Button, Empty, Kbd, Spinner } from "./components/ui";

function Boot() {
  return (
    <div className="boot">
      <span className="brand-mark">ITM</span>
      <Spinner size={15} />
      <span>正在读取本地索引与扫描缓存…</span>
    </div>
  );
}

function Shell() {
  const { ready, hasScanned, groups, overlay, setOverlay, job, pendingConfirm, resolveConfirm, nextUnselected, runScan, runAudit, scanning, focus, setFocus, activeSlot, selectSource, status } = useApp();

  useEffect(() => {
    void applyLanguage(status?.language ?? "");
  }, [status?.language]);
  const reduced = useReducedMotion();
  const enter = (i: number) =>
    reduced
      ? {}
      : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.3, delay: 0.04 * i, ease: "easeOut" as const } };

  useEffect(() => {
    const mark = (event: Event) => {
      document.documentElement.dataset.input = event.type === "keydown" ? "key" : "pointer";
    };
    window.addEventListener("keydown", mark, true);
    window.addEventListener("pointerdown", mark, true);
    return () => {
      window.removeEventListener("keydown", mark, true);
      window.removeEventListener("pointerdown", mark, true);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOverlay({ kind: "palette" });
        return;
      }
      if (event.key === "Escape") {
        if (job && job.status === "running") return;
        if (document.querySelector(".image-overlay")) return;
        if (pendingConfirm) {
          resolveConfirm(false);
          return;
        }
        if (overlay) setOverlay(null);
        return;
      }
      if (typing || overlay || job || pendingConfirm) return;
      if (!hasScanned) return;
      if (event.key.toLowerCase() === "j") {
        event.preventDefault();
        nextUnselected();
      }
      if (event.key.toLowerCase() === "a") {
        event.preventDefault();
        runAudit();
      }
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!scanning) runScan();
      }
      if (event.key === ",") {
        event.preventDefault();
        setOverlay({ kind: "settings" });
      }
      if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFocus(!focus);
      }
      if (/^[1-9]$/.test(event.key) && activeSlot) {
        const source = activeSlot.sources[Number(event.key) - 1];
        if (source && !(activeSlot.backup_only && source.is_vanilla)) {
          event.preventDefault();
          selectSource(activeSlot.path, source.id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay, job, pendingConfirm, resolveConfirm, hasScanned, setOverlay, nextUnselected, runScan, runAudit, scanning, focus, setFocus, activeSlot, selectSource]);

  if (!ready) return <Boot />;

  const editSlot = overlay?.path ? groups.flatMap((g) => g.slots).find((s) => s.path === overlay.path) ?? null : null;

  return (
    <div className={`app ${focus ? "is-focus" : ""}`}>
      <div className="app-body">
        <motion.aside className="app-side" {...enter(3)}>
          <Sidebar />
        </motion.aside>

        <div className="app-main">
          <motion.div {...enter(0)}>
            <TopBar />
          </motion.div>
          <motion.div {...enter(1)}>
            <ScanBar />
          </motion.div>
          {hasScanned && (
            <motion.div {...enter(2)}>
              <StatsBar />
            </motion.div>
          )}
          <motion.main className="workspace" {...enter(3)}>
            {hasScanned ? (
              <GroupDetail />
            ) : (
              <section className="detail">
                <Empty
                  title="请先设置路径并扫描 Mod 目录"
                  hint="扫描只读取文件签名、ANM2 结构与依赖，不会修改任何文件。所有路径与选项都在「运行配置」中。"
                  action={
                    <Button variant="primary" icon={<Settings2 size={14} />} onClick={() => setOverlay({ kind: "settings" })}>
                      打开运行配置
                    </Button>
                  }
                />
              </section>
            )}
          </motion.main>
        </div>
      </div>

      <motion.div {...enter(4)}>
        <ActionBar />
      </motion.div>

      {focus && (
        <button className="focus-exit" onClick={() => setFocus(false)}>
          <span>专注模式</span>
          <Kbd>F</Kbd>
        </button>
      )}

      {overlay?.kind === "palette" && <CommandPalette key="palette" />}
      {overlay?.kind === "settings" && <SettingsModal key="settings" />}
      {overlay?.kind === "audit" && <AuditModal key="audit" />}
      {(overlay?.kind === "apply" || overlay?.kind === "export") && <ConfirmModal key="confirm" mode={overlay.kind} />}
      {overlay?.kind === "anm2edit" && editSlot && <Anm2EditModal key={`anm2-${editSlot.path}`} slot={editSlot} />}
      {overlay?.kind === "textureedit" && editSlot && <TextureEditModal key={`tex-${editSlot.path}`} slot={editSlot} />}
      {pendingConfirm && <ConfirmDialog key="confirm-dialog" />}
      {overlay?.kind === "image" && overlay.src && <ImageModal src={overlay.src} />}
      {job && <JobOverlay key="job" />}
      <Toast />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

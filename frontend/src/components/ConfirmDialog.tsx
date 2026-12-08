import { useApp } from "../state/store";
import { Modal } from "./Modal";
import { Button } from "./ui";

export function ConfirmDialog() {
  const { pendingConfirm, resolveConfirm } = useApp();
  if (!pendingConfirm) return null;
  return (
    <Modal
      title={pendingConfirm.title}
      onClose={() => resolveConfirm(false)}
      footer={
        <>
          <Button variant="ghost" onClick={() => resolveConfirm(false)}>
            取消
          </Button>
          <Button variant={pendingConfirm.danger ? "danger" : "primary"} onClick={() => resolveConfirm(true)}>
            确认
          </Button>
        </>
      }
    >
      <p style={{ fontSize: 12.5, color: "var(--text-2)", lineHeight: 1.6 }}>{pendingConfirm.detail}</p>
    </Modal>
  );
}
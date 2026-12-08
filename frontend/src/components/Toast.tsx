import { motion, useReducedMotion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { useApp } from "../state/store";

export function Toast() {
  const { toast } = useApp();
  const reduced = useReducedMotion();
  if (!toast) return null;
  return (
    <motion.div
      key={toast.id}
      className={`toast toast-${toast.kind}`}
      role="status"
      aria-live="polite"
      initial={reduced ? false : { opacity: 0, y: 10, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 480, damping: 32 }}
    >
      {toast.kind === "success" ? <CheckCircle2 size={14} /> : toast.kind === "danger" ? <AlertCircle size={14} /> : <Info size={14} />}
      <span>{toast.message}</span>
    </motion.div>
  );
}
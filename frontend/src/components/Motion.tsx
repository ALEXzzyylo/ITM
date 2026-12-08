import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];

/**
 * Swaps wizard content with a slide that follows the direction of travel,
 * so going forward and going back read differently. Exits are subtler than entries.
 */
export function StepFlow({ id, order, children }: { id: string; order: readonly string[]; children: ReactNode }) {
  const reduced = useReducedMotion();
  const index = order.indexOf(id);
  const prev = useRef(index);
  const [dir, setDir] = useState(1);

  useLayoutEffect(() => {
    setDir(index >= prev.current ? 1 : -1);
    prev.current = index;
  }, [index]);

  if (reduced) return <>{children}</>;

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={id}
        initial={{ opacity: 0, x: 26 * dir, filter: "blur(5px)" }}
        animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, x: -12 * dir, filter: "blur(3px)" }}
        transition={{ duration: 0.36, ease: EASE_OUT }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** A sliding highlight that travels between the steps of a segmented control. */
export function StepMark({ id, active }: { id: string; active: boolean }) {
  const reduced = useReducedMotion();
  if (!active || reduced) return null;
  return <motion.span layoutId={id} className="step-mark" transition={{ type: "spring", stiffness: 420, damping: 34 }} />;
}

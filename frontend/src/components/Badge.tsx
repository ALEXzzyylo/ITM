import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BadgeSpec } from "../lib/labels";

export type BadgeTone = BadgeSpec["tone"];

export function Badge({
  tone = "gray",
  hint,
  children,
}: {
  tone?: BadgeTone;
  hint?: string;
  children: React.ReactNode;
}) {
  const el = (
    <span className={`badge badge-${tone}`} tabIndex={hint ? 0 : undefined}>
      {children}
    </span>
  );
  return hint ? <Tip text={hint}>{el}</Tip> : el;
}

export function BadgeRow({ specs }: { specs: BadgeSpec[] }) {
  return (
    <>
      {specs.map((b) => (
        <Badge key={b.key} tone={b.tone} hint={b.hint}>
          {b.label}
        </Badge>
      ))}
    </>
  );
}

export function Tip({ text, children }: { text: string; children: React.ReactNode }) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<number | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const hide = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setPos(null);
  }, []);

  const show = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      const half = 140;
      const left = Math.min(Math.max(rect.left + rect.width / 2, half + 8), window.innerWidth - half - 8);
      const below = rect.top < 70;
      setPos({ left, top: below ? rect.bottom + 7 : rect.top - 7, below });
    }, 120);
  }, []);

  useEffect(() => hide, [hide]);

  return (
    <>
      <span
        className="tip-anchor"
        ref={anchorRef}
        onPointerEnter={show}
        onPointerLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {children}
      </span>
      {pos &&
        createPortal(
          <div
            className="tip is-visible"
            role="tooltip"
            style={{
              left: pos.left,
              top: pos.top,
              transform: pos.below ? "translateX(-50%)" : "translate(-50%, -100%)",
            }}
          >
            {text}
          </div>,
          document.body,
        )}
    </>
  );
}
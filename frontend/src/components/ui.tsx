import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { animate } from "framer-motion";
import { Tip } from "./Badge";

export function Count({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    const controls = animate(display, value, {
      duration: 0.45,
      ease: "easeOut",
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <>{display}</>;
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md";
  icon?: React.ReactNode;
  loading?: boolean;
};

export function Button({
  variant = "outline",
  size = "md",
  icon,
  loading,
  className = "",
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={`btn btn-${variant} ${size === "sm" ? "btn-sm" : ""} ${className}`}
      disabled={disabled || loading}
      {...rest}
      onPointerMove={variant === "primary" ? foilMove : rest.onPointerMove}
      onPointerLeave={variant === "primary" ? foilLeave : rest.onPointerLeave}
    >
      {loading ? <Loader2 className="spin" size={14} aria-hidden="true" /> : icon}
      <span>{children}</span>
    </button>
  );
}

export function IconButton({
  label,
  className = "",
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <label className="toggle">
      <span className="toggle-copy">
        <span className="toggle-label">{label}</span>
        {hint && <span className="toggle-hint">{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-thumb" />
      </span>
    </label>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function foilMove(e: React.PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  if (r.width > 0) el.style.setProperty("--mx", ((e.clientX - r.left) / r.width).toFixed(3));
}

export function foilLeave(e: React.PointerEvent<HTMLElement>) {
  e.currentTarget.style.setProperty("--mx", "0.5");
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <Loader2 size={size} className="spin" aria-hidden="true" />;
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
      {action}
    </div>
  );
}

export function InfoDot({ hint }: { hint: string }) {
  return (
    <Tip text={hint}>
      <i className="info-dot" tabIndex={0} role="note" aria-label={hint}>
        i
      </i>
    </Tip>
  );
}

export function ScrollText({ text, className = "" }: { text: string; className?: string }) {
  const outerRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [distance, setDistance] = useState(0);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const measure = () => setDistance(Math.max(0, inner.scrollWidth - outer.clientWidth + 6));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [text]);

  return (
    <span ref={outerRef} className={`scroll-text ${distance > 0 ? "is-overflow" : ""} ${className}`} title={text}>
      <span
        ref={innerRef}
        className="scroll-text-inner"
        style={
          {
            "--scroll-distance": `-${distance}px`,
            "--scroll-duration": `${Math.max(3.2, distance / 20)}s`,
          } as React.CSSProperties
        }
      >
        {text}
      </span>
    </span>
  );
}

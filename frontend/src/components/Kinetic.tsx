import { Fragment, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";

/**
 * Splits a string so each character rises into place with its own delay.
 * Characters are grouped by word so lines still break at spaces.
 * Remount it (change `key`) to replay.
 */
export function Kinetic({ text, className = "" }: { text: string; className?: string }) {
  const reduced = useReducedMotion();
  if (reduced) return <span className={className}>{text}</span>;

  const words = text.split(" ");
  let i = 0;
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span className="kinetic" aria-hidden="true">
        {words.map((word, w) => (
          <Fragment key={w}>
            <span className="kinetic-word">
              {Array.from(word).map((ch) => (
                <span key={i} style={{ "--i": i++ } as CSSProperties}>
                  {ch}
                </span>
              ))}
            </span>
            {w < words.length - 1 && <span className="kinetic-gap" style={{ "--i": i++ } as CSSProperties} />}
          </Fragment>
        ))}
      </span>
    </span>
  );
}

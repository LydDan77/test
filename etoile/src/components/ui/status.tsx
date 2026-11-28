import type { ReactNode } from "react";
import { cx } from "./cx";
import { StarGlyph } from "./star-glyph";
import { tidy } from "./text";

// Status: a word plus a shape (DESIGN.md section 7). Never colour alone, never a shape alone.
// What each one means for a star is the table in DESIGN.md section 1.
//
//   done   a filled ink circle with a tick     settled                    "All 9 booked"
//   going  a circle, left half filled          under way                  "7 of 9 have replied"
//   wait   a dashed circle                     not started                "No reply yet"
//   none   a circle with a dash                not needed                 "Not needed"
//   plain  no shape                            a figure, not a status     "$4,280 so far"
//   next   the ringed star, words in gold-ink  needs you                  "Needs you"
//
// The same shapes describe people on travel day ("In the air from London" is under way).

export type StatusKind = "done" | "going" | "wait" | "none" | "plain" | "next";

/** The shape alone. Use <Status>; this is for a legend or a custom row. Hidden from screen readers. */
export function StatusShape({ kind, className }: { kind: StatusKind; className?: string }) {
  const size = className ?? "size-[18px]";
  if (kind === "plain") return null;
  if (kind === "next") return <StarGlyph kind="next" className={cx(size, "mt-px")} />;
  const classes = cx("mt-px flex-none", size, kind === "wait" || kind === "none" ? "text-ink-3" : "text-ink");
  switch (kind) {
    case "done":
      return (
        <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill="currentColor" />
          <path d="M7.2 12.4l3.2 3.2 6.4-6.9" fill="none" stroke="var(--surface)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "going":
      return (
        <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9.9" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M12 2.1a9.9 9.9 0 0 0 0 19.8z" fill="currentColor" />
        </svg>
      );
    case "wait":
      return (
        <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9.9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeDasharray="3.6 4.18" strokeLinecap="round" />
        </svg>
      );
    case "none":
      return (
        <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9.9" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M7.5 12h9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
  }
}

export function Status({
  kind,
  size = "m",
  center = false,
  className,
  children,
}: {
  kind: StatusKind;
  /** `m`: 15px words and an 18px shape (a tile, a row). `s`: 13px and 16px (under a name, a kicker, a stop). */
  size?: "m" | "s";
  /** Centre the shape on the words: for one short line (a kicker). */
  center?: boolean;
  className?: string;
  /** The words. Always there: "All 9 booked", "Needs you". */
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "flex gap-[7px] text-left leading-[1.36]",
        center ? "items-center" : "items-start",
        size === "s" ? "text-13" : "text-15",
        kind === "next" ? "font-bold text-next-ink" : "font-semibold text-ink-2",
        className,
      )}
    >
      <StatusShape kind={kind} className={cx(size === "s" ? "size-4" : "size-[18px]", center && "mt-0")} />
      <span className="min-w-0">{tidy(children)}</span>
    </span>
  );
}

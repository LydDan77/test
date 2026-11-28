import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import "./sky.css";

// The lockup: the one way a time that stands on its own is shown (DESIGN.md section 9).
//
//   the 12-hour time, large, in tabular numerals, its colon a little raised, with AM or PM
//   beside it on the baseline; and directly beneath it, left-aligned with it, the 24-hour time
//   in the mono face: four digits and no colon. 2:41 PM over 1441.
//
// There is one of these. A clock that ticks (src/components/sky/clock.tsx) and a plan's fixed
// time (<Time variant="lockup">, src/components/ui/time.tsx) both draw this face, with the
// rules in sky.css (`.sk-lockup…`), so the two can never drift apart.
//
// This is only the face: digits and nothing else. It is hidden from screen readers; whoever
// uses it says the time in words (a clock is one sentence; <Time> carries its own).
//
//   where                              size   12-hour   AM/PM   24-hour
//   a clock under 236px wide           m      40        15      15
//   a clock 236px wide or more         m      56        20      20     (by its container)
//   "Right now in …", "Leave home by"  l      56        18      18
//   a stop on travel day               s      20 (700)  13      13, in --ink-2 on paper

export type LockupSize = "s" | "m" | "l";

export type LockupFaceProps = {
  /** "2:41", or for a person who chose 24-hour time "14:41" or "1441". Null: dashes hold its place. */
  time: string | null;
  period?: "AM" | "PM" | null;
  /** The line beneath: "1441", "14:41" or "1441 CST". Null when the person's style has none. */
  military?: string | null;
  /** Beside the 24-hour time, in a small glass tag: "Tomorrow", "Yesterday". Clocks only. */
  day?: string | null;
  size?: LockupSize;
  /** A plan's time, not a clock: it does not tick and its colon does not blink. */
  fixed?: boolean;
  /** The minute has just turned: the digits drop in and the 24-hour time follows. */
  turning?: boolean;
  /** Keep the second row's height even when there is nothing in it, so clocks in a row line up. */
  keepRow?: boolean;
  /** On a sky a small lockup's 24-hour line is white like the rest; on paper it is quieter ink. */
  onSky?: boolean;
  /** The element the face is: a <span> in a clock, or the <time> that owns it. */
  as?: "span" | "time";
  dateTime?: string;
  className?: string;
  /** Before the digits, inside the element: the words a screen reader says (visually hidden). */
  children?: ReactNode;
};

const SIZE: Record<LockupSize, string | false> = { s: "sk-lockup-s", m: false, l: "sk-lockup-xl" };

export function LockupFace({ time, period, military, day, size = "m", fixed = false, turning = false, keepRow = false, onSky = false, as: Tag = "span", dateTime, className, children }: LockupFaceProps) {
  const [hours, minutes] = time === null ? ["–", "––"] : time.includes(":") ? time.split(":") : [time, null];
  const row = military || day || keepRow || time === null;
  return (
    <Tag
      className={cx("sk-lockup", SIZE[size], fixed && "sk-lockup-fixed", turning && "is-turning", onSky && "sk-lockup-on-sky", className)}
      dateTime={Tag === "time" ? dateTime : undefined}
      // In a clock the whole face is decoration: the clock itself is one sentence. A <time>
      // keeps its hidden words readable and hides only the digits.
      aria-hidden={Tag === "span" ? "true" : undefined}
    >
      {children}
      <span className="sk-lockup-12" aria-hidden={Tag === "time" ? "true" : undefined}>
        {/* keyed by the time, so the digits that drop in are new ones */}
        <span className="sk-t12" key={time ?? "none"}>
          {hours}
          {minutes === null ? null : (
            <>
              {/* the colon sits a little high, as on a clock face */}
              <span className="sk-colon">:</span>
              {minutes}
            </>
          )}
        </span>
        {period ? <span className="sk-ap">{period}</span> : null}
      </span>
      {row ? (
        <span className="sk-lockup-24" aria-hidden={Tag === "time" ? "true" : undefined}>
          {time === null ? <span className="sk-mil">––––</span> : military ? <span className="sk-mil" key={military}>{military}</span> : null}
          {day ? <span className="sk-daytag">{day}</span> : null}
        </span>
      ) : null}
    </Tag>
  );
}

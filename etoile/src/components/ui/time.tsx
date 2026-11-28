import { LockupFace, type LockupSize } from "@/components/sky/lockup";
import { clockOptionsFor, formatClock, toEpochMs, type ClockContext, type ClockOptions, type InstantInput, type MilitaryStyle, type TimeStyle } from "@/lib/time";
import { cx } from "./cx";

// <Time>: any time, shown the way the person asked for it (DESIGN.md section 9).
//
// "Every time that stands on its own is shown both ways, the 24-hour time smaller, directly
// beneath. A time inside a sentence is written once, as 9:30 AM."
//
//   <Time at={stop.at} tz={stop.tz} user={user} variant="lockup" size="s" />     a stop on travel day
//   <Time at={leaveBy} tz={home.tz} user={user} variant="lockup" size="l" onSky /> "Leave home by"
//   Megan lands at <Time at={arrival.at} tz={arrival.tz} user={user} />.          inside a sentence
//
// This is a plan's time: it does not tick and its colon does not blink. A clock that ticks is
// the world clock in src/components/sky. Both draw the same face (<LockupFace>,
// src/components/sky/lockup.tsx): there is one lockup.
//
// For a screen reader a time is always words inside the <time> element: "9:30 AM, 0930 in
// 24-hour time". (An aria-label is not allowed on <time>, and a reader that follows the rules
// would say nothing at all: the visible digits of a lockup are hidden from it on purpose.)
//
// What is shown comes from the person's settings through formatClock() and clockOptionsFor()
// (src/lib/time): their time style (12-hour with the 24-hour time, 12-hour only, or 24-hour),
// how they write the 24-hour time (1441 or 14:41), and whether they asked for the 24-hour time
// everywhere. A lockup is a time standing on its own, so it carries the 24-hour line unless
// their style has none. Inside a sentence the 24-hour time appears, beside the time, only for
// someone who asked for it everywhere.
// Always pass the zone of the place where the thing happens: the app never guesses a zone.

type TimeUser = { timeStyle: TimeStyle; militaryStyle: MilitaryStyle; show24hEverywhere: boolean } | null | undefined;

export type TimeParts = {
  /** "9:30" in 12-hour style, "09:30" or "0930" in 24-hour style. */
  time: string;
  /** "AM" or "PM"; null in 24-hour style. */
  period: "AM" | "PM" | null;
  /** The 24-hour time to show with it ("0930" or "09:30"), or null when there is none to show. */
  military: string | null;
  /** The zone's short name at that moment: "CST". */
  zone: string;
  /** For a screen reader: "9:30 AM, 0930 in 24-hour time". */
  spoken: string;
  /** For <time dateTime>: the instant in UTC. */
  iso: string;
};

/**
 * The pieces <Time> lays out. Exported so that a component that draws its own lockup (a
 * picture, a keepsake) reads the person's settings the same way.
 */
export function timeParts(at: InstantInput, tz: string, options: ClockOptions = {}): TimeParts {
  const reading = formatClock(at, tz, options);
  const digits = (options.militaryStyle ?? "1441") === "1441" ? reading.h24.compact : reading.h24.colon;
  const is24 = (options.style ?? "12h_with_24h") === "24h";
  const military = reading.secondary === null ? null : digits;
  const said = is24 ? reading.h24.colon : reading.h12.text;
  return {
    time: is24 ? digits : reading.h12.time,
    period: is24 ? null : reading.h12.period,
    military,
    zone: reading.zone,
    spoken: military ? `${said}, ${military} in 24-hour time` : said,
    iso: new Date(toEpochMs(at)).toISOString(),
  };
}

export type TimeProps = {
  /** The instant: a Date, epoch milliseconds, or an ISO string ending in Z. */
  at: InstantInput;
  /** The IANA zone of the place where it happens (PlaceRef.tz). */
  tz: string;
  /** The signed-in person (their time settings), or null for a visitor on a share page. */
  user?: TimeUser;
  /**
   * `inline` (the default): inside a sentence, written once.
   * `lockup`: standing on its own, the 24-hour time beneath.
   */
  variant?: "inline" | "lockup";
  /** A lockup's size: `s` a stop (20px), `m` (40px), `l` the one big time (56px). */
  size?: LockupSize;
  /** Add the zone's short name after the 24-hour time ("0930 CST"): when the place is not otherwise named. */
  zone?: boolean;
  /** On a sky or a plate: white words. On paper the 24-hour line of a small lockup is quieter ink. */
  onSky?: boolean;
  /**
   * Override where this time is shown, for the 24-hour rule. A lockup is "clock" and an inline
   * time is "elsewhere" unless you say otherwise.
   */
  context?: ClockContext;
  className?: string;
};

export function Time({ at, tz, user, variant = "inline", size = "m", zone = false, onSky = false, context, className }: TimeProps) {
  const options = clockOptionsFor(user, context ?? (variant === "lockup" ? "clock" : "elsewhere"));
  const parts = timeParts(at, tz, options);

  if (variant === "inline") {
    // joined with a non-breaking space: "9:30 AM" never breaks across a line
    const written = parts.period ? `${parts.time}\u00a0${parts.period}` : parts.time;
    // Written once. Only for someone who asked for the 24-hour time everywhere do its digits
    // follow, at 15px in supporting ink (one of the ten sizes; on a sky they keep the sentence's colour).
    if (!parts.military) {
      return (
        <time dateTime={parts.iso} className={cx("tabular whitespace-nowrap", className)}>
          {written}
        </time>
      );
    }
    return (
      <time dateTime={parts.iso} className={cx("tabular whitespace-nowrap", className)}>
        <span className="sr-only">{parts.spoken}</span>
        <span aria-hidden="true">
          {written} <span className={cx("font-code text-15 font-medium tracking-[0.06em]", !onSky && "text-ink-2")}>{parts.military}</span>
        </span>
      </time>
    );
  }

  return (
    <LockupFace
      as="time"
      dateTime={parts.iso}
      time={parts.time}
      period={parts.period}
      military={parts.military ? (zone ? `${parts.military} ${parts.zone}` : parts.military) : null}
      size={size}
      fixed
      onSky={onSky}
      className={cx(onSky ? "text-on-sky" : "text-ink", className)}
    >
      <span className="sr-only">{parts.spoken}</span>
    </LockupFace>
  );
}

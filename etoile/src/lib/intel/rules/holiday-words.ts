// Holiday roads and airports: the sentences people read.
//
// The engine's own sentences are research notes. These are written for a person, from the same
// facts, and how sure they sound depends on how good the evidence is (research report, section
// 12, note 3):
//
//   a forecast published for this year   "is forecast to be", and whose forecast it is
//   multi-year   (several years agree)   stated plainly: "is usually"
//   single-year  (one year's forecast)   "is expected to be"
//   inferred, background                 "is typically", and hours rounded to the whole hour
//
// Nothing here ever says a rule-based day "is" busy as a bare fact (product spec 10.9).
// Pure: no network, no clock.

import { dayText, durationWords, type Wording } from "@/lib/people/text";
import {
  arrivalMinutes,
  holidayPeriodDays,
  severityGap,
  type Evidence,
  type HolidayPeriodId,
  type TimeWindow,
} from "./holiday-engine";
import type { HolidayDayAdvice } from "./holiday-overrides";
import { betterTimeText, toWholeHours, windowsText } from "./words";

/** How sure a holiday sentence sounds. */
export type HolidayHedge = "forecast" | "usually" | "expected" | "typically";

/** The hedge an answer calls for: a published forecast first, then the evidence class. */
export function hedgeFor(advice: Pick<HolidayDayAdvice, "evidence" | "published">): HolidayHedge {
  if (advice.published) return "forecast";
  return HEDGE_BY_EVIDENCE[advice.evidence];
}

const HEDGE_BY_EVIDENCE: Record<Evidence, HolidayHedge> = {
  "multi-year": "usually",
  "single-year": "expected",
  inferred: "typically",
  background: "typically",
};

/** "is usually", "is typically" …: what goes between the day and what it is like. */
const IS: Record<HolidayHedge, string> = {
  forecast: "is forecast to be",
  usually: "is usually",
  expected: "is expected to be",
  typically: "is typically",
};

const NAMES: Record<HolidayPeriodId, string> = {
  thanksgiving: "Thanksgiving",
  "christmas-new-year": "Christmas",
  "memorial-day": "Memorial Day",
  "independence-day": "the Fourth of July",
  "labor-day": "Labor Day",
  "mlk-day": "Martin Luther King Jr. Day",
  "presidents-day": "Presidents' Day",
  easter: "Easter",
  juneteenth: "Juneteenth",
  "columbus-day": "Columbus Day",
  "veterans-day": "Veterans Day",
};

/**
 * What people call a holiday period: "Thanksgiving", "the Fourth of July". The year-end period
 * is "Christmas" up to December 30 and "New Year" from New Year's Eve on (`offset` is days from
 * December 25).
 */
export function holidayName(period: HolidayPeriodId, offset: number | null = null): string {
  if (period === "christmas-new-year" && offset !== null && offset >= 6) return "New Year";
  return NAMES[period];
}

export type HolidayDayWords = {
  /** One sentence: "Wed, Dec 23 is typically the hardest day on the roads around Christmas." */
  headline: string;
  /** The hours to avoid: "Roads are typically slowest noon–7 PM." Null when no stretch stands out. */
  windows: string | null;
  /** One sentence of advice: "Leave before 10 AM if you can." Null when there is nothing to advise. */
  advice: string | null;
  /** For "Why am I seeing this?": where the pattern comes from and how far to trust it. */
  explain: string;
  /** Who to credit: "Holiday travel patterns", or "AAA and INRIX forecast for 2026". */
  sourceName: string;
  hedge: HolidayHedge;
};

export type DescribeHolidayOptions = {
  /** How times are written (the person's own style). */
  wording?: Wording;
  /**
   * True (the default) when people are actually travelling that day. False for a day in the
   * middle of the stay: the advice then begins "If you are driving that day".
   */
  travelling?: boolean;
  /** For a flying day: the airport they leave from ("SEA"). */
  airport?: string | null;
  /** For a flying day: true when the flight leaves the country (three hours at the airport, not two). */
  international?: boolean;
};

/**
 * The sentences for one holiday day, worded as surely as its evidence allows.
 *
 *   const day = holidayTravelAdvice("2026-12-23", "drive");
 *   const words = describeHolidayDay(day);
 *   words.headline   // "Wed, Dec 23 is typically the hardest day on the roads around Christmas."
 *   words.windows    // "Roads are typically slowest noon–7 PM."
 *   words.advice     // "Leave before 10 AM if you can."
 *
 * Meant for days inside a holiday period (`advice.period` is not null). For an ordinary day the
 * headline simply names the weekday pattern; the heads-up rules never show those.
 */
export function describeHolidayDay(advice: HolidayDayAdvice, options: DescribeHolidayOptions = {}): HolidayDayWords {
  const wording = options.wording ?? {};
  const hedge = hedgeFor(advice);
  const rounded = hedge === "typically";
  const day = dayText(advice.date);
  const holiday = advice.period ? holidayName(advice.period, advice.offset) : null;
  const around = holiday ? ` around ${holiday}` : "";

  // --- the headline ---
  let what: string;
  if (advice.mode === "drive") {
    switch (advice.severity) {
      case "severe":
        what = `${standing(advice) === "only" ? "the hardest day" : "one of the hardest days"} on the roads${around}`;
        break;
      case "heavy":
        what = `a heavy day on the roads${around}`;
        break;
      case "moderate":
        what = `busier than usual on the roads${around}`;
        break;
      case "low":
        what = `an easy day on the roads${around}`;
        break;
    }
  } else {
    switch (advice.severity) {
      case "severe":
        what = "one of the busiest days of the year to fly";
        break;
      case "heavy":
        what = `a busy day to fly${around}`;
        break;
      case "moderate":
        what = `busier than usual at airports${around}`;
        break;
      case "low":
        what = `an easy day to fly${around}`;
        break;
    }
  }
  const headline = `${day} ${IS[hedge]} ${what}.`;

  // --- the hours to avoid ---
  const avoid = advice.avoid?.map((window): TimeWindow => (rounded ? toWholeHours(window) : window)) ?? null;
  const label = advice.published?.label ?? null;
  let windows: string | null = null;
  if (advice.mode === "drive") {
    if (avoid && !advice.allDay) {
      const hours = windowsText(avoid, wording);
      const busy = advice.severity === "heavy" || advice.severity === "severe";
      if (hedge === "forecast") windows = `${label}: slowest ${hours}.`;
      else if (hedge === "expected") windows = busy ? `Expect the slowest roads ${hours}.` : `Expect the busiest stretch ${hours}.`;
      else windows = busy ? `Roads are ${hedge} slowest ${hours}.` : `The busiest stretch is ${hedge} ${hours}.`;
    } else if (advice.allDay) {
      windows = hedge === "forecast" ? `${label}: slow for most of the day.` : hedge === "expected" ? "Expect slow roads for most of the day." : `Roads are ${hedge} slow for most of the day.`;
    } else if (hedge === "forecast") {
      windows = `${label}: little traffic expected.`;
    }
  } else if (advice.allDay) {
    windows = hedge === "forecast" ? `${label}: busy all day.` : hedge === "expected" ? "Expect airports to be busy all day." : `Airports are ${hedge} busy all day.`;
  } else if (avoid) {
    const hours = windowsText(avoid, wording);
    windows = hedge === "forecast" ? `${label}: busiest ${hours}.` : hedge === "expected" ? `Expect airports to be busiest ${hours}.` : `Airports are ${hedge} busiest ${hours}.`;
  }

  // --- one sentence of advice ---
  let tip: string | null = null;
  if (advice.mode === "drive") {
    const better = betterTimeText(advice.bestWindows, wording, rounded);
    if (options.travelling === false) tip = better ? `If you are driving that day, go ${better}.` : null;
    // On an easy day the better time is a nicety, not something to plan around.
    else if (advice.severity === "low") tip = better ? `Any time of day works. It is clearest ${better}.` : "Any time of day works.";
    else if (better) tip = `Leave ${better} if you can.`;
  } else if (advice.severity === "heavy" || advice.severity === "severe") {
    const lead = arrivalMinutes({ international: options.international === true, severity: advice.severity });
    tip = `Be at ${options.airport?.trim() || "the airport"} ${durationWords(lead)} before your flight.`;
  }

  return { headline, windows, advice: tip, explain: explain(advice, hedge, holiday), sourceName: label ?? "Holiday travel patterns", hedge };
}

/** Whether a severe day is the only one that bad in its period, or one of several. */
function standing(advice: HolidayDayAdvice): "only" | "one_of" {
  const peers = holidayPeriodDays(advice.date, advice.mode).filter((day) => severityGap(day.severity, advice.severity) >= 0);
  return peers.length <= 1 ? "only" : "one_of";
}

function explain(advice: HolidayDayAdvice, hedge: HolidayHedge, holiday: string | null): string {
  const what = advice.mode === "drive" ? "roads" : "airports";
  const pattern = holiday ? `the usual pattern on ${what} around ${holiday}` : `the usual weekly pattern on ${what}`;
  const live = advice.mode === "drive" ? "It is not live traffic." : "It is not about your flight itself.";
  switch (hedge) {
    case "forecast":
      return `This comes from the ${advice.published?.label}, on top of ${pattern}. ${live}`;
    case "usually":
      return `This comes from ${pattern}: several years of AAA, INRIX and TSA forecasts agree on it. ${live}`;
    case "expected":
      return `This comes from ${pattern}, going by one year's forecast. ${live}`;
    case "typically":
      return advice.evidence === "inferred"
        ? `This comes from ${pattern}, worked out from similar years. No forecast for this year is out yet. ${live}`
        : `This comes from ${pattern}, as a general rule of thumb. ${live}`;
  }
}

/**
 * The better-day tip for flights that are not booked yet (rule H5):
 * "Flying Mon, Dec 21 instead of Tue, Dec 22 typically avoids the busiest day."
 */
export function betterDayHeadline(busy: HolidayDayAdvice, calmer: HolidayDayAdvice): string {
  const hedge = hedgeFor(busy.published || calmer.published ? busy : { evidence: weaker(busy.evidence, calmer.evidence), published: null });
  const verb = hedge === "forecast" ? "is forecast to avoid" : hedge === "expected" ? "is expected to avoid" : `${hedge} avoids`;
  return `Flying ${dayText(calmer.date)} instead of ${dayText(busy.date)} ${verb} the busiest day.`;
}

const EVIDENCE_ORDER: Evidence[] = ["multi-year", "single-year", "inferred", "background"];

/** The weaker of two evidence classes: a claim about two days is only as good as the worse one. */
export function weaker(a: Evidence, b: Evidence): Evidence {
  return EVIDENCE_ORDER[Math.max(EVIDENCE_ORDER.indexOf(a), EVIDENCE_ORDER.indexOf(b))];
}

// Holiday roads and airports: the rules engine.
//
// A port of research/holiday-traffic-rules.reference.mjs (rules version 2026-11-26), the
// reference engine that goes with research/holiday-traffic.md. The day tables, severities,
// windows, evidence classes and source ids are the reference's own, unchanged; the test beside
// this file checks every day from 2024 to 2040 against the reference's answers.
//
// What it answers: for one local calendar date and one way of travelling (by road or by air),
// how busy that day usually is around the eleven US holiday periods, which hours to avoid, which
// are better, and how good the evidence is. It knows nothing about roads outside the United
// States, about one particular road, or about today's traffic.
//
// Three things differ from the reference, all on purpose:
//  - dates are local-date strings handled with @/lib/time, not Date objects;
//  - `bestWindows` keeps "or after 21:00" when the text before it has a note in brackets (the
//    reference dropped it);
//  - the reference's `advice` sentence is here as `basis`. It is the researcher's own wording,
//    with source names and figures in it, and is NOT written for people: never show it.
//    ./holiday-words.ts writes what people read, from the same fields, with the hedging each
//    evidence class calls for.
//
// Evidence classes (kept on every answer; the wording depends on them):
//   "multi-year"   two or more years of AAA, INRIX, TSA or FAA material agree
//   "single-year"  one year's forecast only
//   "inferred"     worked out from similar years; no source states it
//   "background"   general knowledge, not checked
//
// Every clock time is LOCAL time at the place being driven through or the departure airport.
// Never convert them to another zone. Pure: no network, no clock, no database.

import { addDays, compareDates, diffDays, parseLocalDate, toLocalDate, weekday, type LocalDate } from "@/lib/time";

/** The date the rule tables were last revised against the research. */
export const HOLIDAY_RULES_VERSION = "2026-11-26";

export type TravelMode = "drive" | "fly";
export type TrafficSeverity = "low" | "moderate" | "heavy" | "severe";
export type Evidence = "multi-year" | "single-year" | "inferred" | "background";
/** A stretch of local clock time: ["11:00", "20:00"]. */
export type TimeWindow = [start: string, end: string];

export type HolidayPeriodId =
  | "thanksgiving"
  | "christmas-new-year"
  | "memorial-day"
  | "independence-day"
  | "labor-day"
  | "mlk-day"
  | "presidents-day"
  | "easter"
  | "juneteenth"
  | "columbus-day"
  | "veterans-day";

/** One way of travelling on one day of a holiday period. */
export type ModeRule = {
  severity: TrafficSeverity;
  /** The hours to avoid. Null when no stretch of the day stands out. */
  avoid: TimeWindow[] | null;
  /** True when the whole day is busy (the peak days in the air). */
  allDay: boolean;
  /** The better time, as the research wrote it: "before 10:00 or after 20:00". For reading by code, use `bestWindows`. */
  best: string;
  /** `best` as windows. */
  bestWindows: TimeWindow[];
  /** The researcher's sentence. Not wording for people. */
  basis: string;
  /** Set when the evidence for this way of travelling differs from the day's (see FLY_EVIDENCE). */
  evidence?: Evidence;
};

export type DayRule = {
  /** "outbound-peak", "outbound", "holiday", "eve", "return", "return-peak", "shoulder-outbound", "shoulder-return", "mid-weekend" … */
  role: string;
  drive: ModeRule;
  fly: ModeRule;
  /** How good the evidence for the road windows is. */
  evidence: Evidence;
  /** Ids from the source registry in research/holiday-traffic.md section 11. */
  sources: string[];
  note?: string;
};

type Anchor =
  | { kind: "nthWeekdayOfMonth"; month: number; weekday: number; nth: number }
  | { kind: "lastWeekdayOfMonth"; month: number; weekday: number }
  | { kind: "fixedDate"; month: number; day: number }
  | { kind: "easterSunday" };

type DayTable = Record<string, DayRule>;

export type HolidayPeriodRules = {
  id: HolidayPeriodId;
  /** The research's name for the period. For people, use holidayName() in ./holiday-words. */
  name: string;
  anchor: Anchor;
  /** Day rules by offset in days from the anchor ("-2" is two days before). */
  days?: DayTable;
  /** For holidays on a fixed date: one table per weekday the date can fall on (0 = Sunday). */
  variantsByWeekday?: Record<number, { evidence?: Evidence; note?: string; days: DayTable }>;
};

// --- dates ------------------------------------------------------------------------------------------

/** The n-th `weekdayIndex` (0 = Sunday) of a month. */
export function nthWeekday(year: number, month: number, weekdayIndex: number, n: number): LocalDate {
  const first = toLocalDate(year, month, 1);
  return addDays(first, ((weekdayIndex - weekday(first) + 7) % 7) + 7 * (n - 1));
}

/** The last `weekdayIndex` (0 = Sunday) of a month. */
export function lastWeekday(year: number, month: number, weekdayIndex: number): LocalDate {
  const last = addDays(month === 12 ? toLocalDate(year + 1, 1, 1) : toLocalDate(year, month + 1, 1), -1);
  return addDays(last, -((weekday(last) - weekdayIndex + 7) % 7));
}

/** Western Easter Sunday (the anonymous Gregorian algorithm). */
export function easterSunday(year: number): LocalDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const dd = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - dd - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return toLocalDate(year, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

// --- the severity scale (the researcher's calibration, report section 2.2) ------------------------

export const TRAFFIC_SEVERITIES: readonly TrafficSeverity[] = ["low", "moderate", "heavy", "severe"];

/** What each level means, in the research's words. For whoever maintains the tables, not for people. */
export const severityScale = {
  drive: {
    low: 'Up to ~1.15x normal trip time. INRIX wording: "minimal traffic impact expected".',
    moderate: "~1.15x-1.4x normal trip time on main corridors in the avoid window.",
    heavy: "~1.4x-2.0x normal trip time on main corridors in the avoid window.",
    severe: '2.0x or more on the worst corridors of the largest metros (INRIX: "more than double"; measured examples +132% to +166%).',
  },
  fly: {
    low: "TSA national throughput under ~2.3M/day (holiday itself; flights roughly half of peak-day count).",
    moderate: "~2.3M-2.7M/day.",
    heavy: "~2.7M-2.95M/day.",
    severe: "~2.95M/day or more (all ten busiest TSA days ever exceed 3.0M).",
  },
  /** How much longer a drive takes inside the hours to avoid: [low end, high end] of normal. */
  multiplier: { low: [1.0, 1.15], moderate: [1.15, 1.4], heavy: [1.4, 2.0], severe: [2.0, 2.7] },
} as const;

// --- building one day rule ------------------------------------------------------------------------

const day = (role: string, drive: ModeRule, fly: ModeRule, evidence: Evidence, sources: string[], note?: string): DayRule => ({
  role,
  drive,
  fly,
  evidence,
  sources,
  ...(note ? { note } : {}),
});

const NAMED: Record<string, TimeWindow[]> = {
  any: [["00:00", "23:59"]],
  morning: [["05:00", "10:00"]],
  midday: [["10:00", "14:00"]],
  afternoon: [["14:00", "18:00"]],
  daytime: [["07:00", "18:00"]],
};

/**
 * The research's "best time" text as windows: "before 10:00 or after 20:00" gives
 * [["05:00", "10:00"], ["20:00", "23:59"]]; "first flight of the day" gives the morning.
 * A note in brackets is skipped, not treated as the end of the text.
 */
export function parseBest(text: string): TimeWindow[] {
  const t = text.replace(/\([^)]*\)/g, " ");
  const out: TimeWindow[] = [];
  const range = /(\d\d:\d\d)-(\d\d:\d\d)/.exec(t);
  if (range) out.push([range[1], range[2]]);
  const before = /before (\d\d:\d\d)/.exec(t);
  if (before) out.push(["05:00", before[1]]);
  const after = /after (\d\d:\d\d)/.exec(t);
  if (after) out.push([after[1], "23:59"]);
  if (out.length) return out;
  if (/first flight|morning/.test(t)) return NAMED.morning;
  for (const k of Object.keys(NAMED)) if (t.includes(k)) return NAMED[k];
  return NAMED.any;
}

// avoid: null | [start, end] | [start, end, start, end] (two windows) | ["all day"]
const dr = (severity: TrafficSeverity, avoid: string[] | null, best: string, basis: string): ModeRule => {
  const allDay = !!avoid && avoid[0] === "all day";
  const windows: TimeWindow[] | null = !avoid
    ? null
    : allDay
      ? [["00:00", "23:59"]]
      : avoid.length === 4
        ? [[avoid[0], avoid[1]], [avoid[2], avoid[3]]]
        : [[avoid[0], avoid[1]]];
  return { severity, avoid: windows, allDay, best, bestWindows: parseBest(best), basis };
};

// --- holiday periods with fixed offsets (in days from the anchor date) -----------------------------
const thanksgiving: HolidayPeriodRules = {
  id: "thanksgiving", name: "Thanksgiving", anchor: { kind: "nthWeekdayOfMonth", month: 11, weekday: 4, nth: 4 },
  days: {
    "-3": day("shoulder-outbound",
      dr("moderate", ["15:00", "19:00"], "before 14:00 or after 19:30", "Monday is the calm outbound day: leave before the evening commute and you miss the Tuesday-Wednesday crush."),
      dr("moderate", null, "any; morning flights", "Flying out Monday beats Tuesday and Wednesday on both crowds and fares."),
      "inferred", ["AAA-TG-2024"], "AAA window only starts Tuesday (since 2024); no INRIX table for Monday."),
    "-2": day("outbound-peak",
      dr("severe", ["12:00", "21:00"], "before 11:00 (latest: before noon) or after 21:00", "Tuesday afternoon is as bad as Wednesday in big metros: be on the road before late morning or wait until after 9 pm."),
      dr("heavy", ["05:00", "09:00"], "midday flights; arrive 2.5 h early", "Tuesday carries the most scheduled flights of the week, so expect full airports and book a morning departure."),
      "multi-year", ["AAA-TG-2025", "AAA-TG-2026", "AXIOS-DC-2026", "FAA-TG-2025", "TSA-TG-2024"]),
    "-1": day("outbound-peak",
      dr("severe", ["11:00", "20:00"], "before 10:00 (latest: before 11:00) or after 20:00", "The Wednesday before Thanksgiving is the classic worst outbound day: leave before 10 am or after 8 pm."),
      dr("heavy", ["05:00", "09:00"], "first flight of the day; arrive 2.5 h early", "Take the first flight of the day and add at least 30 minutes to your normal airport arrival time."),
      "multi-year", ["AAA-TG-2023", "AAA-TG-2025", "AAA-TG-2026", "TSA-TG-2024"]),
    "0": day("holiday",
      dr("low", null, "any; clearest before 10:00", "Thanksgiving Day itself is the easiest day of the week on the roads; local traffic picks up late morning."),
      dr("low", null, "any", "Thanksgiving Day is the lightest flying day of the week, with about half the flights of Tuesday."),
      "multi-year", ["AAA-TG-2025", "AAA-TG-2026", "FAA-TG-2025"]),
    "1": day("return-early",
      dr("moderate", ["13:00", "19:00"], "before 11:00", "Friday is a good return day if you leave in the morning; afternoons clog near shopping districts and resort corridors."),
      dr("moderate", null, "any", "Friday after Thanksgiving is the calmest return day to fly."),
      "multi-year", ["AAA-TG-2025", "AAA-TG-2026"]),
    "2": day("return",
      dr("heavy", ["12:00", "21:00"], "before 10:00", "Saturday returns are heavy from noon on: be rolling before 10 am."),
      dr("heavy", null, "morning flights", "Saturday is busy but still clearly better than Sunday."),
      "multi-year", ["AAA-TG-2025", "AAA-TG-2026"]),
    "3": day("return-peak",
      dr("severe", ["11:00", "20:00"], "before 10:00 (latest: before 11:00) or after 20:00", "The Sunday after Thanksgiving is the worst return day: leave at dawn or after 8 pm, or come back Friday or Tuesday instead."),
      dr("severe", ["all day"], "first flight of the day; arrive 3 h early at large hubs", "This is normally the busiest air-travel day of the entire year (TSA records in 2024 and 2025): fly early, carry on if you can, and leave long connections."),
      "multi-year", ["AAA-TG-2025", "AAA-TG-2026", "TSA-TG-2024", "TSA-RECORD-2025", "TSA-TG-2026"]),
    "4": day("return",
      dr("heavy", ["14:00", "20:00"], "before 13:00 or after 20:00", "Monday mixes late returners with the normal commute: avoid mid-afternoon to evening."),
      dr("heavy", ["05:00", "09:00"], "midday", "Monday morning stacks business travel on top of late holiday returns."),
      "multi-year", ["AAA-TG-2025", "AAA-TG-2026"]),
    "5": day("shoulder-return",
      dr("moderate", ["07:00", "09:00"], "after 09:30", "Tuesday is the pressure-release day; rental-car returns peak Monday-Tuesday."),
      dr("moderate", null, "any", "Tuesday is the first properly calm day to fly home."),
      "inferred", ["AAA-TG-2024"]),
  },
};

const memorialDay: HolidayPeriodRules = {
  id: "memorial-day", name: "Memorial Day", anchor: { kind: "lastWeekdayOfMonth", month: 5, weekday: 1 },
  days: {
    "-4": day("outbound-peak",
      dr("heavy", ["12:00", "21:00"], "before 11:00 or after 21:00", "Thursday afternoon is already a getaway peak (worst 3-6 pm): leave before 11 am or after 9 pm."),
      dr("heavy", null, "morning flights; arrive 2.5 h early", "In 2026 the FAA expected Thursday to be the busiest day by flight count, with Friday close behind: fly in the morning."),
      "multi-year", ["PATCH-MD-2024", "AAA-MD-2025", "AAA-MD-2026", "TSA-MD-2026"]),
    "-3": day("outbound-peak",
      dr("heavy", ["12:00", "20:00"], "before 11:00", "Friday before Memorial Day: every recent forecast says be gone before 11 am."),
      dr("heavy", null, "first flight of the day; arrive 2.5 h early", "The Friday before Memorial Day averages about 2.9M TSA screenings, among the busiest days of the year."),
      "multi-year", ["PATCH-MD-2024", "AAA-MD-2025", "AAA-MD-2026", "TSA-MD-2026"]),
    "-2": day("outbound",
      dr("moderate", ["14:00", "17:00"], "before 12:00", "Saturday is manageable if you leave in the morning."),
      dr("moderate", null, "any", "Saturday is a lighter day to fly."),
      "single-year", ["PATCH-MD-2024"]),
    "-1": day("mid-weekend",
      dr("low", ["15:00", "19:00"], "before 13:00", "Sunday is the lightest day of the long weekend."),
      dr("moderate", null, "any", "Sunday mid-weekend is quiet in the air."),
      "multi-year", ["PATCH-MD-2024", "AAA-MD-2025", "AAA-MD-2026"]),
    "0": day("return-peak",
      dr("heavy", ["13:00", "19:00"], "before 12:00 or after 19:30", "Memorial Day afternoon is the return crush (worst 3-7 pm): leave before noon or after dinner."),
      dr("heavy", null, "morning flights", "Holiday Monday is the big return day at airports."),
      "multi-year", ["PATCH-MD-2024", "AAA-MD-2025", "AAA-MD-2026"]),
    "1": day("shoulder-return",
      dr("moderate", ["07:00", "09:30"], "after 09:30", "Tuesday morning commute absorbs the late returners."),
      dr("moderate", null, "any", "Tuesday is calmer and usually cheaper to fly."),
      "inferred", []),
  },
};

const laborDay: HolidayPeriodRules = {
  id: "labor-day", name: "Labor Day", anchor: { kind: "nthWeekdayOfMonth", month: 9, weekday: 1, nth: 1 },
  days: {
    "-4": day("outbound-peak",
      dr("heavy", ["13:00", "20:00"], "before 13:00", "Thursday afternoon is a getaway peak: leave before 1 pm."),
      dr("heavy", null, "morning flights", "Thursday is nearly as busy as Friday in the air."),
      "multi-year", ["AAA-LD-2025", "AAA-LD-2026"]),
    "-3": day("outbound-peak",
      dr("heavy", ["12:00", "20:00"], "before 12:00", "Friday before Labor Day is bad from noon to 8 pm two years running: leave in the morning."),
      dr("heavy", null, "first flight of the day; arrive 2.5 h early", "Friday is the busiest air day of the weekend (2.97M screened in 2025)."),
      "multi-year", ["AAA-LD-2025", "AAA-LD-2026", "TSA-LD-2025", "TSA-LD-2026"]),
    "-2": day("outbound",
      dr("moderate", ["10:00", "18:00"], "before 10:00", "Saturday day-trippers fill the roads from mid-morning: go before 10 am."),
      dr("moderate", null, "any", "Saturday is lighter in the air."),
      "multi-year", ["AAA-LD-2025", "AAA-LD-2026"]),
    "-1": day("mid-weekend",
      dr("low", null, "before 11:00", "Sunday is the easiest day of the weekend."),
      dr("moderate", null, "any", "Sunday mid-weekend is quiet in the air."),
      "multi-year", ["AAA-LD-2025", "AAA-LD-2026"]),
    "0": day("return-peak",
      dr("heavy", ["14:00", "17:00"], "before 12:00", "Labor Day return: be on the road before noon; worst 2-5 pm."),
      dr("heavy", null, "morning flights", "Holiday Monday is the busiest return day to fly."),
      "multi-year", ["AAA-LD-2025", "AAA-LD-2026", "TSA-LD-2026"]),
    "1": day("shoulder-return",
      dr("moderate", ["07:00", "09:30"], "after 09:30", "Tuesday adds back-to-school traffic in the Northeast and Midwest."),
      dr("moderate", null, "any", "Tuesday is calmer to fly."),
      "inferred", []),
  },
};

// Generic three-day weekend around a Monday federal holiday with no AAA/INRIX national forecast.
const mondayHoliday = (id: HolidayPeriodId, name: string, anchor: Anchor, flyBump: boolean, extra?: { drive?: string }): HolidayPeriodRules => ({
  id, name, anchor,
  days: {
    "-4": day("shoulder-outbound",
      dr("low", ["16:00", "18:30"], "outside the evening commute", "Thursday is a normal commute day."),
      dr(flyBump ? "heavy" : "moderate", null, "morning flights", flyBump ? "School-vacation week starts: Thursday and Friday flights fill early." : "Thursday evening flights fill with early leavers."),
      "background", []),
    "-3": day("outbound-peak",
      dr("moderate", ["14:00", "19:00"], "before 12:00 or after 19:30", `Friday afternoon before ${name} behaves like a strong ordinary Friday: leave before noon or after 7:30 pm.` + (extra?.drive ?? "")),
      dr(flyBump ? "heavy" : "moderate", null, "morning flights", "Friday is the busier outbound day; morning departures hold their schedule best."),
      "background", []),
    "-2": day("outbound", dr("low", ["10:00", "14:00"], "before 10:00", "Saturday morning is fine; resort and ski corridors fill by mid-morning."), dr(flyBump ? "moderate" : "low", null, "any", flyBump ? "Saturday is the changeover day for ski and Caribbean weeks." : "Saturday is light."), "background", []),
    "-1": day("mid-weekend", dr("low", null, "any", "Sunday mid-weekend is quiet."), dr("moderate", null, "any", "Sunday is moderate."), "background", []),
    "0": day("return-peak",
      dr("moderate", ["14:00", "19:00"], "before 12:00", `Return on ${name} before noon; the afternoon is the return wave.`),
      dr(flyBump ? "heavy" : "moderate", null, "morning flights", "Holiday Monday afternoon and evening flights are the fullest."),
      "background", []),
  },
});
const mlk = mondayHoliday("mlk-day", "MLK Day", { kind: "nthWeekdayOfMonth", month: 1, weekday: 1, nth: 3 }, false, { drive: " Ski corridors (I-70 west of Denver, routes to Tahoe, I-90 Snoqualmie) are the exception and can be severe Saturday morning and Monday afternoon." });
const presidents = mondayHoliday("presidents-day", "Presidents Day", { kind: "nthWeekdayOfMonth", month: 2, weekday: 1, nth: 3 }, true, { drive: " Many Northeast districts take the whole week off, so ski and Florida corridors stay busy through the following weekend." });
const columbus = mondayHoliday("columbus-day", "Columbus / Indigenous Peoples Day", { kind: "nthWeekdayOfMonth", month: 10, weekday: 1, nth: 2 }, false, { drive: " New England foliage routes and US-Canada border crossings (Canadian Thanksgiving is the same Monday) are the hot spots." });

// Juneteenth (June 19): sits inside the summer peak; late-June Sundays are top TSA days.
function juneteenthDays(w: number): DayTable {
  // w = weekday of June 19. Getaway day g: Mon->Fri(-3), Tue->Fri(-4, weak), Wed->none, Thu->Wed(-1, weak),
  // Fri->Thu(-1), Sat (observed Fri)->Thu(-2), Sun (observed Mon)->Fri(-2).
  const out: DayTable = {};
  const g = ({ 1: -3, 2: -4, 4: -1, 5: -1, 6: -2, 0: -2 } as Record<number, number | undefined>)[w];
  if (g !== undefined) out[String(g)] = day("outbound-peak",
    dr("moderate", ["13:00", "19:00"], "before 12:00", "A summer-Friday-style getaway afternoon: leave before noon."),
    dr("heavy", null, "first flight of the day", "The getaway day before Juneteenth sits at the start of the summer peak (about 2.99M screened on Thursday 2026-06-18, per secondary reports)."),
    "single-year", ["TSA-2026-PEAK"]);
  out["0"] = day("holiday",
    dr(w === 1 ? "moderate" : "low", w === 1 ? ["14:00", "19:00"] : null, w === 1 ? "before 12:00" : "any", w === 1 ? "Holiday Monday afternoon is the return wave." : "The holiday itself is light on the roads."),
    dr("moderate", null, "any", "Mid-June days are busy but the holiday itself is not the peak."), "background", []);
  if (w === 0) {
    out["1"] = day("return-peak", dr("moderate", ["14:00", "19:00"], "before 12:00", "Observed Monday afternoon is the return wave."), dr("heavy", null, "first flight of the day", "Observed Monday is the return day."), "inferred", []);
  } else {
    out[String(7 - w)] = day("return-peak",
      dr("moderate", ["13:00", "19:00"], "before 12:00", "Summer Sunday return: leave before noon."),
      dr("severe", ["all day"], "first flight of the day; arrive 2.5-3 h early", "The Sunday after Juneteenth has produced all-time TSA records (3.10M on 2025-06-22): treat it like a holiday peak."),
      "multi-year", ["TSA-RECORD-2025", "TSA-2026-PEAK"]);
  }
  return out;
}

function veteransDays(w: number): DayTable {
  const out: DayTable = {};
  if (w === 5) { // Friday -> 3-day weekend
    out["-1"] = day("outbound-peak", dr("moderate", ["14:00", "19:00"], "before 12:00", "Thursday afternoon is the getaway window for this three-day weekend."), dr("moderate", null, "morning", "Slightly busier than a normal Thursday."), "background", []);
    out["2"] = day("return-peak", dr("moderate", ["13:00", "19:00"], "before 12:00", "Sunday afternoon return."), dr("moderate", null, "morning", "Sunday is the return day."), "background", []);
  } else if (w === 1) { // Monday
    out["-3"] = day("outbound-peak", dr("moderate", ["14:00", "19:00"], "before 12:00", "Friday afternoon is the getaway window for this three-day weekend."), dr("moderate", null, "morning", "Slightly busier than a normal Friday."), "background", []);
  }
  out["0"] = day("holiday", dr("low", w === 1 ? ["14:00", "19:00"] : null, "any", "Veterans Day is a minor travel holiday: commute traffic is lighter than normal because government and many schools are closed."), dr("low", null, "any", "No meaningful air-travel peak; Thanksgiving fares and crowds start the following week."), "background", []);
  return out;
}

// Easter (Western). Good Friday is not a federal holiday but closes many schools and markets.
const easter: HolidayPeriodRules = {
  id: "easter", name: "Easter weekend", anchor: { kind: "easterSunday" },
  days: {
    "-3": day("outbound-peak", dr("moderate", ["14:00", "19:00"], "before 12:00", "Holy Thursday afternoon is the main Easter getaway window."), dr("heavy", null, "morning flights", "Thursday before Easter overlaps spring break: expect summer-like crowds."), "background", ["A4A-SPRING-2026"]),
    "-2": day("outbound", dr("moderate", ["11:00", "17:00"], "before 10:00", "Good Friday traffic builds late morning because many people are off."), dr("heavy", null, "morning flights", "Good Friday is a full spring-break Friday."), "background", ["A4A-SPRING-2026"]),
    "-1": day("mid-weekend", dr("low", null, "any", "Saturday is light."), dr("moderate", null, "any", "Saturday is lighter."), "background", []),
    "0": day("holiday", dr("low", ["15:00", "19:00"], "morning", "Easter Sunday is quiet until late-afternoon returns."), dr("heavy", null, "morning flights", "Easter Sunday evening and Monday are the return wave."), "background", []),
    "1": day("return-peak", dr("moderate", ["14:00", "19:00"], "before 12:00", "Easter Monday is a return day for families whose schools are closed."), dr("heavy", null, "morning flights", "Monday after Easter is the main fly-home day."), "background", []),
  },
};

// ---------------------------------------------------------------------------------------------
// Independence Day: variant table by weekday of July 4 (offsets from July 4)
// ---------------------------------------------------------------------------------------------
const J = {
  peakOut: (avoid: string[], best: string, ev: Evidence, src: string[], sev: TrafficSeverity = "heavy") => day("outbound-peak", dr(sev, avoid, best, "This is the main July 4 getaway afternoon: be on the road in the morning."), dr("heavy", null, "first flight of the day; arrive 2.5 h early", "Pre-holiday getaway day: among the busiest air days of the summer."), ev, src),
  out: (avoid: string[], best: string, ev: Evidence, src: string[]) => day("outbound", dr("moderate", avoid, best, "A secondary getaway day: mornings are fine."), dr("heavy", null, "morning flights", "Busy summer day in the air."), ev, src),
  hol: (ev: Evidence, src: string[]) => day("holiday", dr("low", ["19:00", "23:00"], "daytime", "July 4 itself is light on highways; expect local gridlock around fireworks from early evening to midnight."), dr("moderate", null, "any", "The Fourth itself is one of the lighter flying days of the week."), ev, src),
  ret: (avoid: string[], best: string, ev: Evidence, src: string[]) => day("return-peak", dr("heavy", avoid, best, "The last day of the holiday weekend is the return crush: leave before 11 am."), dr("severe", ["all day"], "first flight of the day; arrive 2.5-3 h early", "The return Sunday (or observed Monday) after July 4 has set TSA records: fly early or shift a day."), ev, src),
  ret2: (ev: Evidence) => day("shoulder-return", dr("moderate", ["07:00", "09:30"], "after 09:30", "Late returners meet the morning commute."), dr("heavy", ["05:00", "09:00"], "midday", "Still busy with late returns."), ev, []),
  wk: (avoid: string[], best: string, ev: Evidence, src: string[]) => day("first-weekend", dr("moderate", avoid, best, "First weekend of the nine-day holiday window: leave before late morning."), dr("heavy", null, "morning flights", "Start of the holiday week."), ev, src),
};
const july4: HolidayPeriodRules = {
  id: "independence-day", name: "Independence Day", anchor: { kind: "fixedDate", month: 7, day: 4 },
  variantsByWeekday: {
    // key = weekday of July 4 (0 Sun .. 6 Sat)
    0: { evidence: "inferred", note: "2027. Observed Monday July 5. No recent AAA/INRIX year; pattern inferred from the Saturday case mirrored.",
      days: { "-3": J.out(["14:00", "19:00"], "before 12:00", "inferred", []), "-2": J.peakOut(["12:00", "19:00"], "before 11:00", "inferred", []), "-1": day("outbound", dr("moderate", ["10:00", "14:00"], "before 10:00", "Saturday morning stragglers."), dr("moderate", null, "any", "Lighter day."), "inferred", []), "0": J.hol("inferred", []), "1": J.ret(["12:00", "19:00"], "before 11:00", "inferred", []), "2": J.ret2("inferred") } },
    1: { evidence: "inferred", note: "Three-day weekend Sat-Mon.",
      days: { "-4": J.out(["14:00", "19:00"], "before 12:00", "inferred", []), "-3": J.peakOut(["12:00", "19:00"], "before 11:00", "inferred", []), "0": day("holiday-return", dr("moderate", ["14:00", "23:00"], "before 12:00", "Return before noon or stay for the fireworks and drive Tuesday morning."), dr("heavy", null, "morning flights", "Holiday Monday doubles as the return day."), "inferred", []), "1": J.ret2("inferred") } },
    2: { evidence: "inferred", note: "Tuesday holiday: many bridge Monday for a four-day weekend.",
      days: { "-4": J.peakOut(["12:00", "19:00"], "before 11:00", "inferred", []), "-1": J.out(["14:00", "19:00"], "before 12:00", "inferred", []), "0": J.hol("inferred", []), "1": day("return-peak", dr("moderate", ["07:00", "09:30"], "after 09:30", "Returns are split between Tuesday night and Wednesday morning."), dr("heavy", null, "midday", "Wednesday is the return day."), "inferred", []) } },
    3: { evidence: "inferred", note: "Midweek holiday: travel spreads across both weekends; the peaks are flatter.",
      days: { "-5": J.out(["13:00", "19:00"], "before 12:00", "inferred", []), "-1": J.peakOut(["13:00", "19:00"], "before 12:00", "inferred", []), "0": J.hol("inferred", []), "1": day("return", dr("moderate", ["14:00", "19:00"], "before 12:00", "Some return Thursday; the rest stay through the weekend."), dr("heavy", null, "morning", "Busy."), "inferred", []), "4": J.ret(["12:00", "18:00"], "before 11:00", "inferred", []) } },
    4: { evidence: "single-year", note: "2024 (AAA/INRIX): worst Wednesday July 3 leaving town and Sunday July 7 returning; worst window generally 2-7 pm.",
      days: { "-5": J.wk(["12:00", "17:00"], "before 10:00", "inferred", []), "-1": J.peakOut(["14:00", "19:00"], "before 12:00", "single-year", ["AAA-J4-2024", "INRIX-J4-2024", "FORTUNE-J4-2024"]), "0": J.hol("single-year", ["AAA-J4-2024"]), "1": J.out(["11:00", "17:00"], "before 10:00", "inferred", []), "2": day("return", dr("moderate", ["10:30", "14:30"], "before 10:00", "Saturday returns peak late morning to early afternoon."), dr("heavy", null, "morning", "Busy."), "single-year", ["AAA-J4-2024"]), "3": J.ret(["14:00", "20:00"], "before 11:00", "single-year", ["AAA-J4-2024", "INRIX-J4-2024", "TSA-TG-2024"]), "4": J.ret2("single-year") } },
    5: { evidence: "single-year", note: "2025 (AAA/INRIX): Wednesday July 2 and Sunday July 6 busiest; afternoons most congested.",
      days: { "-6": J.wk(["12:00", "17:00"], "before 10:00", "single-year", ["AAA-J4-2025"]), "-5": J.wk(["14:00", "16:00"], "before 11:00", "single-year", ["AAA-J4-2025"]), "-2": J.peakOut(["12:00", "21:00"], "before 12:00", "single-year", ["AAA-J4-2025"]), "-1": J.out(["12:00", "19:00"], "before 11:00", "inferred", []), "0": J.hol("single-year", ["AAA-J4-2025"]), "2": J.ret(["12:00", "18:00"], "before 11:00", "single-year", ["AAA-J4-2025"]), "3": J.ret2("inferred") } },
    6: { evidence: "single-year", note: "2026 (AAA/INRIX): observed Friday July 3. Thursday July 2 worst 2-6 pm, Friday July 3 worst noon-7 pm, Sunday July 5 worst noon-6 pm.",
      days: { "-7": J.wk(["12:00", "17:00"], "before 10:00", "inferred", []), "-2": J.peakOut(["14:00", "18:00"], "before 12:00", "single-year", ["AAA-J4-2026", "TSA-J4-2026"]), "-1": J.peakOut(["12:00", "19:00"], "before 11:00", "single-year", ["AAA-J4-2026"]), "0": J.hol("single-year", ["AAA-J4-2026"]), "1": J.ret(["12:00", "18:00"], "before 11:00", "single-year", ["AAA-J4-2026"]), "2": J.ret2("inferred") } },
  },
};

// ---------------------------------------------------------------------------------------------
// Christmas through New Year: generated per weekday of Dec 25 (offsets from Dec 25; Jan 1 = +7)
// ---------------------------------------------------------------------------------------------
function yearEndDays(w: number): DayTable {
  // w = weekday of Dec 25. Offsets -8 (Dec 17) .. +11 (Jan 5).
  const out: Record<number, DayRule> = {};
  const wd = (off: number) => ((w + off) % 7 + 7) % 7;
  // last Saturday on or before Dec 23 (offset -2)
  let lastSat = -2; while (wd(lastSat) !== 6) lastSat--;
  const lastSun = lastSat + 1 <= -2 ? lastSat + 1 : null;
  const earlyWeekend = lastSat <= -6; // Christmas on Fri/Sat/Sun: weekend is 6-8 days ahead
  const SRC_YE = ["AAA-YE-2025", "KSAT-YE-2025", "AAA-YE-2024", "PATCH-YE-2024"];
  for (let off = -8; off <= -2; off++) {
    const k = wd(off);
    if (off === lastSat || off === lastSun) {
      out[off] = day("outbound-peak",
        dr(earlyWeekend ? "heavy" : "severe", ["11:00", "20:00"], "before 10:00 (latest: before 11:00) or after 21:00", earlyWeekend ? "The weekend before Christmas week: heavy from late morning; leave early." : "The last weekend before Christmas is the worst outbound stretch of the season: leave before 10 am or after 9 pm."),
        dr("heavy", null, "first flight of the day; arrive 2.5 h early", "The weekend before Christmas is one of the three busiest air stretches of the holiday period."),
        earlyWeekend ? "inferred" : "multi-year", SRC_YE.concat("TSA-YE-2025"));
    } else if (off === lastSat - 1) {
      out[off] = day("outbound-peak",
        dr("heavy", ["13:00", "19:00"], "before 12:00 or after 19:30", "Friday before the pre-Christmas weekend: schools let out and the getaway starts on top of the commute."),
        dr("heavy", null, "first flight of the day; arrive 2.5 h early", "TSA listed the Friday before Christmas week (2025-12-19) among its heaviest days of the period."),
        "single-year", ["TSA-YE-2025"]);
    } else if (off > (lastSun ?? lastSat) && k >= 1 && k <= 5) {
      const lastWorkday = off === -2;
      out[off] = day(lastWorkday ? "outbound-peak" : "outbound",
        dr(lastWorkday && earlyWeekend ? "severe" : "heavy", lastWorkday && earlyWeekend ? ["12:00", "19:00"] : ["13:00", "19:00"], "before 10:00", lastWorkday && earlyWeekend ? "December 23 is the last full working day before Christmas Eve and behaves like the Wednesday before Thanksgiving: leave before 10 am." : "Pre-Christmas weekday afternoons are heavy (worst 1-7 pm): leave before 10 am."),
        dr("heavy", null, "morning flights", "Pre-Christmas weekdays run near peak; mornings are most reliable."),
        lastWorkday && earlyWeekend ? "inferred" : "multi-year", SRC_YE);
    } else {
      out[off] = day("shoulder-outbound", dr("moderate", ["14:00", "19:00"], "before 12:00", "Early leavers add to normal traffic in the afternoon."), dr("moderate", null, "any", "Still ahead of the main rush."), "inferred", []);
    }
  }
  out[-1] = day("eve", dr("low", ["10:00", "14:00"], "after 14:00 or before 10:00", "Christmas Eve has minimal traffic impact; what there is comes late morning."), dr("low", ["05:00", "10:00"], "afternoon", "Christmas Eve afternoon and evening flights are among the emptiest of the season."), "multi-year", SRC_YE);
  out[0] = day("holiday", dr("low", null, "any", "Christmas Day is one of the two lightest road days of the period."), dr("low", null, "any", "Christmas Day is the lightest flying day of the period."), "multi-year", SRC_YE);
  for (let off = 1; off <= 5; off++) {
    const k = wd(off);
    const firstSun = (7 - w) % 7 === 0 ? 7 : (7 - w) % 7; // offset of first Sunday after Dec 25
    const isPeakAir = off === firstSun && off <= 5 || (off === 1 && firstSun > 5) || (k === 5 && off <= 3 && firstSun > 3);
    if (off === 1 || k === 0 || k === 6) {
      out[off] = day("return-peak",
        dr("heavy", ["11:00", "20:00"], "before 10:00 (latest: before 11:00)", off === 1 ? "December 26 is a peak return day: leave before 10 am." : "The first weekend after Christmas is a peak return stretch (worst 11 am-8 pm)."),
        dr("heavy", isPeakAir ? ["all day"] : null, "first flight of the day; arrive 2.5 h early", isPeakAir ? "Likely the single busiest air day of the whole year-end period (2.86M forecast for Sunday 2025-12-28): fly early and avoid tight connections." : "Post-Christmas days are the busiest in the air of the whole period."),
        "multi-year", SRC_YE.concat("TSA-YE-2025"), isPeakAir ? "peak-air-day" : undefined);
    } else {
      out[off] = day("return",
        dr("moderate", ["12:00", "20:00"], "before 10:00", "Between the holidays, afternoons are busy (noon-8 pm) but INRIX rates this week below Christmas week."),
        dr("heavy", isPeakAir ? ["all day"] : null, "morning flights", "Dec 27-30 stays near peak in the air."),
        "multi-year", SRC_YE.concat("TSA-YE-2025"), isPeakAir ? "peak-air-day" : undefined);
    }
  }
  out[6] = day("eve", dr("moderate", ["12:00", "18:00"], "before 12:00", "New Year's Eve: finish driving by early evening; late night carries elevated impaired-driving risk."), dr("low", null, "any", "New Year's Eve is a light flying day."), "background", []);
  out[7] = day("holiday", dr("low", ["14:00", "19:00"], "before 13:00", "New Year's Day is one of the two lightest road days; returns build mildly in the afternoon."), dr("moderate", null, "morning", "New Year's Day starts the return wave."), "multi-year", ["AAA-YE-2025"]);
  // Post-New-Year return: Jan 2 through the first Sunday on/after Jan 2 if that Sunday is <= Jan 5
  const wJan2 = wd(8);
  const sunOff = 8 + ((7 - wJan2) % 7);
  const endOff = sunOff <= 11 ? sunOff : 8;
  for (let off = 8; off <= endOff; off++) {
    const last = off === endOff;
    out[off] = day(last ? "return-peak" : "return",
      dr(last ? "heavy" : "moderate", ["12:00", "19:00"], "before 11:00", last ? "Last day before work and school resume: the final return wave, worst from noon to early evening." : "Post-New-Year return day: mornings are fine."),
      dr("heavy", last ? ["all day"] : null, "first flight of the day", last ? "The final return day before school resumes can match the post-Christmas peak." : "Return flights are full through the first weekend of January."),
      "inferred", ["TSA-YE-2025"], "AAA/INRIX window ends Jan 1, so no INRIX table exists for these days.");
  }
  if (endOff + 1 <= 11 && wd(endOff + 1) === 1) {
    out[endOff + 1] = day("shoulder-return", dr("moderate", ["07:00", "09:30"], "after 09:30", "First full commute of the year."), dr("heavy", ["05:00", "09:00"], "midday", "Business travel restarts on top of late holiday returns."), "inferred", []);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [String(k), v]));
}
const yearEnd: HolidayPeriodRules = {
  id: "christmas-new-year", name: "Christmas through New Year", anchor: { kind: "fixedDate", month: 12, day: 25 },
  variantsByWeekday: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((w) => [w, { days: yearEndDays(w) }])),
};

const juneteenth: HolidayPeriodRules = { id: "juneteenth", name: "Juneteenth", anchor: { kind: "fixedDate", month: 6, day: 19 }, variantsByWeekday: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((w) => [w, { days: juneteenthDays(w) }])) };
const veterans: HolidayPeriodRules = { id: "veterans-day", name: "Veterans Day", anchor: { kind: "fixedDate", month: 11, day: 11 }, variantsByWeekday: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((w) => [w, { days: veteransDays(w) }])) };

/** Every holiday period, most important first. */
export const HOLIDAY_PERIODS: readonly HolidayPeriodRules[] = [thanksgiving, yearEnd, memorialDay, july4, laborDay, mlk, presidents, easter, juneteenth, columbus, veterans];

// The day-level `evidence` describes the ROAD windows (the AAA and INRIX tables). Air severities
// often rest on thinner material (TSA names only its peak days), so the air side carries its own
// evidence where it differs.
const FLY_EVIDENCE: Partial<Record<HolidayPeriodId, Record<string, Evidence>>> = {
  thanksgiving: { "0": "single-year", "1": "inferred", "2": "inferred", "4": "inferred" },
  "memorial-day": { "-4": "single-year", "-3": "single-year", "-2": "inferred", "-1": "inferred", "0": "inferred" },
  "labor-day": { "-4": "inferred", "-2": "inferred", "-1": "inferred", "0": "single-year" },
};
for (const p of HOLIDAY_PERIODS) {
  const tables = p.days ? [p.days] : Object.values(p.variantsByWeekday ?? {}).map((v) => v.days);
  for (const t of tables) {
    for (const [off, rule] of Object.entries(t)) {
      const o = FLY_EVIDENCE[p.id]?.[off];
      if (o) rule.fly.evidence = o;
      // TSA's 2025-26 list of heavy days is one year's.
      else if (p.id === "christmas-new-year" && rule.evidence === "multi-year" && !["-1", "0", "7"].includes(off)) rule.fly.evidence = "single-year";
    }
  }
}

// --- the ordinary week (used when no holiday rule matches) -----------------------------------------

const ORDINARY_WEEK: { evidence: Evidence; drive: Record<number, ModeRule>; fly: Record<number, ModeRule> } = {
  evidence: "background",
  drive: {
    0: dr("low", ["13:00", "19:00"], "before 12:00", "Sunday afternoons carry weekend returns, heaviest in summer and on ski/beach corridors."),
    1: dr("low", ["07:00", "09:00", "16:00", "18:30"], "10:00-14:00 or after 19:00", "Ordinary commute peaks apply."),
    2: dr("low", ["07:00", "09:00", "16:00", "18:30"], "10:00-14:00 or after 19:00", "Ordinary commute peaks apply."),
    3: dr("low", ["07:00", "09:00", "16:00", "18:30"], "10:00-14:00 or after 19:00", "Ordinary commute peaks apply."),
    4: dr("low", ["07:00", "09:00", "15:30", "18:30"], "10:00-14:00 or after 19:00", "Thursday evening is the second-worst commute of the week."),
    5: dr("moderate", ["14:00", "19:00"], "before 12:00 or after 19:30", "Friday afternoon is the worst regular window of the week: the commute starts early and merges with weekend getaways."),
    6: dr("low", ["11:00", "16:00"], "before 10:00", "Saturday traffic is a midday hump rather than rush hours."),
  },
  fly: {
    0: dr("moderate", null, "first flight of the day", "Sunday is the busiest air day of an ordinary week."),
    1: dr("moderate", ["05:00", "09:00"], "midday", "Monday mornings are business-travel heavy."),
    2: dr("low", null, "any", "Tuesday is one of the two lightest days to fly."),
    3: dr("low", null, "any", "Wednesday is one of the two lightest days to fly."),
    4: dr("moderate", null, "morning", "Thursday evenings fill with business returns and early weekenders."),
    5: dr("moderate", null, "morning", "Friday is the second-busiest day of an ordinary week."),
    6: dr("low", null, "any", "Saturday is light outside school holidays."),
  },
};

// A season of the year that raises ordinary days (it never lowers a holiday rule).
export type SeasonOverlay = {
  id: "spring-break" | "summer-peak";
  fly: TrafficSeverity;
  drive: TrafficSeverity | null;
  evidence: Evidence;
  sources: string[];
  basis: string;
};

/** The seasonal overlay in force on a date, or null. */
export function seasonOverlay(date: LocalDate): SeasonOverlay | null {
  const { year } = parseLocalDate(date);
  const k = weekday(date);
  const springStart = nthWeekday(year, 3, 5, 2); // the second Friday of March
  const afterEaster = addDays(easterSunday(year), 7);
  const april12 = toLocalDate(year, 4, 12);
  const springEnd = compareDates(afterEaster, april12) > 0 ? afterEaster : april12;
  if (compareDates(date, springStart) >= 0 && compareDates(date, springEnd) <= 0) {
    return {
      id: "spring-break",
      fly: [0, 4, 5].includes(k) ? "heavy" : "moderate",
      drive: null,
      evidence: "single-year",
      sources: ["A4A-SPRING-2026", "DEN-SPRING-2026", "ATL-SPRING-2026"],
      basis: "Spring-break season: Thursdays, Fridays and Sundays run at summer-peak levels at leisure airports (Florida, Arizona, Denver, Caribbean and Mexico gateways).",
    };
  }
  if (compareDates(date, toLocalDate(year, 6, 10)) >= 0 && compareDates(date, toLocalDate(year, 8, 20)) <= 0) {
    return {
      id: "summer-peak",
      fly: [0, 4, 5].includes(k) ? "heavy" : "moderate",
      drive: k === 5 || k === 0 ? "moderate" : null,
      evidence: "multi-year",
      sources: ["TSA-RECORD-2025", "TSA-2026-PEAK"],
      basis: "Summer peak: late-June and July Sundays are among the busiest TSA days on record, and afternoon thunderstorms make first flights much safer.",
    };
  }
  return null;
}

// --- weather seasons (evidence: background; the climatology was not re-checked) --------------------
// from/to are MM-DD, inclusive, and may wrap the year end. hours = local hours of highest risk.

export type WeatherSeason = {
  id: string;
  label: string;
  from: string;
  to: string;
  peakFrom: string;
  peakTo: string;
  hours: TimeWindow | null;
  airports: string[];
  /** The researcher's sentence. Not wording for people. */
  basis: string;
};

export const WEATHER_SEASONS: readonly WeatherSeason[] = [
  { id: "atlantic-hurricane", label: "Atlantic hurricane season", from: "06-01", to: "11-30", peakFrom: "08-15", peakTo: "10-15", hours: null,
    airports: ["MIA", "FLL", "PBI", "MCO", "TPA", "RSW", "JAX", "MSY", "IAH", "HOU", "CHS", "SAV", "ILM", "MYR", "SJU", "STT", "NAS", "CUN", "MBJ", "PUJ"],
    basis: "Hurricane season: storms close airports for 1-3 days with 3-5 days of warning. Book refundable or changeable fares and watch the National Hurricane Center outlook from 5 days out." },
  { id: "east-pacific-hurricane", label: "Eastern Pacific hurricane season", from: "05-15", to: "11-30", peakFrom: "08-01", peakTo: "10-15", hours: null,
    airports: ["SJD", "PVR", "MZT", "ZIH", "ACA", "ZLO", "HUX"],
    basis: "Pacific Mexico hurricane season: late-summer and early-fall storms can close resort airports at short notice." },
  { id: "winter-storm", label: "Snow and ice at northern hubs", from: "12-01", to: "03-15", peakFrom: "12-15", peakTo: "02-28", hours: null,
    airports: ["ORD", "MDW", "EWR", "JFK", "LGA", "BOS", "DTW", "CLE", "BUF", "PHL", "PIT", "YYZ", "YUL"],
    basis: "Winter-storm season: de-icing and runway clearing cut hourly capacity, and one storm cancels flights across the network. Avoid tight connections here and prefer the first flight of the day." },
  { id: "winter-storm-long", label: "Long snow season hubs", from: "10-15", to: "04-30", peakFrom: "12-01", peakTo: "03-31", hours: null,
    airports: ["DEN", "MSP", "SLC", "ANC"],
    basis: "Snow is possible here from mid-October to late April; March and April storms in Denver are often the heaviest." },
  { id: "southern-ice", label: "Rare but paralysing southern ice", from: "12-15", to: "02-28", peakFrom: "01-05", peakTo: "02-20", hours: null,
    airports: ["DFW", "DAL", "ATL", "CLT", "BNA", "MEM", "RDU", "IAH", "AUS"],
    basis: "Ice is rare here but shuts a hub for a day or more when it comes, because de-icing capacity is limited. Check the forecast 3 days out." },
  { id: "summer-thunderstorm", label: "Afternoon thunderstorms", from: "05-15", to: "09-15", peakFrom: "06-15", peakTo: "08-31", hours: ["14:00", "21:00"],
    airports: ["ATL", "DFW", "IAH", "MCO", "MIA", "FLL", "TPA", "CLT", "DEN", "ORD", "EWR", "JFK", "LGA", "PHL", "DCA", "IAD", "BWI", "BNA"],
    basis: "Thunderstorm season: storms build after 2 pm and trigger ground stops that ripple into the evening. Fly before noon and avoid the last connection of the day." },
  { id: "marine-layer", label: "Morning low cloud", from: "05-15", to: "09-15", peakFrom: "06-01", peakTo: "08-31", hours: ["06:00", "11:00"],
    airports: ["SFO"],
    basis: "Summer low cloud at SFO halves the arrival rate on many mornings; inbound flights before noon are the ones delayed." },
  { id: "southwest-monsoon", label: "Monsoon storms and extreme heat", from: "06-15", to: "09-30", peakFrom: "07-01", peakTo: "08-31", hours: ["15:00", "21:00"],
    airports: ["PHX", "LAS", "TUS", "ABQ"],
    basis: "Monsoon season: late-afternoon dust and thunderstorms, plus occasional heat limits, favour morning departures." },
];

const inSeason = (mmdd: string, from: string, to: string) => (from <= to ? mmdd >= from && mmdd <= to : mmdd >= from || mmdd <= to);

export type WeatherFlag = {
  id: string;
  label: string;
  /** True inside the season's peak weeks. */
  peak: boolean;
  hours: TimeWindow | null;
  basis: string;
  /** Which of the airports asked about the season applies to. */
  airports: string[];
  evidence: "background";
};

/** The weather seasons in force on a date at any of a list of airports (IATA codes). */
export function weatherFlags(date: LocalDate, iataCodes: readonly string[]): WeatherFlag[] {
  const mmdd = date.slice(5);
  return WEATHER_SEASONS.filter((s) => inSeason(mmdd, s.from, s.to) && s.airports.some((a) => iataCodes.includes(a))).map((s) => ({
    id: s.id,
    label: s.label,
    peak: inSeason(mmdd, s.peakFrom, s.peakTo),
    hours: s.hours,
    basis: s.basis,
    airports: s.airports.filter((a) => iataCodes.includes(a)),
    evidence: "background",
  }));
}

// --- how early to be at the airport, and how long a connection needs -------------------------------

export const airportArrival = {
  /** TSA's own guidance. */
  standardMinutes: { domestic: 120, international: 180 },
  /** Extra on a busy day. Inferred. */
  upliftMinutesBySeverity: { low: 0, moderate: 0, heavy: 30, severe: 60 },
  /** Less with a trusted-traveller lane and carry-on only. Inferred; never applied on a severe day. */
  trustedTravelerCarryOnReduction: 30,
  floorMinutes: { domestic: 90, international: 150 },
  /** Inferred. */
  extra: { checkedBagOrFamily: 15, rentalCarReturn: 30, offAirportParking: 30 },
  evidence: { standardMinutes: "multi-year", rest: "inferred" },
} as const;

export type ArrivalMinutesInput = {
  international: boolean;
  severity: TrafficSeverity;
  precheckCarryOn?: boolean;
  checkedBagOrFamily?: boolean;
  rentalCarReturn?: boolean;
  offAirportParking?: boolean;
};

/**
 * Minutes to be at the airport before a flight leaves: two hours for a flight within one
 * country and three for one abroad, plus 30 on a heavy flying day and 60 on a severe one.
 *
 *   arrivalMinutes({ international: false, severity: "heavy" })   // 150
 */
export function arrivalMinutes(input: ArrivalMinutesInput): number {
  const kind = input.international ? "international" : "domestic";
  let m = airportArrival.standardMinutes[kind] + airportArrival.upliftMinutesBySeverity[input.severity];
  if (input.precheckCarryOn && input.severity !== "severe") m -= airportArrival.trustedTravelerCarryOnReduction;
  if (input.checkedBagOrFamily) m += airportArrival.extra.checkedBagOrFamily;
  if (input.rentalCarReturn) m += airportArrival.extra.rentalCarReturn;
  if (input.offAirportParking) m += airportArrival.extra.offAirportParking;
  return Math.max(m, airportArrival.floorMinutes[kind]);
}

/** Minutes a change of planes needs. "normal" for quiet days, "peak" for heavy or severe days. Inferred. */
export const connectionFloors = {
  domesticToDomestic: { warnBelow: 45, normal: 60, peak: 90 },
  domesticToInternational: { warnBelow: 60, normal: 90, peak: 120 },
  /** Passport control, collecting and re-checking bags, security again. */
  internationalToDomesticUS: { warnBelow: 90, normal: 120, peak: 180 },
  internationalToInternational: { warnBelow: 60, normal: 90, peak: 120 },
  separateTickets: { domestic: 180, international: 240 },
  evidence: "inferred",
} as const;

// --- the answer ------------------------------------------------------------------------------------

/** What the engine says about one date and one way of travelling. */
export type TravelAdvice = {
  /** The local calendar date of travel. */
  date: LocalDate;
  /** "Sun" … "Sat". */
  weekday: (typeof WEEKDAY_NAMES)[number];
  mode: TravelMode;
  /** The holiday period the day belongs to, or null on an ordinary day. */
  period: HolidayPeriodId | null;
  periodName: string | null;
  /** The holiday itself, which offsets are counted from. */
  anchor: LocalDate | null;
  /** Days from the anchor: negative before it. */
  offset: number | null;
  /** "outbound-peak", "holiday", "return-peak" …; "ordinary" on a day with no holiday rule. */
  role: string;
  severity: TrafficSeverity;
  /** The hours to avoid, in local time. Null when no stretch stands out. */
  avoid: TimeWindow[] | null;
  /** True when the whole day is busy. */
  allDay: boolean;
  /** The better time as the research wrote it. */
  best: string;
  /** The better time as windows, in local time. */
  bestWindows: TimeWindow[];
  /** The researcher's sentence: for maintainers and logs, never for people. */
  basis: string;
  /** How good the evidence is. The wording people see depends on it. */
  evidence: Evidence;
  /** Source ids (research/holiday-traffic.md section 11). */
  sources: string[];
  /** A season that is also in force. It only changes the rating of an ordinary day. */
  overlay: SeasonOverlay["id"] | null;
  note: string | null;
};

/** The date a period's holiday falls on in a year. */
export function holidayDate(period: HolidayPeriodRules | HolidayPeriodId, year: number): LocalDate {
  const rules = typeof period === "string" ? HOLIDAY_PERIODS.find((p) => p.id === period) : period;
  if (!rules) throw new RangeError(`Unknown holiday period: ${String(period)}`);
  const anchor = rules.anchor;
  switch (anchor.kind) {
    case "nthWeekdayOfMonth":
      return nthWeekday(year, anchor.month, anchor.weekday, anchor.nth);
    case "lastWeekdayOfMonth":
      return lastWeekday(year, anchor.month, anchor.weekday);
    case "fixedDate":
      return toLocalDate(year, anchor.month, anchor.day);
    case "easterSunday":
      return easterSunday(year);
  }
}

const severityIndex = (severity: TrafficSeverity) => TRAFFIC_SEVERITIES.indexOf(severity);

/** True when `a` is busier than `b`. */
export function isBusierThan(a: TrafficSeverity, b: TrafficSeverity): boolean {
  return severityIndex(a) > severityIndex(b);
}

/** How many levels busier `a` is than `b` (negative when calmer). */
export function severityGap(a: TrafficSeverity, b: TrafficSeverity): number {
  return severityIndex(a) - severityIndex(b);
}

/** The day table a period uses in the year its holiday falls on `anchor`. */
function tableFor(period: HolidayPeriodRules, anchor: LocalDate): DayTable {
  return period.days ?? period.variantsByWeekday?.[weekday(anchor)]?.days ?? {};
}

/**
 * The stable multi-year rule for one date and one way of travelling.
 *
 *   evaluateHolidayRules("2026-11-29", "fly")
 *   // { period: "thanksgiving", role: "return-peak", severity: "severe", allDay: true, evidence: "multi-year", … }
 *
 * `date` is the local calendar date of travel. When several periods cover the date, the one
 * rated busiest for this way of travelling wins. With none, the answer is the ordinary weekday,
 * raised by spring break or the summer peak where they apply. Throws a RangeError on a date
 * that is not a real `YYYY-MM-DD`.
 *
 * Most callers want holidayTravelAdvice() in ./holiday-overrides, which also applies a
 * published forecast for the year when there is one.
 */
export function evaluateHolidayRules(date: LocalDate, mode: TravelMode): TravelAdvice {
  const { year } = parseLocalDate(date);
  const matches: { period: HolidayPeriodRules; anchor: LocalDate; offset: number; rule: DayRule }[] = [];
  for (const period of HOLIDAY_PERIODS) {
    for (const y of [year - 1, year, year + 1]) {
      const anchor = holidayDate(period, y);
      const offset = diffDays(anchor, date);
      if (offset < -10 || offset > 12) continue;
      const rule = tableFor(period, anchor)[String(offset)];
      if (rule) matches.push({ period, anchor, offset, rule });
    }
  }
  const k = weekday(date);
  const overlay = seasonOverlay(date);
  const common = { date, weekday: WEEKDAY_NAMES[k], mode, overlay: overlay?.id ?? null };

  if (matches.length > 0) {
    // A holiday rule always wins over the ordinary week and over a season: it is more specific.
    matches.sort((a, b) => severityIndex(b.rule[mode].severity) - severityIndex(a.rule[mode].severity));
    const top = matches[0];
    const side = top.rule[mode];
    return {
      ...common,
      period: top.period.id,
      periodName: top.period.name,
      anchor: top.anchor,
      offset: top.offset,
      role: top.rule.role,
      severity: side.severity,
      avoid: side.avoid,
      allDay: side.allDay,
      best: side.best,
      bestWindows: side.bestWindows,
      basis: side.basis,
      evidence: side.evidence ?? top.rule.evidence,
      sources: top.rule.sources,
      note: top.rule.note ?? null,
    };
  }

  const base = ORDINARY_WEEK[mode][k];
  const ordinary: TravelAdvice = {
    ...common,
    period: null,
    periodName: null,
    anchor: null,
    offset: null,
    role: "ordinary",
    severity: base.severity,
    avoid: base.avoid,
    allDay: base.allDay,
    best: base.best,
    bestWindows: base.bestWindows,
    basis: base.basis,
    evidence: "background",
    sources: [],
    note: null,
  };
  const raised = overlay?.[mode];
  if (overlay && raised && severityIndex(raised) > severityIndex(ordinary.severity)) {
    return { ...ordinary, severity: raised, basis: overlay.basis, evidence: overlay.evidence, sources: overlay.sources };
  }
  return ordinary;
}

/**
 * Every day of the holiday period a date belongs to, for one way of travelling, oldest first.
 * Empty for an ordinary day. Used to say "the busiest day of Thanksgiving week" truthfully.
 */
export function holidayPeriodDays(date: LocalDate, mode: TravelMode): TravelAdvice[] {
  const here = evaluateHolidayRules(date, mode);
  if (!here.period || !here.anchor) return [];
  const period = HOLIDAY_PERIODS.find((p) => p.id === here.period);
  if (!period) return [];
  return Object.keys(tableFor(period, here.anchor))
    .map(Number)
    .sort((a, b) => a - b)
    .map((offset) => evaluateHolidayRules(addDays(here.anchor as LocalDate, offset), mode))
    .filter((day) => day.period === here.period);
}

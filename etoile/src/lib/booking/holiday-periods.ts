// The holiday periods that pull booking deadlines forward (product spec 10.4, "when the dates
// touch a holiday period"). The eleven US periods of research/holiday-traffic-rules.json, kept
// here as plain date windows: each is an anchor day and how many days either side are busy.
//
// This is deliberately the small version. The full day-by-day road and airport rules belong to
// the heads-up engine; this file only answers "do these dates touch a holiday, and which one".
// actByFor accepts another answer through its `holidayPeriod` option, so the two can be made to
// agree exactly once that engine exists.

import type { Plan } from "@/db/schema";
import { addDays, compareDates, diffDays, parseLocalDate, toLocalDate, weekday } from "@/lib/time";

export type HolidayPeriod = {
  id: string;
  /** For a sentence: "Your dates include Thanksgiving". */
  name: string;
  /** For a short tag: "holiday week" or "holiday weekend". */
  tag: "holiday week" | "holiday weekend";
  /** First and last busy day, inclusive: the wide window roads and airports feel. */
  start: string;
  end: string;
  /** The holiday itself. */
  anchor: string;
  /**
   * The holiday's own days, inclusive: the day and its weekend (Sat to Mon for a Monday
   * holiday; Dec 24 to Jan 1). The built-in calendar always sets them; a calendar of the
   * caller's own may leave them out, and the whole busy window is then the holiday.
   */
  coreStart?: string;
  coreEnd?: string;
  /**
   * Set on the answer for a plan's dates (holidayPeriodTouching, planHolidayPeriod): true when
   * the dates take in the holiday's own days, false when they only fall in the busy days
   * around a holiday week. Say "Your dates include …" only when it is true: holidayDatesPhrase()
   * picks the words.
   */
  includesHoliday?: boolean;
};

/**
 * How to say that a plan's dates meet a holiday period, truthfully:
 * "Your dates include Christmas" or "Your dates are in the busy days around Christmas".
 */
export function holidayDatesPhrase(period: Pick<HolidayPeriod, "name" | "includesHoliday">): string {
  return period.includesHoliday === false ? `Your dates are in the busy days around ${period.name}` : `Your dates include ${period.name}`;
}

function nthWeekday(year: number, month: number, day: number, nth: number): string {
  const first = toLocalDate(year, month, 1);
  return addDays(first, ((day - weekday(first) + 7) % 7) + 7 * (nth - 1));
}

function lastWeekday(year: number, month: number, day: number): string {
  const last = addDays(month === 12 ? toLocalDate(year + 1, 1, 1) : toLocalDate(year, month + 1, 1), -1);
  return addDays(last, -((weekday(last) - day + 7) % 7));
}

/** Western Easter Sunday (the anonymous Gregorian algorithm). */
function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return toLocalDate(year, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}

type Window = readonly [before: number, after: number];
const MONDAY = 1;
const THURSDAY = 4;

// Busy days around a fixed-date holiday depend on the weekday it falls on (index 0 = Sunday).
// Taken from the day tables of the rules file, kept to the run of days next to the holiday.
const CHRISTMAS_END: readonly number[] = [8, 8, 8, 11, 11, 10, 9];
const JULY_4: readonly Window[] = [[-3, 2], [-4, 1], [-4, 1], [-5, 4], [-5, 4], [-6, 3], [-7, 2]];
const JUNETEENTH: readonly Window[] = [[-2, 1], [-3, 0], [-4, 0], [0, 0], [-1, 3], [-1, 2], [-2, 1]];
const VETERANS: readonly Window[] = [[0, 0], [-3, 0], [0, 0], [0, 0], [0, 0], [-1, 2], [0, 0]];

const SATURDAY = 6;
const SUNDAY = 0;

/** The holiday and the weekend it joins: Sat to Mon for a Monday, Fri to Sun for a Friday, the day alone midweek. */
function ownWeekend(anchor: string): Window {
  switch (weekday(anchor)) {
    case MONDAY:
      return [-2, 0];
    case 5:
      return [0, 2];
    case SATURDAY:
      return [0, 1];
    case SUNDAY:
      return [-1, 0];
    default:
      return [0, 0];
  }
}

function period(id: string, name: string, tag: HolidayPeriod["tag"], anchor: string, [before, after]: Window, core: Window = ownWeekend(anchor)): HolidayPeriod {
  return { id, name, tag, anchor, start: addDays(anchor, before), end: addDays(anchor, after), coreStart: addDays(anchor, core[0]), coreEnd: addDays(anchor, core[1]) };
}

/** The holiday periods anchored in one calendar year, in calendar order. */
export function holidayPeriodsForYear(year: number): HolidayPeriod[] {
  const christmas = toLocalDate(year, 12, 25);
  const july4 = toLocalDate(year, 7, 4);
  const juneteenth = toLocalDate(year, 6, 19);
  const veterans = toLocalDate(year, 11, 11);
  return [
    period("mlk-day", "the Martin Luther King Jr. Day weekend", "holiday weekend", nthWeekday(year, 1, MONDAY, 3), [-4, 0]),
    period("presidents-day", "the Presidents' Day weekend", "holiday weekend", nthWeekday(year, 2, MONDAY, 3), [-4, 0]),
    // Good Friday to Easter Monday.
    period("easter", "Easter", "holiday weekend", easterSunday(year), [-3, 1], [-2, 1]),
    period("memorial-day", "the Memorial Day weekend", "holiday weekend", lastWeekday(year, 5, MONDAY), [-4, 1]),
    period("juneteenth", "Juneteenth", "holiday weekend", juneteenth, JUNETEENTH[weekday(juneteenth)]),
    period("independence-day", "the Fourth of July", "holiday week", july4, JULY_4[weekday(july4)]),
    period("labor-day", "the Labor Day weekend", "holiday weekend", nthWeekday(year, 9, MONDAY, 1), [-4, 1]),
    period("columbus-day", "the Columbus Day weekend", "holiday weekend", nthWeekday(year, 10, MONDAY, 2), [-4, 0]),
    period("veterans-day", "Veterans Day", "holiday weekend", veterans, VETERANS[weekday(veterans)]),
    // The Wednesday before through the Sunday after.
    period("thanksgiving", "Thanksgiving", "holiday week", nthWeekday(year, 11, THURSDAY, 4), [-3, 5], [-1, 3]),
    // Christmas Eve through New Year's Day.
    period("christmas-new-year", "Christmas", "holiday week", christmas, [-8, CHRISTMAS_END[weekday(christmas)]], [-1, 7]),
  ];
}

/** Christmas and Easter are busy almost everywhere. The rest are US holidays. */
const WORLDWIDE = new Set(["christmas-new-year", "easter"]);

/**
 * The holiday period that the dates `start` to `end` (inclusive local dates) touch, or null.
 *
 * A long weekend is touched only by dates that take in the weekend itself (the Thursday before
 * Martin Luther King Jr. Day is an ordinary day to book for). A holiday week (Thanksgiving,
 * Christmas, the Fourth of July) is touched by its whole busy window; `includesHoliday` on the
 * answer then says whether the dates take in the holiday's own days or only the rush around it.
 *
 * When several do, the one the trip shares the most days with wins (a trip from Dec 1 to 28 is
 * a Christmas trip, though its first day is the tail of Thanksgiving week); on a tie, the one
 * whose holiday is nearest to `start`.
 *
 * `unitedStates` (default true) says whether the trip starts or ends in the US. When false,
 * only Christmas and Easter count.
 */
export function holidayPeriodTouching(start: string, end: string | null | undefined, opts: { unitedStates?: boolean } = {}): HolidayPeriod | null {
  const last = end && compareDates(end, start) >= 0 ? end : start;
  const us = opts.unitedStates ?? true;
  const { year } = parseLocalDate(start);
  const endYear = parseLocalDate(last).year;
  const candidates: HolidayPeriod[] = [];
  // A Christmas period runs into the next January, so look a year back as well.
  for (let y = year - 1; y <= endYear; y++) {
    for (const p of holidayPeriodsForYear(y)) {
      if (!us && !WORLDWIDE.has(p.id)) continue;
      if (!(compareDates(p.start, last) <= 0 && compareDates(p.end, start) >= 0)) continue;
      const includesHoliday = compareDates(p.coreStart ?? p.start, last) <= 0 && compareDates(p.coreEnd ?? p.end, start) >= 0;
      // The days before a long weekend are busy on the roads, but they are not the holiday.
      if (!includesHoliday && p.tag === "holiday weekend") continue;
      candidates.push({ ...p, includesHoliday });
    }
  }
  if (candidates.length === 0) return null;
  const shared = (p: HolidayPeriod) => diffDays(compareDates(p.start, start) > 0 ? p.start : start, compareDates(p.end, last) < 0 ? p.end : last) + 1;
  const distance = (p: HolidayPeriod) => Math.abs(diffDays(start, p.anchor));
  return candidates.sort((a, b) => shared(b) - shared(a) || distance(a) - distance(b))[0];
}

/**
 * The holiday period a plan's dates touch (see holidayPeriodTouching for what "touch" means),
 * or null. THE one answer to "is this a holiday trip":
 * the book-by dates (actByFor), "things left" and the Heads up rules all ask here, so a plan is
 * never a holiday plan on one screen and an ordinary one on the next.
 *
 *   planHolidayPeriod(planData)?.name   // "Christmas"
 *
 * A plan with no dates touches nothing. The US holidays count when the plan starts or ends in
 * the United States; a place with no country on record is taken as the US (the first users
 * are, and the app starts from their home). Elsewhere only Christmas and Easter count.
 */
export function planHolidayPeriod(data: { plan: Pick<Plan, "startDate" | "endDate" | "origin" | "destination"> }): HolidayPeriod | null {
  const { startDate, endDate, origin, destination } = data.plan;
  if (!startDate) return null;
  const unitedStates = [origin.countryCode, destination?.countryCode].some((code) => code === undefined || code === "US");
  return holidayPeriodTouching(startDate, endDate, { unitedStates });
}

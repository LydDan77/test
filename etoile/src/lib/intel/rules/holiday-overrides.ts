// Holiday roads and airports, layer two: a published forecast for one particular year.
//
// The engine in ./holiday-engine holds the stable pattern, the envelope of several years. About
// ten days before each big holiday AAA and INRIX publish the hours they expect to be worst that
// year. When a row for the date exists here, its hours replace the envelope's and the item says
// whose forecast it is ("AAA and INRIX forecast for 2026"). The rating (low to severe) always
// stays the stable rule's: the published tables give hours, not ratings.
//
// To add a year: append a PublishedForecast to PUBLISHED_FORECASTS with the hours exactly as
// published (local time, 24-hour), and add its rows to the test. AAA usually publishes
// Thanksgiving about ten days ahead, the year-end holidays around December 10 to 15, Memorial
// Day in mid-May, the Fourth of July around June 20 to 25, and Labor Day in late August.
//
// Pure: no network, no clock.

import type { LocalDate } from "@/lib/time";
import {
  evaluateHolidayRules,
  parseBest,
  type HolidayPeriodId,
  type TimeWindow,
  type TravelAdvice,
  type TravelMode,
} from "./holiday-engine";

/** One day of a published forecast, for one way of travelling. */
export type PublishedDay = {
  /** The hours the forecast calls worst. Null when it expects no stretch to stand out ("minimal traffic"). Left out: keep the stable rule's hours. */
  avoid?: TimeWindow[] | null;
  /** The better time, written the way the engine writes it: "before 13:00", "any". Left out: keep the stable rule's. */
  best?: string;
  /** Who published this day's figure, when it is not the forecast's main publisher. */
  publisher?: string;
};

export type PublishedForecast = {
  period: HolidayPeriodId;
  /** The year of the holiday the forecast is for. */
  year: number;
  /** Who published it, as people know them: "AAA and INRIX". */
  publisher: string;
  /** Source ids (research/holiday-traffic.md section 11). */
  sources: string[];
  days: Record<LocalDate, Partial<Record<TravelMode, PublishedDay>>>;
};

/**
 * Thanksgiving 2026 (Thursday, November 26), as AAA published it with INRIX's hours around
 * November 16, and the TSA's own forecast for the Sunday. Research report section 9.1.
 */
const THANKSGIVING_2026: PublishedForecast = {
  period: "thanksgiving",
  year: 2026,
  publisher: "AAA and INRIX",
  sources: ["AAA-TG-2026", "AXIOS-DC-2026", "TSA-TG-2026"],
  days: {
    "2026-11-24": { drive: { avoid: [["14:00", "20:00"]], best: "before 13:00" } },
    "2026-11-25": { drive: { avoid: [["12:00", "19:00"]], best: "before 12:00" } },
    "2026-11-26": { drive: { avoid: null, best: "any" } },
    "2026-11-27": { drive: { avoid: [["13:00", "19:00"]], best: "before 12:00" } },
    "2026-11-28": { drive: { avoid: [["12:00", "21:00"]], best: "before 11:00" } },
    // The TSA named this Sunday its busiest day of the week, with more than 3 million expected.
    "2026-11-29": { drive: { avoid: [["12:00", "20:00"]], best: "before 11:00" }, fly: { publisher: "TSA" } },
    "2026-11-30": { drive: { avoid: [["14:00", "19:00"]], best: "before 13:00" } },
  },
};

/** Every published forecast the app knows, newest last. */
export const PUBLISHED_FORECASTS: readonly PublishedForecast[] = [THANKSGIVING_2026];

/** The engine's answer, plus whose forecast its hours come from when a published one applies. */
export type HolidayDayAdvice = TravelAdvice & {
  /**
   * Set when the hours come from a forecast published for this very year. Say whose it is:
   * `published.label` reads "AAA and INRIX forecast for 2026".
   */
  published: { publisher: string; year: number; label: string; sources: string[] } | null;
};

export type HolidayAdviceOptions = {
  /** The published forecasts to apply. Default: PUBLISHED_FORECASTS. Pass [] for the stable rule alone. */
  forecasts?: readonly PublishedForecast[];
};

/**
 * What to expect on one date for one way of travelling: the stable holiday rule, with the hours
 * of a published forecast for that year laid over it when one exists.
 *
 *   const day = holidayTravelAdvice("2026-11-25", "drive");
 *   day.severity          // "severe"   (always the stable rule's)
 *   day.avoid             // [["12:00", "19:00"]]   (the 2026 forecast, not the envelope's 11:00 to 20:00)
 *   day.published?.label  // "AAA and INRIX forecast for 2026"
 *   day.evidence          // "multi-year"
 *
 * `date` is the local calendar date of travel; hours are local to the road or the airport.
 * For the sentence people read, pass the result to describeHolidayDay() in ./holiday-words.
 * Throws a RangeError on a date that is not a real `YYYY-MM-DD`.
 */
export function holidayTravelAdvice(date: LocalDate, mode: TravelMode, options: HolidayAdviceOptions = {}): HolidayDayAdvice {
  const stable = evaluateHolidayRules(date, mode);
  for (const forecast of options.forecasts ?? PUBLISHED_FORECASTS) {
    if (forecast.period !== stable.period) continue;
    const row = forecast.days[date]?.[mode];
    if (!row) continue;
    const publisher = row.publisher ?? forecast.publisher;
    const best = row.best ?? stable.best;
    return {
      ...stable,
      avoid: row.avoid === undefined ? stable.avoid : row.avoid,
      allDay: row.avoid === undefined ? stable.allDay : false,
      best,
      bestWindows: row.best === undefined ? stable.bestWindows : parseBest(best),
      sources: [...new Set([...forecast.sources, ...stable.sources])],
      published: { publisher, year: forecast.year, label: `${publisher} forecast for ${forecast.year}`, sources: forecast.sources },
    };
  }
  return { ...stable, published: null };
}

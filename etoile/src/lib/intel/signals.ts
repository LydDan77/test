// Signals: the typed answers the live-data sources give.
//
// Every function in ./providers returns a SourceResult<…> of one of the types below. The
// heads-up rules are written against these shapes, so they hold facts and numbers, not wording
// for a particular screen. Pure: no network, no database, safe to import anywhere.
//
// Conventions:
//  - An instant is an ISO 8601 UTC string ("2026-11-26T18:00:00.000Z"). Show it in the zone of
//    the place it belongs to: formatClock(instant, place.tz).
//  - A local date is "YYYY-MM-DD" in the zone of the place the signal is about.
//  - `null` always means "the source did not say", never zero.

import type { UnitSystem } from "@/lib/domain/enums";
import { addDays, localDateOf, type LocalDate } from "@/lib/time/dates";
import { sunTimes } from "@/lib/time/sun";
import { EN_DASH } from "@/lib/time/symbols";
import { utcToZoned } from "@/lib/time/zoned";

// --- the result every source returns ---------------------------------------------------------

/**
 * Why a source has no answer.
 *  - "unavailable": the source failed and there is no recent good answer to fall back on.
 *  - "rate_limited": the source says it has been asked too often. Nothing is wrong; try later.
 *  - "invalid_input": the question cannot be asked (a place without coordinates, a date range
 *    that runs backwards, a country code that is not two letters).
 */
export type SourceFailureReason = "unavailable" | "rate_limited" | "invalid_input";

/**
 * What every source function returns. It never throws.
 *
 *   const forecast = await getForecast(plan.destination, { units: user.units, now });
 *   if (!forecast.ok) return;            // say nothing, or "weather is not available right now"
 *   forecast.data.days                   // the answer
 *   forecast.fetchedAt                   // show as "as of 2:05 PM"
 *   forecast.stale                       // true: the source is down and this is the last good answer
 *
 * `ok: false` means "we do not know", never "nothing to report": do not show "no delays" or
 * "no alerts" for a failed result.
 */
export type SourceResult<T> =
  | {
      ok: true;
      data: T;
      /** When `data` came from the source. */
      fetchedAt: Date;
      /** True when the latest refresh failed and `data` is the last good answer. */
      stale: boolean;
    }
  | {
      ok: false;
      reason: SourceFailureReason;
      /** For logs. Not wording for people. */
      detail: string;
      /** When the source last gave a good answer that has since become too old to show, if ever. */
      lastGoodAt: Date | null;
    };

/** The failed half of a SourceResult. */
export type SourceFailure = Extract<SourceResult<never>, { ok: false }>;

// --- weather ---------------------------------------------------------------------------------

/** A place the weather sources can be asked about: coordinates and the place's zone. A PlaceRef fits. */
export type WeatherPlace = { lat?: number; lon?: number; tz: string };

/**
 * Which service a forecast or a reading of the sky came from.
 *  - "open-meteo": the main source.
 *  - "met-norway": the backup, asked when the main one is over its allowance or not answering.
 *
 * Each asks for its own credit line wherever its numbers are shown:
 * weatherSourceCredit(signal.source) in ./sources gives it.
 */
export type WeatherSourceId = "open-meteo" | "met-norway";

/** Broad kinds of sky, for choosing a picture or an icon. */
export type SkyKind =
  | "clear"
  | "partly_cloudy"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "freezing_rain"
  | "snow"
  | "thunderstorm"
  | "unknown";

export type WeatherCondition = {
  /**
   * The WMO weather code: the one the source reported, or, for a source with symbols of its
   * own (the backup forecast), the code that says the same thing.
   */
  code: number;
  /** Plain words for it: "Partly cloudy", "Light rain". "Unknown" for a code not in the table. */
  label: string;
  /** "unknown" for a code not in the table: leave the words out rather than print "Unknown". */
  sky: SkyKind;
};

const WEATHER_CODES: Record<number, { label: string; sky: SkyKind }> = {
  0: { label: "Clear", sky: "clear" },
  1: { label: "Mostly clear", sky: "clear" },
  2: { label: "Partly cloudy", sky: "partly_cloudy" },
  3: { label: "Cloudy", sky: "cloudy" },
  45: { label: "Fog", sky: "fog" },
  48: { label: "Freezing fog", sky: "fog" },
  51: { label: "Light drizzle", sky: "drizzle" },
  53: { label: "Drizzle", sky: "drizzle" },
  55: { label: "Heavy drizzle", sky: "drizzle" },
  56: { label: "Light freezing drizzle", sky: "freezing_rain" },
  57: { label: "Freezing drizzle", sky: "freezing_rain" },
  61: { label: "Light rain", sky: "rain" },
  63: { label: "Rain", sky: "rain" },
  65: { label: "Heavy rain", sky: "rain" },
  66: { label: "Light freezing rain", sky: "freezing_rain" },
  67: { label: "Freezing rain", sky: "freezing_rain" },
  // 68, 69, 83 and 84 (rain and snow falling together) come from the backup forecast only.
  68: { label: "Light rain and snow", sky: "snow" },
  69: { label: "Rain and snow", sky: "snow" },
  71: { label: "Light snow", sky: "snow" },
  73: { label: "Snow", sky: "snow" },
  75: { label: "Heavy snow", sky: "snow" },
  77: { label: "Fine snow", sky: "snow" },
  80: { label: "Light showers", sky: "rain" },
  81: { label: "Showers", sky: "rain" },
  82: { label: "Heavy showers", sky: "rain" },
  83: { label: "Light rain and snow showers", sky: "snow" },
  84: { label: "Rain and snow showers", sky: "snow" },
  85: { label: "Light snow showers", sky: "snow" },
  86: { label: "Heavy snow showers", sky: "snow" },
  95: { label: "Thunderstorm", sky: "thunderstorm" },
  96: { label: "Thunderstorm with hail", sky: "thunderstorm" },
  97: { label: "Heavy thunderstorm", sky: "thunderstorm" },
  99: { label: "Thunderstorm with heavy hail", sky: "thunderstorm" },
};

/** Every WMO weather code a forecast can carry, from either source, in ascending order. */
export const KNOWN_WEATHER_CODES: readonly number[] = Object.keys(WEATHER_CODES).map(Number).sort((a, b) => a - b);

/**
 * Plain words and a sky kind for a WMO weather code. A code that is not in the table (the
 * source adds one now and then) gives `{ label: "Unknown", sky: "unknown" }` instead of throwing.
 */
export function describeWeatherCode(code: number): WeatherCondition {
  const known = WEATHER_CODES[code];
  return known ? { code, ...known } : { code, label: "Unknown", sky: "unknown" };
}

/** The units a weather signal's numbers are in, and how to write them. */
export const UNIT_LABELS: Record<UnitSystem, { temperature: string; rain: string; snow: string; wind: string }> = {
  imperial: { temperature: "°F", rain: "in", snow: "in", wind: "mph" },
  metric: { temperature: "°C", rain: "mm", snow: "cm", wind: "km/h" },
};

/**
 * One local day of the forecast. Numbers are in the signal's `units` (see UNIT_LABELS).
 *
 * The backup source (`source: "met-norway"`) does not say everything the main one does:
 * `precipitationChance`, `snowfall` and `windGust` are null in its days. Rain or snow still
 * shows in `condition` and `precipitation`, so write rules that can do without those three.
 */
export type DailyForecast = {
  /** The local calendar day at the place. */
  date: LocalDate;
  /** The most notable weather of the day: rain, snow or a storm at any hour wins over cloud. */
  condition: WeatherCondition;
  /** Highest temperature of the day. */
  high: number | null;
  /** Lowest temperature of the day. */
  low: number | null;
  /** Chance of any rain or snow that day, 0 to 100. Null from the backup source. */
  precipitationChance: number | null;
  /** Rain and melted snow together: inches (imperial) or millimetres (metric). */
  precipitation: number | null;
  /** Fresh snow: inches (imperial) or centimetres (metric). Null from the backup source. */
  snowfall: number | null;
  /** Strongest gust: mph (imperial) or km/h (metric). Null from the backup source. */
  windGust: number | null;
};

/**
 * The daily forecast for a place: local today and up to 15 days after it.
 *
 * From the backup source (`source: "met-norway"`) it is shorter and plainer: about nine days,
 * and today's figures cover only what is left of today. Never count on a date being there:
 * look it up, `days.find((day) => day.date === date)`, and say nothing when it is missing.
 */
export type ForecastSignal = {
  /** The zone the days are counted in (the place's own). */
  tz: string;
  units: UnitSystem;
  /** Which service answered. Credit it: weatherSourceCredit(source) in ./sources. */
  source: WeatherSourceId;
  /** Oldest first. Starts at local today; days that have already passed are left out. */
  days: DailyForecast[];
};

/** What the sky is doing right now somewhere: enough to draw it behind a clock. */
export type CurrentConditionsSignal = {
  tz: string;
  units: UnitSystem;
  /** Which service answered. Credit it: weatherSourceCredit(source) in ./sources. */
  source: WeatherSourceId;
  /**
   * When the source measured or modelled this (an instant). Usually within the last 15 minutes;
   * from the backup source, the start of the current hour.
   */
  observedAt: string;
  condition: WeatherCondition;
  /** True between sunrise and sunset at the place. */
  isDay: boolean;
  temperature: number;
  /** "Feels like", when the source gives it. The backup source does not. */
  feelsLike: number | null;
  /** Share of the sky covered by cloud, 0 to 100. */
  cloudCover: number | null;
  /** Rain or melted snow in the last hour (from the backup source: in the current hour): inches or millimetres. */
  precipitation: number | null;
  /** Wind speed: mph or km/h. */
  windSpeed: number | null;
};

/**
 * What the weather usually does at a place on these dates, from the same days in recent past
 * years. For dates the forecast cannot reach yet. Say "typically", never "will".
 */
export type TypicalWeatherSignal = {
  /** The range that was asked about (shortened to 31 days if it was longer). */
  startDate: LocalDate;
  endDate: LocalDate;
  /** How many days that range covers. */
  days: number;
  units: UnitSystem;
  /** The usual daytime high and overnight low. */
  high: number;
  low: number;
  /** The warmest high and coldest low seen on these dates in the years used. */
  warmestHigh: number;
  coldestLow: number;
  /** Share of days with measurable rain or snow (1 mm or more), 0 to 1. */
  wetDayShare: number;
  /** `wetDayShare` as whole days of this stay: "rain on about 2 days in 9". */
  typicalWetDays: number;
  /** The past years the figures come from, newest first. Never fewer than three. */
  years: number[];
};

/**
 * The same day with every number in imperial units (°F, inches, mph), whatever `units` it came
 * in. Rule thresholds are written in imperial; show the person the original.
 */
export function dailyForecastInImperial(day: DailyForecast, units: UnitSystem): DailyForecast {
  if (units === "imperial") return day;
  const convert = (value: number | null, fn: (v: number) => number) => (value === null ? null : round1(fn(value)));
  return {
    ...day,
    high: convert(day.high, celsiusToFahrenheit),
    low: convert(day.low, celsiusToFahrenheit),
    precipitation: day.precipitation === null ? null : Math.round((day.precipitation / 25.4) * 1000) / 1000,
    snowfall: day.snowfall === null ? null : Math.round((day.snowfall / 2.54) * 1000) / 1000,
    windGust: convert(day.windGust, (kmh) => kmh / 1.609344),
  };
}

export const celsiusToFahrenheit = (celsius: number): number => (celsius * 9) / 5 + 32;
export const fahrenheitToCelsius = (fahrenheit: number): number => ((fahrenheit - 32) * 5) / 9;
const round1 = (value: number): number => Math.round(value * 10) / 10;

// --- the sky behind a clock ------------------------------------------------------------------
//
// Every world clock draws the sky of its place. There is always something truthful to draw:
// what a weather source says now, what it said last, or, when no source has answered at all,
// plain day or night from where the sun is. clockSky() chooses; nothing here needs a network,
// so a clock that ticks in the browser can call it every minute.

/** A sky that can be drawn: every kind except "unknown". */
export type DrawableSky = Exclude<SkyKind, "unknown">;

/**
 * How much a clock's sky knows.
 *  - "live": a weather source's reading from the last half hour.
 *  - "last_known": the last reading there is, between half an hour and two hours old (the
 *    sources have stopped answering, or the page has been open a while). Still worth drawing;
 *    if you show the temperature, show `asOf` with it.
 *  - "estimated": no reading. Day or night comes from the sun's position and the sky is drawn
 *    clear. Draw it; show no temperature and no weather words, because nothing was measured.
 */
export type ClockSkyBasis = "live" | "last_known" | "estimated";

/** What to draw behind a clock, and how far to trust it. */
export type ClockSky = {
  basis: ClockSkyBasis;
  /** The sky to draw. Always "clear" when estimated. */
  sky: DrawableSky;
  /** True while the sun is up at the place, at the moment asked about. */
  isDay: boolean;
  /** The reading behind "live" and "last_known": temperature, cloud cover, plain words. Null when estimated. */
  conditions: CurrentConditionsSignal | null;
  /** When that reading came from its source. Null when estimated. */
  asOf: Date | null;
};

/** A reading counts as "live" for this long after it came from its source. */
export const SKY_LIVE_FOR_MS = 30 * 60_000;
/** After this long a reading is too old to draw: weather from two hours ago is not "now". */
export const SKY_KEPT_FOR_MS = 2 * 60 * 60_000;

function coordinatesOf(place: WeatherPlace): { lat: number; lon: number } | null {
  const { lat, lon } = place;
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

/**
 * Whether the sun is up at a place at an instant. Never throws.
 *
 *   isDaytime(clock.place, now)
 *
 * With coordinates it follows the real sunrise and sunset (sunTimes() in @/lib/time), midnight
 * sun and polar night included. A place known only by its time zone has no sun to work from,
 * so it goes by the clock there: day from 6 in the morning to 6 in the evening.
 */
export function isDaytime(place: WeatherPlace, at: Date): boolean {
  const point = coordinatesOf(place);
  if (point) {
    try {
      const time = at.getTime();
      const today = localDateOf(at, place.tz);
      // The night before and the morning after belong to their own solar days, so look at three.
      let nearest: { distance: number; sunStaysUp: boolean } | null = null;
      for (const date of [addDays(today, -1), today, addDays(today, 1)]) {
        const sun = sunTimes(point.lat, point.lon, date, place.tz);
        if (sun.sunrise && sun.sunset && time >= sun.sunrise.getTime() && time < sun.sunset.getTime()) return true;
        const distance = Math.abs(sun.solarNoon.getTime() - time);
        if (!nearest || distance < nearest.distance) nearest = { distance, sunStaysUp: sun.kind === "polar_day" };
      }
      return nearest?.sunStaysUp ?? false;
    } catch {
      // A zone or a date the time library refuses: go by the clock below.
    }
  }
  try {
    const { hour } = utcToZoned(at, place.tz);
    return hour >= 6 && hour < 18;
  } catch {
    return false;
  }
}

/**
 * A plausible sky from nothing but the place and the moment: day or night by the sun, and a
 * clear sky. For when no weather source has answered. Pure and small: fine in the browser.
 *
 *   estimateSky(clock.place, now)   // { basis: "estimated", sky: "clear", isDay: true, conditions: null, asOf: null }
 */
export function estimateSky(place: WeatherPlace, at: Date): ClockSky {
  return { basis: "estimated", sky: "clear", isDay: isDaytime(place, at), conditions: null, asOf: null };
}

/** The sky a reading describes, or null when it does not say enough to draw one. */
function skyOfReading(reading: CurrentConditionsSignal): DrawableSky | null {
  if (reading.condition.sky !== "unknown") return reading.condition.sky;
  if (reading.cloudCover === null) return null;
  return reading.cloudCover >= 85 ? "cloudy" : reading.cloudCover >= 35 ? "partly_cloudy" : "clear";
}

/**
 * The sky to draw behind a clock, whatever happened to the weather sources. Never throws,
 * never needs a network: call it on the server and again in the browser as the clock ticks.
 *
 *   const reading = await getCurrentConditions(clock.place, { units: user.units, now });   // server
 *   const sky = clockSky(reading, clock.place, now);                                        // server or browser
 *   sky.sky; sky.isDay;                       // always there to draw
 *   if (sky.conditions) sky.conditions.temperature;   // only when something was measured
 *   switch (sky.basis) { case "live": … case "last_known": … case "estimated": … }
 *
 * Pass `null` for the reading when there is none to ask for (the person turned the clock's
 * weather off, or the place has no coordinates): the answer is the estimate.
 *
 * `at` is the moment the clock shows. Day or night always follows the sun at `at`, so the sky
 * turns at sunset even between two readings, and a reading that has grown old in an open page
 * becomes "last_known" after half an hour and gives way to the estimate after two hours.
 */
export function clockSky(reading: SourceResult<CurrentConditionsSignal> | null | undefined, place: WeatherPlace, at: Date): ClockSky {
  const estimate = estimateSky(place, at);
  if (!reading || !reading.ok) return estimate;
  const sky = skyOfReading(reading.data);
  // A Date becomes a string on its way to the browser in some setups: read both.
  const asOf = new Date(reading.fetchedAt);
  const age = at.getTime() - asOf.getTime();
  if (!sky || !Number.isFinite(age) || age > SKY_KEPT_FOR_MS) return estimate;
  return {
    basis: reading.stale || age > SKY_LIVE_FOR_MS ? "last_known" : "live",
    sky,
    isDay: coordinatesOf(place) ? estimate.isDay : reading.data.isDay,
    conditions: reading.data,
    asOf,
  };
}

// --- airport status (FAA, United States only) ------------------------------------------------

export type AirportEventKind =
  | "closure"
  | "ground_stop"
  | "ground_delay"
  | "arrival_delay"
  | "departure_delay"
  | "deicing";

/** One thing the FAA reports at an airport right now. */
export type AirportEvent = {
  kind: AirportEventKind;
  /** A plain sentence about what is happening, without the airport's name or any clock time. */
  description: string;
  /** Why, in plain words ("weather", "low clouds", "heavy traffic"), when the FAA's reason can be put plainly. */
  reason: string | null;
  /** When it began (an instant), if the FAA says. */
  startsAt: string | null;
  /** When it is due to end (an instant), if the FAA says. A closure or ground stop can be extended. */
  endsAt: string | null;
  /** Only when the back-up feed is in use: the end as the airport's own clock text ("7:45 pm EST"). */
  endsAtLocalText: string | null;
  /** How late flights are running, for delays and ground delays. Null for the other kinds. */
  delay: {
    minMinutes: number | null;
    maxMinutes: number | null;
    averageMinutes: number | null;
    trend: "increasing" | "decreasing" | null;
  } | null;
  /** Ground stops only: how likely the FAA thinks it is to be extended. */
  extensionLikelihood: "low" | "medium" | "high" | null;
  /** When the FAA last updated this entry (an instant). */
  updatedAt: string | null;
};

/**
 * The status of one airport. Exactly three states:
 *  - "no_delays": the FAA feed is healthy and lists nothing for this airport.
 *    Say "No FAA delays reported", never "on time": the FAA does not see individual flights.
 *  - "events": the FAA lists one or more things, most serious first.
 *  - "unavailable": we do not know. Either the feed could not be read, or the airport is outside
 *    the United States (`why: "not_covered"`), where the FAA reports nothing.
 *
 * A notice that only restricts private or military aircraft is never reported as a closure:
 * such an airport is "no_delays" (or shows its other events).
 */
export type AirportStatus =
  | { state: "no_delays"; airport: string }
  | { state: "events"; airport: string; name: string | null; events: AirportEvent[] }
  | { state: "unavailable"; airport: string; why: "source_down" | "not_covered" };

export type AirportStatusSignal = {
  /** One entry per airport asked about, in the order asked, without repeats. */
  airports: AirportStatus[];
  /** When the FAA last rebuilt its feed (an instant), when it says. */
  feedUpdatedAt: string | null;
};

/**
 * The status of one airport from a getAirportStatus() result, whatever happened:
 *
 *   const status = airportStatusOf(result, "MCO");
 *   switch (status.state) { case "no_delays": … case "events": … case "unavailable": … }
 *
 * A failed result, and an airport that was not asked about, both give "unavailable".
 */
export function airportStatusOf(result: SourceResult<AirportStatusSignal>, airport: string): AirportStatus {
  const code = airport.trim().toUpperCase();
  if (!result.ok) return { state: "unavailable", airport: code, why: "source_down" };
  return result.data.airports.find((status) => status.airport === code) ?? { state: "unavailable", airport: code, why: "source_down" };
}

// --- official weather alerts (National Weather Service, United States only) ------------------

export type AlertSeverity = "extreme" | "severe" | "moderate" | "minor" | "unknown";
export type AlertUrgency = "immediate" | "expected" | "future" | "past" | "unknown";
export type AlertCertainty = "observed" | "likely" | "possible" | "unlikely" | "unknown";

/** A place the alert source can be asked about. A PlaceRef fits. */
export type AlertPlace = WeatherPlace & { countryCode?: string };

export type WeatherAlert = {
  /** Stable for one alert message: use it to avoid showing the same alert twice. */
  id: string;
  /** The official name: "High Wind Warning", "Flood Watch". */
  event: string;
  severity: AlertSeverity;
  urgency: AlertUrgency;
  certainty: AlertCertainty;
  /** The service's own one-line summary, when it gives one. */
  headline: string | null;
  /** The counties or zones covered, as the service lists them ("Surry; Chesapeake; Suffolk"). */
  area: string;
  /** When the hazard begins, or when the alert took effect if no beginning is given (an instant). */
  startsAt: string;
  /** When the hazard ends: the event's end when given, otherwise when the message expires (an instant). */
  endsAt: string | null;
  /** What is expected, as paragraphs separated by blank lines. */
  description: string | null;
  /** What to do, when the service says. */
  instruction: string | null;
  /** The issuing office: "NWS Wakefield VA". */
  sender: string | null;
  /** True when this message updates an earlier alert for the same event. */
  isUpdate: boolean;
};

export type WeatherAlertsSignal = {
  /**
   * "not_covered": the place is outside the United States, where this source has nothing.
   * Show nothing at all for it, never "no alerts".
   */
  coverage: "covered" | "not_covered";
  /** Alerts in force at the place, most severe first. Empty with "covered" means none are in force. */
  alerts: WeatherAlert[];
};

// --- public holidays -------------------------------------------------------------------------

export type HolidayKind = "public" | "bank" | "school" | "authorities" | "optional" | "observance";

export type PublicHoliday = {
  /** The day itself. */
  date: LocalDate;
  /** The weekday most people get off instead, when the day falls on a weekend and the country moves it. Otherwise the same as `date`. */
  observedOn: LocalDate;
  /** In English: "Thanksgiving Day". */
  name: string;
  /** True when the whole country has the day; false when only some regions do. */
  nationwide: boolean;
  /** The regions that have it (ISO 3166-2, "US-TX"), when not nationwide. */
  regions: string[];
  kinds: HolidayKind[];
};

/** A run of three or more days off around a public holiday. */
export type LongWeekend = {
  startDate: LocalDate;
  endDate: LocalDate;
  /** Days from start to end, both included. */
  days: number;
  /** Working days a person would need to take off to get the whole run. Empty when none are needed. */
  bridgeDays: LocalDate[];
  /** The holidays inside the run. */
  holidays: string[];
};

export type HolidaysSignal =
  | {
      /** The source has data for this country. */
      coverage: "covered";
      countryCode: string;
      /** Public holidays that apply to the place asked about, oldest first, one entry per day and name. */
      holidays: PublicHoliday[];
      /** Long weekends around those holidays, oldest first. */
      longWeekends: LongWeekend[];
    }
  | {
      /**
       * The source has no data for this country (India, Thailand and the UAE are among them).
       * This is "we do not know", not "there are no holidays": say nothing.
       */
      coverage: "unknown";
      countryCode: string;
    };

// --- travel advisories (US Department of State) ----------------------------------------------

export type AdvisoryLevel = 1 | 2 | 3 | 4;

/** The Department's own wording for each level, in sentence case. */
export const ADVISORY_LEVEL_TEXT: Record<AdvisoryLevel, string> = {
  1: "Exercise normal precautions",
  2: "Exercise increased caution",
  3: "Reconsider travel",
  4: "Do not travel",
};

export type TravelAdvisory = {
  /** The country or area the advisory names: "Mexico", "The West Bank". */
  area: string;
  level: AdvisoryLevel;
  /** ADVISORY_LEVEL_TEXT[level]. */
  levelText: string;
  /** The advisory's opening sentence as plain text: "Exercise increased caution in Costa Rica due to crime." */
  summary: string | null;
  /** The day the Department last issued it. */
  publishedOn: LocalDate | null;
  /** The Department's page. Always link to it: one level can hide stricter advice for some regions. */
  url: string;
};

export type TravelAdvisorySignal =
  | {
      status: "published";
      countryCode: string;
      /** The advisory for the country. Where the Department splits a country into areas, the strictest one. */
      advisory: TravelAdvisory;
      /** The other areas under the same country code (Gaza and the West Bank; Bonaire, Saba and Sint Eustatius). */
      otherAreas: TravelAdvisory[];
    }
  | {
      /**
       * The Department publishes no advisory for this country (the United States itself, its
       * territories, and a few dozen small places). Say "No advisory published", never "Level 1".
       */
      status: "none";
      countryCode: string;
      /** Where a person can look for themselves. */
      url: string;
    };

// --- news ------------------------------------------------------------------------------------

/** "general": a news publisher. "travel": a travel-trade publisher. "official": a government notice feed. */
export type NewsSourceKind = "general" | "travel" | "official";

/** One headline. Nothing else from the story is kept or shown: the link goes to the publisher. */
export type NewsItem = {
  headline: string;
  /** Who published it: "BBC News". Always show it beside the headline. */
  publisher: string;
  /** The story on the publisher's own site. */
  link: string;
  /** When it was published (an instant), when the feed says. */
  publishedAt: string | null;
  /** Which entry of NEWS_SOURCES it came from. */
  sourceId: string;
  kind: NewsSourceKind;
};

export type NewsSignal = {
  /** Newest first, without repeats. Headlines with no date come last. */
  items: NewsItem[];
  /** How each source that was asked did. `items` only holds headlines from the ones that are ok. */
  sources: { id: string; name: string; ok: boolean; fetchedAt: Date | null; stale: boolean }[];
};

// --- small shared wording --------------------------------------------------------------------

/** "45 minutes", "1 hour", "1 hour 38 minutes". */
export function formatMinutes(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  const hourText = hours === 0 ? "" : hours === 1 ? "1 hour" : `${hours} hours`;
  const minuteText = rest === 0 ? "" : rest === 1 ? "1 minute" : `${rest} minutes`;
  if (hours === 0) return rest === 1 ? "1 minute" : `${rest} minutes`;
  return minuteText ? `${hourText} ${minuteText}` : hourText;
}

/** "16–30 minutes", "1 hour 1 minute – 1 hour 15 minutes", or one figure when both ends match. */
export function formatMinuteRange(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  const low = min ?? max ?? 0;
  const high = max ?? min ?? 0;
  if (low === high) return formatMinutes(low);
  if (low < 60 && high < 60) return `${Math.round(low)}${EN_DASH}${Math.round(high)} minutes`;
  return `${formatMinutes(low)} ${EN_DASH} ${formatMinutes(high)}`;
}

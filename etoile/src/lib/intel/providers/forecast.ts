import "server-only";

import { z } from "zod";
import type { UnitSystem } from "@/lib/domain";
import { addDays, compareDates, isLocalDate, isValidTimeZone, localDateOf, zonedToUtc, type LocalDate } from "@/lib/time";
import { HTTP_DEFAULTS, HttpError, type HttpFailureKind } from "../http";
import {
  describeWeatherCode,
  type CurrentConditionsSignal,
  type DailyForecast,
  type ForecastSignal,
  type SourceResult,
  type WeatherPlace,
} from "../signals";
import { getMetNorwayDocument, isMetNorwayRateLimited, WEATHER_REQUEST_TIMEOUT_MS } from "./met-norway";
import { currentFromMetNorway, dailyFromMetNorway } from "./met-norway-signals";
import { ECHOED_TEMPERATURE_UNIT, fetchOpenMeteo, isOpenMeteoPaused, openMeteoUrl, unitParams, type OpenMeteoOptions } from "./open-meteo";
import { failure, HOUR_MS, MINUTE_MS, neverThrow, readThroughCache, usablePoint, type SourceOptions, type UsablePoint } from "./shared";

// The weather forecast and the sky right now, from two independent services.
//
//  - The main one is Open-Meteo (https://open-meteo.com/, CC BY 4.0, free for non-commercial
//    use): 16 days, with the chance of rain, snowfall and gusts.
//  - The backup is MET Norway (./met-norway.ts): about nine days and plainer. It is asked when
//    Open-Meteo says this address has used up its allowance (it counts requests per internet
//    address, and hosted servers share theirs) or does not answer.
//
// The order of play, the same for both questions:
//   1. the stored answer, while it is fresh (an hour for the forecast, 15 minutes for the sky);
//   2. otherwise Open-Meteo, unless it is being left alone;
//   3. if that is rate-limited or fails, MET Norway, unless it is being left alone;
//   4. if neither answers, the last good answer, marked `stale`, while it is not too old;
//   5. otherwise a plain failure.
// A source that says "slow down" is left alone until its allowance can have started again; one
// that fails is left alone for five minutes. Each has its own pause (./pause.ts), so neither
// ever holds the other back.
//
// Whichever answers is named in the result (`data.source`) and must be credited:
// weatherSourceCredit(data.source) in ../sources.
//
// Open-Meteo is asked two light questions, each counted as one call: seven daily figures for
// 16 days, and the sky right now. MET Norway is asked for one document per place, which
// answers both. Sunrise and sunset are not asked for: sunTimes() in @/lib/time works them out.

/** The forecast reaches local today and the 15 days after it. */
export const FORECAST_DAYS = 16;

/** The last local date the forecast can cover for a place right now. */
export function forecastHorizon(now: Date, tz: string): LocalDate {
  return addDays(localDateOf(now, tz), FORECAST_DAYS - 1);
}

/**
 * How much of a date range the forecast can cover right now:
 * "all" (every day), "some" (it starts inside the horizon and runs past it), or "none"
 * (it starts beyond the horizon, or has already ended). For "some" and "none" in the future,
 * getTypicalWeather() answers for the days the forecast cannot reach.
 *
 * Without `forecast` this goes by the calendar: 16 days, which is what the main source gives.
 * Pass the forecast you were given (`result.data`) and it goes by the last day that forecast
 * really holds, which is sooner when the backup source answered.
 */
export function forecastCoverage(
  startDate: LocalDate,
  endDate: LocalDate,
  tz: string,
  now: Date,
  forecast?: Pick<ForecastSignal, "days">,
): "all" | "some" | "none" {
  const today = localDateOf(now, tz);
  const lastDay = forecast?.days[forecast.days.length - 1]?.date;
  const horizon = forecast ? (lastDay ?? addDays(today, -1)) : forecastHorizon(now, tz);
  if (compareDates(endDate, today) < 0 || compareDates(startDate, horizon) > 0) return "none";
  return compareDates(startDate, today) >= 0 && compareDates(endDate, horizon) <= 0 ? "all" : "some";
}

export type WeatherOptions = SourceOptions & {
  /** The person's units (user.units): "imperial" gives °F, inches and mph; "metric" gives °C, mm, cm and km/h. */
  units: UnitSystem;
};

const DAILY_VARIABLES = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max",
  "precipitation_sum",
  "snowfall_sum",
  "wind_gusts_10m_max",
] as const;

const column = z.array(z.number().nullable());

const dailySchema = z
  .object({
    daily_units: z.record(z.string(), z.string()),
    daily: z.object({
      time: z.array(z.string().refine(isLocalDate, "not a date")),
      weather_code: column,
      temperature_2m_max: column,
      temperature_2m_min: column,
      precipitation_probability_max: column,
      precipitation_sum: column,
      snowfall_sum: column,
      wind_gusts_10m_max: column,
    }),
  })
  .refine((body) => DAILY_VARIABLES.every((name) => body.daily[name].length === body.daily.time.length), {
    message: "the daily columns have different lengths",
    path: ["daily"],
  });

function checkUnits(echoed: Record<string, string>, variable: string, units: UnitSystem): void {
  const unit = echoed[variable];
  if (unit !== undefined && unit !== ECHOED_TEMPERATURE_UNIT[units]) {
    throw new HttpError("shape", `Open-Meteo answered in ${unit}, not the ${units} units that were asked for`);
  }
}

/** How long one answer, from either source, may take. Shorter in tests that shorten HTTP_DEFAULTS. */
const requestTimeoutMs = () => Math.min(HTTP_DEFAULTS.timeoutMs, WEATHER_REQUEST_TIMEOUT_MS);
/** The two sources are asked one after the other, so the cache waits a little longer than its usual 10 s. */
const BOTH_SOURCES_TIMEOUT_MS = 2 * WEATHER_REQUEST_TIMEOUT_MS + 2_000;

/** How Open-Meteo is asked now that there is a backup: once, briefly, and left alone for five minutes if it is in trouble. */
const openMeteoOptions = (): OpenMeteoOptions => ({ http: { timeoutMs: requestTimeoutMs(), retries: 0 }, standBackMs: 5 * MINUTE_MS });

const describeError = (error: unknown): string => (error instanceof Error ? error.message || error.name : typeof error === "string" ? error : "Unknown error");
const isRateLimit = (error: unknown): boolean => error instanceof HttpError && error.kind === "rate_limited";

/**
 * Steps 2 and 3 of the order of play: the main source, then the backup. Throws one HttpError
 * that names what each said; its kind is "rate_limited" only when both said so.
 */
async function fromEitherSource<T>(main: () => Promise<T>, backup: () => Promise<T>): Promise<T> {
  let first: unknown;
  try {
    return await main();
  } catch (error) {
    first = error;
  }
  try {
    return await backup();
  } catch (second) {
    const kind: HttpFailureKind =
      isRateLimit(first) && isRateLimit(second)
        ? "rate_limited"
        : second instanceof HttpError && !isRateLimit(second)
          ? second.kind
          : first instanceof HttpError && !isRateLimit(first)
            ? first.kind
            : "network";
    throw new HttpError(kind, `Main source: ${describeError(first)}. Backup source: ${describeError(second)}`);
  }
}

/**
 * A failed result with its reason set to "rate_limited" when that is the whole story: both
 * sources are waiting out a rate limit. (Inside the cache's own short wait after a failure,
 * what the sources said is no longer known.)
 */
async function withRateLimitAsReason<T>(result: SourceResult<T>, now: Date): Promise<SourceResult<T>> {
  if (result.ok || result.reason !== "unavailable") return result;
  const [main, backup] = await Promise.all([isOpenMeteoPaused("forecast", now), isMetNorwayRateLimited(now)]);
  return main && backup ? { ...result, reason: "rate_limited" } : result;
}

async function fetchDaily(point: UsablePoint, units: UnitSystem, now: Date): Promise<ForecastSignal> {
  const url = openMeteoUrl("forecast", {
    latitude: point.lat,
    longitude: point.lon,
    daily: DAILY_VARIABLES.join(","),
    timezone: point.tz,
    forecast_days: FORECAST_DAYS,
    ...unitParams(units),
  });
  const body = await fetchOpenMeteo("forecast", url, dailySchema, now, openMeteoOptions());
  checkUnits(body.daily_units, "temperature_2m_max", units);

  const { daily } = body;
  const days: DailyForecast[] = daily.time.map((date, index) => ({
    date,
    condition: describeWeatherCode(daily.weather_code[index] ?? -1),
    high: daily.temperature_2m_max[index],
    low: daily.temperature_2m_min[index],
    precipitationChance: daily.precipitation_probability_max[index],
    precipitation: daily.precipitation_sum[index],
    snowfall: daily.snowfall_sum[index],
    windGust: daily.wind_gusts_10m_max[index],
  }));
  if (days.length === 0) throw new HttpError("shape", "Open-Meteo returned a forecast with no days");
  return { tz: point.tz, units, source: "open-meteo", days };
}

/**
 * The daily forecast for a place, in the person's units: local today and the days after it.
 *
 *   const forecast = await getForecast(plan.destination, { units: user.units, now });
 *   if (!forecast.ok) return;                                    // no weather line at all
 *   const day = forecast.data.days.find((d) => d.date === plan.startDate);   // may be undefined
 *   weatherSourceCredit(forecast.data.source)                    // the credit to show beside it
 *
 * Two services stand behind it (see the top of this file). `data.source` says which answered:
 *  - "open-meteo": 16 days, every figure filled in where the service has one.
 *  - "met-norway" (the backup): about nine days; today covers what is left of today; and
 *    `precipitationChance`, `snowfall` and `windGust` are null. Rain and snow still show in
 *    `condition` and `precipitation`.
 * So never count on a date being there. forecastCoverage(start, end, tz, now, forecast.data)
 * says how much of a stay this forecast covers, and getTypicalWeather() answers for the rest.
 *
 * One shared copy per place (to about a kilometre), zone and unit system, refreshed hourly.
 * When neither service answers, the last good forecast comes back with `stale: true` for up
 * to 12 hours; after that the result is a failure (`reason: "rate_limited"` when both are
 * merely over their allowance, otherwise "unavailable"). A place without coordinates gives
 * `reason: "invalid_input"`.
 */
export async function getForecast(place: WeatherPlace, options: WeatherOptions): Promise<SourceResult<ForecastSignal>> {
  return neverThrow("forecast", async () => {
    const now = options.now ?? new Date();
    const point = usablePoint(place);
    if (!point) return failure("invalid_input", "The place has no coordinates or no valid time zone");

    const key = `v2:forecast:daily:${point.text}:${point.tz}:${options.units}`;
    const result = await readThroughCache(
      key,
      HOUR_MS,
      () =>
        fromEitherSource(
          () => fetchDaily(point, options.units, now),
          async () => dailyFromMetNorway(await getMetNorwayDocument(point, now), point.tz, options.units),
        ),
      { now, maxStaleMs: 12 * HOUR_MS, retryAfterMs: 5 * MINUTE_MS, timeoutMs: BOTH_SOURCES_TIMEOUT_MS },
    );
    if (!result.ok) return withRateLimitAsReason(result, now);

    // A copy fetched before midnight still starts on yesterday: the first day is always local today.
    const today = localDateOf(now, point.tz);
    return { ...result, data: { ...result.data, days: result.data.days.filter((day) => compareDates(day.date, today) >= 0) } };
  });
}

const CURRENT_VARIABLES = [
  "temperature_2m",
  "apparent_temperature",
  "weather_code",
  "cloud_cover",
  "precipitation",
  "wind_speed_10m",
  "is_day",
] as const;

const currentSchema = z.object({
  timezone: z.string().optional(),
  current_units: z.record(z.string(), z.string()),
  current: z.object({
    // Seconds since 1970 when asked with timeformat=unixtime (as this module does); a local
    // "2026-11-25T18:00" otherwise.
    time: z.union([z.number(), z.string()]),
    temperature_2m: z.number(),
    weather_code: z.number(),
    is_day: z.number(),
    apparent_temperature: z.number().nullish(),
    cloud_cover: z.number().nullish(),
    precipitation: z.number().nullish(),
    wind_speed_10m: z.number().nullish(),
  }),
});

async function fetchCurrent(point: UsablePoint, units: UnitSystem, now: Date): Promise<CurrentConditionsSignal> {
  const url = openMeteoUrl("forecast", {
    latitude: point.lat,
    longitude: point.lon,
    current: CURRENT_VARIABLES.join(","),
    timezone: point.tz,
    timeformat: "unixtime",
    forecast_days: 1,
    ...unitParams(units),
  });
  const body = await fetchOpenMeteo("forecast", url, currentSchema, now, openMeteoOptions());
  checkUnits(body.current_units, "temperature_2m", units);

  const { current } = body;
  let observedAt: Date;
  if (typeof current.time === "number") {
    observedAt = new Date(current.time * 1000);
  } else {
    // A wall-clock reading with no offset, in the zone the answer names.
    const zone = body.timezone && isValidTimeZone(body.timezone) ? body.timezone : point.tz;
    try {
      observedAt = zonedToUtc(current.time, zone);
    } catch {
      throw new HttpError("shape", "Open-Meteo returned a current time that cannot be read");
    }
  }
  if (!Number.isFinite(observedAt.getTime())) throw new HttpError("shape", "Open-Meteo returned a current time that cannot be read");

  return {
    tz: point.tz,
    units,
    source: "open-meteo",
    observedAt: observedAt.toISOString(),
    condition: describeWeatherCode(current.weather_code),
    isDay: current.is_day === 1,
    temperature: current.temperature_2m,
    feelsLike: current.apparent_temperature ?? null,
    cloudCover: current.cloud_cover ?? null,
    precipitation: current.precipitation ?? null,
    windSpeed: current.wind_speed_10m ?? null,
  };
}

/**
 * The weather right now at a place, in the person's units: what is needed to draw the sky
 * behind a clock (condition, cloud cover, rain, day or night) and the temperature.
 *
 *   const reading = await getCurrentConditions(clock.place, { units: user.units, now });
 *   const sky = clockSky(reading, clock.place, now);   // from ../signals: always something to draw
 *   sky.basis                                          // "live", "last_known" or "estimated"
 *
 * For a clock, hand the result to clockSky() whatever it is: it draws the reading when there
 * is one and a plain day or night sky when there is not, and it works in the browser.
 * Elsewhere: `if (reading.ok) reading.data.temperature`.
 *
 * Two services stand behind it (see the top of this file); `data.source` says which answered.
 * From the backup ("met-norway") the reading is its forecast for the current hour, and
 * `feelsLike` is null.
 *
 * One shared copy per place, zone and unit system, refreshed every 15 minutes. When neither
 * service answers, the last good reading comes back with `stale: true` for up to two hours;
 * after that the result is a failure, because old weather is not "now".
 */
export async function getCurrentConditions(place: WeatherPlace, options: WeatherOptions): Promise<SourceResult<CurrentConditionsSignal>> {
  return neverThrow("current conditions", async () => {
    const now = options.now ?? new Date();
    const point = usablePoint(place);
    if (!point) return failure("invalid_input", "The place has no coordinates or no valid time zone");

    const key = `v2:forecast:current:${point.text}:${point.tz}:${options.units}`;
    const result = await readThroughCache(
      key,
      15 * MINUTE_MS,
      () =>
        fromEitherSource(
          () => fetchCurrent(point, options.units, now),
          async () => currentFromMetNorway(await getMetNorwayDocument(point, now), point, options.units, now),
        ),
      { now, maxStaleMs: 2 * HOUR_MS, retryAfterMs: 5 * MINUTE_MS, timeoutMs: BOTH_SOURCES_TIMEOUT_MS },
    );
    return withRateLimitAsReason(result, now);
  });
}

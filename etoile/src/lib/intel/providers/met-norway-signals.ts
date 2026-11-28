import "server-only";

import type { UnitSystem } from "@/lib/domain";
import { addDays, compareDates, utcToZoned, zonedToUtc, type LocalDate } from "@/lib/time";
import { HttpError } from "../http";
import {
  celsiusToFahrenheit,
  describeWeatherCode,
  isDaytime,
  type CurrentConditionsSignal,
  type DailyForecast,
  type ForecastSignal,
  type WeatherCondition,
} from "../signals";
import type { MetNorwayDocument, MetNorwayStep } from "./met-norway";
import { HOUR_MS, MINUTE_MS, type UsablePoint } from "./shared";

// MET Norway's document as the app's own weather signals. Pure arithmetic: no network, no cache.
//
// The document is a list of instants (hourly for about two and a half days, then six-hourly),
// each with the hour or the six hours that follow it. The app wants local calendar days and
// "right now". What the compact form does not carry stays null rather than being guessed:
// the chance of rain, snowfall and gusts.

// --- symbols -----------------------------------------------------------------------------------

// The service describes weather with its own symbol codes (the full list is in
// __fixtures__/met-norway-symbol-codes.derived.json). Each is given the WMO code that says the
// same thing, so both sources share one set of plain words and skies (describeWeatherCode).
//
// The symbol says what kind of weather it is; how hard it is coming down is taken from the
// amount, on the scale the main source's words follow. The service's own "light" and "heavy"
// are on a much finer scale (it calls 1.2 mm in an hour heavy rain, where the main source says
// heavy from 7.6 mm), and its words are used only when it gives no amount.

const DRY: Record<string, number> = { clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45 };

type Falling = "rain" | "sleet" | "snow";

/** WMO codes for light, moderate and heavy, steady and in showers. "Sleet" is rain and snow together. */
const FALLING: Record<Falling, { steady: [number, number, number]; showers: [number, number, number]; limits: [number, number] }> = {
  // Millimetres in an hour: light below the first limit, heavy from the second.
  rain: { steady: [61, 63, 65], showers: [80, 81, 82], limits: [2.5, 7.6] },
  sleet: { steady: [68, 69, 69], showers: [83, 84, 84], limits: [2.5, 7.6] },
  // As water: 2.5 mm an hour is about an inch of snow an hour. The table has no word for
  // moderate snow showers, so they read "Snow".
  snow: { steady: [71, 73, 75], showers: [85, 73, 86], limits: [0.5, 2.5] },
};

/** For a symbol the table does not know. describeWeatherCode() answers "Unknown" for it. */
const NO_CODE = -1;

/**
 * Plain words and a sky for one of MET Norway's symbol codes ("lightrainshowers_night").
 *
 * `mmPerHour` is how much rain or melted snow the symbol's period brings in an hour; give it
 * whenever the document does, so that "Light rain" and "Heavy rain" mean what they mean from
 * the main source. Without it the service's own "light" or "heavy" is taken at its word.
 *
 * The _day, _night and _polartwilight endings say where the sun is, not what the weather is,
 * and are ignored: day or night comes from the sun itself (isDaytime). A symbol that is not
 * known gives `{ label: "Unknown", sky: "unknown" }`.
 */
export function conditionForSymbol(symbol: string | null | undefined, mmPerHour: number | null = null): WeatherCondition {
  if (!symbol) return describeWeatherCode(NO_CODE);
  const base = symbol.trim().toLowerCase().replace(/_(day|night|polartwilight)$/, "");
  if (Object.hasOwn(DRY, base)) return describeWeatherCode(DRY[base]);

  const saysHeavy = base.startsWith("heavy");
  const rate = mmPerHour !== null && Number.isFinite(mmPerHour) && mmPerHour >= 0 ? mmPerHour : null;
  // Eighteen "…andthunder" symbols, two of them misspelt by the service: all are thunderstorms.
  if (base.endsWith("andthunder")) return describeWeatherCode((rate !== null ? rate >= FALLING.rain.limits[1] : saysHeavy) ? 97 : 95);

  const parts = /^(light|heavy)?(rain|sleet|snow)(showers)?$/.exec(base);
  if (!parts) return describeWeatherCode(NO_CODE);
  const kind = FALLING[parts[2] as Falling];
  const level = rate !== null ? (rate < kind.limits[0] ? 0 : rate < kind.limits[1] ? 1 : 2) : parts[1] === "light" ? 0 : saysHeavy ? 2 : 1;
  return describeWeatherCode((parts[3] ? kind.showers : kind.steady)[level]);
}

/** Wet and wintry codes from least to most worth a mention. Cloud is not in it. */
const NOTABLE = [45, 80, 61, 81, 63, 82, 65, 83, 68, 84, 69, 85, 71, 73, 86, 75, 95, 97];

function conditionFromCloud(cloudCover: number | null): WeatherCondition {
  if (cloudCover === null) return describeWeatherCode(NO_CODE);
  return describeWeatherCode(cloudCover >= 85 ? 3 : cloudCover >= 35 ? 2 : cloudCover >= 13 ? 1 : 0);
}

// --- units -------------------------------------------------------------------------------------

const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor + 0; // "+ 0" turns -0 into 0
};

function converters(units: UnitSystem) {
  return units === "imperial"
    ? {
        temperature: (celsius: number) => round(celsiusToFahrenheit(celsius), 1),
        rain: (mm: number) => round(mm / 25.4, 3),
        wind: (metresPerSecond: number) => round(metresPerSecond * 2.2369362921, 1),
      }
    : {
        temperature: (celsius: number) => round(celsius, 1),
        rain: (mm: number) => round(mm, 1),
        wind: (metresPerSecond: number) => round(metresPerSecond * 3.6, 1),
      };
}

// --- days --------------------------------------------------------------------------------------

type Period = { start: number; end: number; symbol: string | null; precipitation: number | null };

/**
 * The stretches of time the document describes, end to end with no overlap: an hour where
 * there is hourly detail, six hours after that.
 */
function periodsOf(steps: MetNorwayStep[]): Period[] {
  const periods: Period[] = [];
  let coveredUntil = Number.NEGATIVE_INFINITY;
  for (const step of steps) {
    const start = Date.parse(step.time);
    if (start < coveredUntil) continue;
    const [detail, length] = step.next1 ? [step.next1, HOUR_MS] : step.next6 ? [step.next6, 6 * HOUR_MS] : [null, 0];
    if (!detail) continue;
    periods.push({ start, end: start + length, symbol: detail.symbol, precipitation: detail.precipitation });
    coveredUntil = start + length;
  }
  return periods;
}

type Day = {
  date: LocalDate;
  temperatures: number[];
  /** Millimetres, and whether any period said anything at all. */
  rain: number;
  rainKnown: boolean;
  /** How much of the day the periods account for. */
  coveredMs: number;
  /** What each period looked like, and for how long. */
  skies: { code: number; ms: number; daytime: boolean }[];
};

/** A day is listed when the document accounts for at least this much of it. */
const MIN_DAY_COVER_MS = 18 * HOUR_MS;

function summarise(day: Day): WeatherCondition {
  const known = day.skies.filter((sky) => sky.code !== NO_CODE);
  if (known.length === 0) return describeWeatherCode(NO_CODE);
  // Rain, snow, fog or a storm at any hour is what the day is remembered for.
  const notable = known.reduce((best, sky) => Math.max(best, NOTABLE.indexOf(sky.code)), -1);
  if (notable >= 0) return describeWeatherCode(NOTABLE[notable]);
  // A dry day: the sky most of the daylight hours had (the cloudier one when it is a tie).
  const daylight = known.filter((sky) => sky.daytime);
  const hours = new Map<number, number>();
  for (const sky of daylight.length > 0 ? daylight : known) hours.set(sky.code, (hours.get(sky.code) ?? 0) + sky.ms);
  let chosen = NO_CODE;
  let longest = -1;
  for (const [code, ms] of hours) {
    if (ms > longest || (ms === longest && code > chosen)) {
      chosen = code;
      longest = ms;
    }
  }
  return describeWeatherCode(chosen);
}

/**
 * The document as daily figures for the local calendar days of `tz`, in the person's units.
 *
 *  - High and low are the highest and lowest of the day's readings: hourly at first, six-hourly
 *    from about day three, where a peak between two readings can be missed by a degree or two.
 *  - Rain is the sum of the hours (or six-hour stretches) of the day; a stretch across local
 *    midnight is shared between the two days by time.
 *  - The condition is the most notable weather of the day, as from the main source, with
 *    "light" and "heavy" judged by the amount (see conditionForSymbol); on a dry day, the sky
 *    most of the daylight hours have.
 *  - The first day starts when the document does, so its figures are for what is left of it.
 *    A last day the document only reaches into (less than 18 hours of it) is left out.
 *  - The chance of rain, snowfall and gusts are null: the service's compact form has none.
 *
 * Throws HttpError("shape") when the document holds no day at all.
 */
export function dailyFromMetNorway(document: MetNorwayDocument, tz: string, units: UnitSystem): ForecastSignal {
  const convert = converters(units);
  const days = new Map<LocalDate, Day>();
  const dayFor = (date: LocalDate): Day => {
    let day = days.get(date);
    if (!day) {
      day = { date, temperatures: [], rain: 0, rainKnown: false, coveredMs: 0, skies: [] };
      days.set(date, day);
    }
    return day;
  };

  for (const step of document.steps) {
    if (step.temperature === null) continue;
    const local = utcToZoned(step.time, tz);
    dayFor(local.date).temperatures.push(step.temperature);
    // Midnight is the last reading of the day that ends as well as the first of the one that begins.
    if (local.hour === 0 && local.minute === 0) days.get(addDays(local.date, -1))?.temperatures.push(step.temperature);
  }

  for (const period of periodsOf(document.steps)) {
    const date = utcToZoned(period.start, tz).date;
    const midnight = zonedToUtc(`${addDays(date, 1)}T00:00`, tz).getTime();
    const length = period.end - period.start;
    const parts: [LocalDate, number][] =
      period.end <= midnight ? [[date, length]] : [[date, midnight - period.start], [addDays(date, 1), period.end - midnight]];
    for (const [partDate, ms] of parts) {
      if (ms <= 0) continue;
      const day = dayFor(partDate);
      day.coveredMs += ms;
      if (period.precipitation !== null) {
        day.rain += (period.precipitation * ms) / length;
        day.rainKnown = true;
      }
    }
    // The symbol speaks for the whole stretch: it goes to the day its middle falls in.
    const middle = utcToZoned(period.start + length / 2, tz);
    const mmPerHour = period.precipitation === null ? null : period.precipitation / (length / HOUR_MS);
    dayFor(middle.date).skies.push({ code: conditionForSymbol(period.symbol, mmPerHour).code, ms: length, daytime: middle.hour >= 6 && middle.hour < 20 });
  }

  const ordered = [...days.values()].sort((a, b) => compareDates(a.date, b.date));
  const listed: DailyForecast[] = ordered
    .filter((day, index) => day.temperatures.length > 0 && (index === 0 || day.coveredMs >= MIN_DAY_COVER_MS))
    .map((day) => ({
      date: day.date,
      condition: summarise(day),
      high: convert.temperature(Math.max(...day.temperatures)),
      low: convert.temperature(Math.min(...day.temperatures)),
      precipitationChance: null,
      precipitation: day.rainKnown ? convert.rain(day.rain) : null,
      snowfall: null,
      windGust: null,
    }));
  if (listed.length === 0) throw new HttpError("shape", "MET Norway returned a forecast with no days");
  return { tz, units, source: "met-norway", days: listed };
}

// --- right now ---------------------------------------------------------------------------------

/** A reading counts for "now" for this long after its instant: an hour, and some slack. */
const READING_GOOD_FOR_MS = 90 * MINUTE_MS;
/** A document that starts a little after `now` (clocks differ) still describes it. */
const EARLY_BY_MS = 30 * MINUTE_MS;

/**
 * The document's reading for the hour `now` falls in, as the sky right now, in the person's
 * units. Day or night comes from the sun's position at `now` (isDaytime), not from the symbol.
 * "Feels like" is null: the service does not give it.
 *
 * Throws HttpError("shape") when the document has no reading for this hour (it has been kept
 * past its hourly part, or the hour has no temperature).
 */
export function currentFromMetNorway(document: MetNorwayDocument, point: UsablePoint, units: UnitSystem, now: Date): CurrentConditionsSignal {
  const convert = converters(units);
  const at = now.getTime();
  let step: MetNorwayStep | null = null;
  for (const candidate of document.steps) {
    if (Date.parse(candidate.time) <= at) step = candidate;
    else break;
  }
  const first = document.steps[0];
  if (!step && first && Date.parse(first.time) - at <= EARLY_BY_MS) step = first;
  if (!step || at - Date.parse(step.time) > READING_GOOD_FOR_MS || step.temperature === null) {
    throw new HttpError("shape", "MET Norway has no reading for this hour");
  }

  const rain = step.next1?.precipitation ?? null;
  // The hour's own symbol and amount when there are any; a longer stretch's symbol otherwise.
  const fromSymbol = step.next1?.symbol
    ? conditionForSymbol(step.next1.symbol, rain)
    : step.next6?.symbol
      ? conditionForSymbol(step.next6.symbol, step.next6.precipitation === null ? null : step.next6.precipitation / 6)
      : conditionForSymbol(step.next12?.symbol);
  return {
    tz: point.tz,
    units,
    source: "met-norway",
    observedAt: step.time,
    condition: fromSymbol.sky === "unknown" ? conditionFromCloud(step.cloudCover) : fromSymbol,
    isDay: isDaytime(point, now),
    temperature: convert.temperature(step.temperature),
    feelsLike: null,
    cloudCover: step.cloudCover === null ? null : Math.round(step.cloudCover),
    precipitation: rain === null ? null : convert.rain(rain),
    windSpeed: step.windSpeed === null ? null : convert.wind(step.windSpeed),
  };
}

// From what a weather source says to what a sky is drawn with, and to the words beside it
// (DESIGN.md section 8.2).
//
// A sky is drawn in one of five kinds of weather. A forecast's condition maps onto them like
// this: clear or mostly clear is "clear"; partly cloudy is "partly"; cloudy and fog are
// "overcast"; drizzle, rain, freezing rain, showers and thunder are "rain"; snow and sleet are
// "snow". The words beside the sky say exactly what it is ("Light rain, 46°", "Fog, 38°").
//
// The sky never guesses. Which reading to trust, and for how long, is decided by clockSky()
// in @/lib/intel/signals; this file only turns its answer into a picture and a line of words.
// Pure.

import { SKY_LIVE_FOR_MS, clockSky, describeWeatherCode, type ClockSky, type CurrentConditionsSignal, type SkyKind, type SourceResult } from "@/lib/intel/signals";
import { formatClock, type ClockOptions } from "@/lib/time";
import type { SkyWeather } from "./palette";

/** The kind of weather a sky is drawn in, for a source's kind of sky. */
export function weatherOfSky(sky: SkyKind): SkyWeather {
  switch (sky) {
    case "clear":
      return "clear";
    case "partly_cloudy":
      return "partly";
    case "cloudy":
    case "fog":
      return "overcast";
    case "drizzle":
    case "rain":
    case "freezing_rain":
    case "thunderstorm":
      return "rain";
    case "snow":
      return "snow";
    case "unknown":
      return "clear";
  }
}

/** The kind of weather a sky is drawn in, for a WMO weather code: 0 and 1 clear, 2 partly, 3 and fog overcast, rain and thunder rain, snow and sleet snow. */
export function weatherOfCode(code: number): SkyWeather {
  return weatherOfSky(describeWeatherCode(code).sky);
}

/**
 * The kind of weather to draw for a reading of the sky, or "clear" when there is none.
 * A reading whose condition is not known is drawn by its cloud cover.
 */
export function weatherOf(conditions: Pick<CurrentConditionsSignal, "condition" | "cloudCover"> | null | undefined): SkyWeather {
  if (!conditions) return "clear";
  if (conditions.condition.sky !== "unknown") return weatherOfSky(conditions.condition.sky);
  if (conditions.cloudCover == null) return "clear";
  return conditions.cloudCover >= 85 ? "overcast" : conditions.cloudCover >= 35 ? "partly" : "clear";
}

/** Which icon goes beside the weather words: the names are Lucide's. */
export type WeatherIcon = "sun" | "moon" | "cloud-sun" | "cloud-moon" | "cloudy" | "cloud-fog" | "cloud-rain" | "cloud-lightning" | "snowflake";

export function weatherIcon(conditions: Pick<CurrentConditionsSignal, "condition" | "cloudCover"> | null | undefined, isDay: boolean): WeatherIcon {
  const sky = conditions?.condition.sky;
  if (sky === "fog") return "cloud-fog";
  if (sky === "thunderstorm") return "cloud-lightning";
  switch (weatherOf(conditions)) {
    case "clear":
      return isDay ? "sun" : "moon";
    case "partly":
      return isDay ? "cloud-sun" : "cloud-moon";
    case "overcast":
      return "cloudy";
    case "rain":
      return "cloud-rain";
    case "snow":
      return "snowflake";
  }
}

/**
 * The design's own words for the two skies a forecast names differently (the drawn clocks say
 * "A few clouds, 48°" and "Overcast, 34°"). Every other condition is said as the source says
 * it: "Light snow", "Fog", "Mostly clear".
 */
const CLOCK_WORDS: Partial<Record<SkyKind, string>> = { partly_cloudy: "A few clouds", cloudy: "Overcast" };

/** What the sky is doing, in the words a clock uses: "Light snow", "A few clouds". Null when it is not known. */
export function conditionWords(condition: CurrentConditionsSignal["condition"]): string | null {
  if (condition.sky === "unknown") return null;
  return CLOCK_WORDS[condition.sky] ?? condition.label;
}

/** "Light snow, 27°": what it is, then the temperature as a whole number. Just "27°" when the condition is not known. */
export function weatherWords(conditions: Pick<CurrentConditionsSignal, "condition" | "temperature">): string {
  const degrees = `${Math.round(conditions.temperature)}°`;
  const words = conditionWords(conditions.condition);
  return words === null ? degrees : `${words}, ${degrees}`;
}

/**
 * How long a clock goes on showing the last reading it was given (DESIGN.md section 8.2:
 * "Weather older than 30 minutes says so in words. Older than three hours, or missing, the
 * clock is drawn from the sun alone and the weather line is left out.")
 */
export const CLOCK_WEATHER_KEPT_MS = 3 * 60 * 60_000;

/**
 * What a clock draws and says at `at`, from the reading it holds: clockSky() of the Heads up
 * engine, with the design's three hours.
 *
 * The engine decides whether a reading is live or last known, and it lets go of one after two
 * hours. A clock keeps it for three, saying "as of 1:50 PM" all the while: so between two and
 * three hours this gives the reading back as last known. Day or night still follows the sun
 * at `at`. (What a weather source hands over when it cannot be reached is its own rule: a
 * page opened after a source has been silent for two hours gets no reading at all.)
 */
export function clockSkyAt(reading: SourceResult<CurrentConditionsSignal> | null | undefined, place: Parameters<typeof clockSky>[1], at: Date): ClockSky {
  const now = clockSky(reading, place, at);
  if (now.basis !== "estimated" || !reading || !reading.ok) return now;
  const asOf = new Date(reading.fetchedAt);
  const age = at.getTime() - asOf.getTime();
  if (!Number.isFinite(age) || age < 0 || age > CLOCK_WEATHER_KEPT_MS) return now;
  // As the engine read it while it still would: just past "live".
  const then = clockSky(reading, place, new Date(asOf.getTime() + SKY_LIVE_FOR_MS + 1));
  return then.basis === "estimated" ? now : { ...then, basis: "last_known", isDay: now.isDay };
}

/** What a clock shows of the weather, worked out from clockSky()'s answer. */
export type ClockWeather = {
  /** What the sky is drawn in. "clear" when nothing was measured. */
  weather: SkyWeather;
  /** "Light snow, 27°". Null when nothing was measured: the weather line is then left out. */
  words: string | null;
  /** "as of 1:50 PM", when the reading is older than half an hour. */
  asOf: string | null;
  icon: WeatherIcon | null;
  /** The whole line as a screen reader should hear it: "Light snow, 27°, as of 1:50 PM". */
  spoken: string | null;
};

/**
 * The weather a clock shows.
 *  - live: the sky in its weather, and the words.
 *  - last known (older than 30 minutes): the same, and "as of 1:50 PM".
 *  - estimated (no reading, or one too old to show): the sky from the sun alone, clear, and no weather line.
 */
export function clockWeather(sky: ClockSky, tz: string, clock: ClockOptions = {}): ClockWeather {
  if (sky.basis === "estimated" || !sky.conditions) return { weather: "clear", words: null, asOf: null, icon: null, spoken: null };
  const words = weatherWords(sky.conditions);
  const asOf = sky.basis === "last_known" && sky.asOf ? `as of ${formatClock(sky.asOf, tz, clock).primary}` : null;
  return {
    weather: weatherOf(sky.conditions),
    words,
    asOf,
    icon: weatherIcon(sky.conditions, sky.isDay),
    spoken: asOf ? `${words}, ${asOf}` : words,
  };
}

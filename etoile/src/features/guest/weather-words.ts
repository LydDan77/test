// The forecast in words, and what to pack because of it. Pure: plain numbers in, sentences out.
//
// A guest does not want a table of days. They want to know whether to bring a coat. So the
// page says one sentence about the weather for the dates and one about the suitcase, and
// always says whether it is a forecast ("will") or what those dates usually do ("usually").

import type { DailyForecast, TypicalWeatherSignal } from "@/lib/intel/signals";
import type { UnitSystem } from "@/lib/domain";
import { listOf } from "@/lib/people/text";
import { formatDate } from "@/lib/time";

export type WeatherWords = {
  /** "Highs around 74°, lows around 55°. Rain is likely on Tue, Dec 22." */
  line: string;
  /** "Pack light clothes and sunscreen, and a layer for the evenings." */
  pack: string;
};

const toF = (value: number, units: UnitSystem) => (units === "metric" ? (value * 9) / 5 + 32 : value);

/** What goes in the suitcase for these temperatures (in °F) and this much chance of rain or snow. */
export function packingList(input: { high: number; low: number; rain: boolean; snow: boolean }): string[] {
  const { high, low, rain, snow } = input;
  const items: string[] = [];
  if (high >= 80) items.push("light clothes, sunscreen and a hat");
  else if (high >= 68) items.push("short sleeves for the day");
  else if (high >= 55) items.push("long sleeves and a light jacket");
  else if (high >= 40) items.push("a warm jacket");
  else if (high >= 25) items.push("a winter coat, a hat and gloves");
  else items.push("your warmest coat, a hat, gloves and boots");
  if (high >= 68 && low <= 60) items.push("a layer for the evenings");
  if (rain) items.push("a rain jacket or an umbrella");
  if (snow && high >= 25) items.push("waterproof boots");
  return items;
}

const RAINY: ReadonlySet<string> = new Set(["drizzle", "rain", "freezing_rain", "showers", "thunderstorm"]);

const packSentence = (items: readonly string[]) => `Pack ${listOf([...items])}.`;
const round = (value: number) => Math.round(value);
const usual = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Words for the days of a stay the forecast covers. `days` are those days and no others;
 * `partial` says the forecast does not reach the end of the stay yet. Null with no usable day.
 */
export function forecastWords(days: readonly Pick<DailyForecast, "date" | "high" | "low" | "precipitationChance" | "snowfall" | "condition">[], units: UnitSystem, options: { partial?: boolean } = {}): WeatherWords | null {
  const highs = days.map((day) => day.high).filter((value): value is number => value !== null);
  const lows = days.map((day) => day.low).filter((value): value is number => value !== null);
  if (highs.length === 0 || lows.length === 0) return null;
  const high = usual(highs);
  const low = usual(lows);
  const wet = days.filter((day) => RAINY.has(day.condition.sky) || (day.precipitationChance ?? 0) >= 50);
  const snowy = days.filter((day) => day.condition.sky === "snow" || (day.snowfall ?? 0) > 0);
  const when = (list: typeof days) => (list.length <= 2 ? `on ${listOf(list.map((day) => formatDate(day.date, { weekday: true })))}` : `on ${list.length} of the ${days.length} days`);
  const sky = snowy.length > 0 ? `Snow is likely ${when(snowy)}.` : wet.length > 0 ? `Rain is likely ${when(wet)}.` : days.length > 1 ? "No rain in the forecast." : "No rain expected.";
  const reach = options.partial ? ` That covers the first ${days.length === 1 ? "day" : `${days.length} days`}; we’ll know the rest closer to the time.` : "";
  return {
    line: `Highs around ${round(high)}°, lows around ${round(low)}°. ${sky}${reach}`,
    pack: packSentence(packingList({ high: toF(Math.max(...highs), units), low: toF(Math.min(...lows), units), rain: wet.length > 0, snow: snowy.length > 0 })),
  };
}

/** Words for dates the forecast cannot reach yet: what those dates usually do there. */
export function typicalWords(typical: Pick<TypicalWeatherSignal, "high" | "low" | "typicalWetDays" | "days" | "coldestLow" | "units">, place: string): WeatherWords {
  const wet = typical.typicalWetDays;
  const highF = toF(typical.high, typical.units);
  const lowF = toF(typical.low, typical.units);
  // Below freezing all day it is snow that falls; around freezing it can be either (finding F41).
  const falls = highF <= 34 ? "snows" : lowF <= 32 ? "rains or snows" : "rains";
  const rain = wet <= 0 ? `It rarely ${falls} then.` : `It usually ${falls} on about ${wet} ${wet === 1 ? "day" : "days"} in ${typical.days}.`;
  return {
    line: `${place} is usually about ${round(typical.high)}° by day and ${round(typical.low)}° at night on these dates. ${rain}`,
    pack: packSentence(packingList({ high: highF, low: lowF, rain: highF > 34 && wet / Math.max(1, typical.days) >= 0.3, snow: lowF <= 32 && wet > 0 })),
  };
}

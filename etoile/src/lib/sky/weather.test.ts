// From a weather source's answer to the weather a sky is drawn in and the words beside it.

import { describe, expect, it } from "vitest";
import { KNOWN_WEATHER_CODES, clockSky, describeWeatherCode, estimateSky, type CurrentConditionsSignal, type SourceResult } from "@/lib/intel/signals";
import { drawSky } from "./draw";
import { clockSkyOptions } from "./moments";
import { SKY_WEATHERS } from "./palette";
import { skyPlace } from "./place";
import { CLOCK_WEATHER_KEPT_MS, clockSkyAt, clockWeather, conditionWords, weatherIcon, weatherOf, weatherOfCode, weatherOfSky, weatherWords } from "./weather";

const reading = (code: number, extra: Partial<CurrentConditionsSignal> = {}): CurrentConditionsSignal => ({
  tz: "America/Chicago",
  units: "imperial",
  source: "open-meteo",
  observedAt: "2026-11-26T20:30:00.000Z",
  condition: describeWeatherCode(code),
  isDay: true,
  temperature: 27.4,
  feelsLike: 19,
  cloudCover: 100,
  precipitation: 0,
  windSpeed: 9,
  ...extra,
});
const MINNEAPOLIS = { name: "Minneapolis", lat: 44.98, lon: -93.27, tz: "America/Chicago" };
const NOW = new Date("2026-11-26T20:41:00Z");
const result = (data: CurrentConditionsSignal, fetchedAt: Date, stale = false): SourceResult<CurrentConditionsSignal> => ({ ok: true, data, fetchedAt, stale });

describe("the weather a sky is drawn in", () => {
  it("maps a forecast's code as DESIGN.md says", () => {
    for (const code of [0, 1]) expect(weatherOfCode(code)).toBe("clear");
    expect(weatherOfCode(2)).toBe("partly");
    for (const code of [3, 45, 48]) expect(weatherOfCode(code)).toBe("overcast");
    for (const code of [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 97, 99]) expect(weatherOfCode(code), String(code)).toBe("rain");
    for (const code of [71, 73, 75, 77, 85, 86]) expect(weatherOfCode(code), String(code)).toBe("snow");
  });

  it("has a picture for every code a source can give, and for one it has never heard of", () => {
    for (const code of KNOWN_WEATHER_CODES) expect(SKY_WEATHERS).toContain(weatherOfCode(code));
    expect(weatherOfCode(1234)).toBe("clear");
    expect(weatherOfSky("unknown")).toBe("clear");
  });

  it("draws a reading whose condition is not known by its cloud cover, and no reading as clear", () => {
    expect(weatherOf(reading(1234, { cloudCover: 95 }))).toBe("overcast");
    expect(weatherOf(reading(1234, { cloudCover: 50 }))).toBe("partly");
    expect(weatherOf(reading(1234, { cloudCover: 10 }))).toBe("clear");
    expect(weatherOf(reading(1234, { cloudCover: null }))).toBe("clear");
    expect(weatherOf(null)).toBe("clear");
  });
});

describe("the words beside the sky", () => {
  it("say exactly what it is, then the temperature as a whole number", () => {
    expect(weatherWords(reading(71))).toBe("Light snow, 27°");
    expect(weatherWords(reading(61, { temperature: 45.6 }))).toBe("Light rain, 46°");
    expect(weatherWords(reading(45, { temperature: 38 }))).toBe("Fog, 38°");
    expect(weatherWords(reading(0, { temperature: -0.4 }))).toBe("Clear, 0°");
    expect(weatherWords(reading(1234))).toBe("27°");
  });

  it("use the design's words for the two skies a forecast names differently", () => {
    // the drawn clocks: "A few clouds, 48°", "Overcast, 34°"
    expect(weatherWords(reading(2, { temperature: 48 }))).toBe("A few clouds, 48°");
    expect(weatherWords(reading(3, { temperature: 34 }))).toBe("Overcast, 34°");
    expect(conditionWords(reading(1).condition)).toBe("Mostly clear");
    expect(conditionWords(reading(1234).condition)).toBeNull();
    // and so does the whole line of a clock
    const sky = clockSkyAt(result(reading(2, { temperature: 48 }), new Date("2026-11-26T20:35:00Z")), MINNEAPOLIS, NOW);
    expect(clockWeather(sky, MINNEAPOLIS.tz)).toMatchObject({ weather: "partly", words: "A few clouds, 48°", spoken: "A few clouds, 48°" });
  });

  it("choose an icon that goes with the words, by day and by night", () => {
    expect(weatherIcon(reading(0), true)).toBe("sun");
    expect(weatherIcon(reading(0), false)).toBe("moon");
    expect(weatherIcon(reading(2), true)).toBe("cloud-sun");
    expect(weatherIcon(reading(2), false)).toBe("cloud-moon");
    expect(weatherIcon(reading(3), false)).toBe("cloudy");
    expect(weatherIcon(reading(45), true)).toBe("cloud-fog");
    expect(weatherIcon(reading(61), true)).toBe("cloud-rain");
    expect(weatherIcon(reading(95), true)).toBe("cloud-lightning");
    expect(weatherIcon(reading(71), true)).toBe("snowflake");
  });
});

describe("what a clock shows of the weather", () => {
  it("live: the sky in its weather, and the words", () => {
    const sky = clockSky(result(reading(71), new Date("2026-11-26T20:35:00Z")), MINNEAPOLIS, NOW);
    expect(sky.basis).toBe("live");
    expect(clockWeather(sky, MINNEAPOLIS.tz)).toEqual({ weather: "snow", words: "Light snow, 27°", asOf: null, icon: "snowflake", spoken: "Light snow, 27°" });
  });

  it("last known (older than 30 minutes): the same, and when it was", () => {
    const sky = clockSky(result(reading(71), new Date("2026-11-26T19:50:00Z")), MINNEAPOLIS, NOW);
    expect(sky.basis).toBe("last_known");
    expect(clockWeather(sky, MINNEAPOLIS.tz)).toMatchObject({ weather: "snow", words: "Light snow, 27°", asOf: "as of 1:50 PM", spoken: "Light snow, 27°, as of 1:50 PM" });
  });

  it("estimated (no reading, or one too old): the sky from the sun alone, and no weather line", () => {
    const none = clockWeather(estimateSky(MINNEAPOLIS, NOW), MINNEAPOLIS.tz);
    expect(none).toEqual({ weather: "clear", words: null, asOf: null, icon: null, spoken: null });
    const old = clockSky(result(reading(71), new Date("2026-11-26T15:00:00Z")), MINNEAPOLIS, NOW);
    expect(old.basis).toBe("estimated");
    expect(clockWeather(old, MINNEAPOLIS.tz).words).toBeNull();
    const failed = clockSky({ ok: false, reason: "unavailable", detail: "", lastGoodAt: null }, MINNEAPOLIS, NOW);
    expect(clockWeather(failed, MINNEAPOLIS.tz).words).toBeNull();
  });

  it("a clock keeps a reading for three hours, saying when it is from, and then lets it go", () => {
    expect(CLOCK_WEATHER_KEPT_MS).toBe(3 * 60 * 60_000);
    const taken = (minutesAgo: number) => clockSkyAt(result(reading(71), new Date(NOW.getTime() - minutesAgo * 60_000)), MINNEAPOLIS, NOW);
    // the same answers as the engine while the engine has one
    expect(taken(6)).toEqual(clockSky(result(reading(71), new Date(NOW.getTime() - 6 * 60_000)), MINNEAPOLIS, NOW));
    expect(taken(6).basis).toBe("live");
    expect(taken(51).basis).toBe("last_known");
    // two and a half hours old: still on the clock, as last known, with the hour it was read
    const older = taken(150);
    expect(older.basis).toBe("last_known");
    expect(older.conditions?.temperature).toBe(27.4);
    expect(older.asOf?.toISOString()).toBe(new Date(NOW.getTime() - 150 * 60_000).toISOString());
    expect(clockWeather(older, MINNEAPOLIS.tz)).toMatchObject({ weather: "snow", words: "Light snow, 27°", asOf: "as of 12:11 PM" });
    expect(taken(180).basis).toBe("last_known");
    // past three hours: the sun alone
    expect(taken(181).basis).toBe("estimated");
    expect(clockWeather(taken(181), MINNEAPOLIS.tz).words).toBeNull();
    // day or night is the sun's at the moment shown, not the reading's
    expect(older.isDay).toBe(estimateSky(MINNEAPOLIS, NOW).isDay);
    // nothing to read, nothing kept
    expect(clockSkyAt(null, MINNEAPOLIS, NOW).basis).toBe("estimated");
    expect(clockSkyAt({ ok: false, reason: "unavailable", detail: "", lastGoodAt: null }, MINNEAPOLIS, NOW).basis).toBe("estimated");
  });

  it("never guesses: an estimated clock is drawn clear, whatever the last reading said", () => {
    const place = skyPlace(MINNEAPOLIS, { seed: 4 });
    const live = clockSky(result(reading(71), new Date("2026-11-26T20:35:00Z")), MINNEAPOLIS, NOW);
    const old = clockSky(result(reading(71), new Date("2026-11-26T15:00:00Z")), MINNEAPOLIS, NOW);
    const draw = (sky: typeof live | null) => drawSky({ id: "s", width: 173, height: 172, ...clockSkyOptions(place, NOW, sky) });
    expect(draw(live).state.weather).toBe("snow");
    expect(draw(live).falling?.kind).toBe("snow");
    expect(draw(old).state.weather).toBe("clear");
    expect(draw(old).falling).toBeNull();
    expect(draw(null).state.weather).toBe("clear");
    // the place's own horizon and seed, and this minute's sun
    expect(draw(live).label).toBe("The sky over Minneapolis, afternoon");
  });
});

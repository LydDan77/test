import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fixture } from "./providers/test-support";
import {
  ADVISORY_LEVEL_TEXT,
  airportStatusOf,
  celsiusToFahrenheit,
  clockSky,
  dailyForecastInImperial,
  describeWeatherCode,
  estimateSky,
  fahrenheitToCelsius,
  formatMinuteRange,
  formatMinutes,
  isDaytime,
  KNOWN_WEATHER_CODES,
  SKY_KEPT_FOR_MS,
  SKY_LIVE_FOR_MS,
  UNIT_LABELS,
  type AirportStatusSignal,
  type CurrentConditionsSignal,
  type DailyForecast,
  type SourceResult,
} from "./signals";

describe("describeWeatherCode", () => {
  it("has plain words for every code a forecast can carry", () => {
    // Open-Meteo's own table, as given in the research notes (and saved from its docs source).
    const official = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 97, 99];
    // Rain and snow falling together: WMO codes the main source never sends and the backup needs.
    const fromTheBackup = [68, 69, 83, 84];
    expect([...KNOWN_WEATHER_CODES]).toEqual([...official, ...fromTheBackup].sort((a, b) => a - b));
    for (const code of [...official, ...fromTheBackup]) {
      const condition = describeWeatherCode(code);
      expect(condition.code).toBe(code);
      expect(condition.sky, String(code)).not.toBe("unknown");
      expect(condition.label, String(code)).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/); // sentence case, plain words
      expect(condition.label.length).toBeLessThanOrEqual(30);
    }
  });

  it("covers every code in the real forecast capture", () => {
    const capture = JSON.parse(fixture("open-meteo-forecast.json")) as { daily: { weather_code: number[] }; hourly: { weather_code: number[] }; current: { weather_code: number } };
    const seen = new Set([...capture.daily.weather_code, ...capture.hourly.weather_code, capture.current.weather_code]);
    for (const code of seen) expect(describeWeatherCode(code).sky, String(code)).not.toBe("unknown");
  });

  it("uses everyday words, not the service's technical ones", () => {
    expect(describeWeatherCode(0)).toEqual({ code: 0, label: "Clear", sky: "clear" });
    expect(describeWeatherCode(3).label).toBe("Cloudy");
    expect(describeWeatherCode(48).label).toBe("Freezing fog"); // officially "Depositing rime fog"
    expect(describeWeatherCode(61).label).toBe("Light rain"); // officially "Slight rain"
    expect(describeWeatherCode(82).label).toBe("Heavy showers"); // officially "Violent rain showers"
    expect(describeWeatherCode(77).label).toBe("Fine snow"); // officially "Snow grains"
    const labels = KNOWN_WEATHER_CODES.map((code) => describeWeatherCode(code).label).join(" ");
    expect(labels).not.toMatch(/rime|depositing|slight|violent|grains|overcast|!/i);
  });

  it("says rain and snow together in plain words, and draws it as snow", () => {
    expect(describeWeatherCode(68)).toEqual({ code: 68, label: "Light rain and snow", sky: "snow" });
    expect(describeWeatherCode(69)).toEqual({ code: 69, label: "Rain and snow", sky: "snow" });
    expect(describeWeatherCode(83)).toEqual({ code: 83, label: "Light rain and snow showers", sky: "snow" });
    expect(describeWeatherCode(84)).toEqual({ code: 84, label: "Rain and snow showers", sky: "snow" });
    expect(KNOWN_WEATHER_CODES.map((code) => describeWeatherCode(code).label).join(" ")).not.toMatch(/sleet|wintry/i);
  });

  it("groups the codes by sky", () => {
    expect([95, 96, 97, 99].map((code) => describeWeatherCode(code).sky)).toEqual(["thunderstorm", "thunderstorm", "thunderstorm", "thunderstorm"]);
    expect([71, 73, 75, 77, 85, 86].every((code) => describeWeatherCode(code).sky === "snow")).toBe(true);
    expect([56, 57, 66, 67].every((code) => describeWeatherCode(code).sky === "freezing_rain")).toBe(true);
    expect(describeWeatherCode(2).sky).toBe("partly_cloudy");
    expect(describeWeatherCode(45).sky).toBe("fog");
  });

  it("gives a neutral answer for a code it does not know, instead of throwing", () => {
    for (const code of [4, 42, 100, -1, 1.5, Number.NaN]) {
      expect(describeWeatherCode(code)).toEqual({ code, label: "Unknown", sky: "unknown" });
    }
  });
});

describe("units", () => {
  it("labels both systems", () => {
    expect(UNIT_LABELS.imperial).toEqual({ temperature: "°F", rain: "in", snow: "in", wind: "mph" });
    expect(UNIT_LABELS.metric).toEqual({ temperature: "°C", rain: "mm", snow: "cm", wind: "km/h" });
  });

  it("converts temperatures both ways", () => {
    expect(celsiusToFahrenheit(0)).toBe(32);
    expect(celsiusToFahrenheit(100)).toBe(212);
    expect(celsiusToFahrenheit(-40)).toBe(-40);
    expect(fahrenheitToCelsius(32)).toBe(0);
    expect(fahrenheitToCelsius(95)).toBe(35);
  });

  const day: DailyForecast = {
    date: "2026-12-19",
    condition: describeWeatherCode(73),
    high: 35,
    low: -5,
    precipitationChance: 80,
    precipitation: 25.4,
    snowfall: 10.16,
    windGust: 80.4672,
  };

  it("puts a metric day into imperial for the rule thresholds", () => {
    expect(dailyForecastInImperial(day, "metric")).toEqual({
      date: "2026-12-19",
      condition: day.condition,
      high: 95,
      low: 23,
      precipitationChance: 80,
      precipitation: 1,
      snowfall: 4,
      windGust: 50,
    });
  });

  it("leaves an imperial day untouched and keeps gaps as gaps", () => {
    expect(dailyForecastInImperial(day, "imperial")).toBe(day);
    const gaps = dailyForecastInImperial({ ...day, high: null, low: null, precipitation: null, snowfall: null, windGust: null }, "metric");
    expect(gaps).toMatchObject({ high: null, low: null, precipitation: null, snowfall: null, windGust: null });
  });
});

describe("airportStatusOf", () => {
  const good: SourceResult<AirportStatusSignal> = {
    ok: true,
    fetchedAt: new Date("2026-11-26T00:08:00Z"),
    stale: false,
    data: { feedUpdatedAt: null, airports: [{ state: "no_delays", airport: "ORD" }, { state: "unavailable", airport: "CDG", why: "not_covered" }] },
  };

  it("returns the airport's own status", () => {
    expect(airportStatusOf(good, "ORD")).toEqual({ state: "no_delays", airport: "ORD" });
    expect(airportStatusOf(good, " ord ")).toEqual({ state: "no_delays", airport: "ORD" });
    expect(airportStatusOf(good, "CDG")).toEqual({ state: "unavailable", airport: "CDG", why: "not_covered" });
  });

  it("is 'unavailable' for a failed result or an airport that was not asked about, never 'no delays'", () => {
    const failed: SourceResult<AirportStatusSignal> = { ok: false, reason: "unavailable", detail: "down", lastGoodAt: null };
    expect(airportStatusOf(failed, "ORD")).toEqual({ state: "unavailable", airport: "ORD", why: "source_down" });
    expect(airportStatusOf(good, "MCO")).toEqual({ state: "unavailable", airport: "MCO", why: "source_down" });
  });
});

describe("wording helpers", () => {
  it("writes minutes the way people say them", () => {
    expect(formatMinutes(0)).toBe("0 minutes");
    expect(formatMinutes(1)).toBe("1 minute");
    expect(formatMinutes(45)).toBe("45 minutes");
    expect(formatMinutes(60)).toBe("1 hour");
    expect(formatMinutes(61)).toBe("1 hour 1 minute");
    expect(formatMinutes(98)).toBe("1 hour 38 minutes");
    expect(formatMinutes(120)).toBe("2 hours");
    expect(formatMinutes(324)).toBe("5 hours 24 minutes");
    expect(formatMinutes(29.6)).toBe("30 minutes");
    expect(formatMinutes(-5)).toBe("0 minutes");
  });

  it("writes ranges with an en dash, never a hyphen", () => {
    expect(formatMinuteRange(16, 30)).toBe("16–30 minutes");
    expect(formatMinuteRange(61, 75)).toBe("1 hour 1 minute – 1 hour 15 minutes");
    expect(formatMinuteRange(45, 75)).toBe("45 minutes – 1 hour 15 minutes");
    expect(formatMinuteRange(30, 30)).toBe("30 minutes");
    expect(formatMinuteRange(null, 45)).toBe("45 minutes");
    expect(formatMinuteRange(20, null)).toBe("20 minutes");
    expect(formatMinuteRange(null, null)).toBeNull();
    expect(formatMinuteRange(16, 30)).not.toContain("-");
  });

  it("has the State Department's four levels in sentence case", () => {
    expect(ADVISORY_LEVEL_TEXT).toEqual({ 1: "Exercise normal precautions", 2: "Exercise increased caution", 3: "Reconsider travel", 4: "Do not travel" });
  });
});

describe("isDaytime", () => {
  const CHICAGO = { lat: 41.8781, lon: -87.6298, tz: "America/Chicago" };

  it("agrees with the main source's own day and night on every hour of its real capture", () => {
    // 384 hours in Chicago, each marked day or night by Open-Meteo, with its sunrise and sunset per day.
    const capture = JSON.parse(fixture("open-meteo-forecast.json")) as {
      latitude: number;
      longitude: number;
      utc_offset_seconds: number;
      hourly: { time: string[]; is_day: number[] };
      daily: { sunrise: string[]; sunset: string[] };
    };
    const place = { lat: capture.latitude, lon: capture.longitude, tz: "America/Chicago" };
    const instant = (local: string) => Date.parse(`${local}:00Z`) - capture.utc_offset_seconds * 1000; // no clock change in those 16 days
    const turns = [...capture.daily.sunrise, ...capture.daily.sunset].map(instant);
    let compared = 0;
    capture.hourly.time.forEach((local, index) => {
      const at = instant(local);
      // The capture gives sunrise and sunset to the minute: an hour within a minute of one may fall either side.
      if (turns.some((turn) => Math.abs(turn - at) <= 60_000)) return;
      expect(isDaytime(place, new Date(at)), local).toBe(capture.hourly.is_day[index] === 1);
      compared++;
    });
    expect(capture.hourly.time).toHaveLength(384);
    expect(compared).toBeGreaterThanOrEqual(380);
  });

  it("turns at sunrise and sunset, to the minute or two", () => {
    // Chicago, 28 November 2026: the main source gives sunrise 06:55 and sunset 16:21 (CST, UTC-6).
    const at = (localTime: string) => isDaytime(CHICAGO, new Date(`2026-11-28T${localTime}:00-06:00`));
    expect(["00:00", "03:00", "06:45", "06:51"].map(at)).toEqual([false, false, false, false]);
    expect(["06:59", "07:10", "12:00", "16:10", "16:17"].map(at)).toEqual([true, true, true, true, true]);
    expect(["16:25", "16:40", "20:00", "23:59"].map(at)).toEqual([false, false, false, false]);
  });

  it("knows the midnight sun and the polar night", () => {
    const tromso = { lat: 69.6492, lon: 18.9553, tz: "Europe/Oslo" };
    for (const hour of ["00", "06", "11", "12", "18", "23"]) {
      expect(isDaytime(tromso, new Date(`2026-12-21T${hour}:30:00+01:00`)), `December ${hour}:30`).toBe(false);
      expect(isDaytime(tromso, new Date(`2026-06-21T${hour}:30:00+02:00`)), `June ${hour}:30`).toBe(true);
    }
    const mcmurdo = { lat: -77.846, lon: 166.676, tz: "Antarctica/McMurdo" };
    expect(isDaytime(mcmurdo, new Date("2026-12-21T12:00:00Z"))).toBe(true); // southern summer: the sun does not set
    expect(isDaytime(mcmurdo, new Date("2026-06-21T00:30:00Z"))).toBe(false); // local noon in the southern winter
  });

  it("follows a sunset that falls after local midnight", () => {
    // Reykjavik keeps UTC all year, far west of where that belongs: in June the sun sets after midnight.
    const reykjavik = { lat: 64.1466, lon: -21.9426, tz: "Atlantic/Reykjavik" };
    expect(isDaytime(reykjavik, new Date("2026-06-20T23:50:00Z"))).toBe(true);
    expect(isDaytime(reykjavik, new Date("2026-06-21T01:30:00Z"))).toBe(false);
    expect(isDaytime(reykjavik, new Date("2026-06-21T04:00:00Z"))).toBe(true);
  });

  it("goes by the sun, not the clock, where the two are far apart", () => {
    // Kiritimati keeps UTC+14 at a longitude that suggests UTC-10.5; near the equator the day is 06:30 to 18:40 by its clock.
    const kiritimati = { lat: 1.8721, lon: -157.4278, tz: "Pacific/Kiritimati" };
    expect(isDaytime(kiritimati, new Date("2026-11-28T22:00:00Z"))).toBe(true); // 12:00 on the 29th there
    expect(isDaytime(kiritimati, new Date("2026-11-28T10:00:00Z"))).toBe(false); // 00:00 on the 29th there
    // Urumqi runs on Beijing time: at 8 in the morning by the clock it is still dark in winter.
    const urumqi = { lat: 43.8256, lon: 87.6168, tz: "Asia/Shanghai" };
    expect(isDaytime(urumqi, new Date("2026-12-21T00:00:00Z"))).toBe(false); // 08:00 by the clock
    expect(isDaytime(urumqi, new Date("2026-12-21T06:00:00Z"))).toBe(true); // 14:00 by the clock
  });

  it("goes by the clock for a place known only by its time zone: day from 6 to 6", () => {
    const home = { tz: "America/Chicago" };
    const at = (localTime: string) => isDaytime(home, new Date(`2026-11-28T${localTime}:00-06:00`));
    expect(["05:59", "06:00", "12:00", "17:59", "18:00", "23:00"].map(at)).toEqual([false, true, true, true, false, false]);
    // Coordinates that are not coordinates count as none.
    expect(isDaytime({ lat: 91, lon: 0, tz: "America/Chicago" }, new Date("2026-11-28T12:00:00-06:00"))).toBe(true);
    expect(isDaytime({ lat: Number.NaN, lon: 0, tz: "America/Chicago" }, new Date("2026-11-28T02:00:00-06:00"))).toBe(false);
  });

  it("never throws, whatever it is handed", () => {
    expect(isDaytime({ lat: 41.9, lon: -87.6, tz: "Mars/Olympus_Mons" }, new Date("2026-11-28T18:00:00Z"))).toBe(false);
    expect(isDaytime({ tz: "" }, new Date("2026-11-28T18:00:00Z"))).toBe(false);
    expect(isDaytime(CHICAGO, new Date(Number.NaN))).toBe(false);
  });
});

describe("the sky behind a clock", () => {
  const CHICAGO = { lat: 41.8781, lon: -87.6298, tz: "America/Chicago" };
  const NOON = new Date("2026-11-28T18:00:00Z"); // 12:00 in Chicago
  const NIGHT = new Date("2026-11-29T04:00:00Z"); // 22:00 in Chicago
  const minutes = (count: number, from = NOON) => new Date(from.getTime() + count * 60_000);

  const reading: CurrentConditionsSignal = {
    tz: "America/Chicago",
    units: "imperial",
    source: "open-meteo",
    observedAt: "2026-11-28T18:00:00.000Z",
    condition: describeWeatherCode(61),
    isDay: true,
    temperature: 47.5,
    feelsLike: 41,
    cloudCover: 90,
    precipitation: 0.02,
    windSpeed: 12,
  };
  const live: SourceResult<CurrentConditionsSignal> = { ok: true, data: reading, fetchedAt: NOON, stale: false };
  const lastKnown: SourceResult<CurrentConditionsSignal> = { ok: true, data: reading, fetchedAt: NOON, stale: true };
  const failed: SourceResult<CurrentConditionsSignal> = { ok: false, reason: "unavailable", detail: "down", lastGoodAt: null };

  it("estimates a plain sky from the place and the moment alone: day or night by the sun, and clear", () => {
    expect(estimateSky(CHICAGO, NOON)).toEqual({ basis: "estimated", sky: "clear", isDay: true, conditions: null, asOf: null });
    expect(estimateSky(CHICAGO, NIGHT)).toEqual({ basis: "estimated", sky: "clear", isDay: false, conditions: null, asOf: null });
    // The same instant is night in Tokyo.
    expect(estimateSky({ lat: 35.6762, lon: 139.6503, tz: "Asia/Tokyo" }, NOON).isDay).toBe(false);
    // A place with no coordinates still gets a sky, by its clock.
    expect(estimateSky({ tz: "America/Chicago" }, NOON)).toMatchObject({ basis: "estimated", sky: "clear", isDay: true });
    expect(estimateSky({ tz: "Not/AZone" }, NOON)).toMatchObject({ basis: "estimated", sky: "clear", isDay: false });
  });

  it("tells the three cases apart: live, last known, estimated", () => {
    expect(clockSky(live, CHICAGO, minutes(5))).toEqual({ basis: "live", sky: "rain", isDay: true, conditions: reading, asOf: NOON });
    expect(clockSky(lastKnown, CHICAGO, minutes(50))).toEqual({ basis: "last_known", sky: "rain", isDay: true, conditions: reading, asOf: NOON });
    expect(clockSky(failed, CHICAGO, minutes(5))).toEqual({ basis: "estimated", sky: "clear", isDay: true, conditions: null, asOf: null });
    expect(clockSky({ ...failed, reason: "rate_limited" }, CHICAGO, minutes(5)).basis).toBe("estimated");
    expect(clockSky({ ...failed, reason: "invalid_input" }, { tz: "America/Chicago" }, minutes(5)).basis).toBe("estimated");
  });

  it("gives the estimate when there is no reading to ask for", () => {
    expect(clockSky(null, CHICAGO, NIGHT)).toEqual(estimateSky(CHICAGO, NIGHT));
    expect(clockSky(undefined, CHICAGO, NOON)).toEqual(estimateSky(CHICAGO, NOON));
  });

  it("lets a reading grow old in an open page: live for half an hour, last known for two hours, then the estimate", () => {
    expect(SKY_LIVE_FOR_MS).toBe(30 * 60_000);
    expect(SKY_KEPT_FOR_MS).toBe(2 * 60 * 60_000);
    expect([0, 15, 30].map((age) => clockSky(live, CHICAGO, minutes(age)).basis)).toEqual(["live", "live", "live"]);
    expect([31, 60, 120].map((age) => clockSky(live, CHICAGO, minutes(age)).basis)).toEqual(["last_known", "last_known", "last_known"]);
    expect([121, 600].map((age) => clockSky(live, CHICAGO, minutes(age)).basis)).toEqual(["estimated", "estimated"]);
    // A stale reading is never live, however recent, and is dropped at the same two hours.
    expect([0, 20, 119, 121].map((age) => clockSky(lastKnown, CHICAGO, minutes(age)).basis)).toEqual(["last_known", "last_known", "last_known", "estimated"]);
    expect(clockSky(live, CHICAGO, minutes(121))).toEqual(estimateSky(CHICAGO, minutes(121)));
  });

  it("turns day into night by the sun at the moment shown, not by what the reading said", () => {
    // Sunset in Chicago that day is 16:21. A reading taken at 16:10 said "day".
    const beforeSunset = new Date("2026-11-28T22:10:00Z");
    const atDusk: SourceResult<CurrentConditionsSignal> = { ok: true, data: { ...reading, isDay: true }, fetchedAt: beforeSunset, stale: false };
    expect(clockSky(atDusk, CHICAGO, beforeSunset)).toMatchObject({ basis: "live", isDay: true });
    expect(clockSky(atDusk, CHICAGO, minutes(20, beforeSunset))).toMatchObject({ basis: "live", isDay: false, sky: "rain" });
    // The estimate turns at the same minute, so the sky does not jump when a reading runs out.
    expect(estimateSky(CHICAGO, minutes(20, beforeSunset)).isDay).toBe(false);
  });

  it("takes the reading's word for day or night when the place has no coordinates to work the sun out from", () => {
    const night: SourceResult<CurrentConditionsSignal> = { ok: true, data: { ...reading, isDay: false }, fetchedAt: NOON, stale: false };
    expect(clockSky(night, { tz: "America/Chicago" }, minutes(1)).isDay).toBe(false);
  });

  it("draws from the cloud cover when the weather code is one it does not know, and estimates when there is neither", () => {
    const unknown = (cloudCover: number | null): SourceResult<CurrentConditionsSignal> => ({
      ok: true,
      data: { ...reading, condition: describeWeatherCode(42), cloudCover },
      fetchedAt: NOON,
      stale: false,
    });
    expect([0, 34, 35, 84, 85, 100].map((cover) => clockSky(unknown(cover), CHICAGO, minutes(1)).sky)).toEqual(["clear", "clear", "partly_cloudy", "partly_cloudy", "cloudy", "cloudy"]);
    expect(clockSky(unknown(50), CHICAGO, minutes(1))).toMatchObject({ basis: "live", conditions: { temperature: 47.5 } });
    expect(clockSky(unknown(null), CHICAGO, minutes(1))).toEqual(estimateSky(CHICAGO, minutes(1)));
  });

  it("never offers a sky that cannot be drawn", () => {
    for (const code of KNOWN_WEATHER_CODES) {
      const result: SourceResult<CurrentConditionsSignal> = { ok: true, data: { ...reading, condition: describeWeatherCode(code) }, fetchedAt: NOON, stale: false };
      expect(clockSky(result, CHICAGO, minutes(1)).sky).toBe(describeWeatherCode(code).sky);
      expect(clockSky(result, CHICAGO, minutes(1)).sky).not.toBe("unknown");
    }
  });

  it("works on a result that crossed to the browser, where the time can arrive as text", () => {
    const sent = JSON.parse(JSON.stringify(live)) as SourceResult<CurrentConditionsSignal>;
    expect(typeof (sent as { fetchedAt: unknown }).fetchedAt).toBe("string");
    expect(clockSky(sent, CHICAGO, minutes(5))).toEqual({ basis: "live", sky: "rain", isDay: true, conditions: reading, asOf: NOON });
    expect(clockSky(sent, CHICAGO, minutes(45)).basis).toBe("last_known");
  });

  it("never throws: a time that cannot be read gives the estimate", () => {
    const broken = { ok: true, data: reading, fetchedAt: new Date(Number.NaN), stale: false } as SourceResult<CurrentConditionsSignal>;
    expect(clockSky(broken, CHICAGO, NOON)).toEqual(estimateSky(CHICAGO, NOON));
    expect(clockSky(live, CHICAGO, new Date(Number.NaN))).toMatchObject({ basis: "estimated", sky: "clear", isDay: false });
    expect(clockSky(live, { tz: "Not/AZone" }, minutes(5))).toMatchObject({ basis: "live", sky: "rain", isDay: true });
  });
});

describe("signals.ts in the browser", () => {
  it("pulls in nothing that only runs on a server, so a ticking clock can import it", () => {
    // Follows every import that survives compilation (type-only ones do not), starting here.
    const root = path.join(process.cwd(), "src");
    const seen = new Set<string>();
    const outside = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"|^import\s+"([^"]+)"/gm)) {
        const target = match[1] ?? match[2];
        const base = target.startsWith("@/") ? path.join(root, target.slice(2)) : target.startsWith(".") ? path.resolve(path.dirname(file), target) : null;
        if (!base) {
          outside.add(target);
          continue;
        }
        const resolved = [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((candidate) => existsSync(candidate));
        if (!resolved) throw new Error(`cannot find ${target} imported by ${file}`);
        visit(resolved);
      }
    };
    visit(path.join(root, "lib", "intel", "signals.ts"));
    expect([...seen].map((file) => path.relative(root, file)).sort()).toEqual([
      "lib/intel/signals.ts",
      "lib/time/dates.ts",
      "lib/time/sun.ts",
      "lib/time/symbols.ts",
      "lib/time/zoned.ts",
    ]);
    expect([...outside]).toEqual([]); // no "server-only", no node:, no database
  });
});

import { describe, expect, it } from "vitest";
import { HttpError } from "../http";
import { describeWeatherCode, isDaytime } from "../signals";
import { readCompact, type MetNorwayDocument, type MetNorwayStep } from "./met-norway";
import { conditionForSymbol, currentFromMetNorway, dailyFromMetNorway } from "./met-norway-signals";
import { usablePoint, type UsablePoint } from "./shared";
import { fixture } from "./test-support";

// The two documents are real captures (see __fixtures__/MANIFEST.json). The daily figures
// expected from them below were worked out a second time, independently, outside this code
// (minute by minute, in another language) and agree to the last digit shown.
// met-norway-symbol-codes.derived.json is the service's own list of its 83 symbol codes.

const point = (lat: number, lon: number, tz: string): UsablePoint => {
  const usable = usablePoint({ lat, lon, tz });
  if (!usable) throw new Error("not a usable point");
  return usable;
};
const CHICAGO = point(41.8781, -87.6298, "America/Chicago");
const TROMSO = point(69.6492, 18.9553, "Europe/Oslo");
const CHICAGO_AT = new Date("2026-11-28T17:31:09Z");
const TROMSO_AT = new Date("2026-11-28T17:37:46Z");

const capture = (name: "chicago" | "tromso", now: Date): MetNorwayDocument =>
  readCompact(JSON.parse(fixture(`met-norway-compact-${name}.json`)), { expires: null, lastModified: null }, now);
const chicago = () => capture("chicago", CHICAGO_AT);
const tromso = () => capture("tromso", TROMSO_AT);
const SYMBOLS = JSON.parse(fixture("met-norway-symbol-codes.derived.json")) as string[];

const HOUR = 3_600_000;
/** A made-up document: hourly steps from `start`, each `[°C, symbol, mm]`, with a closing instant. */
function hourly(start: string, hours: [number | null, string | null, number | null][], closing: number | null = 0): MetNorwayDocument {
  const first = Date.parse(start);
  const steps: MetNorwayStep[] = hours.map(([temperature, symbol, precipitation], index) => ({
    time: new Date(first + index * HOUR).toISOString(),
    temperature,
    cloudCover: 50,
    windSpeed: 3,
    next1: symbol === null && precipitation === null ? null : { symbol, precipitation },
    next6: null,
    next12: null,
  }));
  steps.push({ time: new Date(first + hours.length * HOUR).toISOString(), temperature: closing, cloudCover: 50, windSpeed: 3, next1: null, next6: null, next12: null });
  return { fetchedAt: start, expiresAt: start, lastModified: null, updatedAt: null, steps };
}
/** The same in six-hour steps. */
function sixHourly(start: string, stretches: [number | null, string | null, number | null][], closing: number | null = 0): MetNorwayDocument {
  const first = Date.parse(start);
  const steps: MetNorwayStep[] = stretches.map(([temperature, symbol, precipitation], index) => ({
    time: new Date(first + index * 6 * HOUR).toISOString(),
    temperature,
    cloudCover: 50,
    windSpeed: 3,
    next1: null,
    next6: { symbol, precipitation },
    next12: null,
  }));
  steps.push({ time: new Date(first + stretches.length * 6 * HOUR).toISOString(), temperature: closing, cloudCover: 50, windSpeed: 3, next1: null, next6: null, next12: null });
  return { fetchedAt: start, expiresAt: start, lastModified: null, updatedAt: null, steps };
}
const fill = <T,>(count: number, value: T): T[] => Array.from({ length: count }, () => value);

describe("conditionForSymbol", () => {
  it("has plain words and a sky for every one of the service's 83 symbol codes", () => {
    expect(SYMBOLS).toHaveLength(83);
    for (const symbol of SYMBOLS) {
      const condition = conditionForSymbol(symbol);
      expect(condition.sky, symbol).not.toBe("unknown");
      expect(condition.label, symbol).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/);
      expect(condition).toEqual(describeWeatherCode(condition.code)); // the same words the main source uses
    }
  });

  it("reads the same weather whatever the sun is doing: _day, _night and _polartwilight", () => {
    const families = new Map<string, Set<number>>();
    for (const symbol of SYMBOLS) {
      const base = symbol.replace(/_(day|night|polartwilight)$/, "");
      families.set(base, (families.get(base) ?? new Set()).add(conditionForSymbol(symbol).code));
    }
    expect(families.size).toBe(41);
    for (const [base, codes] of families) expect(codes.size, base).toBe(1);
    expect(conditionForSymbol("partlycloudy_polartwilight")).toEqual({ code: 2, label: "Partly cloudy", sky: "partly_cloudy" });
    expect(conditionForSymbol("clearsky_night")).toEqual({ code: 0, label: "Clear", sky: "clear" });
  });

  it("takes the service at its word when there is no amount to go by", () => {
    const words = (symbol: string) => conditionForSymbol(symbol).label;
    expect(["clearsky_day", "fair_day", "partlycloudy_day", "cloudy", "fog"].map(words)).toEqual(["Clear", "Mostly clear", "Partly cloudy", "Cloudy", "Fog"]);
    expect(["lightrain", "rain", "heavyrain"].map(words)).toEqual(["Light rain", "Rain", "Heavy rain"]);
    expect(["lightrainshowers_day", "rainshowers_day", "heavyrainshowers_day"].map(words)).toEqual(["Light showers", "Showers", "Heavy showers"]);
    expect(["lightsnow", "snow", "heavysnow"].map(words)).toEqual(["Light snow", "Snow", "Heavy snow"]);
    expect(["lightsnowshowers_night", "snowshowers_night", "heavysnowshowers_night"].map(words)).toEqual(["Light snow showers", "Snow", "Heavy snow showers"]);
    // The service's "sleet" is rain and snow together, which is what the words say.
    expect(["lightsleet", "sleet", "heavysleet"].map(words)).toEqual(["Light rain and snow", "Rain and snow", "Rain and snow"]);
    expect(["lightsleetshowers_day", "sleetshowers_day", "heavysleetshowers_day"].map(words)).toEqual(["Light rain and snow showers", "Rain and snow showers", "Rain and snow showers"]);
  });

  it("calls every '…andthunder' symbol a thunderstorm, the two the service misspells included", () => {
    const thunder = SYMBOLS.filter((symbol) => symbol.includes("thunder"));
    expect(thunder).toHaveLength(36); // eighteen kinds; the showery ones come in three lights
    expect(new Set(thunder.map((symbol) => symbol.replace(/_(day|night|polartwilight)$/, ""))).size).toBe(18);
    for (const symbol of thunder) expect(conditionForSymbol(symbol).sky, symbol).toBe("thunderstorm");
    expect(conditionForSymbol("lightssleetshowersandthunder_day").label).toBe("Thunderstorm");
    expect(conditionForSymbol("lightssnowshowersandthunder_polartwilight").label).toBe("Thunderstorm");
    expect(conditionForSymbol("rainandthunder").label).toBe("Thunderstorm");
    expect(conditionForSymbol("heavyrainshowersandthunder_night").label).toBe("Heavy thunderstorm");
  });

  it("judges light and heavy by the amount, on the main source's scale, not by the service's finer one", () => {
    // The capture's one "heavyrain" hour brought 1.2 mm: light rain, by the scale the app's words follow.
    expect(conditionForSymbol("heavyrain", 1.2).label).toBe("Light rain");
    expect(conditionForSymbol("lightrain", 0.1).label).toBe("Light rain");
    expect(conditionForSymbol("rain", 2.4).label).toBe("Light rain");
    expect(conditionForSymbol("lightrain", 2.5).label).toBe("Rain");
    expect(conditionForSymbol("rain", 7.5).label).toBe("Rain");
    expect(conditionForSymbol("rain", 7.6).label).toBe("Heavy rain");
    expect(conditionForSymbol("heavyrainshowers_day", 1).label).toBe("Light showers");
    expect(conditionForSymbol("rainshowers_night", 3).label).toBe("Showers");
    expect(conditionForSymbol("lightrainshowers_day", 9).label).toBe("Heavy showers");
    // Snow is measured as water: half a millimetre an hour is already more than light.
    expect(conditionForSymbol("heavysnow", 0.4).label).toBe("Light snow");
    expect(conditionForSymbol("lightsnow", 0.5).label).toBe("Snow");
    expect(conditionForSymbol("snow", 2.5).label).toBe("Heavy snow");
    expect(conditionForSymbol("snowshowers_day", 0.2).label).toBe("Light snow showers");
    expect(conditionForSymbol("snowshowers_day", 3).label).toBe("Heavy snow showers");
    expect(conditionForSymbol("heavysleet", 0.8).label).toBe("Light rain and snow");
    expect(conditionForSymbol("lightsleet", 4).label).toBe("Rain and snow");
    expect(conditionForSymbol("lightsleetshowers_night", 4).label).toBe("Rain and snow showers");
    expect(conditionForSymbol("heavyrainandthunder", 2).label).toBe("Thunderstorm");
    expect(conditionForSymbol("lightrainandthunder", 8).label).toBe("Heavy thunderstorm");
    // An amount says nothing about a dry sky, and one that is not a real amount is ignored.
    expect(conditionForSymbol("cloudy", 5).label).toBe("Cloudy");
    expect(conditionForSymbol("heavyrain", Number.NaN).label).toBe("Heavy rain");
    expect(conditionForSymbol("heavyrain", -1).label).toBe("Heavy rain");
    expect(conditionForSymbol("heavyrain", null).label).toBe("Heavy rain");
  });

  it("gives a neutral answer for a symbol it does not know, instead of throwing", () => {
    for (const symbol of ["", null, undefined, "hail", "rainbows_day", "light", "lightrain_dusk", "volcanicash", "constructor", "__proto__", "tostring"]) {
      expect(conditionForSymbol(symbol), String(symbol)).toEqual({ code: -1, label: "Unknown", sky: "unknown" });
    }
    expect(conditionForSymbol("  LightRain  ").label).toBe("Light rain");
  });

  it("knows every symbol in the two real captures", () => {
    for (const document of [chicago(), tromso()]) {
      for (const step of document.steps) {
        for (const symbol of [step.next1?.symbol, step.next6?.symbol, step.next12?.symbol]) {
          if (symbol) expect(conditionForSymbol(symbol).sky, symbol).not.toBe("unknown");
        }
      }
    }
  });
});

describe("dailyFromMetNorway, from the real Chicago capture", () => {
  it("gives ten local days in metric", () => {
    const forecast = dailyFromMetNorway(chicago(), "America/Chicago", "metric");
    expect(forecast.tz).toBe("America/Chicago");
    expect(forecast.units).toBe("metric");
    expect(forecast.source).toBe("met-norway");
    expect(forecast.days.map((day) => [day.date, day.condition.label, day.high, day.low, day.precipitation])).toEqual([
      ["2026-11-28", "Clear", 10.7, 4.6, 0], // from 11:00 local, when the document starts
      ["2026-11-29", "Light rain", 7, 0.5, 6.1],
      ["2026-11-30", "Clear", 3.6, -0.2, 0],
      ["2026-12-01", "Cloudy", 4.4, 0, 0],
      ["2026-12-02", "Cloudy", 7.7, 1.9, 0],
      ["2026-12-03", "Light rain", 10.2, 5.9, 0.6],
      ["2026-12-04", "Light rain", 10.2, 4.2, 15.3],
      ["2026-12-05", "Mostly clear", 4.5, -0.6, 0],
      ["2026-12-06", "Cloudy", 4, -1.2, 0],
      ["2026-12-07", "Cloudy", 5.8, 2.7, 0], // the document ends at 18:00 local that day
    ]);
  });

  it("leaves what the service does not say as null, on every day", () => {
    for (const units of ["metric", "imperial"] as const) {
      for (const day of dailyFromMetNorway(chicago(), "America/Chicago", units).days) {
        expect(day.precipitationChance).toBeNull();
        expect(day.snowfall).toBeNull();
        expect(day.windGust).toBeNull();
        expect(day.condition.sky).not.toBe("unknown");
        expect(day.high as number).toBeGreaterThanOrEqual(day.low as number);
      }
    }
  });

  it("gives the same days in the person's units: °F and inches", () => {
    const forecast = dailyFromMetNorway(chicago(), "America/Chicago", "imperial");
    expect(forecast.units).toBe("imperial");
    expect(forecast.days.map((day) => [day.date, day.high, day.low, day.precipitation])).toEqual([
      ["2026-11-28", 51.3, 40.3, 0],
      ["2026-11-29", 44.6, 32.9, 0.24],
      ["2026-11-30", 38.5, 31.6, 0],
      ["2026-12-01", 39.9, 32, 0],
      ["2026-12-02", 45.9, 35.4, 0],
      ["2026-12-03", 50.4, 42.6, 0.024],
      ["2026-12-04", 50.4, 39.6, 0.602],
      ["2026-12-05", 40.1, 30.9, 0],
      ["2026-12-06", 39.2, 29.8, 0],
      ["2026-12-07", 42.4, 36.9, 0],
    ]);
    const metric = dailyFromMetNorway(chicago(), "America/Chicago", "metric");
    expect(forecast.days.map((day) => day.condition)).toEqual(metric.days.map((day) => day.condition));
  });

  it("counts days on the place's own calendar, not on UTC's", () => {
    // The same instants seen from Auckland (UTC+13) and from Kolkata (UTC+5:30) fall on other dates.
    const auckland = dailyFromMetNorway(chicago(), "Pacific/Auckland", "metric");
    expect(auckland.days.map((day) => [day.date, day.high, day.low, day.precipitation])).toEqual([
      ["2026-11-29", 10.7, 4.6, 1.4], // already the 29th there when the document starts
      ["2026-11-30", 7, 0.4, 4.7],
      ["2026-12-01", 3.6, -0.2, 0],
      ["2026-12-02", 4.4, 0.2, 0],
      ["2026-12-03", 7.7, 1.9, 0],
      ["2026-12-04", 10.2, 6.3, 1.7],
      ["2026-12-05", 10.2, 4.2, 14.2],
      ["2026-12-06", 4.5, -0.6, 0],
      ["2026-12-07", 4, -1.2, 0],
    ]);
    const kolkata = dailyFromMetNorway(chicago(), "Asia/Kolkata", "metric");
    expect(kolkata.days.map((day) => day.date)).toEqual([
      "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07",
    ]);
    // 22:30 to midnight is all that is left of the 28th in Kolkata: two readings.
    expect(kolkata.days[0]).toMatchObject({ high: 9.6, low: 8.6, precipitation: 0 });
    expect(kolkata.days[1]).toMatchObject({ high: 10.7, low: 4.6, precipitation: 5.4 });
    expect(kolkata.days[6]).toMatchObject({ date: "2026-12-04", high: 10.2, low: 8.5, precipitation: 11.4 });
  });

  it("loses no rain on the way: the days add up to what the document holds", () => {
    const document = chicago();
    // 61 hourly amounts, then the six-hour amounts of the steps that follow them.
    const total = document.steps.reduce((sum, step) => sum + (step.next1 ? (step.next1.precipitation ?? 0) : (step.next6?.precipitation ?? 0)), 0);
    expect(total).toBeCloseTo(22, 5);
    for (const tz of ["America/Chicago", "Pacific/Auckland", "Asia/Kolkata", "UTC"]) {
      const days = dailyFromMetNorway(document, tz, "metric").days;
      // Kolkata and Auckland drop a part-day at the end, so they may hold a little less, never more.
      const sum = days.reduce((all, day) => all + (day.precipitation ?? 0), 0);
      expect(sum, tz).toBeLessThanOrEqual(total + 0.3);
      expect(sum, tz).toBeGreaterThan(total - 1);
    }
    expect(dailyFromMetNorway(document, "America/Chicago", "metric").days.reduce((all, day) => all + (day.precipitation ?? 0), 0)).toBeCloseTo(22, 5);
  });
});

describe("dailyFromMetNorway, from the real Tromsø capture", () => {
  it("gives ten local days and drops the eleventh, which the document only reaches into", () => {
    const forecast = dailyFromMetNorway(tromso(), "Europe/Oslo", "metric");
    expect(forecast.days.map((day) => [day.date, day.condition.label, day.high, day.low, day.precipitation])).toEqual([
      ["2026-11-28", "Light rain", 4.3, 2.1, 2], // from 18:00 local
      ["2026-11-29", "Light rain", 4.8, -0.6, 0.5],
      ["2026-11-30", "Light rain and snow", 2.4, -0.7, 3.6],
      ["2026-12-01", "Light rain and snow", 1.6, -0.7, 2],
      ["2026-12-02", "Light rain", 5.2, 3.1, 4.7],
      ["2026-12-03", "Light rain", 4.5, 3.3, 4.7],
      ["2026-12-04", "Light rain", 4.2, 2.9, 10.7],
      ["2026-12-05", "Light rain", 5.4, 4.1, 11.3],
      ["2026-12-06", "Light rain", 4.8, 3.4, 7.3],
      ["2026-12-07", "Light rain", 3.2, 2.2, 7.6],
    ]);
    // The document's last instant is 13:00 local on the 8th.
    expect(tromso().steps[85].time).toBe("2026-12-08T12:00:00.000Z");
    expect(forecast.days.map((day) => day.date)).not.toContain("2026-12-08");
    expect(forecast.days[2].condition).toEqual({ code: 68, label: "Light rain and snow", sky: "snow" });
  });
});

describe("dailyFromMetNorway, the rules one at a time", () => {
  const day = (document: MetNorwayDocument, tz: string, date: string) => {
    const found = dailyFromMetNorway(document, tz, "metric").days.find((entry) => entry.date === date);
    if (!found) throw new Error(`no ${date} in the forecast`);
    return found;
  };

  it("shares a six-hour stretch across local midnight between the two days, by time", () => {
    // Oslo is UTC+1 in winter: the stretch from 18:00Z runs 19:00 to 01:00 local.
    const document = sixHourly("2026-12-01T00:00:00Z", [
      [1, "cloudy", 0],
      [1, "cloudy", 0],
      [1, "cloudy", 0],
      [1, "rain", 6],
      [1, "cloudy", 0],
      [1, "cloudy", 0],
      [1, "cloudy", 0],
      [1, "cloudy", 0],
    ]);
    expect(day(document, "Europe/Oslo", "2026-12-01").precipitation).toBe(5);
    expect(day(document, "Europe/Oslo", "2026-12-02").precipitation).toBe(1);
    // The symbol goes with the day its middle falls in (22:00 on the 1st).
    expect(day(document, "Europe/Oslo", "2026-12-01").condition.label).toBe("Light rain");
    expect(day(document, "Europe/Oslo", "2026-12-02").condition.label).toBe("Cloudy");
    // Seen from UTC the stretch sits wholly inside the 1st.
    expect(day(document, "UTC", "2026-12-01").precipitation).toBe(6);
    expect(day(document, "UTC", "2026-12-02").precipitation).toBe(0);
  });

  it("counts a midnight reading for the day that ends as well as the one that begins", () => {
    const document = hourly("2026-12-01T00:00:00Z", fill(24, [5, "cloudy", 0]), -9); // −9 °C exactly at the next midnight
    expect(day(document, "UTC", "2026-12-01")).toMatchObject({ high: 5, low: -9 });
  });

  it("uses an hour's own detail where it has it, and never counts the same hours twice", () => {
    // Real documents give both the next hour and the next six hours on the same step.
    const document = hourly("2026-12-01T00:00:00Z", fill(24, [2, "lightrain", 0.5]));
    for (const step of document.steps) if (step.next1) step.next6 = { symbol: "heavyrain", precipitation: 30 };
    expect(day(document, "UTC", "2026-12-01")).toMatchObject({ precipitation: 12, condition: { label: "Light rain" } });
  });

  it("names the most notable weather of the day, at whatever hour it comes", () => {
    const quiet = fill<[number, string, number]>(24, [2, "partlycloudy_day", 0]);
    const withHour = (symbol: string, mm: number, hour = 3) => {
      const hours = quiet.map((entry) => [...entry] as [number, string, number]);
      hours[hour] = [2, symbol, mm];
      return day(hourly("2026-12-01T00:00:00Z", hours), "UTC", "2026-12-01").condition.label;
    };
    expect(withHour("partlycloudy_night", 0)).toBe("Partly cloudy");
    expect(withHour("fog", 0)).toBe("Fog");
    expect(withHour("lightrain", 0.2)).toBe("Light rain");
    expect(withHour("lightsnow", 0.2)).toBe("Light snow");
    expect(withHour("rainandthunder", 1)).toBe("Thunderstorm");

    // Several kinds in one day: a storm over snow, snow over rain and snow, that over rain, rain over fog.
    const mixed = (symbols: [string, number][]) => {
      const hours = quiet.map((entry) => [...entry] as [number, string, number]);
      symbols.forEach(([symbol, mm], index) => (hours[index * 3] = [2, symbol, mm]));
      return day(hourly("2026-12-01T00:00:00Z", hours), "UTC", "2026-12-01").condition.label;
    };
    expect(mixed([["fog", 0], ["rain", 3]])).toBe("Rain");
    expect(mixed([["rain", 9], ["lightsleet", 0.3]])).toBe("Light rain and snow");
    expect(mixed([["sleet", 3], ["lightsnow", 0.2]])).toBe("Light snow");
    expect(mixed([["heavysnow", 3], ["lightrainandthunder", 0.2]])).toBe("Thunderstorm");
    expect(mixed([["lightrain", 0.2], ["rain", 3], ["rain", 8]])).toBe("Heavy rain");
  });

  it("on a dry day gives the sky most of the daylight hours have, the cloudier one in a tie", () => {
    const hours = (symbols: string[]) => day(hourly("2026-12-01T00:00:00Z", symbols.map((symbol) => [2, symbol, 0])), "UTC", "2026-12-01").condition.label;
    // Clear all night, cloudy from 06:00 to 20:00: the day is cloudy.
    expect(hours([...fill(6, "clearsky_night"), ...fill(14, "cloudy"), ...fill(4, "clearsky_night")])).toBe("Cloudy");
    // Cloudy all night, clear by day: the day is clear.
    expect(hours([...fill(6, "cloudy"), ...fill(14, "clearsky_day"), ...fill(4, "cloudy")])).toBe("Clear");
    // Daylight split 8 to 6.
    expect(hours([...fill(6, "cloudy"), ...fill(8, "fair_day"), ...fill(6, "partlycloudy_day"), ...fill(4, "cloudy")])).toBe("Mostly clear");
    // Split 7 to 7: the cloudier.
    expect(hours([...fill(6, "clearsky_night"), ...fill(7, "clearsky_day"), ...fill(7, "partlycloudy_day"), ...fill(4, "clearsky_night")])).toBe("Partly cloudy");
  });

  it("takes daylight by the place's clock", () => {
    // Clear from 00:00Z to 12:00Z, cloudy after. In Tokyo (UTC+9) the clear half is 09:00 to 21:00.
    const document = hourly("2026-12-01T00:00:00Z", [...fill<[number, string, number]>(12, [2, "clearsky_day", 0]), ...fill<[number, string, number]>(36, [2, "cloudy", 0])]);
    expect(day(document, "Asia/Tokyo", "2026-12-01").condition.label).toBe("Clear");
    expect(day(document, "UTC", "2026-12-01").condition.label).toBe("Cloudy"); // 06:00 to 12:00 clear, 12:00 to 20:00 cloudy
  });

  it("lists the first day however little of it is left, and a later day only when most of it is covered", () => {
    // 21:00 on the 1st to 19:00 on the 3rd (UTC): 3 hours, a whole day, then 19 hours.
    const document = hourly("2026-12-01T21:00:00Z", fill(46, [2, "cloudy", 0]));
    expect(dailyFromMetNorway(document, "UTC", "metric").days.map((entry) => entry.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    // One hour less at the end leaves 17 hours of the 3rd: not enough to speak for the day.
    const shorter = hourly("2026-12-01T21:00:00Z", fill(44, [2, "cloudy", 0]));
    expect(dailyFromMetNorway(shorter, "UTC", "metric").days.map((entry) => entry.date)).toEqual(["2026-12-01", "2026-12-02"]);
  });

  it("gets through a day that is 25 hours long, and one that is 23", () => {
    // Clocks go back in Chicago on 2026-11-01 and forward on 2027-03-14.
    const autumn = dailyFromMetNorway(hourly("2026-10-31T05:00:00Z", fill(73, [2, "lightrain", 1])), "America/Chicago", "metric").days;
    expect(autumn.map((entry) => [entry.date, entry.precipitation])).toEqual([["2026-10-31", 24], ["2026-11-01", 25], ["2026-11-02", 24]]);
    const spring = dailyFromMetNorway(hourly("2027-03-13T06:00:00Z", fill(71, [2, "lightrain", 1])), "America/Chicago", "metric").days;
    expect(spring.map((entry) => [entry.date, entry.precipitation])).toEqual([["2027-03-13", 24], ["2027-03-14", 23], ["2027-03-15", 24]]);
  });

  it("keeps gaps as gaps", () => {
    // No amounts at all: the rain is unknown, not zero. No temperature on some steps: they are skipped.
    const document = hourly("2026-12-01T00:00:00Z", [...fill<[number | null, string, null]>(12, [null, "cloudy", null]), ...fill<[number, string, null]>(12, [3, "cloudy", null])], null);
    expect(day(document, "UTC", "2026-12-01")).toEqual({
      date: "2026-12-01",
      condition: { code: 3, label: "Cloudy", sky: "cloudy" },
      high: 3,
      low: 3,
      precipitationChance: null,
      precipitation: null,
      snowfall: null,
      windGust: null,
    });
    // A day whose symbols are all unknown has no words, and says so the way the main source does.
    const strange = hourly("2026-12-01T00:00:00Z", fill(24, [3, "rainbows", 0]));
    expect(day(strange, "UTC", "2026-12-01").condition).toEqual({ code: -1, label: "Unknown", sky: "unknown" });
  });

  it("refuses a document with nothing to make a day of", () => {
    const empty: MetNorwayDocument = { fetchedAt: "", expiresAt: "", lastModified: null, updatedAt: null, steps: [] };
    expect(() => dailyFromMetNorway(empty, "UTC", "metric")).toThrow(HttpError);
    const noTemperatures = hourly("2026-12-01T00:00:00Z", fill(24, [null, "cloudy", 0]), null);
    expect(() => dailyFromMetNorway(noTemperatures, "UTC", "metric")).toThrow("MET Norway returned a forecast with no days");
  });

  it("never writes -0", () => {
    const document = hourly("2026-12-01T00:00:00Z", fill(24, [-0.04, "cloudy", 0]), -0.04);
    const found = day(document, "UTC", "2026-12-01");
    expect(Object.is(found.high, 0)).toBe(true);
    expect(Object.is(found.low, 0)).toBe(true);
  });
});

describe("currentFromMetNorway", () => {
  it("reads the hour the capture was taken in, in both unit systems", () => {
    expect(currentFromMetNorway(chicago(), CHICAGO, "metric", CHICAGO_AT)).toEqual({
      tz: "America/Chicago",
      units: "metric",
      source: "met-norway",
      observedAt: "2026-11-28T17:00:00.000Z",
      condition: { code: 0, label: "Clear", sky: "clear" },
      isDay: true, // 11:31 in Chicago
      temperature: 8.6,
      feelsLike: null,
      cloudCover: 0,
      precipitation: 0,
      windSpeed: 19.1, // 5.3 m/s in km/h
    });
    expect(currentFromMetNorway(chicago(), CHICAGO, "imperial", CHICAGO_AT)).toMatchObject({ units: "imperial", temperature: 47.5, windSpeed: 11.9, precipitation: 0 });
  });

  it("reads Tromsø in the polar night: light rain, 2.1 °C, and dark at any hour", () => {
    const reading = currentFromMetNorway(tromso(), TROMSO, "metric", TROMSO_AT);
    expect(reading).toMatchObject({
      observedAt: "2026-11-28T17:00:00.000Z",
      condition: { code: 61, label: "Light rain", sky: "rain" },
      isDay: false,
      temperature: 2.1,
      cloudCover: 100,
      precipitation: 0.3,
      windSpeed: 29.9, // 8.3 m/s
    });
    expect(currentFromMetNorway(tromso(), TROMSO, "imperial", TROMSO_AT)).toMatchObject({ temperature: 35.8, precipitation: 0.012, windSpeed: 18.6 });
    // Noon the next day: the service's symbol says "polartwilight", and the sun is indeed not up.
    const noon = new Date("2026-11-29T11:10:00Z");
    const step = tromso().steps.find((entry) => entry.time === "2026-11-29T11:00:00.000Z");
    expect(step?.next1?.symbol).toBe("clearsky_polartwilight");
    expect(currentFromMetNorway(tromso(), TROMSO, "metric", noon)).toMatchObject({ isDay: false, condition: { label: "Clear", sky: "clear" } });
    // No hour of that capture is called "_day" by the service, and none is day by the sun.
    for (const entry of tromso().steps) {
      expect(entry.next1?.symbol ?? "", entry.time).not.toMatch(/_day$/);
      if (entry.next1) expect(isDaytime(TROMSO, new Date(Date.parse(entry.time) + 30 * 60_000)), entry.time).toBe(false);
    }
  });

  it("takes the step for the hour that `now` falls in", () => {
    const at = (iso: string) => currentFromMetNorway(chicago(), CHICAGO, "metric", new Date(iso));
    expect(at("2026-11-28T17:00:00Z")).toMatchObject({ observedAt: "2026-11-28T17:00:00.000Z", temperature: 8.6 });
    expect(at("2026-11-28T17:59:59Z")).toMatchObject({ observedAt: "2026-11-28T17:00:00.000Z", temperature: 8.6 });
    expect(at("2026-11-28T18:00:00Z")).toMatchObject({ observedAt: "2026-11-28T18:00:00.000Z", temperature: 9.6 });
    // Late evening in Chicago: night, whatever the weather.
    expect(at("2026-11-29T04:20:00Z")).toMatchObject({ observedAt: "2026-11-29T04:00:00.000Z", isDay: false });
    // Up to half an hour before the document starts, its first step still describes "now".
    expect(at("2026-11-28T16:45:00Z")).toMatchObject({ observedAt: "2026-11-28T17:00:00.000Z" });
  });

  it("agrees with the service's own _day and _night on every hour of the Chicago capture", () => {
    const document = chicago();
    let compared = 0;
    for (const step of document.steps) {
      const symbol = step.next1?.symbol;
      const said = symbol?.endsWith("_day") ? true : symbol?.endsWith("_night") ? false : null;
      if (said === null) continue;
      // Asked at the middle of the hour the symbol covers. (At the very start of the hour the
      // sun sets in, or the very end of the one it rises in, the two differ, as they should.)
      const middle = new Date(Date.parse(step.time) + 30 * 60_000);
      expect(isDaytime(CHICAGO, middle), step.time).toBe(said);
      compared++;
    }
    expect(compared).toBe(38);
  });

  it("will not call a reading from another hour 'now'", () => {
    const refused = (iso: string) => {
      try {
        currentFromMetNorway(chicago(), CHICAGO, "metric", new Date(iso));
      } catch (error) {
        return error instanceof HttpError ? `${error.kind}: ${error.message}` : "another error";
      }
      return "answered";
    };
    expect(refused("2026-11-28T16:20:00Z")).toBe("shape: MET Norway has no reading for this hour"); // 40 minutes before the document starts
    // From 2026-12-01T06:00Z the steps are six hours apart. A reading is "now" for an hour and a half.
    expect(refused("2026-12-01T07:29:00Z")).toBe("answered");
    expect(refused("2026-12-01T07:31:00Z")).toBe("shape: MET Norway has no reading for this hour");
    expect(refused("2026-12-01T11:59:00Z")).toBe("shape: MET Norway has no reading for this hour");
    expect(refused("2026-12-09T00:00:00Z")).toBe("shape: MET Norway has no reading for this hour"); // past the end
  });

  it("falls back on the longer stretch's symbol, then on the cloud cover, for the words", () => {
    const base = hourly("2026-12-01T00:00:00Z", fill(3, [4, "rain", 3]));
    const read = (change: (step: MetNorwayStep) => void) => {
      const document = structuredClone(base);
      change(document.steps[0]);
      return currentFromMetNorway(document, CHICAGO, "metric", new Date("2026-12-01T00:10:00Z"));
    };
    expect(read(() => {})).toMatchObject({ condition: { label: "Rain" }, precipitation: 3 });
    expect(read((step) => {
      step.next1 = null;
      step.next6 = { symbol: "rain", precipitation: 30 };
    })).toMatchObject({ condition: { label: "Rain" }, precipitation: null }); // 5 mm an hour on average; no hour of its own
    expect(read((step) => {
      step.next1 = null;
      step.next12 = { symbol: "snow" };
    })).toMatchObject({ condition: { label: "Snow" }, precipitation: null });
    const byCloud = (cloudCover: number | null) =>
      read((step) => {
        step.next1 = { symbol: "something_new", precipitation: 0 };
        step.cloudCover = cloudCover;
      }).condition.label;
    expect([0, 12.9, 13, 34.9, 35, 84.9, 85, 100].map(byCloud)).toEqual(["Clear", "Clear", "Mostly clear", "Mostly clear", "Partly cloudy", "Partly cloudy", "Cloudy", "Cloudy"]);
    expect(byCloud(null)).toBe("Unknown");
  });

  it("rounds cloud cover to a whole number and keeps what is missing as null", () => {
    const document = hourly("2026-12-01T00:00:00Z", fill(2, [4, "cloudy", null]));
    document.steps[0].cloudCover = 87.5;
    document.steps[0].windSpeed = null;
    expect(currentFromMetNorway(document, CHICAGO, "imperial", new Date("2026-12-01T00:10:00Z"))).toMatchObject({ cloudCover: 88, windSpeed: null, precipitation: null, feelsLike: null, temperature: 39.2 });
    document.steps[0].cloudCover = null;
    expect(currentFromMetNorway(document, CHICAGO, "imperial", new Date("2026-12-01T00:10:00Z")).cloudCover).toBeNull();
  });

  it("refuses an hour with no temperature: there is nothing to show", () => {
    const document = hourly("2026-12-01T00:00:00Z", [[null, "cloudy", 0], [4, "cloudy", 0]]);
    expect(() => currentFromMetNorway(document, CHICAGO, "metric", new Date("2026-12-01T00:10:00Z"))).toThrow("MET Norway has no reading for this hour");
    expect(currentFromMetNorway(document, CHICAGO, "metric", new Date("2026-12-01T01:10:00Z")).temperature).toBe(4);
  });
});

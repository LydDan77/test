import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { peekCached } from "@/lib/cache";
import { HTTP_DEFAULTS } from "../http";
import { FORECAST_DAYS, forecastCoverage, forecastHorizon, getCurrentConditions, getForecast } from "./forecast";
import { fixture, html, json, stubFetch, type FetchStub, type Scripted } from "./test-support";

// Fixtures: open-meteo-forecast.json is a real capture from the main source (Chicago, imperial
// units, fetched 2026-11-26T00:07Z, when it was still the 25th in Chicago).
// met-norway-compact-chicago.json is a real capture from the backup source (Chicago, fetched
// 2026-11-28T17:31Z, with the caching headers it came with). The error bodies are real too.
// Bodies written inline in this file follow the documented shape with invented values.

let t: TestDb;
const original = { ...HTTP_DEFAULTS };
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(schema.signalCache);
  HTTP_DEFAULTS.retryDelayMs = 0;
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CHICAGO = { lat: 41.8781, lon: -87.6298, tz: "America/Chicago" };
const LISBON = { lat: 38.7251, lon: -9.1498, tz: "Europe/Lisbon" };
const CAPTURED_AT = new Date("2026-11-26T00:07:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const later = (ms: number) => new Date(CAPTURED_AT.getTime() + ms);
const realForecast = () => json(fixture("open-meteo-forecast.json"));

// The backup source's capture, and the moment it was taken (11:31 on the 28th in Chicago).
const BACKUP_AT = new Date("2026-11-28T17:31:09Z");
const afterBackup = (ms: number) => new Date(BACKUP_AT.getTime() + ms);
const BACKUP_HEADERS = { expires: "Sat, 28 Nov 2026 17:38:50 GMT", "last-modified": "Sat, 28 Nov 2026 17:07:02 GMT" };
const realBackup = (): Scripted => ({ status: 200, contentType: "application/json", body: fixture("met-norway-compact-chicago.json"), headers: BACKUP_HEADERS });

const MAIN = "api.open-meteo.com";
const BACKUP = "api.met.no";
const DAILY_LIMIT = () => json(fixture("open-meteo-archive-error-daily-limit.json"), 429);
const badGateway = () => html("<html><body>Bad Gateway</body></html>", 502);

/** A pretend network in which each weather service answers in its own way. */
function network(hosts: { main: () => Scripted; backup: () => Scripted }): FetchStub {
  return stubFetch((url) => (url.host === BACKUP ? hosts.backup() : hosts.main()));
}
const sentTo = (stub: FetchStub, host: string) => stub.calls.filter((call) => call.url.host === host).length;

describe("getForecast", () => {
  it("returns sixteen local days from the real capture, in the person's units", async () => {
    stubFetch(realForecast);
    const result = await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(result).toMatchObject({ ok: true, stale: false, fetchedAt: CAPTURED_AT });
    if (!result.ok) return;
    const { data } = result;
    expect(data.tz).toBe("America/Chicago");
    expect(data.units).toBe("imperial");
    expect(data.source).toBe("open-meteo");
    expect(data.days).toHaveLength(16);
    expect(data.days[0]).toEqual({
      date: "2026-11-25", // still the 25th in Chicago at 00:07 UTC on the 26th
      condition: { code: 3, label: "Cloudy", sky: "cloudy" },
      high: 41.5,
      low: 33.2,
      precipitationChance: 1,
      precipitation: 0,
      snowfall: 0,
      windGust: 26.6,
    });
    expect(data.days[1]).toMatchObject({ date: "2026-11-26", condition: { code: 55, label: "Heavy drizzle", sky: "drizzle" }, high: 44.8, precipitationChance: 89, precipitation: 0.134, windGust: 42.5 });
    expect(data.days[15].date).toBe("2026-12-10");
    expect(data.days.map((day) => day.condition.label)).not.toContain("Unknown");
  });

  it("asks the main source for exactly what it needs, so the request costs one call", async () => {
    const stub = stubFetch(realForecast);
    await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(stub.calls).toHaveLength(1);
    const { url } = stub.calls[0];
    expect(`${url.origin}${url.pathname}`).toBe("https://api.open-meteo.com/v1/forecast");
    const params = Object.fromEntries(url.searchParams);
    expect(params).toEqual({
      latitude: "41.88",
      longitude: "-87.63",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_gusts_10m_max",
      timezone: "America/Chicago",
      forecast_days: "16",
      temperature_unit: "fahrenheit",
      wind_speed_unit: "mph",
      precipitation_unit: "inch",
    });
    // Open-Meteo's own formula: weight = max(1, variables / 10 × max(1, days / 14)).
    const variables = params.daily.split(",").length;
    expect(Math.max(1, (variables / 10) * Math.max(1, FORECAST_DAYS / 14))).toBe(1);
  });

  it("serves the stored copy for an hour, then asks again", async () => {
    const stub = stubFetch(realForecast);
    await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    const again = await getForecast(CHICAGO, { units: "imperial", now: later(59 * MINUTE) });
    expect(again).toMatchObject({ ok: true, stale: false, fetchedAt: CAPTURED_AT });
    expect(stub.calls).toHaveLength(1);

    const refreshed = await getForecast(CHICAGO, { units: "imperial", now: later(61 * MINUTE) });
    expect(refreshed).toMatchObject({ ok: true, stale: false, fetchedAt: later(61 * MINUTE) });
    expect(stub.calls).toHaveLength(2);
  });

  it("shares one copy between places a few hundred metres apart, and keeps units apart", async () => {
    const stub = stubFetch((url) =>
      url.searchParams.get("temperature_unit") === "celsius"
        ? json({
            daily_units: { time: "iso8601", temperature_2m_max: "°C", precipitation_sum: "mm", snowfall_sum: "cm", wind_gusts_10m_max: "km/h" },
            daily: {
              time: ["2026-11-25", "2026-11-26"],
              weather_code: [3, 71],
              temperature_2m_max: [5.3, 7.1],
              temperature_2m_min: [0.7, -4.2],
              precipitation_probability_max: [1, 89],
              precipitation_sum: [0, 3.4],
              snowfall_sum: [0, 2.8],
              wind_gusts_10m_max: [42.8, 68.4],
            },
          })
        : realForecast(),
    );
    await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    await getForecast({ lat: 41.8799, lon: -87.6312, tz: "America/Chicago" }, { units: "imperial", now: CAPTURED_AT });
    expect(stub.calls).toHaveLength(1);

    const metric = await getForecast(CHICAGO, { units: "metric", now: CAPTURED_AT });
    expect(stub.calls).toHaveLength(2);
    expect(stub.calls[1].url.searchParams.get("wind_speed_unit")).toBe("kmh");
    expect(stub.calls[1].url.searchParams.get("precipitation_unit")).toBe("mm");
    expect(metric).toMatchObject({ ok: true, data: { units: "metric" } });
    if (metric.ok) expect(metric.data.days[1]).toMatchObject({ low: -4.2, snowfall: 2.8, condition: { label: "Light snow", sky: "snow" } });
  });

  it("starts at local today even when the stored copy was fetched yesterday", async () => {
    let healthy = true;
    stubFetch(() => (healthy ? realForecast() : "network-error"));
    await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    healthy = false;
    // 11 hours on it is 05:07 on the 26th in Chicago.
    const result = await getForecast(CHICAGO, { units: "imperial", now: later(11 * HOUR) });
    expect(result).toMatchObject({ ok: true, stale: true });
    if (result.ok) {
      expect(result.data.days[0].date).toBe("2026-11-26");
      expect(result.data.days).toHaveLength(15);
    }
  });

  it("stops offering a forecast that is more than twelve hours stale", async () => {
    let healthy = true;
    stubFetch(() => (healthy ? realForecast() : "network-error"));
    await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    healthy = false;
    expect(await getForecast(CHICAGO, { units: "imperial", now: later(12 * HOUR - MINUTE) })).toMatchObject({ ok: true, stale: true });
    const tooOld = await getForecast(CHICAGO, { units: "imperial", now: later(13 * HOUR) });
    expect(tooOld).toMatchObject({ ok: false, reason: "unavailable", lastGoodAt: CAPTURED_AT });
  });

  it("treats an HTML page served with status 200 as an outage", async () => {
    stubFetch(() => html("<!DOCTYPE html><html><body>Maintenance</body></html>"));
    const result = await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    if (!result.ok) expect(result.detail).toContain("expected JSON");
  });

  it("passes on Open-Meteo's own reason for a refused request, and asks each source once", async () => {
    const stub = stubFetch(() => json(fixture("open-meteo-error-forecast-days.json"), 400));
    const result = await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    if (!result.ok) expect(result.detail).toContain("Forecast days is invalid. Allowed range 0 to 16. Given 17.");
    expect(sentTo(stub, MAIN)).toBe(1);
    expect(sentTo(stub, BACKUP)).toBe(1);
  });

  it("times out without holding the page, and reports it", async () => {
    HTTP_DEFAULTS.timeoutMs = 40;
    const stub = stubFetch(() => "hang");
    const started = Date.now();
    const result = await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    if (!result.ok) expect(result.detail).toContain("no answer within 40 ms");
    expect(sentTo(stub, MAIN)).toBe(1);
    expect(sentTo(stub, BACKUP)).toBe(1);
  });

  it("gives each source five seconds at most, so that both fit inside the page's patience", async () => {
    const limits = vi.spyOn(AbortSignal, "timeout");
    network({ main: badGateway, backup: realBackup });
    await getForecast(CHICAGO, { units: "imperial", now: BACKUP_AT });
    expect(limits.mock.calls.map(([ms]) => ms)).toEqual([5_000, 5_000]);
  });

  it.each([
    ["cut-off JSON", () => json(fixture("open-meteo-forecast.json").slice(0, 400))],
    ["an array (the multi-place form, which is never asked for)", () => json(fixture("open-meteo-forecast-multi-location.json"))],
    ["an error object with status 200", () => json({ error: true, reason: "Something" })],
    ["columns of different lengths", () => {
      const body = JSON.parse(fixture("open-meteo-forecast.json"));
      body.daily.temperature_2m_max.pop();
      return json(body);
    }],
    ["a date that is not a date", () => {
      const body = JSON.parse(fixture("open-meteo-forecast.json"));
      body.daily.time[3] = "2026-13-45";
      return json(body);
    }],
    ["no days at all", () => {
      const body = JSON.parse(fixture("open-meteo-forecast.json"));
      for (const key of Object.keys(body.daily)) body.daily[key] = [];
      return json(body);
    }],
  ])("treats %s as an outage and stores nothing", async (_label, respond) => {
    stubFetch(respond); // the backup is sent the same nonsense, and refuses it too
    const result = await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(result).toMatchObject({ ok: false, reason: "unavailable", lastGoodAt: null });
    expect((await peekCached("v2:forecast:daily:41.88,-87.63:America/Chicago:imperial"))?.data ?? null).toBeNull();
  });

  it("refuses an answer in the wrong units rather than showing Fahrenheit as Celsius", async () => {
    stubFetch(realForecast); // the capture is in °F
    const result = await getForecast(CHICAGO, { units: "metric", now: CAPTURED_AT });
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    if (!result.ok) expect(result.detail).toContain("answered in °F");
  });

  it("keeps gaps as null and gives an unknown weather code a neutral label", async () => {
    stubFetch(() => {
      const body = JSON.parse(fixture("open-meteo-forecast.json"));
      body.daily.weather_code[0] = 42; // not in the table
      body.daily.weather_code[1] = null;
      body.daily.temperature_2m_max[0] = null;
      body.daily.precipitation_probability_max[0] = null;
      return json(body);
    });
    const result = await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.days[0]).toMatchObject({ condition: { code: 42, label: "Unknown", sky: "unknown" }, high: null, low: 33.2, precipitationChance: null });
    expect(result.data.days[1].condition.sky).toBe("unknown");
  });

  it("says a place without coordinates or a real zone cannot be asked about, without a request", async () => {
    const stub = stubFetch(realForecast);
    for (const place of [
      { tz: "America/Chicago" },
      { lat: 41.9, tz: "America/Chicago" },
      { lat: 91, lon: 0, tz: "America/Chicago" },
      { lat: 0, lon: 181, tz: "America/Chicago" },
      { lat: Number.NaN, lon: 0, tz: "America/Chicago" },
      { lat: 41.9, lon: -87.6, tz: "Mars/Olympus_Mons" },
    ]) {
      expect(await getForecast(place, { units: "imperial", now: CAPTURED_AT })).toMatchObject({ ok: false, reason: "invalid_input" });
    }
    expect(stub.calls).toHaveLength(0);
  });

  it("never throws, whatever the network does", async () => {
    vi.stubGlobal("fetch", () => {
      throw "a bare string";
    });
    expect(await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT })).toMatchObject({ ok: false, reason: "unavailable" });
  });
});

describe("the order of play for the forecast", () => {
  const imperial = { units: "imperial" as const };

  it("1. answers from the stored copy while it is fresh, asking nobody", async () => {
    let up = true;
    const stub = network({ main: () => (up ? realForecast() : badGateway()), backup: () => (up ? realBackup() : badGateway()) });
    await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    up = false;
    const result = await getForecast(CHICAGO, { ...imperial, now: afterBackup(45 * MINUTE) });
    expect(result).toMatchObject({ ok: true, stale: false, fetchedAt: BACKUP_AT, data: { source: "open-meteo" } });
    expect(stub.calls).toHaveLength(1);
  });

  it("2. asks the main source when nothing fresh is stored, and leaves the backup alone", async () => {
    const stub = network({ main: realForecast, backup: realBackup });
    const result = await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    expect(result).toMatchObject({ ok: true, stale: false, fetchedAt: BACKUP_AT, data: { source: "open-meteo" } });
    if (result.ok) expect(result.data.days[0].date).toBe("2026-11-28"); // the capture's earlier days have passed
    expect(sentTo(stub, MAIN)).toBe(1);
    expect(sentTo(stub, BACKUP)).toBe(0);
  });

  it("3. turns to the backup when the main source says the day's allowance is used up", async () => {
    const stub = network({ main: DAILY_LIMIT, backup: realBackup });
    const result = await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    expect(result).toMatchObject({ ok: true, stale: false, fetchedAt: BACKUP_AT });
    if (!result.ok) return;
    expect(result.data).toMatchObject({ tz: "America/Chicago", units: "imperial", source: "met-norway" });
    expect(result.data.days.map((day) => day.date)).toEqual([
      "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07",
    ]);
    expect(result.data.days[0]).toEqual({
      date: "2026-11-28",
      condition: { code: 0, label: "Clear", sky: "clear" },
      high: 51.3,
      low: 40.3,
      precipitationChance: null,
      precipitation: 0,
      snowfall: null,
      windGust: null,
    });
    expect(result.data.days[1]).toMatchObject({ date: "2026-11-29", condition: { label: "Light rain", sky: "rain" }, high: 44.6, low: 32.9, precipitation: 0.24 });
    expect(sentTo(stub, MAIN)).toBe(1); // a 429 is never tried again
    expect(sentTo(stub, BACKUP)).toBe(1);
  });

  it.each<[string, () => Scripted]>([
    ["answers with a server error", badGateway],
    ["does not answer in time", () => "hang"],
    ["cannot be reached", () => "network-error"],
    ["serves an error page with status 200", () => html("<!DOCTYPE html><html><body>Maintenance</body></html>")],
    ["sends something that is not a forecast", () => json({ error: true, reason: "Something" })],
    ["refuses the request", () => json(fixture("open-meteo-error-forecast-days.json"), 400)],
  ])("3. turns to the backup when the main source %s", async (_label, main) => {
    HTTP_DEFAULTS.timeoutMs = 40;
    const stub = network({ main, backup: realBackup });
    const result = await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    expect(result).toMatchObject({ ok: true, stale: false, data: { source: "met-norway", days: { length: 10 } } });
    expect(sentTo(stub, MAIN)).toBe(1); // with a backup to turn to, the main source is not tried twice
    expect(sentTo(stub, BACKUP)).toBe(1);
  });

  it("4. gives the last good answer, marked stale, when neither source answers", async () => {
    let up = true;
    const stub = network({ main: () => (up ? realForecast() : badGateway()), backup: () => (up ? realBackup() : "network-error") });
    await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    up = false;
    const result = await getForecast(CHICAGO, { ...imperial, now: afterBackup(2 * HOUR) });
    expect(result).toMatchObject({ ok: true, stale: true, fetchedAt: BACKUP_AT, data: { source: "open-meteo" } });
    if (result.ok) expect(result.data.days[0]).toMatchObject({ date: "2026-11-28", high: 50.5, low: 39 }); // the main capture's own figures
    expect(sentTo(stub, MAIN)).toBe(2);
    expect(sentTo(stub, BACKUP)).toBe(1);
  });

  it("4. the last good answer can be the backup's, and says so", async () => {
    let up = true;
    network({ main: DAILY_LIMIT, backup: () => (up ? realBackup() : badGateway()) });
    await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    up = false;
    const result = await getForecast(CHICAGO, { ...imperial, now: afterBackup(3 * HOUR) });
    expect(result).toMatchObject({ ok: true, stale: true, fetchedAt: BACKUP_AT, data: { source: "met-norway" } });
    expect(await getForecast(CHICAGO, { ...imperial, now: afterBackup(13 * HOUR) })).toMatchObject({ ok: false, lastGoodAt: BACKUP_AT });
  });

  it("5. is a plain failure when neither source answers and nothing is stored", async () => {
    const stub = network({ main: () => html(fixture("nws-error-no-user-agent.html"), 403), backup: badGateway });
    const result = await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    expect(result).toEqual({
      ok: false,
      reason: "unavailable",
      detail: "Main source: api.open-meteo.com/v1/forecast: HTTP 403. Backup source: api.met.no/weatherapi/locationforecast/2.0/compact: HTTP 502",
      lastGoodAt: null,
    });
    expect(stub.calls).toHaveLength(2);
  });

  it("5. calls it a rate limit only when both sources say so", async () => {
    network({ main: DAILY_LIMIT, backup: () => json({}, 429) });
    expect(await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: false, reason: "rate_limited", lastGoodAt: null });
    // A minute later the cache is still inside its own short wait and no longer knows why: the pauses do.
    expect(await getForecast(CHICAGO, { ...imperial, now: afterBackup(MINUTE) })).toMatchObject({ ok: false, reason: "rate_limited" });

    await t.db.delete(schema.signalCache);
    network({ main: DAILY_LIMIT, backup: badGateway });
    expect(await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: false, reason: "unavailable" });
    expect(await getForecast(CHICAGO, { ...imperial, now: afterBackup(MINUTE) })).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("leaves a rate-limited main source alone until its allowance can have started again, while the backup keeps answering", async () => {
    let limited = true;
    const stub = network({ main: () => (limited ? DAILY_LIMIT() : realForecast()), backup: realBackup });
    expect(await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: true, data: { source: "met-norway" } });
    expect(sentTo(stub, MAIN)).toBe(1);

    // Another place, ten minutes later: nothing more goes to the main source, the backup answers.
    limited = false; // even if it would answer now, it is not asked: it said "tomorrow"
    expect(await getForecast(LISBON, { units: "metric", now: afterBackup(10 * MINUTE) })).toMatchObject({ ok: true, stale: false, data: { source: "met-norway", units: "metric" } });
    // The same place two hours later, its stored copy long out of date: still the backup.
    expect(await getForecast(CHICAGO, { ...imperial, now: afterBackup(2 * HOUR) })).toMatchObject({ ok: true, stale: false, data: { source: "met-norway" } });
    expect(await getCurrentConditions(CHICAGO, { ...imperial, now: afterBackup(2 * HOUR) })).toMatchObject({ ok: true, data: { source: "met-norway" } });
    expect(sentTo(stub, MAIN)).toBe(1);

    // Just after midnight UTC a daily count starts again, and so does the asking.
    const nextDay = new Date("2026-11-29T00:06:00Z");
    expect(await getForecast(CHICAGO, { ...imperial, now: nextDay })).toMatchObject({ ok: true, stale: false, fetchedAt: nextDay, data: { source: "open-meteo" } });
    expect(sentTo(stub, MAIN)).toBe(2);
  });

  it("leaves a failing main source alone for five minutes, for every place", async () => {
    let failing = true;
    const stub = network({ main: () => (failing ? badGateway() : realForecast()), backup: realBackup });
    expect(await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: true, data: { source: "met-norway" } });
    failing = false;
    expect(await getForecast(LISBON, { units: "metric", now: afterBackup(4 * MINUTE) })).toMatchObject({ ok: true, data: { source: "met-norway" } });
    expect(sentTo(stub, MAIN)).toBe(1);

    const lagos = { lat: 6.4541, lon: 3.3947, tz: "Africa/Lagos" };
    expect(await getForecast(lagos, { ...imperial, now: afterBackup(6 * MINUTE) })).toMatchObject({ ok: true, data: { source: "open-meteo" } });
    expect(sentTo(stub, MAIN)).toBe(2);
  });

  it("does not hold a request refused for one place against the others", async () => {
    const stub = network({
      main: () => json(fixture("open-meteo-error-forecast-days.json"), 400),
      backup: realBackup,
    });
    await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    await getForecast(LISBON, { ...imperial, now: afterBackup(MINUTE) });
    expect(sentTo(stub, MAIN)).toBe(2); // the main source was asked about Lisbon too
  });

  it("a rate-limited backup never stops the main source from being asked", async () => {
    let mainUp = false;
    const stub = network({ main: () => (mainUp ? realForecast() : badGateway()), backup: () => ({ status: 429, contentType: "text/plain", body: "Too many requests", headers: { "retry-after": "7200" } }) });
    expect(await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: false, reason: "unavailable" });
    expect(sentTo(stub, BACKUP)).toBe(1);

    // Ten minutes on the main source is back. It is asked, it answers, and the backup, still
    // waiting out its two hours, is not sent anything.
    mainUp = true;
    expect(await getForecast(CHICAGO, { ...imperial, now: afterBackup(10 * MINUTE) })).toMatchObject({ ok: true, stale: false, data: { source: "open-meteo" } });
    expect(await getForecast(LISBON, { ...imperial, now: afterBackup(11 * MINUTE) })).toMatchObject({ ok: true, data: { source: "open-meteo" } });
    expect(sentTo(stub, BACKUP)).toBe(1);

    // And while the backup waits, a main source that fails again has nobody behind it.
    mainUp = false;
    const lagos = { lat: 6.4541, lon: 3.3947, tz: "Africa/Lagos" };
    const alone = await getForecast(lagos, { ...imperial, now: afterBackup(30 * MINUTE) });
    expect(alone).toMatchObject({ ok: false, reason: "unavailable" });
    if (!alone.ok) expect(alone.detail).toBe("Main source: api.open-meteo.com/v1/forecast: HTTP 502. Backup source: MET Norway: waiting after a rate limit, nothing was sent");
    expect(sentTo(stub, BACKUP)).toBe(1);

    // After the two hours it is asked again.
    await getForecast(lagos, { ...imperial, now: afterBackup(2 * HOUR + 6 * MINUTE) });
    expect(sentTo(stub, BACKUP)).toBe(2);
  });

  it("keeps showing the last good forecast when both sources are rate-limited", async () => {
    let limited = false;
    stubFetch(() => (limited ? DAILY_LIMIT() : realForecast()));
    await getForecast(CHICAGO, { ...imperial, now: CAPTURED_AT });
    limited = true;
    expect(await getForecast(CHICAGO, { ...imperial, now: later(2 * HOUR) })).toMatchObject({ ok: true, stale: true, fetchedAt: CAPTURED_AT });
  });

  it("after both fail, asks neither again for five minutes", async () => {
    const stub = stubFetch(badGateway);
    await getForecast(CHICAGO, { ...imperial, now: CAPTURED_AT });
    expect(stub.calls).toHaveLength(2); // one each
    expect(await getForecast(CHICAGO, { ...imperial, now: later(4 * MINUTE) })).toMatchObject({ ok: false, reason: "unavailable" });
    expect(await getForecast(LISBON, { ...imperial, now: later(4 * MINUTE) })).toMatchObject({ ok: false, reason: "unavailable" });
    expect(stub.calls).toHaveLength(2);
    await getForecast(CHICAGO, { ...imperial, now: later(6 * MINUTE) });
    expect(stub.calls).toHaveLength(4);
  });
});

describe("getCurrentConditions", () => {
  it("reads the sky from the real capture", async () => {
    stubFetch(realForecast);
    const result = await getCurrentConditions(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(result).toEqual({
      ok: true,
      stale: false,
      fetchedAt: CAPTURED_AT,
      data: {
        tz: "America/Chicago",
        units: "imperial",
        source: "open-meteo",
        observedAt: "2026-11-26T00:00:00.000Z", // "2026-11-25T18:00" on Chicago's clocks
        condition: { code: 3, label: "Cloudy", sky: "cloudy" },
        isDay: false,
        temperature: 40.6,
        feelsLike: 29.6,
        cloudCover: null, // the capture did not ask for cloud cover
        precipitation: 0,
        windSpeed: 15.9,
      },
    });
  });

  it("asks for the seven things a sky needs, for one day, with instants as numbers", async () => {
    const stub = stubFetch(() =>
      json({
        timezone: "Europe/Lisbon",
        current_units: { time: "unixtime", temperature_2m: "°C", cloud_cover: "%" },
        current: { time: 1795651200, interval: 900, temperature_2m: 16.4, apparent_temperature: 15.1, weather_code: 61, cloud_cover: 88, precipitation: 0.4, wind_speed_10m: 21.3, is_day: 1 },
      }),
    );
    const result = await getCurrentConditions(LISBON, { units: "metric", now: CAPTURED_AT });
    expect(Object.fromEntries(stub.calls[0].url.searchParams)).toEqual({
      latitude: "38.73",
      longitude: "-9.15",
      current: "temperature_2m,apparent_temperature,weather_code,cloud_cover,precipitation,wind_speed_10m,is_day",
      timezone: "Europe/Lisbon",
      timeformat: "unixtime",
      forecast_days: "1",
      temperature_unit: "celsius",
      wind_speed_unit: "kmh",
      precipitation_unit: "mm",
    });
    expect(result).toMatchObject({
      ok: true,
      data: {
        source: "open-meteo",
        observedAt: new Date(1795651200 * 1000).toISOString(),
        condition: { code: 61, label: "Light rain", sky: "rain" },
        isDay: true,
        temperature: 16.4,
        feelsLike: 15.1,
        cloudCover: 88,
        precipitation: 0.4,
        windSpeed: 21.3,
      },
    });
  });

  it("is refreshed every fifteen minutes and kept apart from the daily forecast", async () => {
    const stub = stubFetch(realForecast);
    await getForecast(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    await getCurrentConditions(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(stub.calls).toHaveLength(2);
    await getCurrentConditions(CHICAGO, { units: "imperial", now: later(14 * MINUTE) });
    expect(stub.calls).toHaveLength(2);
    await getCurrentConditions(CHICAGO, { units: "imperial", now: later(16 * MINUTE) });
    expect(stub.calls).toHaveLength(3);
  });

  it("treats a missing temperature or an unreadable time as an outage", async () => {
    stubFetch(() => json({ current_units: { temperature_2m: "°F" }, current: { time: "2026-11-25T18:00", weather_code: 3, is_day: 0 } }));
    expect(await getCurrentConditions(CHICAGO, { units: "imperial", now: CAPTURED_AT })).toMatchObject({ ok: false, reason: "unavailable" });
    await t.db.delete(schema.signalCache);
    stubFetch(() => json({ current_units: { temperature_2m: "°F" }, current: { time: "half past six", temperature_2m: 40, weather_code: 3, is_day: 0 } }));
    const result = await getCurrentConditions(CHICAGO, { units: "imperial", now: CAPTURED_AT });
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    if (!result.ok) expect(result.detail).toContain("current time that cannot be read");
  });

  it("refuses a place without coordinates", async () => {
    expect(await getCurrentConditions({ tz: "America/Chicago" }, { units: "imperial", now: CAPTURED_AT })).toMatchObject({ ok: false, reason: "invalid_input" });
  });
});

describe("the order of play for the sky right now", () => {
  const imperial = { units: "imperial" as const };

  it("1 and 2. asks the main source, then answers from the stored reading for a quarter of an hour", async () => {
    let up = true;
    const stub = network({ main: () => (up ? realForecast() : badGateway()), backup: () => (up ? realBackup() : badGateway()) });
    expect(await getCurrentConditions(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: true, stale: false, data: { source: "open-meteo", temperature: 40.6 } });
    up = false;
    expect(await getCurrentConditions(CHICAGO, { ...imperial, now: afterBackup(14 * MINUTE) })).toMatchObject({ ok: true, stale: false, fetchedAt: BACKUP_AT });
    expect(stub.calls).toHaveLength(1);
  });

  it("3. reads the current hour from the backup when the main source is rate-limited", async () => {
    const stub = network({ main: DAILY_LIMIT, backup: realBackup });
    const result = await getCurrentConditions(CHICAGO, { ...imperial, now: BACKUP_AT });
    expect(result).toEqual({
      ok: true,
      stale: false,
      fetchedAt: BACKUP_AT,
      data: {
        tz: "America/Chicago",
        units: "imperial",
        source: "met-norway",
        observedAt: "2026-11-28T17:00:00.000Z", // the hour 11:31 falls in
        condition: { code: 0, label: "Clear", sky: "clear" },
        isDay: true,
        temperature: 47.5, // 8.6 °C
        feelsLike: null,
        cloudCover: 0,
        precipitation: 0,
        windSpeed: 11.9, // 5.3 m/s
      },
    });
    expect(sentTo(stub, MAIN)).toBe(1);
    expect(sentTo(stub, BACKUP)).toBe(1);
  });

  it("3. reads it in metric too, from the same document: one request serves the sky and the forecast in both unit systems", async () => {
    const stub = network({ main: DAILY_LIMIT, backup: realBackup });
    const metric = await getCurrentConditions(CHICAGO, { units: "metric", now: BACKUP_AT });
    expect(metric).toMatchObject({ ok: true, data: { source: "met-norway", temperature: 8.6, windSpeed: 19.1, precipitation: 0, cloudCover: 0 } });
    await getCurrentConditions(CHICAGO, { ...imperial, now: BACKUP_AT });
    await getForecast(CHICAGO, { ...imperial, now: BACKUP_AT });
    await getForecast(CHICAGO, { units: "metric", now: BACKUP_AT });
    expect(sentTo(stub, BACKUP)).toBe(1);
    expect(sentTo(stub, MAIN)).toBe(1); // paused after the first 429
  });

  it("3. turns to the backup when the main source fails, without trying it twice", async () => {
    const stub = network({ main: badGateway, backup: realBackup });
    expect(await getCurrentConditions(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: true, stale: false, data: { source: "met-norway" } });
    expect(sentTo(stub, MAIN)).toBe(1);
  });

  it("moves on through the backup's hours as time passes, asking again only when the service allows", async () => {
    let fresh = true;
    const stub = network({ main: DAILY_LIMIT, backup: () => (fresh ? realBackup() : { status: 304, headers: { expires: "Sat, 28 Nov 2026 19:15:00 GMT" } }) });
    await getCurrentConditions(CHICAGO, { ...imperial, now: BACKUP_AT });
    fresh = false;

    // 12:35 in Chicago: the stored reading is out of date, the document is too, so the service
    // is asked whether anything changed. Nothing did (304), and the 18:00Z hour is read from
    // the document already in hand.
    const nextHour = await getCurrentConditions(CHICAGO, { ...imperial, now: afterBackup(64 * MINUTE) });
    expect(nextHour).toMatchObject({ ok: true, stale: false, fetchedAt: afterBackup(64 * MINUTE), data: { source: "met-norway", observedAt: "2026-11-28T18:00:00.000Z", temperature: 49.3 } });
    expect(sentTo(stub, BACKUP)).toBe(2);
    expect(stub.calls[stub.calls.length - 1].headers.get("if-modified-since")).toBe("Sat, 28 Nov 2026 17:07:02 GMT");

    // 12:51: a new reading is due, but the service said not to ask before 19:15Z. Nothing is sent.
    await getCurrentConditions(CHICAGO, { ...imperial, now: afterBackup(80 * MINUTE) });
    expect(sentTo(stub, BACKUP)).toBe(2);
  });

  it("4. falls back to the last reading for two hours, then admits it does not know", async () => {
    let healthy = true;
    stubFetch(() => (healthy ? realForecast() : html("<html>Error</html>", 500)));
    await getCurrentConditions(CHICAGO, { ...imperial, now: CAPTURED_AT });
    healthy = false;
    expect(await getCurrentConditions(CHICAGO, { ...imperial, now: later(90 * MINUTE) })).toMatchObject({ ok: true, stale: true, fetchedAt: CAPTURED_AT, data: { source: "open-meteo" } });
    expect(await getCurrentConditions(CHICAGO, { ...imperial, now: later(3 * HOUR) })).toMatchObject({ ok: false, reason: "unavailable", lastGoodAt: CAPTURED_AT });
  });

  it("5. is a plain failure when neither source answers and nothing is stored", async () => {
    network({ main: badGateway, backup: () => "network-error" });
    const result = await getCurrentConditions(CHICAGO, { ...imperial, now: BACKUP_AT });
    expect(result).toMatchObject({ ok: false, reason: "unavailable", lastGoodAt: null });
    if (!result.ok) expect(result.detail).toBe("Main source: api.open-meteo.com/v1/forecast: HTTP 502. Backup source: api.met.no/weatherapi/locationforecast/2.0/compact: ECONNREFUSED");
  });

  it("5. says so when both are merely over their allowance", async () => {
    network({ main: DAILY_LIMIT, backup: () => json({}, 429) });
    expect(await getCurrentConditions(CHICAGO, { ...imperial, now: BACKUP_AT })).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(await getForecast(LISBON, { ...imperial, now: afterBackup(2 * MINUTE) })).toMatchObject({ ok: false, reason: "rate_limited" });
  });

  it("does not pass off a backup document with no reading for this hour as the sky right now", async () => {
    // The document starts on the 28th; at the main capture's moment (the 26th) it has no hour to read.
    network({ main: badGateway, backup: realBackup });
    const result = await getCurrentConditions(CHICAGO, { ...imperial, now: CAPTURED_AT });
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    if (!result.ok) expect(result.detail).toContain("MET Norway has no reading for this hour");
  });
});

describe("the forecast horizon", () => {
  const now = new Date("2026-11-27T18:00:00Z"); // the 27th in Chicago, already the 28th in Auckland

  it("ends fifteen days after local today", () => {
    expect(forecastHorizon(now, "America/Chicago")).toBe("2026-12-12");
    expect(forecastHorizon(now, "Pacific/Auckland")).toBe("2026-12-13");
  });

  it("says how much of a date range the forecast can cover", () => {
    const tz = "America/Chicago";
    expect(forecastCoverage("2026-11-27", "2026-12-12", tz, now)).toBe("all");
    expect(forecastCoverage("2026-12-01", "2026-12-05", tz, now)).toBe("all");
    expect(forecastCoverage("2026-12-10", "2026-12-20", tz, now)).toBe("some");
    expect(forecastCoverage("2026-11-20", "2026-11-30", tz, now)).toBe("some"); // began before today
    expect(forecastCoverage("2026-12-13", "2026-12-20", tz, now)).toBe("none");
    expect(forecastCoverage("2026-12-19", "2026-12-26", tz, now)).toBe("none");
    expect(forecastCoverage("2026-11-01", "2026-11-26", tz, now)).toBe("none"); // already over
  });

  it("goes by the days a forecast really holds when it is handed one", async () => {
    // The backup reaches about nine days, not sixteen.
    network({ main: DAILY_LIMIT, backup: realBackup });
    const result = await getForecast(CHICAGO, { units: "imperial", now: BACKUP_AT });
    if (!result.ok) throw new Error("expected the backup to answer");
    const tz = "America/Chicago";
    expect(forecastCoverage("2026-12-01", "2026-12-05", tz, BACKUP_AT, result.data)).toBe("all");
    expect(forecastCoverage("2026-12-05", "2026-12-07", tz, BACKUP_AT, result.data)).toBe("all");
    expect(forecastCoverage("2026-12-05", "2026-12-10", tz, BACKUP_AT, result.data)).toBe("some");
    expect(forecastCoverage("2026-12-08", "2026-12-10", tz, BACKUP_AT, result.data)).toBe("none");
    // By the calendar alone those dates would all count as covered.
    expect(forecastCoverage("2026-12-08", "2026-12-10", tz, BACKUP_AT)).toBe("all");
    expect(forecastCoverage("2026-12-01", "2026-12-05", tz, BACKUP_AT, { days: [] })).toBe("none");
  });
});

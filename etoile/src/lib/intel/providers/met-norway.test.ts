import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { peekCached } from "@/lib/cache";
import { HTTP_DEFAULTS, HttpError, userAgent } from "../http";
import { getMetNorwayDocument, isMetNorwayRateLimited, keepUntil, MET_NORWAY_COMPACT, metNorwayUrl, readCompact, type MetNorwayDocument } from "./met-norway";
import { sourcePause } from "./pause";
import { usablePoint, type UsablePoint } from "./shared";
import { fixture, html, json, stubFetch, type Scripted } from "./test-support";

// Fixtures: met-norway-compact-chicago.json and -tromso.json are real captures, byte for byte,
// taken 2026-11-28 at 17:31Z and 17:38Z. The headers below are the ones the Chicago answer
// came with. Error answers are written here from the service's documentation: none was seen.

let t: TestDb;
const original = { ...HTTP_DEFAULTS };
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(schema.signalCache);
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const point = (lat: number, lon: number, tz: string): UsablePoint => {
  const usable = usablePoint({ lat, lon, tz });
  if (!usable) throw new Error("not a usable point");
  return usable;
};
const CHICAGO = point(41.8781, -87.6298, "America/Chicago");
const TROMSO = point(69.6492, 18.9553, "Europe/Oslo");
const LISBON = point(38.7251, -9.1498, "Europe/Lisbon");

const NOW = new Date("2026-11-28T17:31:09Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (ms: number) => new Date(NOW.getTime() + ms);
const httpDate = (date: Date) => date.toUTCString();

const EXPIRES = "Sat, 28 Nov 2026 17:38:50 GMT";
const LAST_MODIFIED = "Sat, 28 Nov 2026 17:07:02 GMT";
const chicagoBody = () => fixture("met-norway-compact-chicago.json");
const good = (headers: Record<string, string> = { expires: EXPIRES, "last-modified": LAST_MODIFIED }, body = chicagoBody()): Scripted => ({
  status: 200,
  contentType: "application/json",
  body,
  headers,
});
const notModified = (expires: string): Scripted => ({ status: 304, headers: { expires } });
const failed = async (work: Promise<unknown>): Promise<HttpError> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof HttpError) return error;
    throw error;
  }
  throw new Error("expected the request to fail");
};

describe("asking MET Norway", () => {
  it("asks for the place with two decimals, as JSON, and says who is asking", async () => {
    const stub = stubFetch(() => good());
    await getMetNorwayDocument(CHICAGO, NOW);
    expect(stub.calls).toHaveLength(1);
    const call = stub.calls[0];
    expect(call.url.href).toBe("https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=41.88&lon=-87.63");
    expect(call.init.method).toBe("GET");
    expect(call.headers.get("accept")).toBe("application/json");
    expect(call.headers.get("user-agent")).toBe(userAgent());
    expect(call.headers.get("if-modified-since")).toBeNull(); // nothing in hand yet
    expect(call.init.cache).toBe("no-store");
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("carries the deployment's own name when one is configured", async () => {
    vi.stubEnv("LIVE_DATA_USER_AGENT", "Example Planner/2.0 (https://example.org; ops@example.org)");
    const stub = stubFetch(() => good());
    await getMetNorwayDocument(CHICAGO, NOW);
    expect(stub.calls[0].headers.get("user-agent")).toBe("Example Planner/2.0 (https://example.org; ops@example.org)");
  });

  it("says once, on a hosted server, when the app has not been given a name to introduce itself with", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch(() => good());
    // Not in development or under test: nothing is said.
    await getMetNorwayDocument(CHICAGO, NOW);
    expect(warn).not.toHaveBeenCalled();

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LIVE_DATA_USER_AGENT", "Example Planner/2.0 (https://example.org)");
    await getMetNorwayDocument(LISBON, NOW);
    expect(warn).not.toHaveBeenCalled(); // it has a name

    vi.stubEnv("LIVE_DATA_USER_AGENT", "");
    await getMetNorwayDocument(TROMSO, NOW);
    await getMetNorwayDocument(point(6.4541, 3.3947, "Africa/Lagos"), NOW);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("LIVE_DATA_USER_AGENT is not set");
  });

  it("never sends more than four decimals, wherever the place is", () => {
    expect(MET_NORWAY_COMPACT).toBe("https://api.met.no/weatherapi/locationforecast/2.0/compact");
    for (const [lat, lon] of [[41.87812345, -87.62987654], [-33.8688197, 151.2092955], [0.000049, -0.000049], [69.6492, 18.9553], [-89.99999, 179.99999], [5, 100]]) {
      const url = new URL(metNorwayUrl(point(lat, lon, "UTC")));
      expect(url.searchParams.get("lat")).toMatch(/^-?\d{1,2}\.\d{2}$/);
      expect(url.searchParams.get("lon")).toMatch(/^-?\d{1,3}\.\d{2}$/);
      expect([...url.searchParams.keys()]).toEqual(["lat", "lon"]);
    }
    expect(metNorwayUrl(point(0.000049, -0.000049, "UTC"))).toBe(`${MET_NORWAY_COMPACT}?lat=0.00&lon=0.00`); // never "-0.00"
  });

  it("keeps the document cut down to what the app reads", async () => {
    stubFetch(() => good());
    const document = await getMetNorwayDocument(CHICAGO, NOW);
    expect(document.fetchedAt).toBe("2026-11-28T17:31:09.000Z");
    expect(document.lastModified).toBe(LAST_MODIFIED);
    expect(document.updatedAt).toBe("2026-11-28T13:17:08.000Z");
    expect(document.steps).toHaveLength(89);
    expect(document.steps[0]).toEqual({
      time: "2026-11-28T17:00:00.000Z",
      temperature: 8.6,
      cloudCover: 0,
      windSpeed: 5.3,
      next1: { symbol: "clearsky_day", precipitation: 0 },
      next6: { symbol: "clearsky_day", precipitation: 0 },
      next12: { symbol: "partlycloudy_day" },
    });
    // The last step has an instant and nothing after it.
    expect(document.steps[88]).toEqual({ time: "2026-12-08T00:00:00.000Z", temperature: 4.9, cloudCover: 100, windSpeed: 1.2, next1: null, next6: null, next12: null });
    // Hourly at first, six-hourly from 2026-12-01T06:00Z.
    expect(document.steps.filter((step) => step.next1).length).toBe(61);
    expect(document.steps[61].time).toBe("2026-12-01T06:00:00.000Z");
    expect(document.steps[62].time).toBe("2026-12-01T12:00:00.000Z");

    const stored = await peekCached<MetNorwayDocument>("v1:met-norway:compact:41.88,-87.63");
    expect(stored?.data).toEqual(document);
    expect(JSON.stringify(document).length).toBeLessThan(20_000);
  });

  it("reads the Tromsø capture as well, polar-twilight symbols and all", async () => {
    const stub = stubFetch(() => good({}, fixture("met-norway-compact-tromso.json")));
    const document = await getMetNorwayDocument(TROMSO, NOW);
    expect(stub.calls[0].url.search).toBe("?lat=69.65&lon=18.96");
    expect(document.steps).toHaveLength(86);
    expect(document.steps.map((step) => step.next1?.symbol)).toContain("clearsky_polartwilight");
    expect(document.steps.map((step) => step.next6?.symbol)).toContain("lightsleetshowers_polartwilight");
  });
});

describe("respecting the service's caching rules", () => {
  it("does not ask again before the time in the Expires header", async () => {
    const stub = stubFetch(() => good({ expires: httpDate(at(31 * MINUTE)), "last-modified": LAST_MODIFIED }));
    const first = await getMetNorwayDocument(CHICAGO, NOW);
    expect(first.expiresAt).toBe(at(31 * MINUTE).toISOString().replace(/\.\d{3}Z$/, ".000Z"));
    for (const minutes of [1, 15, 30]) {
      expect(await getMetNorwayDocument(CHICAGO, at(minutes * MINUTE))).toEqual(first);
    }
    expect(stub.calls).toHaveLength(1);
    await getMetNorwayDocument(CHICAGO, at(32 * MINUTE));
    expect(stub.calls).toHaveLength(2);
  });

  it("waits ten minutes at least, a day at most, and half an hour when the header is missing or unreadable", () => {
    const iso = (date: Date) => date.toISOString();
    expect(iso(keepUntil(httpDate(at(31 * MINUTE)), NOW))).toBe("2026-11-28T18:02:09.000Z");
    expect(iso(keepUntil(EXPIRES, NOW))).toBe(iso(at(10 * MINUTE))); // the real header was under eight minutes away
    expect(iso(keepUntil(httpDate(at(-HOUR)), NOW))).toBe(iso(at(10 * MINUTE))); // already past
    expect(iso(keepUntil(httpDate(at(72 * HOUR)), NOW))).toBe(iso(at(24 * HOUR)));
    expect(iso(keepUntil(null, NOW))).toBe(iso(at(30 * MINUTE)));
    expect(iso(keepUntil("", NOW))).toBe(iso(at(30 * MINUTE)));
    expect(iso(keepUntil("soon", NOW))).toBe(iso(at(30 * MINUTE)));
  });

  it("asks again with If-Modified-Since, giving back the Last-Modified it received word for word", async () => {
    const stub = stubFetch(() => good());
    await getMetNorwayDocument(CHICAGO, NOW);
    await getMetNorwayDocument(CHICAGO, at(11 * MINUTE));
    expect(stub.calls).toHaveLength(2);
    expect(stub.calls[1].headers.get("if-modified-since")).toBe(LAST_MODIFIED);
    expect(stub.calls[1].url.href).toBe(stub.calls[0].url.href);
  });

  it("keeps the document it has on a 304, until the new Expires", async () => {
    let changed = true;
    const stub = stubFetch(() => (changed ? good() : notModified(httpDate(at(45 * MINUTE)))));
    const first = await getMetNorwayDocument(CHICAGO, NOW);
    changed = false;

    const second = await getMetNorwayDocument(CHICAGO, at(11 * MINUTE));
    expect(stub.calls).toHaveLength(2);
    expect(second.steps).toEqual(first.steps);
    expect(second.fetchedAt).toBe(first.fetchedAt); // the body is the one downloaded at 17:31
    expect(second.lastModified).toBe(LAST_MODIFIED);
    expect(second.expiresAt).toBe(at(45 * MINUTE).toISOString().replace(/\.\d{3}Z$/, ".000Z"));

    // Nothing more is sent until that time; then the same question again.
    await getMetNorwayDocument(CHICAGO, at(44 * MINUTE));
    expect(stub.calls).toHaveLength(2);
    await getMetNorwayDocument(CHICAGO, at(46 * MINUTE));
    expect(stub.calls).toHaveLength(3);
    expect(stub.calls[2].headers.get("if-modified-since")).toBe(LAST_MODIFIED);
  });

  it("asks again for a copy stored by a clock that was ahead, instead of handing it out until that day (finding P20)", async () => {
    // Someone looked at the page "as if it were Dec 20": the copy says it was fetched then.
    const DAY = 24 * HOUR;
    const later = at(22 * DAY);
    let changed = true;
    const stub = stubFetch(() => (changed ? good({ expires: httpDate(new Date(later.getTime() + 31 * MINUTE)), "last-modified": LAST_MODIFIED }) : notModified(httpDate(at(31 * MINUTE)))));
    const pretend = await getMetNorwayDocument(CHICAGO, later);
    expect(pretend.fetchedAt).toBe(later.toISOString());
    expect(stub.calls).toHaveLength(1);

    // Today it is not current, whatever its "until" says. The service answers 304: the same
    // forecast, now checked today, and not asked about again before the new Expires.
    changed = false;
    const today = await getMetNorwayDocument(CHICAGO, NOW);
    expect(stub.calls).toHaveLength(2);
    expect(today.steps).toEqual(pretend.steps);
    expect(today.fetchedAt).toBe(NOW.toISOString());
    expect((await peekCached<MetNorwayDocument>(`v1:met-norway:compact:${CHICAGO.text}`))?.fetchedAt).toEqual(NOW);
    await getMetNorwayDocument(CHICAGO, at(15 * MINUTE));
    expect(stub.calls).toHaveLength(2);
  });

  it("takes the new document, and its new Last-Modified, on a 200", async () => {
    let version = 1;
    stubFetch(() => {
      if (version === 1) return good();
      const body = JSON.parse(chicagoBody());
      body.properties.timeseries[0].data.instant.details.air_temperature = -3.5;
      return good({ expires: httpDate(at(50 * MINUTE)), "last-modified": "Sat, 28 Nov 2026 17:40:00 GMT" }, JSON.stringify(body));
    });
    await getMetNorwayDocument(CHICAGO, NOW);
    version = 2;
    const second = await getMetNorwayDocument(CHICAGO, at(11 * MINUTE));
    expect(second.steps[0].temperature).toBe(-3.5);
    expect(second.lastModified).toBe("Sat, 28 Nov 2026 17:40:00 GMT");
    expect(second.fetchedAt).toBe(at(11 * MINUTE).toISOString());
  });

  it("lets callers that arrive together share one request", async () => {
    const stub = stubFetch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return good();
    });
    const [a, b, c] = await Promise.all([getMetNorwayDocument(CHICAGO, NOW), getMetNorwayDocument(CHICAGO, NOW), getMetNorwayDocument(CHICAGO, NOW)]);
    expect(stub.calls).toHaveLength(1);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    // A different place is its own question.
    await getMetNorwayDocument(LISBON, NOW);
    expect(stub.calls).toHaveLength(2);
    expect(stub.calls[1].url.search).toBe("?lat=38.73&lon=-9.15");
  });

  it("never passes off a document past its time as current when the service fails", async () => {
    let up = true;
    stubFetch(() => (up ? good() : html("<html>Bad Gateway</html>", 502)));
    await getMetNorwayDocument(CHICAGO, NOW);
    up = false;
    const error = await failed(getMetNorwayDocument(CHICAGO, at(11 * MINUTE)));
    expect(error).toMatchObject({ kind: "status", status: 502 });
    // What is stored is untouched, ready for the next If-Modified-Since.
    expect((await peekCached<MetNorwayDocument>("v1:met-norway:compact:41.88,-87.63"))?.data?.lastModified).toBe(LAST_MODIFIED);
  });

  it("treats a 304 with nothing in hand as the mistake it is", async () => {
    stubFetch(() => notModified(EXPIRES));
    expect(await failed(getMetNorwayDocument(CHICAGO, NOW))).toMatchObject({ kind: "shape" });
  });

  it("logs, once, that the service says this version is being retired (203), and still uses the answer", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch(() => ({ ...(good() as object), status: 203 }));
    expect((await getMetNorwayDocument(CHICAGO, NOW)).steps).toHaveLength(89);
    await getMetNorwayDocument(LISBON, NOW);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("203");
  });
});

describe("when MET Norway does not answer well", () => {
  it("stands back for as long as a 429 asks, for every place, and sends nothing meanwhile", async () => {
    let limited = true;
    const stub = stubFetch(() => (limited ? { status: 429, contentType: "text/plain", body: "Too many requests", headers: { "retry-after": "1800" } } : good()));
    const error = await failed(getMetNorwayDocument(CHICAGO, NOW));
    expect(error).toMatchObject({ kind: "rate_limited", status: 429, retryAfterMs: 30 * MINUTE });
    expect(stub.calls).toHaveLength(1); // never tried twice
    expect(await isMetNorwayRateLimited(NOW)).toBe(true);
    expect(await sourcePause("met-norway", NOW)).toMatchObject({ kind: "rate_limited", until: at(30 * MINUTE) });

    limited = false;
    const waiting = await failed(getMetNorwayDocument(LISBON, at(29 * MINUTE)));
    expect(waiting).toMatchObject({ kind: "rate_limited", message: "MET Norway: waiting after a rate limit, nothing was sent" });
    expect(stub.calls).toHaveLength(1);

    expect((await getMetNorwayDocument(LISBON, at(31 * MINUTE))).steps).toHaveLength(89);
    expect(stub.calls).toHaveLength(2);
    expect(await isMetNorwayRateLimited(at(31 * MINUTE))).toBe(false);
  });

  it("waits an hour after a 429 that names no time, never less than a quarter of an hour and never more than six", async () => {
    const pausedFor = async (headers: Record<string, string>) => {
      await t.db.delete(schema.signalCache);
      stubFetch(() => ({ status: 429, body: "", headers }));
      await failed(getMetNorwayDocument(CHICAGO, NOW));
      const pause = await sourcePause("met-norway", NOW);
      return pause ? pause.until.getTime() - NOW.getTime() : null;
    };
    expect(await pausedFor({})).toBe(HOUR);
    expect(await pausedFor({ "retry-after": "5" })).toBe(15 * MINUTE);
    expect(await pausedFor({ "retry-after": "86400" })).toBe(6 * HOUR);
  });

  it("stands back for an hour when refused outright, and says what is probably missing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stub = stubFetch(() => html("<html><body>403 Forbidden</body></html>", 403));
    expect(await failed(getMetNorwayDocument(CHICAGO, NOW))).toMatchObject({ kind: "status", status: 403 });
    expect(log.mock.calls.flat().join(" ")).toContain("LIVE_DATA_USER_AGENT");
    expect(await sourcePause("met-norway", NOW)).toMatchObject({ kind: "failing", until: at(HOUR) });
    expect(await isMetNorwayRateLimited(NOW)).toBe(false);
    expect(await failed(getMetNorwayDocument(LISBON, at(59 * MINUTE)))).toMatchObject({ kind: "network", message: "MET Norway: left alone after a failure, nothing was sent" });
    expect(stub.calls).toHaveLength(1);
  });

  it.each<[string, () => Scripted, string]>([
    ["a server error", () => html("<html>Bad Gateway</html>", 502), "status"],
    ["no answer in time", () => "hang", "timeout"],
    ["a refused connection", () => "network-error", "network"],
    ["an error page served with status 200", () => html("<!DOCTYPE html><html><body>Maintenance</body></html>"), "content_type"],
  ])("after %s, asks once and leaves the service alone for five minutes", async (_label, respond, kind) => {
    HTTP_DEFAULTS.timeoutMs = 40;
    const stub = stubFetch(respond);
    expect(await failed(getMetNorwayDocument(CHICAGO, NOW))).toMatchObject({ kind });
    expect(stub.calls).toHaveLength(1);
    expect(await sourcePause("met-norway", NOW)).toMatchObject({ kind: "failing", until: at(5 * MINUTE) });
    await failed(getMetNorwayDocument(LISBON, at(4 * MINUTE)));
    expect(stub.calls).toHaveLength(1);
    await failed(getMetNorwayDocument(LISBON, at(6 * MINUTE)));
    expect(stub.calls).toHaveLength(2);
  });

  it.each<[string, () => Scripted, string]>([
    ["a place it will not answer for (422)", () => json({ error: "Unprocessable" }, 422), "status"],
    ["a request it calls bad (400)", () => html("<html>Bad Request</html>", 400), "status"],
    ["nothing for this place (204)", () => ({ status: 204, body: "" }), "malformed"],
    ["JSON cut off half way", () => json(chicagoBody().slice(0, 500)), "malformed"],
    ["JSON of another shape", () => json({ type: "Feature", properties: { timeseries: "none" } }), "shape"],
    ["a forecast with no steps", () => json({ properties: { meta: {}, timeseries: [] } }), "shape"],
  ])("does not hold %s against other places", async (_label, respond, kind) => {
    const stub = stubFetch((url) => (url.searchParams.get("lat") === "41.88" ? respond() : good()));
    expect(await failed(getMetNorwayDocument(CHICAGO, NOW))).toMatchObject({ kind });
    expect(await sourcePause("met-norway", NOW)).toBeNull();
    expect((await getMetNorwayDocument(LISBON, at(MINUTE))).steps).toHaveLength(89);
    expect(stub.calls).toHaveLength(2);
    expect((await peekCached("v1:met-norway:compact:41.88,-87.63"))?.data ?? null).toBeNull();
  });

  it("reports the time limit it applied: five seconds, or the shorter one in force", async () => {
    const limits = vi.spyOn(AbortSignal, "timeout");
    stubFetch(() => good());
    await getMetNorwayDocument(CHICAGO, NOW);
    expect(limits).toHaveBeenLastCalledWith(5_000);

    HTTP_DEFAULTS.timeoutMs = 40;
    stubFetch(() => "hang");
    const error = await failed(getMetNorwayDocument(LISBON, NOW));
    expect(error.message).toBe("api.met.no/weatherapi/locationforecast/2.0/compact: no answer within 40 ms");
  });

  it("keeps a person's coordinates out of every error message", async () => {
    for (const respond of [() => html("<html>Bad Gateway</html>", 502), () => "network-error" as const, () => json({ nope: true })]) {
      await t.db.delete(schema.signalCache);
      stubFetch(respond);
      const error = await failed(getMetNorwayDocument(CHICAGO, NOW));
      expect(error.message).not.toMatch(/41\.88|87\.63|lat=|lon=/);
    }
  });
});

describe("readCompact", () => {
  type Properties = { meta: { units: Record<string, string> }; timeseries: { time: string; data: Record<string, unknown> }[] };
  /** The real capture with one thing changed in its `properties`. */
  const read = (change: (body: Properties) => void) => {
    const whole = JSON.parse(chicagoBody()) as { properties: Properties };
    change(whole.properties);
    return readCompact(whole, { expires: null, lastModified: null }, NOW);
  };
  const shapeError = (work: () => unknown): string => {
    try {
      work();
    } catch (error) {
      if (error instanceof HttpError && error.kind === "shape") return error.message;
      throw error;
    }
    throw new Error("expected a shape error");
  };

  it("keeps gaps as null rather than inventing a zero", () => {
    const document = read((body) => {
      const first = body.timeseries[0].data as { instant: { details: Record<string, unknown> }; next_1_hours: { details: Record<string, unknown>; summary: Record<string, unknown> } };
      delete first.instant.details.cloud_area_fraction;
      first.instant.details.wind_speed = null;
      delete first.next_1_hours.details.precipitation_amount;
      delete first.next_1_hours.summary.symbol_code;
    });
    expect(document.steps[0]).toMatchObject({ temperature: 8.6, cloudCover: null, windSpeed: null, next1: { symbol: null, precipitation: null } });
    expect(document.lastModified).toBeNull();
    expect(document.expiresAt).toBe(at(30 * MINUTE).toISOString());
  });

  it("puts the steps in time order whatever order they came in", () => {
    const document = read((body) => body.timeseries.reverse());
    expect(document.steps[0].time).toBe("2026-11-28T17:00:00.000Z");
    expect(document.steps[88].time).toBe("2026-12-08T00:00:00.000Z");
  });

  it("refuses units other than the ones its arithmetic assumes", () => {
    expect(shapeError(() => read((body) => (body.meta.units.air_temperature = "fahrenheit")))).toBe("MET Norway answered air_temperature in fahrenheit, not celsius");
    expect(shapeError(() => read((body) => (body.meta.units.wind_speed = "knots")))).toContain("wind_speed in knots");
    expect(shapeError(() => read((body) => (body.meta.units.precipitation_amount = "inch")))).toContain("precipitation_amount in inch");
    // A unit it does not use may be anything.
    expect(read((body) => (body.meta.units.air_pressure_at_sea_level = "Pa")).steps).toHaveLength(89);
  });

  it("refuses a time that does not say it is UTC, and a forecast without a single temperature", () => {
    expect(shapeError(() => read((body) => (body.timeseries[3].time = "2026-11-28T20:00:00")))).toBe("MET Norway returned a time that cannot be read");
    expect(shapeError(() => read((body) => (body.timeseries[3].time = "tomorrow")))).toBe("MET Norway returned a time that cannot be read");
    expect(
      shapeError(() =>
        read((body) => {
          for (const entry of body.timeseries) delete (entry.data as { instant: { details: Record<string, unknown> } }).instant.details.air_temperature;
        }),
      ),
    ).toBe("MET Norway returned a forecast with no temperatures");
  });

  it("says where an unexpected shape went wrong, without the place", () => {
    expect(shapeError(() => readCompact({ properties: { timeseries: [{ time: "2026-11-28T17:00:00Z", data: {} }] } }, { expires: null, lastModified: null }, NOW))).toMatch(
      /^api\.met\.no: unexpected shape at properties\.timeseries\.0\.data\.instant/,
    );
    expect(shapeError(() => readCompact([], { expires: null, lastModified: null }, NOW))).toContain("(top level)");
  });
});

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import type { PlaceRef } from "@/lib/domain";
import { makeBooking, makeParty, makePerson, makePlan, makePlanData, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { addDays, diffDays } from "@/lib/time";
import type { Briefing } from "./briefing-types";
import { gatherBriefing, gatherSignals } from "./gather";
import { HTTP_DEFAULTS } from "./http";
import { fixture, json, stubFetch, xml, type FetchStub, type Scripted } from "./providers/test-support";

// The whole thing with a pretend network: the real providers, the real cache (a private
// in-memory database) and the real rules. Only fetch is scripted.

// A Thursday afternoon, 23 days before Saturday, December 19, 2026.
const NOW = new Date("2026-11-26T21:30:00Z");
const USER = { units: "imperial" as const };
const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };

let t: TestDb;
let example: PlanData;
const original = { ...HTTP_DEFAULTS };

beforeAll(async () => {
  t = await createTestDb();
  const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };
  const [user] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia Hartley", passwordHash: "x", home }).returning();
  const seeded = await seedExamplePlan({ id: user.id, home }, { now: NOW });
  example = (await findPlanData(user, seeded.planId!))!;
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(schema.signalCache);
  HTTP_DEFAULTS.retryDelayMs = 0;
  HTTP_DEFAULTS.retries = 0;
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A metric answer from the historical weather service for the dates asked: 24° / 12° C, rain on two days in nine. */
function archiveBody(url: URL): Scripted {
  const start = url.searchParams.get("start_date") ?? "";
  const days = diffDays(start, url.searchParams.get("end_date") ?? start) + 1;
  return json({
    daily_units: { time: "iso8601", temperature_2m_max: "°C", temperature_2m_min: "°C", precipitation_sum: "mm" },
    daily: {
      time: Array.from({ length: days }, (_, index) => addDays(start, index)),
      temperature_2m_max: Array.from({ length: days }, () => 24),
      temperature_2m_min: Array.from({ length: days }, () => 12),
      precipitation_sum: Array.from({ length: days }, (_, index) => (index === 0 || index === 4 ? 5 : 0)),
    },
  });
}

/** Every source answering the way its captured fixture does. */
function healthy(url: URL): Scripted {
  switch (url.host) {
    case "archive-api.open-meteo.com":
      return archiveBody(url);
    case "api.open-meteo.com":
      return json(fixture("open-meteo-forecast.json"));
    case "nasstatus.faa.gov":
      return json(fixture("faa-airport-events.2026-11-27.json"));
    case "api.weather.gov":
      return json(fixture("nws-alerts-point-empty.json"), 200, "application/geo+json");
    case "date.nager.at":
      return json(fixture("nager-v4-holidays-pt-2027.json"));
    case "travel.state.gov":
      return xml(fixture("state-advisories.trimmed.xml"));
    case "feeds.bbci.co.uk":
      return xml(fixture("bbc-news.xml"));
    case "skift.com":
      return xml(fixture("skift.xml"));
    case "wwwnc.cdc.gov":
      return xml(fixture("cdc-notices.xml"));
    default:
      return "network-error";
  }
}

const hosts = (stub: FetchStub) => [...new Set(stub.calls.map((call) => call.url.host))].sort();
const callsTo = (stub: FetchStub, host: string) => stub.calls.filter((call) => call.url.host === host).length;
const all = (briefing: Briefing) => briefing.sections.flatMap((section) => section.items);
const rules = (briefing: Briefing) => all(briefing).map((item) => item.ruleId);

describe("the example plan, 23 days out", () => {
  it("asks only for what matters this far out: typical weather and the headlines", async () => {
    const stub = stubFetch(healthy);
    const { asked, byPlan } = await gatherSignals(USER, [example], { now: NOW });
    expect(asked.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual(["news", "typical weather"]);
    expect(hosts(stub)).toEqual(["archive-api.open-meteo.com", "feeds.bbci.co.uk", "skift.com", "wwwnc.cdc.gov"]);
    // No forecast, no airport status, no weather alerts, no advisory, no holiday request.
    for (const host of ["api.open-meteo.com", "nasstatus.faa.gov", "api.weather.gov", "travel.state.gov", "date.nager.at"]) expect(callsTo(stub, host), host).toBe(0);
    const signals = byPlan.get(example.plan.id)!;
    expect(Object.keys(signals).sort()).toEqual(["news", "typicalWeather"]);
    expect(signals.typicalWeather).toMatchObject({ ok: true, data: { startDate: "2026-12-19", endDate: "2026-12-27", days: 9, typicalWetDays: 2 } });
  });

  it("builds the list, with typical weather now that the signal is there", async () => {
    stubFetch(healthy);
    const briefing = await gatherBriefing(USER, [example], { now: NOW });
    expect(rules(briefing).sort()).toEqual(["D1", "D11", "D18", "H2", "H6", "W1"]);
    const typical = all(briefing).find((item) => item.ruleId === "W1");
    expect(typical?.headline).toBe("Orlando in mid-December: typically 75° / 54°, rain on about 2 days in 9.");
    expect(briefing.unavailable).toEqual([]);
    expect(briefing.credits).toEqual([{ text: "Weather data by Open-Meteo.com", url: "https://open-meteo.com/" }]);
  });

  it("answers from the cache the second time: no new requests", async () => {
    const stub = stubFetch(healthy);
    await gatherBriefing(USER, [example], { now: NOW });
    const first = stub.calls.length;
    expect(first).toBeGreaterThan(0);
    await gatherBriefing(USER, [example], { now: new Date(NOW.getTime() + 60_000) });
    expect(stub.calls.length).toBe(first);
  });

  it("still works with every source down: the plan's own dates and the holiday rules speak", async () => {
    stubFetch(() => "network-error");
    const briefing = await gatherBriefing(USER, [example], { now: NOW });
    expect(rules(briefing).sort()).toEqual(["D1", "D11", "D18", "H2", "H6"]);
    expect(briefing.unavailable).toEqual(["News"]);
    const text = all(briefing).map((item) => `${item.headline} ${item.detail ?? ""}`).join("\n");
    expect(text).not.toMatch(/no (FAA )?delays|no alerts/i);
    expect(briefing.home.map((item) => item.ruleId)).toEqual(["D1", "D11"]);
  });

  it("goes on without a source that does not answer in time", async () => {
    HTTP_DEFAULTS.timeoutMs = 400;
    stubFetch(() => "hang");
    const started = Date.now();
    const briefing = await gatherBriefing(USER, [example], { now: NOW, timeLimitMs: 100 });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(rules(briefing).sort()).toEqual(["D1", "D11", "D18", "H2", "H6"]);
    expect(briefing.unavailable).toEqual(["News"]);
    // Let the abandoned requests reach their own time limit before the next test.
    await new Promise((resolve) => setTimeout(resolve, 600));
  });
});

describe("the example plan, the evening before everyone flies", () => {
  // 3 PM in Orlando on Friday, December 18: every outbound flight leaves within 24 hours.
  const EVE = new Date("2026-12-18T20:00:00Z");

  it("asks the FAA once for every airport, and for alerts and forecasts where the plan touches", async () => {
    const stub = stubFetch(healthy);
    const { asked } = await gatherSignals(USER, [example], { now: EVE });
    expect(asked.filter((line) => line.startsWith("airport status"))).toEqual(["airport status DEN,MCO,MSP,PDX,SEA"]);
    expect(callsTo(stub, "nasstatus.faa.gov")).toBe(1);
    // Orlando (which stands for MCO too) and the four airports people leave from or change at.
    expect(asked.filter((line) => line.startsWith("forecast")).length).toBe(5);
    expect(asked.filter((line) => line.startsWith("weather alerts")).length).toBe(5);
    expect(callsTo(stub, "api.weather.gov")).toBe(5);
    expect(callsTo(stub, "archive-api.open-meteo.com")).toBe(0);
  });

  it("with the FAA down, says status is unavailable and never 'no delays'", async () => {
    stubFetch((url) => (url.host === "nasstatus.faa.gov" ? "network-error" : healthy(url)));
    const briefing = await gatherBriefing(USER, [example], { now: EVE });
    expect(briefing.unavailable).toContain("Airport status");
    const airport = all(briefing).filter((item) => item.category === "airport" && item.confidence === "official");
    expect(airport.map((item) => [item.ruleId, item.headline])).toEqual([["A7", "Airport status is unavailable right now."]]);
    expect(all(briefing).some((item) => /no FAA delays/i.test(item.headline))).toBe(false);
  });

  it("with the FAA healthy, the answer is used", async () => {
    stubFetch(healthy);
    const briefing = await gatherBriefing(USER, [example], { now: EVE });
    expect(briefing.unavailable).not.toContain("Airport status");
    expect(all(briefing).some((item) => item.ruleId === "A7")).toBe(false);
  });
});

describe("several plans", () => {
  function trip(title: string, start: string, end: string): PlanData {
    const plan = makePlan({ title, destination: ORLANDO, origin: SEATTLE, startDate: start, endDate: end });
    const party = makeParty(plan.id, "Us", { origin: SEATTLE });
    const lydia = makePerson(party, "Lydia", { role: "organizer" });
    const flight = makeBooking(plan.id, "flight", { segments: [seg("AS 1054", "SEA", `${start}T10:25`, "MCO", `${start}T18:50`)] }, { personIds: [lydia.id] });
    return makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight] });
  }

  it("ask about a shared place once", async () => {
    const stub = stubFetch(healthy);
    const now = new Date("2026-11-26T18:00:00Z");
    // Both trips leave Seattle for Orlando on the 28th, and overlap there.
    const { asked, byPlan } = await gatherSignals(USER, [trip("First", "2026-11-28", "2026-12-01"), trip("Second", "2026-11-28", "2026-12-03")], { now });
    expect(asked.filter((line) => line.startsWith("forecast")).length).toBe(2); // Orlando and SEA, not four
    expect(callsTo(stub, "api.open-meteo.com")).toBe(2);
    expect(callsTo(stub, "nasstatus.faa.gov")).toBe(0); // the flights are two days off
    expect(asked.filter((line) => line === "news")).toHaveLength(1);
    expect(byPlan.size).toBe(2);
    for (const signals of byPlan.values()) expect(signals.forecasts?.map((entry) => entry.label)).toEqual(["Orlando", "SEA"]);
  });

  it("with no plans, asks for nothing and says what Heads up is for", async () => {
    const stub = stubFetch(healthy);
    const briefing = await gatherBriefing(USER, [], { now: NOW });
    expect(stub.calls).toEqual([]);
    expect(briefing.allClear?.detail).toMatch(/^Heads up watches/);
  });

  it("a plan that needs nothing costs nothing", async () => {
    const stub = stubFetch(healthy);
    const past = trip("Last month", "2026-10-10", "2026-10-14");
    const { asked, byPlan } = await gatherSignals(USER, [past], { now: NOW });
    expect(asked).toEqual([]);
    expect(stub.calls).toEqual([]);
    expect(byPlan.get(past.plan.id)).toEqual({});
  });
});

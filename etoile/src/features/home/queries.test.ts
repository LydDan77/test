import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
// The real Heads up queries, wrapped so one test can make them fail.
vi.mock("@/features/heads-up/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/heads-up/queries")>();
  return { ...actual, loadHomeHeadsUp: vi.fn(actual.loadHomeHeadsUp) };
});

import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { syncPlanClocks } from "@/features/clock/sync";
import { loadHeadsUp, loadHomeHeadsUp } from "@/features/heads-up/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { loadPlanView } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { HTTP_DEFAULTS } from "@/lib/intel/http";
import { json, stubFetch, type FetchStub } from "@/lib/intel/providers/test-support";
import type { ThingLeft } from "@/lib/readiness";
import { templateConfig } from "@/lib/templates";
import { HOME_CLOCKS_SHOWN, loadClockReadings, loadHomeBase, loadHomeHeadsUpPart, loadHomeView, loadNeedsYouCount, needsYouFrom, partOfDay, type HomeView, type NeedsYouItem } from "./queries";

// A Thursday afternoon in Minneapolis (3:30 PM), 23 days before the example plan starts.
// No live signals: every outside source is down.
const NOW = new Date("2026-11-26T21:30:00Z");
const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const original = { ...HTTP_DEFAULTS };

let t: TestDb;
let lydia: SessionUser;
let planId: string;
let fetched: FetchStub;
let home: HomeView;

function asSessionUser(row: User): SessionUser {
  const { passwordHash: _passwordHash, ...user } = row;
  void _passwordHash;
  return user;
}

async function addUser(email: string, name: string, more: Partial<typeof schema.users.$inferInsert> = {}): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME, homeAirportIata: "MSP", ...more }).returning();
  await t.db.insert(schema.clocks).values({ userId: row.id, place: HOME, isHome: true });
  return asSessionUser(row);
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  planId = (await seedExamplePlan(lydia, { now: NOW })).planId!;
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(schema.signalCache);
  HTTP_DEFAULTS.retries = 0;
  HTTP_DEFAULTS.retryDelayMs = 0;
  fetched = stubFetch(() => "network-error");
  vi.mocked(loadHomeHeadsUp).mockClear();
  home ??= await loadHomeView(lydia, { now: NOW });
  fetched.reset();
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
});

describe("Home with the example plan, 23 days out", () => {
  it("greets her by the clock at home", () => {
    expect(home.now).toBe(NOW);
    expect(home.greeting).toEqual({
      name: "Lydia Hartley",
      firstName: "Lydia",
      partOfDay: "afternoon",
      words: "Good afternoon, Lydia",
      today: "2026-11-26",
      dateText: "Thursday, November 26",
      tz: "America/Chicago",
    });
    expect(home.firstRun).toBeNull();
  });

  it("says the one thing that needs her, with its button", () => {
    expect(home.needsYou.count).toBe(1);
    expect(home.needsYou.sentence).toBe("Just one thing needs you: find the minivan.");
    expect(home.needsYou.action).toEqual({ label: "Find a minivan", href: `/plans/${planId}/car` });
    expect(home.needsYou.first).toMatchObject({ planId, planTitle: "Hartley Family Christmas", thing: { sentence: "Find the minivan.", detail: "Book by Dec 5. Holiday rentals sell out." } });
    expect(home.needsYou.items).toHaveLength(1);
    expect(home.needsYou.sentence).not.toMatch(/!|68|%/);
  });

  it("shows the next plan exactly as that plan's own hub does", async () => {
    const hub = await loadPlanView(lydia, planId, { now: NOW });
    expect(home.next).not.toBeNull();
    expect(home.next!.plan).toEqual(hub.plan);
    expect(home.next!.thingsLeft).toEqual(hub.thingsLeft);
    expect(home.next!.tools).toEqual(hub.tools);
    expect(home.next!.progress).toEqual(hub.progress);
    expect(home.next!.figure).toEqual(hub.figure);
    expect(home.next!.whosComing).toEqual(hub.whosComing);
    expect(home.next!.holiday).toEqual(hub.holiday);
    // The facts themselves.
    expect(home.next!.plan).toMatchObject({ title: "Hartley Family Christmas", countdown: "23 days to go", datesText: "Dec 19–27" });
    expect(home.next!.progress.score).toBe(68);
    // The box on its way is settled (a tick on its tile), so eight things are left, not nine.
    expect(home.next!.thingsLeft.headline).toBe("8 things left");
    expect(home.next!.thingsLeft.next).toBe(home.needsYou.first!.thing);
    expect(home.next!.tools.map((tool) => `${tool.label}: ${tool.state}`)).toEqual([
      "Flights: All 9 booked",
      "Stay: Booked: Lakeside house",
      "Car: Needs you",
      "Rides: Airport pickup planned",
      "Food: 2 deliveries set",
      "Send ahead: 1 box on its way, arrives Dec 21",
      "Who's coming: 7 of 9",
      "Schedule: 5 things planned",
      "Money: $4,642 so far",
      "Share page: Live",
    ]);
    expect(home.next!.tools.filter((tool) => tool.isNext).map((tool) => tool.tool)).toEqual(["car"]);
    // Home does not carry the plan's rows.
    expect(home.next).not.toHaveProperty("data");
    expect(home.alsoComingUp).toEqual([]);
    expect(home.morePlans).toBe(0);
  });

  it("puts the people from her plans on the clocks, and always has a sky to draw", () => {
    expect(home.clocks.map((clock) => [clock.name, clock.tz, clock.isHome, clock.plan?.title ?? null])).toEqual([
      ["Minneapolis", "America/Chicago", true, null],
      ["Orlando", "America/New_York", false, "Hartley Family Christmas"],
    ]);
    const [minneapolis, orlando] = home.clocks;
    expect(minneapolis).toMatchObject({ offset: null, dayRelation: null, time: { primary: "3:30 PM", secondary: "1530 CST" } });
    expect(minneapolis.who).toMatchObject({ line: "You and 4 others", why: "live_there", planId, from: null });
    expect(minneapolis.who!.names).toEqual(["You", "June", "Rob", "Theo", "Wes"]);
    expect(orlando).toMatchObject({ offset: { minutes: 60, label: "+1h" }, dayRelation: null, time: { primary: "4:30 PM", secondary: "1630 EST" } });
    expect(orlando.who).toMatchObject({ line: "All 9 of you, Dec 19", why: "going_there", planId, from: "2026-12-19" });
    expect(orlando.who!.names).toHaveLength(9);
    // No weather source answered: the estimate. Day or night by the sun, clear, and nothing measured.
    for (const clock of home.clocks) {
      expect(clock.sky).toMatchObject({ basis: "estimated", sky: "clear", isDay: true, conditions: null, asOf: null });
      expect(clock.reading).toMatchObject({ ok: false });
    }
  });

  it("carries the top Heads up notes, which say what the plan says", async () => {
    expect(home.headsUp.failed).toBe(false);
    expect(home.headsUp.items.map((item) => [item.ruleId, item.headline])).toEqual([
      ["D1", "Find the minivan."],
      ["D11", "Chris and Dana have not replied."],
    ]);
    const first = home.needsYou.first!.thing;
    expect(home.headsUp.items[0]).toMatchObject({ planId, headline: first.sentence, detail: first.detail, action: { label: first.actionLabel, href: first.target.href } });
    expect(home.headsUp).toMatchObject({ needsYouCount: 1, openCount: 5, allClear: null, unavailable: ["News"] });
    // The same list the Heads up tab builds, and the same count of what needs her.
    const tab = await loadHeadsUp(lydia, { now: NOW });
    expect(tab.home.map((item) => item.key)).toEqual(home.headsUp.items.map((item) => item.key));
    expect(tab.counts.needsYou).toBe(home.needsYou.count);
    expect(await loadNeedsYouCount(lydia, { now: NOW })).toBe(home.needsYou.count);
  });

  it("shows the next plan's page, with the same people as everywhere else", () => {
    expect(home.sharePage).toEqual({
      planId,
      name: "The family's page",
      manageHref: `/plans/${planId}/page`,
      slug: "hartley-christmas",
      path: "/hartley-christmas",
      title: "Hartley Family Christmas",
      status: "published",
      statusLabel: "Live",
      isLive: true,
      repliesOpen: true,
      replyDeadline: "2026-11-28",
      viewCount: 31,
      counts: { people: 9, yes: 7, maybe: 0, no: 0, noReply: 2 },
    });
    expect(home.sharePage!.counts.people).toBe(home.next!.whosComing.total);
    expect(home.sharePage!.counts.yes).toBe(home.next!.whosComing.coming);
    expect(home.sharePage!.statusLabel).toBe(home.next!.tools.find((tool) => tool.tool === "page")!.state);
    // Nothing of the organizer's own rows rides along with the page card.
    const card = JSON.stringify(home.sharePage);
    for (const secret of ["guestToken", "passcodeHash", "asGuest", "householdLinks"]) expect(card).not.toContain(secret);
  });

  it("hands nothing private to the page that is not hers to see", () => {
    // Home is the organizer's own screen, but it should not ship her whole plan to the browser.
    const everything = JSON.stringify(home);
    for (const secret of ["GH7K2M", "HA-4417K29", "Front door code", "heron-dock-22", "lydia.hartley@example.com", "612-555-0142", "passwordHash", "passcodeHash", "guestToken"]) {
      expect(everything, secret).not.toContain(secret);
    }
  });
});

describe("the sky behind a clock", () => {
  it("is the real reading when a weather source answers", async () => {
    vi.unstubAllGlobals();
    // The weather source answers with light snow and 27 degrees, read a minute ago; everything else is down.
    const asked = stubFetch((url) => {
      if (url.hostname !== "api.open-meteo.com" || !url.searchParams.has("current")) return "network-error";
      return json({
        latitude: Number(url.searchParams.get("latitude")),
        longitude: Number(url.searchParams.get("longitude")),
        timezone: url.searchParams.get("timezone"),
        current_units: { temperature_2m: "°F" },
        current: { time: Math.floor(NOW.getTime() / 1000) - 60, interval: 900, temperature_2m: 27.4, apparent_temperature: 19.1, is_day: 1, precipitation: 0, weather_code: 71, cloud_cover: 96, wind_speed_10m: 9.2 },
      });
    });
    const live = await loadHomeView(lydia, { now: NOW });
    expect(live.clocks.map((clock) => [clock.name, clock.sky.basis, clock.sky.sky, clock.sky.conditions?.temperature, clock.sky.conditions?.condition.label])).toEqual([
      ["Minneapolis", "live", "snow", 27.4, "Light snow"],
      ["Orlando", "live", "snow", 27.4, "Light snow"],
    ]);
    for (const clock of live.clocks) {
      expect(clock.reading).toMatchObject({ ok: true, stale: false, data: { units: "imperial", source: "open-meteo" } });
      // Day or night still follows the sun at the place, not the reading.
      expect(clock.sky.isDay).toBe(true);
    }
    // One question per clock, each for its own place, in her units.
    const weather = asked.calls.filter((call) => call.url.hostname === "api.open-meteo.com");
    expect(weather.map((call) => call.url.searchParams.get("timezone")).sort()).toEqual(["America/Chicago", "America/New_York"]);
    expect(weather.every((call) => call.url.searchParams.get("temperature_unit") === "fahrenheit")).toBe(true);
    // The rest of Home is unchanged by it.
    expect(live.needsYou).toEqual(home.needsYou);
  });

  it("asks no weather source when she turned the clocks' weather off, and still has a sky", async () => {
    const quiet = await loadHomeView({ ...lydia, clockShowsWeather: false }, { now: NOW });
    expect(fetched.calls.some((call) => /open-meteo|met\.no/.test(call.url.hostname) && call.url.searchParams.has("current"))).toBe(false);
    for (const clock of quiet.clocks) {
      expect(clock.reading).toBeNull();
      expect(clock.sky.basis).toBe("estimated");
    }
  });

  it("gives a clock with no coordinates, and any clock past the first four, the estimate", async () => {
    const many = await addUser("many.clocks@example.com", "Mo Clocks");
    const places = ["Tokyo|Asia/Tokyo", "London|Europe/London", "Sydney|Australia/Sydney", "Denver|America/Denver", "Lisbon|Europe/Lisbon"];
    await t.db.insert(schema.clocks).values(
      places.map((entry, index) => {
        const [name, tz] = entry.split("|");
        // Tokyo has no coordinates: it was typed, not picked from the search.
        return { userId: many.id, place: { kind: "city" as const, name, tz, ...(index === 0 ? {} : { lat: 10 + index, lon: 10 + index }) }, sortOrder: index + 1 };
      }),
    );
    const view = await loadHomeView(many, { now: NOW });
    expect(view.clocks.map((clock) => clock.name)).toEqual(["Minneapolis", "Tokyo", "London", "Sydney", "Denver", "Lisbon"]);
    expect(view.clocks[1]).toMatchObject({ reading: null, sky: { basis: "estimated" }, dayRelation: "Tomorrow", offset: { label: "+15h" }, who: null });
    expect(view.clocks.slice(HOME_CLOCKS_SHOWN).every((clock) => clock.reading === null && clock.sky.basis === "estimated")).toBe(true);
    expect(view.clocks.slice(0, HOME_CLOCKS_SHOWN).filter((clock) => clock.reading !== null).map((clock) => clock.name)).toEqual(["Minneapolis", "London", "Sydney"]);
    // No plans at all: nobody is linked to any place.
    expect(view.clocks.every((clock) => clock.who === null)).toBe(true);
  });
});

describe("more than one plan", () => {
  it("counts one thing per plan, names the most pressing first, and lists the others in a line each", async () => {
    const two = await addUser("two.plans@example.com", "Lydia Hartley");
    const exampleId = (await seedExamplePlan(two, { now: NOW })).planId!;
    const kinds = templateConfig({ template: "work", workMode: "event" }).kinds.on;
    const austin = { kind: "city" as const, name: "Austin", region: "Texas", countryCode: "US", lat: 30.26715, lon: -97.74306, tz: "America/Chicago" };
    const [kickoff] = await t.db
      .insert(schema.plans)
      .values({ ownerId: two.id, template: "work", workMode: "event", title: "Q1 Sales Kickoff", origin: HOME, destination: austin, tz: austin.tz, startDate: "2027-01-12", endDate: "2027-01-14", expectedPeople: 14, kindsInUse: kinds })
      .returning();
    const [someday] = await t.db.insert(schema.plans).values({ ownerId: two.id, template: "trip", title: "Somewhere warm", origin: HOME, tz: HOME.tz, kindsInUse: ["flight", "lodging"] }).returning();
    await syncPlanClocks(two, { now: NOW });

    const view = await loadHomeView(two, { now: NOW });
    expect(view.next!.plan.id).toBe(exampleId);
    expect(view.alsoComingUp.map((row) => [row.plan.title, row.plan.status, row.plan.countdown])).toEqual([
      ["Q1 Sales Kickoff", "upcoming", "47 days to go"],
      ["Somewhere warm", "draft", "No dates yet"],
    ]);
    for (const row of view.alsoComingUp) {
      expect(row.next).not.toBeNull();
      expect(row.stateLine).toBe(row.next!.sentence);
      expect(row.thingsLeftHeadline).toMatch(/^\d+ things? left$/);
      // Each row is that plan's own hub, said once.
      const hub = await loadPlanView(two, row.plan.id, { now: NOW });
      expect(row.next).toEqual(hub.thingsLeft.next);
      expect(row.thingsLeftHeadline).toBe(hub.thingsLeft.headline);
    }
    expect(view.needsYou.count).toBe(3);
    expect(view.needsYou.items.map((item) => item.planTitle)).toContain("Q1 Sales Kickoff");
    // The minivan is past its best day; nothing else is. It leads, and its plan is named.
    expect(view.needsYou.first).toMatchObject({ planId: exampleId, thing: { sentence: "Find the minivan." } });
    expect(view.needsYou.sentence).toBe("Three things need you. First, for Hartley Family Christmas: find the minivan.");
    expect(view.needsYou.action).toEqual({ label: "Find a minivan", href: `/plans/${exampleId}/car` });
    expect(await loadNeedsYouCount(two, { now: NOW })).toBe(3);
    // The share page on Home is the next plan's.
    expect(view.sharePage?.planId).toBe(exampleId);
    // Austin's clock came with the kickoff. Nobody is on its list yet, so nobody is named.
    expect(view.clocks.map((clock) => clock.name)).toEqual(["Minneapolis", "Orlando", "Austin"]);
    expect(view.clocks[2].who).toBeNull();

    await t.db.delete(schema.plans).where(eq(schema.plans.id, kickoff.id));
    await t.db.delete(schema.plans).where(eq(schema.plans.id, someday.id));
  });

  it("leaves finished and archived plans off Home", async () => {
    const tidy = await addUser("tidy@example.com", "Tess Tidy");
    const base = { ownerId: tidy.id, template: "trip" as const, origin: HOME, tz: HOME.tz };
    await t.db.insert(schema.plans).values([
      { ...base, title: "Last month", startDate: "2026-10-20", endDate: "2026-10-22" },
      { ...base, title: "Put away", startDate: "2026-12-01", endDate: "2026-12-03", archivedAt: NOW },
    ]);
    const view = await loadHomeView(tidy, { now: NOW });
    // She has plans, so this is not the first run; none of them is coming up.
    expect(view.firstRun).toBeNull();
    expect(view.next).toBeNull();
    expect(view.alsoComingUp).toEqual([]);
    expect(view.needsYou).toMatchObject({ count: 0, sentence: "Nothing needs you today.", first: null, action: null });
    expect(view.sharePage).toBeNull();
  });
});

describe("someone with no plans", () => {
  it("gets the first-run state: a greeting, her home clock, and one calm line", async () => {
    const fresh = await addUser("new.person@example.com", "Mae", { exampleState: "seeded" });
    const view = await loadHomeView(fresh, { now: new Date("2026-11-27T02:15:00Z") });
    expect(view.firstRun).toEqual({ canShowExample: false });
    expect(view.greeting).toMatchObject({ firstName: "Mae", partOfDay: "evening", words: "Good evening, Mae", dateText: "Thursday, November 26" });
    expect(view.needsYou).toEqual({ count: 0, sentence: "Nothing needs you today.", first: null, action: null, items: [] });
    expect(view.next).toBeNull();
    expect(view.alsoComingUp).toEqual([]);
    expect(view.sharePage).toBeNull();
    expect(view.clocks.map((clock) => [clock.name, clock.isHome, clock.who])).toEqual([["Minneapolis", true, null]]);
    // After sunset in Minneapolis: night, by the sun.
    expect(view.clocks[0].sky).toMatchObject({ basis: "estimated", isDay: false });
    expect(view.headsUp).toMatchObject({ failed: false, items: [], allClear: { headline: "All clear" }, unavailable: [] });
    expect(await loadNeedsYouCount(fresh, { now: NOW })).toBe(0);
  });

  it("can have the example back when she removed it", async () => {
    const gone = await addUser("removed.it@example.com", "Gwen", { exampleState: "removed" });
    expect((await loadHomeView(gone, { now: NOW })).firstRun).toEqual({ canShowExample: true });
  });
});

describe("when Heads up fails altogether", () => {
  it("Home is still whole, and says Heads up is not available", async () => {
    vi.mocked(loadHomeHeadsUp).mockRejectedValueOnce(new Error("every source is on fire"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const shaky = await loadHomeView(lydia, { now: NOW });
      expect(shaky.headsUp).toMatchObject({ failed: true, items: [], allClear: null, unavailable: ["Heads up"], needsYouCount: 0 });
      expect(shaky.needsYou).toEqual(home.needsYou);
      expect(shaky.next).toEqual(home.next);
      expect(shaky.clocks.map((clock) => clock.name)).toEqual(["Minneapolis", "Orlando"]);
      expect(errors).toHaveBeenCalledTimes(1);
    } finally {
      errors.mockRestore();
    }
  });
});

describe("Home in three pieces, so nothing waits on an outside source", () => {
  it("has the greeting, the plate and the clocks from the database alone", async () => {
    const base = await loadHomeBase(lydia, { now: NOW });
    // Not one request left the building.
    expect(fetched.calls).toEqual([]);
    expect(vi.mocked(loadHomeHeadsUp)).not.toHaveBeenCalled();
    expect(base).not.toHaveProperty("headsUp");
    expect(base.greeting).toEqual(home.greeting);
    expect(base.needsYou).toEqual(home.needsYou);
    expect(base.next).toEqual(home.next);
    expect(base.sharePage).toEqual(home.sharePage);
    // The clocks already say the time and who is there; their weather comes later.
    expect(base.clocks.map((clock) => [clock.name, clock.time.primary, clock.who?.line])).toEqual([
      ["Minneapolis", "3:30 PM", "You and 4 others"],
      ["Orlando", "4:30 PM", "All 9 of you, Dec 19"],
    ]);
    for (const clock of base.clocks) {
      expect(clock).not.toHaveProperty("sky");
      expect(clock).not.toHaveProperty("reading");
    }
  });

  it("adds up to the whole view: the base, the Heads up notes and the clocks' weather", async () => {
    const base = await loadHomeBase(lydia, { now: NOW });
    const [headsUp, readings] = await Promise.all([loadHomeHeadsUpPart(lydia, { now: NOW }), loadClockReadings(lydia, base.clocks, { now: NOW })]);
    expect(headsUp.items.map((item) => item.key)).toEqual(home.headsUp.items.map((item) => item.key));
    expect(headsUp).toMatchObject({ failed: false, needsYouCount: home.headsUp.needsYouCount, unavailable: home.headsUp.unavailable });
    expect(readings).toHaveLength(base.clocks.length);
    expect(readings).toEqual(home.clocks.map((clock) => clock.reading));
    const { headsUp: _headsUp, clocks, ...rest } = home;
    void _headsUp;
    const { clocks: baseClocks, ...baseRest } = base;
    expect(baseRest).toEqual(rest);
    expect(baseClocks).toEqual(clocks.map(({ sky: _sky, reading: _reading, ...clock }) => (void _sky, void _reading, clock)));
  });

  it("asks for no weather when she turned it off, and for none past the fourth clock", async () => {
    const base = await loadHomeBase(lydia, { now: NOW });
    expect(await loadClockReadings({ ...lydia, clockShowsWeather: false }, base.clocks, { now: NOW })).toEqual([null, null]);
    expect(fetched.calls).toEqual([]);
    const six = Array.from({ length: 6 }, () => base.clocks[0]);
    const readings = await loadClockReadings(lydia, six, { now: NOW });
    expect(readings.slice(HOME_CLOCKS_SHOWN)).toEqual([null, null]);
    expect(readings.slice(0, HOME_CLOCKS_SHOWN).every((reading) => reading !== null)).toBe(true);
  });

  it("says Heads up is not available when it fails, by itself", async () => {
    vi.mocked(loadHomeHeadsUp).mockRejectedValueOnce(new Error("down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await loadHomeHeadsUpPart(lydia, { now: NOW })).toMatchObject({ failed: true, items: [], allClear: null, unavailable: ["Heads up"] });
    } finally {
      errors.mockRestore();
    }
  });
});

describe("the example plan on Home", () => {
  it("is marked as the example, and as her only plan while it is", () => {
    expect(home.example).toEqual({ planId, href: `/plans/${planId}`, onlyPlan: true });
    expect(home.next!.plan.isExample).toBe(true);
    expect(home.keptCount).toBe(0);
  });

  it("is no longer her only plan once she has made one, and is not on Home once it is removed", async () => {
    const maker = await addUser("maker@example.com", "Mo Maker");
    const exampleId = (await seedExamplePlan(maker, { now: NOW })).planId!;
    const [own] = await t.db.insert(schema.plans).values({ ownerId: maker.id, template: "trip", title: "My own trip", origin: HOME, tz: HOME.tz }).returning();
    expect((await loadHomeBase(maker, { now: NOW })).example).toEqual({ planId: exampleId, href: `/plans/${exampleId}`, onlyPlan: false });
    await t.db.delete(schema.plans).where(eq(schema.plans.id, exampleId));
    const after = await loadHomeBase(maker, { now: NOW });
    expect(after.example).toBeNull();
    expect(after.next!.plan.id).toBe(own.id);
  });

  it("counts the trips that are over", async () => {
    const been = await addUser("been@example.com", "Bea Been");
    const base = { ownerId: been.id, template: "trip" as const, origin: HOME, tz: HOME.tz };
    await t.db.insert(schema.plans).values([
      { ...base, title: "Last month", startDate: "2026-10-20", endDate: "2026-10-22" },
      { ...base, title: "Last spring", startDate: "2026-04-02", endDate: "2026-04-05" },
      { ...base, title: "Put away", startDate: "2026-09-01", endDate: "2026-09-03", archivedAt: NOW },
    ]);
    const view = await loadHomeBase(been, { now: NOW });
    expect(view).toMatchObject({ keptCount: 2, firstRun: null, next: null, example: null, travelDay: null });
  });
});

describe("travel day", () => {
  // The example starts Sat Dec 19. 8:12 AM in Minneapolis that morning.
  const MORNING = new Date("2026-12-19T14:12:00Z");

  it("is not set on an ordinary day", () => {
    expect(home.travelDay).toBeNull();
  });

  it("is set on the day she sets out, for the plan that is next, with the time Heads up gives", async () => {
    const base = await loadHomeBase(lydia, { now: MORNING });
    expect(base.next!.plan).toMatchObject({ id: planId, status: "in_progress", countdown: "Today" });
    expect(base.travelDay).toMatchObject({
      plan: { id: planId, title: "Hartley Family Christmas" },
      direction: "there",
      dateText: "Sat Dec 19",
      leave: { label: "Leave home by", timeText: "8:40 AM", fromNow: "28 min from now" },
    });
    expect(base.travelDay!.figure).toEqual(base.next!.figure);
    expect(base.travelDay!.thingsLeft.headline).toBe(base.next!.thingsLeft.headline);
    // The Heads up tab says the same time, in words.
    const tab = await loadHeadsUp(lydia, { now: MORNING });
    const note = tab.sections.flatMap((section) => section.items).find((item) => item.ruleId === "A9");
    expect(note?.headline).toBe(`Leave by about ${base.travelDay!.leave!.timeText} for your 11:45 AM flight.`);
    // Nothing of her plan's private rows rides along.
    const everything = JSON.stringify(base);
    for (const secret of ["GH7K2M", "HA-4417K29", "Front door code", "heron-dock-22", "lydia.hartley@example.com", "612-555-0142", "guestToken"]) expect(everything, secret).not.toContain(secret);
  });

  it("is over the day after: Home is Home again, with the trip under way", async () => {
    const base = await loadHomeBase(lydia, { now: new Date("2026-12-20T15:00:00Z") });
    expect(base.travelDay).toBeNull();
    expect(base.next!.plan).toMatchObject({ id: planId, status: "in_progress", countdown: "Happening now" });
  });

  it("is only ever about her own plans", async () => {
    // Somebody else's example starts today; hers is 23 days out.
    const other = await addUser("other.traveler@example.com", "Otto Other");
    await seedExamplePlan(other, { now: new Date("2026-11-03T21:30:00Z") });
    expect((await loadHomeBase(other, { now: NOW })).travelDay).toMatchObject({ direction: "there", date: "2026-11-26" });
    expect((await loadHomeBase(lydia, { now: NOW })).travelDay).toBeNull();
  });
});

describe("the small pieces", () => {
  it("names the part of the day", () => {
    expect([0, 4, 5, 11, 12, 16, 17, 21, 22, 23].map(partOfDay)).toEqual(["night", "night", "morning", "morning", "afternoon", "afternoon", "evening", "evening", "night", "night"]);
  });

  it("writes Home's one sentence for every kind of thing", () => {
    const thing = (sentence: string, more: Partial<ThingLeft> = {}): ThingLeft => ({
      key: `k:${sentence}`,
      kind: "car",
      component: "car",
      sentence,
      detail: null,
      actionLabel: "Open it",
      target: { tool: "car", href: "/plans/p/car" },
      dueBy: null,
      urgency: 1,
      waiting: false,
      gain: 1,
      ...more,
    });
    const item = (planTitle: string, sentence: string, more: Partial<ThingLeft> = {}): NeedsYouItem => ({ planId: planTitle, planTitle, thing: thing(sentence, more) });

    expect(needsYouFrom([], 0).sentence).toBe("Nothing needs you today.");
    expect(needsYouFrom([], 3).sentence).toBe("Nothing needs you today.");
    // An instruction joins the sentence in lower case; a sentence about people keeps its names.
    expect(needsYouFrom([item("Christmas", "Find the minivan.")], 1).sentence).toBe("Just one thing needs you: find the minivan.");
    expect(needsYouFrom([item("Christmas", "Did you book the minivan?")], 1).sentence).toBe("Just one thing needs you: did you book the minivan?");
    expect(needsYouFrom([item("Christmas", "Chris and Dana have not replied.")], 1).sentence).toBe("Just one thing needs you: Chris and Dana have not replied.");
    expect(needsYouFrom([item("Christmas", "Find the minivan.")], 2).sentence).toBe("Just one thing needs you, for Christmas: find the minivan.");
    // The most pressing first, then the soonest due; the order given breaks a tie.
    const several = needsYouFrom(
      [
        item("Kickoff", "Book the flights.", { urgency: 1.5, dueBy: "2026-12-01" }),
        item("Christmas", "Find the minivan.", { urgency: 2, dueBy: "2026-12-05" }),
        item("Reunion", "Ruth lands Sat, Jun 5 with no ride.", { urgency: 1.5, dueBy: "2026-11-30" }),
      ],
      3,
    );
    expect(several.items.map((entry) => entry.planTitle)).toEqual(["Christmas", "Reunion", "Kickoff"]);
    expect(several.sentence).toBe("Three things need you. First, for Christmas: find the minivan.");
    expect(several.action).toEqual({ label: "Open it", href: "/plans/p/car" });
    expect(needsYouFrom(Array.from({ length: 14 }, (_, index) => item(`Plan ${index}`, "Plan the food.")), 14).sentence).toBe("14 things need you. First, for Plan 0: plan the food.");
    for (const text of [several.sentence, needsYouFrom([item("Christmas", "Find the minivan.")], 1).sentence]) expect(text).not.toMatch(/!/);
  });
});

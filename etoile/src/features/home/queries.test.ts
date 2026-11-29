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
import { emptyBookingDetails } from "@/lib/domain";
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

/**
 * The example's rows as a plan of her own: a real family Christmas, made on `made`, for an
 * account of its own. (The example is seeded and then it is simply hers.)
 */
async function realChristmas(email: string, made: Date): Promise<{ user: SessionUser; planId: string }> {
  const user = await addUser(email, "Lydia Hartley", { exampleState: "removed" });
  const id = (await seedExamplePlan(user, { now: made, restore: true })).planId!;
  await t.db.update(schema.plans).set({ isExample: false, title: "Family Christmas" }).where(eq(schema.plans.id, id));
  await syncPlanClocks(user, { now: made });
  return { user, planId: id };
}

describe("Home with only the example plan, 23 days out", () => {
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

  it("asks her for nothing: a made-up trip's things are never hers (decision 1, findings D1 and F2)", async () => {
    // The example is on the plate, and Home knows it is all she has.
    expect(home.example).toEqual({ planId, href: `/plans/${planId}`, onlyPlan: true });
    expect(home.next!.plan).toMatchObject({ id: planId, isExample: true });
    // Its minivan is the example's own next thing, on its own screens ...
    expect(home.next!.thingsLeft.next).toMatchObject({ sentence: "Find the minivan." });
    // ... and never something that "needs you": no sentence, no button, no badge.
    expect(home.needsYou).toEqual({ count: 0, sentence: "Nothing needs you today.", first: null, action: null, items: [] });
    expect(await loadNeedsYouCount(lydia, { now: NOW })).toBe(0);
    expect(home.travelDay).toBeNull();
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
    expect(home.next!.progress.score).toBe(84);
    // As drawn (finding D2): three things left, and most of the figure lit.
    expect(home.next!.thingsLeft.headline).toBe("3 things left");
    // Ten stars, seven lit, exactly as the trip is drawn.
    expect(home.next!.figure.stars).toHaveLength(10);
    expect(home.next!.figure.lit).toBe(7);
    expect(home.next!.figure.left).toBe(3);
    expect(home.next!.tools.map((tool) => `${tool.label}: ${tool.state}`)).toEqual([
      "Flights: All 9 booked",
      "Stay: Booked: Lakeside house",
      "Car: Needs you",
      "Rides: 3 rides set",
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

  it("says what the example's clock is for, without calling made-up people hers, and always has a sky to draw", () => {
    expect(home.clocks.map((clock) => [clock.name, clock.tz, clock.isHome, clock.plan?.title ?? null])).toEqual([
      ["Minneapolis", "America/Chicago", true, null],
      ["Orlando", "America/New_York", false, "Hartley Family Christmas"],
    ]);
    const [minneapolis, orlando] = home.clocks;
    expect(minneapolis).toMatchObject({ offset: null, dayRelation: null, time: { primary: "3:30 PM", secondary: "1530 CST" } });
    // The example's household "lives" in Minneapolis too, and it is not hers: nobody is named on her home clock.
    expect(minneapolis.who).toBeNull();
    expect(orlando).toMatchObject({ offset: { minutes: 60, label: "+1h" }, dayRelation: null, time: { primary: "4:30 PM", secondary: "1630 EST" } });
    // Not "All 9 of you": nobody she knows is going (decision 1).
    expect(orlando.who).toEqual({ line: "The example trip, Dec 19", names: [], why: "going_there", planId, from: "2026-12-19" });
    // No weather source answered: the estimate. Day or night by the sun, clear, and nothing measured.
    for (const clock of home.clocks) {
      expect(clock.sky).toMatchObject({ basis: "estimated", sky: "clear", isDay: true, conditions: null, asOf: null });
      expect(clock.reading).toMatchObject({ ok: false });
    }
  });

  it("carries the example's Heads up notes as the example's, and counts none of them", async () => {
    expect(home.headsUp.failed).toBe(false);
    // While it is her only plan its notes may be shown, each naming the trip and marked as the example.
    expect(home.headsUp.items.length).toBeGreaterThan(0);
    for (const item of home.headsUp.items) expect(item).toMatchObject({ planId, planTitle: "Hartley Family Christmas", example: true });
    expect(home.headsUp.items.every((item) => item.section !== "needs_you")).toBe(true);
    expect(home.headsUp).toMatchObject({ needsYouCount: 0, unavailable: ["News"] });
    // The same list the Heads up tab builds, and the same count of what needs her: none.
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
      slug: expect.stringMatching(/^hartley-christmas-[0-9a-z]{6}$/),
      path: expect.stringMatching(/^\/hartley-christmas-[0-9a-z]{6}$/),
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
    // Her own plans first: the example is sooner, and still it does not take the plate (decision 1).
    expect(view.next!.plan.id).toBe(kickoff.id);
    expect(view.example).toEqual({ planId: exampleId, href: `/plans/${exampleId}`, onlyPlan: false });
    expect(view.alsoComingUp.map((row) => [row.plan.title, row.plan.status, row.plan.countdown])).toEqual([
      ["Somewhere warm", "draft", "No dates yet"],
      ["Hartley Family Christmas", "upcoming", "23 days to go"],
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
    // Two things need her, one for each plan of her own. The example's minivan is not a third.
    expect(view.needsYou.count).toBe(2);
    expect(view.needsYou.items.map((item) => item.planTitle).sort()).toEqual(["Q1 Sales Kickoff", "Somewhere warm"]);
    expect(view.needsYou.items.some((item) => item.planId === exampleId)).toBe(false);
    expect(view.needsYou.sentence).toMatch(/^Two things need you\. First, for (Q1 Sales Kickoff|Somewhere warm): /);
    expect(view.needsYou.sentence).not.toMatch(/minivan|Hartley/);
    expect(view.needsYou.action!.href).not.toContain(exampleId);
    expect(await loadNeedsYouCount(two, { now: NOW })).toBe(2);
    // The same two the Heads up tab holds under "Needs you".
    expect((await loadHeadsUp(two, { now: NOW })).counts.needsYou).toBe(2);
    // The page on Home is the next plan's, and the kickoff (made here without one) has none:
    // the example's page is never shown in its place.
    expect(view.sharePage).toBeNull();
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
      ["Minneapolis", "3:30 PM", undefined],
      ["Orlando", "4:30 PM", "The example trip, Dec 19"],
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
  // Her family Christmas starts Sat Dec 19. 8:12 AM in Minneapolis that morning.
  const MORNING = new Date("2026-12-19T14:12:00Z");

  it("is not set on an ordinary day", () => {
    expect(home.travelDay).toBeNull();
  });

  it("is set on the day she sets out, for the plan that is next, with the time Heads up gives", async () => {
    const { user, planId: mine } = await realChristmas("travels@example.com", NOW);
    const base = await loadHomeBase(user, { now: MORNING });
    expect(base.next!.plan).toMatchObject({ id: mine, status: "in_progress", countdown: "Today" });
    expect(base.travelDay).toMatchObject({
      plan: { id: mine, title: "Family Christmas" },
      direction: "there",
      dateText: "Sat Dec 19",
      leave: { label: "Leave home by", timeText: "8:40 AM", fromNow: "28 min from now" },
    });
    expect(base.travelDay!.figure).toEqual(base.next!.figure);
    expect(base.travelDay!.thingsLeft.headline).toBe(base.next!.thingsLeft.headline);
    // The day is not for chores: its sentence does not count what is still open (finding D17).
    expect(base.travelDay!.sentence).toEqual({ lead: null, strong: "Here’s how today goes.", tail: null });
    // The Heads up tab says the same time, in words.
    const tab = await loadHeadsUp(user, { now: MORNING });
    const note = tab.sections.flatMap((section) => section.items).find((item) => item.ruleId === "A9");
    expect(note?.headline).toBe(`Leave by about ${base.travelDay!.leave!.timeText} for your 11:45 AM flight.`);
    // Nothing of her plan's private rows rides along.
    const everything = JSON.stringify(base);
    for (const secret of ["GH7K2M", "HA-4417K29", "Front door code", "heron-dock-22", "lydia.hartley@example.com", "612-555-0142", "guestToken"]) expect(everything, secret).not.toContain(secret);

    // The day after, Home is Home again, with the trip under way.
    const after = await loadHomeBase(user, { now: new Date("2026-12-20T15:00:00Z") });
    expect(after.travelDay).toBeNull();
    expect(after.next!.plan).toMatchObject({ id: mine, status: "in_progress", countdown: "Happening now" });
  });

  it("names her own people on the clocks of her own plans", async () => {
    const { user, planId: mine } = await realChristmas("clocks@example.com", NOW);
    const base = await loadHomeBase(user, { now: NOW });
    const [minneapolis, orlando] = base.clocks;
    expect(minneapolis.who).toMatchObject({ line: "You and 4 others", why: "live_there", planId: mine, from: null });
    expect(minneapolis.who!.names).toEqual(["You", "June", "Rob", "Theo", "Wes"]);
    expect(orlando.who).toMatchObject({ line: "All 9 of you, Dec 19", why: "going_there", planId: mine, from: "2026-12-19" });
    expect(orlando.who!.names).toHaveLength(9);
  });

  it("is only ever about her own plans", async () => {
    // Somebody else's trip starts today; hers is 23 days out.
    const { user: other } = await realChristmas("other.traveler@example.com", new Date("2026-11-03T21:30:00Z"));
    const theirs = await loadHomeBase(other, { now: new Date("2026-12-19T14:12:00Z") });
    expect(theirs.travelDay).toMatchObject({ direction: "there", date: "2026-12-19" });
    expect((await loadHomeBase(lydia, { now: NOW })).travelDay).toBeNull();
  });
});

describe("the example beside a plan of her own (decision 1)", () => {
  // A new account: the example (Dec 19 to 27) and, made the same day, her own get-together in
  // Duluth, Dec 17 to 22. The two overlap: the made-up trip's first day is day 3 of her own.
  let zoe: SessionUser;
  let exampleId: string;
  let mine: string;
  const duluth = { kind: "city" as const, name: "Duluth", region: "Minnesota", countryCode: "US", lat: 46.78667, lon: -92.10049, tz: "America/Chicago" };

  beforeAll(async () => {
    zoe = await addUser("zoe@example.com", "Zoë Lindqvist");
    exampleId = (await seedExamplePlan(zoe, { now: NOW })).planId!;
    const kinds = templateConfig({ template: "family_event" }).kinds.on;
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: zoe.id, template: "family_event", title: "Grandma June’s 80th", origin: HOME, destination: duluth, tz: duluth.tz, startDate: "2026-12-17", endDate: "2026-12-22", expectedPeople: 6, kindsInUse: kinds })
      .returning();
    mine = plan.id;
    const [party] = await t.db.insert(schema.parties).values({ planId: mine, name: "Lindqvist household", origin: HOME }).returning();
    await t.db.insert(schema.people).values({ planId: mine, partyId: party.id, name: "Zoë Lindqvist", role: "organizer", rsvpStatus: "yes" });
    await t.db.insert(schema.bookings).values(kinds.map((kind) => ({ planId: mine, kind, status: "needed" as const, title: kind, details: emptyBookingDetails(kind) })));
    await syncPlanClocks(zoe, { now: NOW });
  });

  it("three weeks out: the plate, the sentence, the count and the badge are her own plan's", async () => {
    const view = await loadHomeBase(zoe, { now: NOW });
    expect(view.next!.plan).toMatchObject({ id: mine, title: "Grandma June’s 80th", isExample: false });
    expect(view.example).toEqual({ planId: exampleId, href: `/plans/${exampleId}`, onlyPlan: false });
    expect(view.alsoComingUp.map((row) => row.plan.id)).toEqual([exampleId]);
    // One thing needs her, and it is hers. The example's minivan is neither counted nor named.
    expect(view.needsYou.count).toBe(1);
    expect(view.needsYou.first).toMatchObject({ planId: mine, planTitle: "Grandma June’s 80th" });
    expect(view.needsYou.sentence).toMatch(/^Just one thing needs you: /);
    expect(view.needsYou.sentence).not.toMatch(/minivan|Hartley/);
    expect(view.needsYou.action!.href).toContain(mine);
    expect(await loadNeedsYouCount(zoe, { now: NOW })).toBe(1);
    expect((await loadHeadsUp(zoe, { now: NOW })).counts.needsYou).toBe(1);
    // Her plan was made here without a page: the example's is never shown in its place.
    expect(view.sharePage).toBeNull();
  });

  it("on the made-up trip's first day, Home is about her own get-together, never the example's Travel day (finding F1)", async () => {
    // Sat Dec 19, noon in Duluth: day 3 of 6 of her own; the example's flights would leave today.
    const view = await loadHomeBase(zoe, { now: new Date("2026-12-19T18:00:00Z") });
    expect(view.travelDay).toBeNull();
    expect(view.next!.plan).toMatchObject({ id: mine, status: "in_progress", countdown: "Happening now" });
    // The example has put itself away: it is on neither the plate nor the list, and counts nowhere.
    expect(view.example).toBeNull();
    expect(view.alsoComingUp).toEqual([]);
    expect(view.needsYou.items.every((item) => item.planId === mine)).toBe(true);
    expect(JSON.stringify(view.needsYou)).not.toMatch(/Hartley|minivan/);
    expect(await loadNeedsYouCount(zoe, { now: new Date("2026-12-19T18:00:00Z") })).toBe(view.needsYou.count);
  });

  it("on her own first and last days Home is her Travel day, and the day after it is her trip that is over", async () => {
    // Her own plan has no flights: its first and last days are its travel days.
    const first = await loadHomeBase(zoe, { now: new Date("2026-12-17T15:00:00Z") });
    expect(first.travelDay).toMatchObject({ plan: { id: mine }, direction: "there", date: "2026-12-17" });
    const last = await loadHomeBase(zoe, { now: new Date("2026-12-22T15:00:00Z") });
    expect(last.travelDay).toMatchObject({ plan: { id: mine }, direction: "home", date: "2026-12-22" });

    // Dec 23: her trip is over (one kept), and the example, mid-"trip", is still nowhere on Home.
    const after = await loadHomeBase(zoe, { now: new Date("2026-12-23T18:00:00Z") });
    expect(after).toMatchObject({ travelDay: null, next: null, example: null, keptCount: 1, firstRun: null });
    expect(after.needsYou.count).toBe(0);
    // And when the example's own dates are long past, it is still not "finished": nothing of it is kept.
    const later = await loadHomeBase(zoe, { now: new Date("2027-02-01T18:00:00Z") });
    expect(later.keptCount).toBe(1);
    expect(later.example).toBeNull();
  });

  it("the example alone never becomes Travel day, under way or finished", async () => {
    for (const moment of ["2026-12-18T23:00:00Z", "2026-12-19T14:12:00Z", "2026-12-24T18:00:00Z", "2026-12-27T12:00:00Z", "2027-01-05T12:00:00Z"]) {
      const view = await loadHomeBase(lydia, { now: new Date(moment) });
      expect(view.travelDay, moment).toBeNull();
      expect(view.keptCount, moment).toBe(0);
      expect(view.needsYou.count, moment).toBe(0);
      if (moment > "2026-12-19") expect(view.next, moment).toBeNull();
    }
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

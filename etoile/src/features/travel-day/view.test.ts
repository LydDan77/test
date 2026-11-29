import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import type { SessionUser } from "@/lib/auth";
import { parseBookingDetails, type PlaceRef } from "@/lib/domain";
import { leaveByRule, planFacts } from "@/lib/intel/rules";
import { airportByIata } from "@/lib/places";
import type { PlanData } from "@/lib/plan-data";
import { zonedToUtc } from "@/lib/time";
import { travelDayFrom, type TravelDayView } from "./view";

// The example plan, made on Thu Nov 26, 2026: it starts Sat Dec 19 and ends Sun Dec 27.
// Lydia's household flies DL 1482 MSP 11:45 AM to MCO 4:00 PM; Portland lands 6:20 PM (through
// Denver) and Seattle 6:50 PM; pizza is booked for 8:00 PM; groceries are planned for 6:00 PM.
const MADE = new Date("2026-11-26T21:30:00Z");
const MINNEAPOLIS = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const CT = "America/Chicago";
const ET = "America/New_York";
/** A moment on the clocks at home (Minneapolis). */
const atHome = (local: string) => zonedToUtc(local, CT);
const inOrlando = (local: string) => zonedToUtc(local, ET);

let t: TestDb;
let lydia: SessionUser;
let example: PlanData;

function asSessionUser(row: User): SessionUser {
  const { passwordHash: _passwordHash, ...user } = row;
  void _passwordHash;
  return user;
}

async function addUser(email: string, name: string): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: MINNEAPOLIS, homeAirportIata: "MSP" }).returning();
  return asSessionUser(row);
}

/** The example's rows as the example itself: a demonstration, which never has a travel day (decision 1). */
let madeUp: PlanData;

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  const planId = (await seedExamplePlan(lydia, { now: MADE })).planId!;
  madeUp = (await findPlanData(lydia, planId))!;
  // The same trip as a plan of her own: every row the example has, and it is really hers.
  await t.db.update(schema.plans).set({ isExample: false }).where(eq(schema.plans.id, planId));
  example = (await findPlanData(lydia, planId))!;
});
afterAll(() => t.close());

const day = (now: Date): TravelDayView => {
  const view = travelDayFrom(example, lydia, now);
  if (!view) throw new Error(`not a travel day at ${now.toISOString()}`);
  return view;
};

describe("the made-up example", () => {
  it("never has a travel day: not when it starts, not during it, not on its last day (decision 1, finding F1)", () => {
    expect(madeUp.plan.isExample).toBe(true);
    for (const moment of [atHome("2026-12-18T21:00"), atHome("2026-12-19T08:12"), inOrlando("2026-12-19T23:00"), inOrlando("2026-12-24T12:00"), inOrlando("2026-12-27T07:00")]) {
      expect(travelDayFrom(madeUp, lydia, moment), moment.toISOString()).toBeNull();
    }
    // The very same rows as a plan of her own do have one.
    expect(travelDayFrom(example, lydia, atHome("2026-12-19T08:12"))).not.toBeNull();
  });
});

describe("which days are travel days", () => {
  it("is not one 23 days out, nor the day before, nor the day after she arrives", () => {
    expect(travelDayFrom(example, lydia, MADE)).toBeNull();
    expect(travelDayFrom(example, lydia, atHome("2026-12-18T21:00"))).toBeNull();
    expect(travelDayFrom(example, lydia, inOrlando("2026-12-20T09:00"))).toBeNull();
    expect(travelDayFrom(example, lydia, inOrlando("2026-12-24T12:00"))).toBeNull();
  });

  it("is one on the day she flies out and on the day she flies home, and never after the plan is over", () => {
    expect(day(atHome("2026-12-19T00:30"))).toMatchObject({ direction: "there", date: "2026-12-19", dateText: "Sat Dec 19" });
    expect(day(inOrlando("2026-12-19T23:00"))).toMatchObject({ direction: "there", date: "2026-12-19" });
    expect(day(inOrlando("2026-12-27T07:00"))).toMatchObject({ direction: "home", date: "2026-12-27", dateText: "Sun Dec 27" });
    expect(travelDayFrom(example, lydia, atHome("2026-12-28T09:00"))).toBeNull();
  });
});

describe("the morning she leaves", () => {
  const NOW = atHome("2026-12-19T08:12");

  it("says when to leave home, exactly as Heads up says it, with the reason and what to tell everyone", () => {
    const { leave, sentence, thingsLeft } = day(NOW);
    expect(leave).toMatchObject({
      label: "Leave home by",
      at: { at: "2026-12-19T14:40:00.000Z", tz: CT },
      timeText: "8:40 AM",
      fromNow: "28 min from now",
      reason: "For your 11:45 AM flight: 2 hours 30 minutes at the airport, 30 minutes' drive, 5 minutes to spare.",
      directions: { label: "Get directions" },
      tell: {
        // the time as it is written everywhere else, AM included (finding A19)
        label: "Tell everyone: 8:40 AM",
        title: "Hartley Family Christmas",
        text: "We’re leaving home at 8:40 AM for our 11:45 AM flight (DL 1482). We land in Orlando at 4:00 PM.",
        // the family's page is live: the message carries its address
        path: `/${example.site!.slug}`,
      },
    });
    expect(leave!.directions!.href).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);
    // The same time the Heads up note gives: one arithmetic, said twice.
    const [note] = leaveByRule(planFacts(example, { now: NOW, viewer: lydia, airports: airportByIata }));
    expect(note.headline).toBe("Leave by about 8:40 AM for your 11:45 AM flight.");
    expect(note.affects?.at).toEqual(leave!.at);
    // Three things are still open. The day is not for chores: the sentence does not count them
    // (findings D17 and A19); the trip's own screen does.
    expect(thingsLeft).toEqual({ headline: "3 things left", count: 3 });
    expect(sentence).toEqual({ lead: null, strong: "Here’s how today goes.", tail: null });
  });

  it("lists today's stops in order, each with where it goes, and puts the line for now first", () => {
    const { stops, nowIndex, nowLine } = day(NOW);
    const planHref = `/plans/${example.plan.id}`;
    expect(stops.map((stop) => [stop.kind, stop.title, stop.sub, stop.at.tz])).toEqual([
      ["takeoff", "Fly to Orlando", "Delta Air Lines 1482 · MSP to MCO", CT],
      ["landing", "Land in Orlando", "3:00 PM at home.", ET],
      ["check_in", "Lakeside house", "Check in any time from then. 8 nights.", ET],
      ["meal", "Groceries from Publix", "For 9 people.", ET],
      // Rob is one of her household, and he drives the evening run back to the airport.
      ["ride", "Rob drives from MCO to Lakeside house", null, ET],
    ]);
    // A flight opens its live status on another site; everything else opens its own tool.
    expect(stops[0]).toMatchObject({ external: true, href: "https://www.flightaware.com/live/flight/DAL1482", live: "Live status on FlightAware", past: false });
    expect(stops.slice(1).map((stop) => [stop.external, stop.href])).toEqual([
      [false, `${planHref}/flights`],
      [false, `${planHref}/stay`],
      [false, `${planHref}/food`],
      [false, `${planHref}/rides`],
    ]);
    expect(stops[1].note).toBe("Orlando time from here on");
    // The groceries are only planned: the stop says so.
    expect(stops[3].open).toBe("Planned, not booked yet");
    expect(stops[2].open).toBeNull();
    expect(nowIndex).toBe(0);
    expect(nowLine).toEqual({ tz: CT, words: "You’re at home." });
  });

  it("says who is where, her own household first, from booked times only", () => {
    const { whosWhere } = day(NOW);
    expect(whosWhere).toMatchObject({ title: "Who’s where", note: "9 coming", href: `/plans/${example.plan.id}/people` });
    expect(whosWhere.sentence).toBe("You are first to land, at 4:00 PM. Ruth and Walt are last, at 6:50 PM.");
    expect(whosWhere.rows.map((row) => [row.names, row.kind, row.words, row.asOf])).toEqual([
      ["You, Rob, Theo, June and Wes", "wait", "At home. Leaving 8:40 AM", null],
      ["Dana and Chris", "wait", "Flies from Portland at 8:05 AM", null],
      ["Ruth and Walt", "wait", "Flies from Seattle at 10:25 AM", null],
    ]);
    // The organizer leads her own row's initials.
    expect(whosWhere.rows[0].people.map((person) => person.name)).toEqual(["Lydia Hartley", "Rob Hartley", "Theo Hartley", "June Hartley", "Wes Hartley"]);
  });

  it("has tonight's dinner, and who will be there for it", () => {
    expect(day(NOW).tonight).toEqual([
      {
        key: expect.stringMatching(/^booking:.+:meal$/),
        kind: "meal",
        title: "Pizza night, 8:00 PM",
        sub: "Food from Dockside Pizza Co. For 9 people. All 9 of you should be there by then.",
        action: { label: "See the order", href: `/plans/${example.plan.id}/food` },
      },
    ]);
  });

  it("carries nothing private", () => {
    const everything = JSON.stringify(day(NOW));
    for (const secret of ["GH7K2M", "KXLPQD", "HA-4417K29", "DP-20417", "4417", "heron-dock-22", "lydia.hartley@example.com", "612-555-0142", "guestToken", "privateNotes", "booster seat"]) {
      expect(everything, secret).not.toContain(secret);
    }
  });
});

describe("as the day goes on", () => {
  it("counts down to leaving, and stops saying she is at home once it is time", () => {
    expect(day(atHome("2026-12-19T07:22")).leave!.fromNow).toBe("1 hr 18 min from now");
    expect(day(atHome("2026-12-19T08:40")).leave!.fromNow).toBe("Now");
    const late = day(atHome("2026-12-19T09:00"));
    expect(late.leave!.fromNow).toBe("20 min ago");
    expect(late.nowLine.words).toBeNull();
    // Her own row no longer says "At home": by now she should be on her way.
    expect(late.whosWhere.rows[0].words).toBe("Flies from Minneapolis at 11:45 AM");
  });

  it("in the air: no time to leave by any more, the line for now after take-off, and everyone by the schedule", () => {
    const flying = day(atHome("2026-12-19T13:00"));
    expect(flying.leave).toBeNull();
    expect(flying.stops.map((stop) => stop.past)).toEqual([true, false, false, false, false]);
    expect(flying.nowIndex).toBe(1);
    expect(flying.nowLine).toEqual({ tz: CT, words: "You’re in the air, if the flight is on time." });
    expect(flying.whosWhere.rows.map((row) => [row.names, row.kind, row.words, row.asOf])).toEqual([
      ["You, Rob, Theo, June and Wes", "going", "In the air from Minneapolis", "Delta Air Lines schedule: lands 4:00 PM"],
      ["Dana and Chris", "going", "Changing planes in Denver", "United Airlines schedule: lands 6:20 PM"],
      ["Ruth and Walt", "going", "In the air from Seattle", "Alaska Airlines schedule: lands 6:50 PM"],
    ]);
  });

  it("in the evening: Orlando's clock, her own flight behind her, and nobody called landed who was not marked so", () => {
    const evening = day(inOrlando("2026-12-19T18:30"));
    expect(evening.nowIndex).toBe(4);
    // One stop is still ahead of her household at 6:30 PM: Rob's run back to the airport at 7:15.
    expect(evening.stops.map((stop) => stop.past)).toEqual([true, true, true, true, false]);
    expect(evening.nowLine).toEqual({ tz: ET, words: null });
    expect(day(inOrlando("2026-12-19T19:30")).nowLine).toEqual({ tz: ET, words: "That’s today’s travel done." });
    expect(evening.whosWhere.rows.map((row) => [row.names, row.kind, row.words, row.asOf])).toEqual([
      ["You, Rob, Theo, June and Wes", "done", "In Orlando since about 4:00 PM", "Delta Air Lines schedule"],
      ["Dana and Chris", "going", "Should have landed at 6:20 PM", "United Airlines schedule"],
      ["Ruth and Walt", "going", "In the air from Seattle", "Alaska Airlines schedule: lands 6:50 PM"],
    ]);
  });

  it("says so when someone has been marked landed", async () => {
    const seattle = example.arrivals.find((arrival) => arrival.direction === "arrival" && example.parties.find((party) => party.id === arrival.partyId)?.name === "The Seattle Hartleys")!;
    const marked: PlanData = {
      ...example,
      arrivals: example.arrivals.map((arrival) => (arrival.id === seattle.id ? { ...arrival, status: "landed" as const, statusAt: inOrlando("2026-12-19T18:44") } : arrival)),
    };
    const rows = travelDayFrom(marked, lydia, inOrlando("2026-12-19T18:50"))!.whosWhere.rows;
    expect(rows.find((row) => row.names === "Ruth and Walt")).toMatchObject({ kind: "done", words: "Landed 6:44 PM", asOf: null });
  });
});

describe("the day she goes home", () => {
  it("is Travel day again, the other way round", () => {
    const home = day(inOrlando("2026-12-27T06:30"));
    expect(home.sentence).toEqual({ lead: "You’re heading home.", strong: "Here’s how today goes.", tail: null });
    expect(home.leave).toMatchObject({ label: "Leave for the airport by", timeText: "7:40 AM", fromNow: "1 hr 10 min from now" });
    expect(home.leave!.tell!.text).toBe("We’re leaving for the airport at 7:40 AM for our 11:05 AM flight (DL 1483). We land in Minneapolis at 1:40 PM.");
    expect(home.stops.map((stop) => stop.title)).toEqual(["Check out of Lakeside house", "Fly to Minneapolis", "Land in Minneapolis"]);
    expect(home.stops[2]).toMatchObject({ sub: "2:40 PM in Orlando.", note: "Minneapolis time from here on" });
    expect(home.nowLine).toEqual({ tz: ET, words: null });
    expect(home.whosWhere.note).toBe("9 of you");
    expect(home.whosWhere.sentence).toBe("Ruth and Walt are first to leave, at 8:15 AM. Dana and Chris are last, at 12:10 PM.");
    expect(home.whosWhere.rows.map((row) => [row.names, row.words])).toEqual([
      ["You, Rob, Theo, June and Wes", "Leaving for the airport at 7:40 AM"],
      ["Ruth and Walt", "Flies home to Seattle at 8:15 AM"],
      // their journey home, not its first leg: Portland, through Denver
      ["Dana and Chris", "Flies home to Portland at 12:10 PM"],
    ]);
    // Nobody is arriving for dinner tonight.
    expect(home.tonight).toEqual([]);
  });
});

// --- other kinds of plan ----------------------------------------------------------------------------

const AUSTIN: PlaceRef = { kind: "city", name: "Austin", region: "Texas", countryCode: "US", lat: 30.26715, lon: -97.74306, tz: CT };

async function flight(planId: string, personIds: string[], legs: [airline: string, name: string, number: string, from: string, fromTz: string, out: string, to: string, toTz: string, landing: string][]) {
  const parsed = parseBookingDetails("flight", {
    tripType: "one_way",
    cabin: "economy",
    segments: legs.map(([airlineIata, airlineName, flightNumber, originIata, originTz, out, destinationIata, destinationTz, landing]) => ({
      airlineIata,
      airlineName,
      flightNumber,
      originIata,
      originTz,
      departsAt: zonedToUtc(out, originTz).toISOString(),
      destinationIata,
      destinationTz,
      arrivesAt: zonedToUtc(landing, destinationTz).toISOString(),
    })),
  });
  if (!parsed.ok) throw new Error(parsed.error);
  const first = parsed.details.segments[0];
  const last = parsed.details.segments[parsed.details.segments.length - 1];
  await t.db.insert(schema.bookings).values({
    planId,
    kind: "flight",
    status: "booked",
    title: `${first.airlineIata} ${first.flightNumber}`,
    personIds,
    confirmationCode: "SECRET1",
    startsAt: new Date(first.departsAt),
    startTz: first.originTz,
    endsAt: new Date(last.arrivesAt),
    endTz: last.destinationTz,
    details: parsed.details,
  });
}

describe("a work trip with a team", () => {
  it("shows flights, landed or not, and never where a colleague is", async () => {
    const boss = await addUser("priya@example.com", "Priya Nair");
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: boss.id, template: "work", workMode: "event", title: "Q1 Sales Kickoff", origin: MINNEAPOLIS, destination: AUSTIN, tz: AUSTIN.tz, startDate: "2027-01-12", endDate: "2027-01-14", expectedPeople: 3, kindsInUse: ["flight", "lodging"] })
      .returning();
    const [mine, denver] = await t.db
      .insert(schema.parties)
      .values([
        { planId: plan.id, name: "Minneapolis office", origin: MINNEAPOLIS, sortOrder: 0 },
        { planId: plan.id, name: "Denver office", origin: { kind: "city", name: "Denver", region: "Colorado", countryCode: "US", lat: 39.7392, lon: -104.9903, tz: "America/Denver" }, sortOrder: 1 },
      ])
      .returning();
    const [me, marcus, dana] = await t.db
      .insert(schema.people)
      .values([
        { planId: plan.id, partyId: mine.id, name: "Priya Nair", role: "organizer", rsvpStatus: "yes" },
        { planId: plan.id, partyId: denver.id, name: "Marcus Bell", rsvpStatus: "yes" },
        { planId: plan.id, partyId: denver.id, name: "Dana Whitlock", rsvpStatus: "yes" },
      ])
      .returning();
    await flight(plan.id, [me.id], [["DL", "Delta Air Lines", "2210", "MSP", CT, "2027-01-12T09:00", "AUS", CT, "2027-01-12T12:05"]]);
    await flight(plan.id, [marcus.id, dana.id], [["UA", "United Airlines", "640", "DEN", "America/Denver", "2027-01-12T07:10", "AUS", CT, "2027-01-12T10:20"]]);
    const data = (await findPlanData(boss, plan.id))!;

    const morning = travelDayFrom(data, boss, atHome("2027-01-12T08:30"))!;
    expect(morning.leave!.tell).toMatchObject({ label: expect.stringMatching(/^Tell the team: \d+:\d\d [AP]M$/), path: null });
    expect(morning.leave!.tell!.text).toMatch(/^I’m leaving home at .+ for my 9:00 AM flight \(DL 2210\)\. I land in Austin at 12:05 PM\.$/);
    expect(morning.whosWhere).toMatchObject({ title: "Flights today", note: "2 flights", sentence: "The first flight lands at 10:20 AM, the last at 12:05 PM." });
    expect(morning.whosWhere.rows.map((row) => [row.names, row.kind, row.words, row.asOf])).toEqual([
      ["You", "wait", "Lands at 12:05 PM", "DL 2210 from Minneapolis"],
      ["Marcus and Dana", "wait", "Lands at 10:20 AM", "UA 640 from Denver"],
    ]);
    // Later: the flight was due. Still nothing about anyone being "in the air" or "at home".
    const noon = travelDayFrom(data, boss, atHome("2027-01-12T11:00"))!;
    expect(noon.whosWhere.rows.map((row) => [row.names, row.kind, row.words])).toEqual([
      ["You", "wait", "Lands at 12:05 PM"],
      ["Marcus and Dana", "going", "Was due at 10:20 AM"],
    ]);
    for (const row of [...morning.whosWhere.rows, ...noon.whosWhere.rows]) expect(row.words).not.toMatch(/air|home|driving|changing/i);
    expect(JSON.stringify(morning)).not.toContain("SECRET1");
  });
});

describe("a trip of her own", () => {
  it("offers directions instead of telling anyone, and has nobody else to place", async () => {
    const solo = await addUser("sam@example.com", "Sam Rivera");
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: solo.id, template: "trip", title: "Austin for the weekend", origin: MINNEAPOLIS, destination: AUSTIN, tz: AUSTIN.tz, startDate: "2027-02-05", endDate: "2027-02-07", expectedPeople: 1, kindsInUse: ["flight", "lodging"] })
      .returning();
    const [party] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "Sam", origin: MINNEAPOLIS }).returning();
    const [me] = await t.db.insert(schema.people).values({ planId: plan.id, partyId: party.id, name: "Sam Rivera", role: "organizer", rsvpStatus: "yes" }).returning();
    await flight(plan.id, [me.id], [["DL", "Delta Air Lines", "2210", "MSP", CT, "2027-02-05T09:00", "AUS", CT, "2027-02-05T12:05"]]);
    const data = (await findPlanData(solo, plan.id))!;
    const view = travelDayFrom(data, solo, atHome("2027-02-05T05:00"))!;
    expect(view.leave).toMatchObject({ label: "Leave home by", tell: null, directions: { label: "Get directions" } });
    expect(view.whosWhere.rows).toHaveLength(1);
    expect(view.whosWhere.note).toBeNull();
    expect(view.whosWhere.sentence).toBe("You land at 12:05 PM.");
    // Nothing is planned for dinner and the plan does not use Food: no suggestion is made up.
    expect(view.tonight).toEqual([]);
  });

  it("is still Travel day on the first and last day of a plan with no flights on record, with nothing to leave by", async () => {
    const driver = await addUser("drive@example.com", "Ana Diaz");
    const duluth: PlaceRef = { kind: "city", name: "Duluth", region: "Minnesota", countryCode: "US", lat: 46.78667, lon: -92.10049, tz: CT };
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: driver.id, template: "trip", title: "Duluth, July Fourth", origin: MINNEAPOLIS, destination: duluth, tz: CT, startDate: "2027-07-02", endDate: "2027-07-05", expectedPeople: 2, kindsInUse: ["lodging", "meal"] })
      .returning();
    const data = (await findPlanData(driver, plan.id))!;
    expect(travelDayFrom(data, driver, atHome("2027-07-01T12:00"))).toBeNull();
    const first = travelDayFrom(data, driver, atHome("2027-07-02T08:00"))!;
    expect(first).toMatchObject({ direction: "there", leave: null, stops: [], nowIndex: 0 });
    // Food is one of this plan's tools and nothing is set for tonight: one gentle suggestion.
    expect(first.tonight).toEqual([{ key: "dinner", kind: "suggestion", title: "Nothing planned for dinner tonight.", sub: expect.any(String), action: { label: "Plan dinner", href: `/plans/${plan.id}/food` } }]);
    expect(travelDayFrom(data, driver, atHome("2027-07-03T08:00"))).toBeNull();
    expect(travelDayFrom(data, driver, atHome("2027-07-05T08:00"))).toMatchObject({ direction: "home", sentence: { lead: "You’re heading home." }, tonight: [] });
    expect(travelDayFrom(data, driver, atHome("2027-07-06T08:00"))).toBeNull();
  });
});

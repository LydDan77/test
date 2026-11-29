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
  return { ...actual, loadPlanHeadsUp: vi.fn(actual.loadPlanHeadsUp) };
});

import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { loadHeadsUp, loadPlanHeadsUp } from "@/features/heads-up/queries";
import type { SessionUser } from "@/lib/auth";
import { actByFor, planHolidayPeriod } from "@/lib/booking";
import { describeConstellation } from "@/lib/constellation";
import { HTTP_DEFAULTS } from "@/lib/intel/http";
import { stubFetch, type FetchStub } from "@/lib/intel/providers/test-support";
import { planFacts } from "@/lib/intel/rules";
import type { PlanData } from "@/lib/plan-data";
import { computeReadiness } from "@/lib/readiness";
import { shipByPlanFromDetails } from "@/lib/shipping";
import { templateConfig } from "@/lib/templates";
import { findPlanData } from "./queries";
import { seedExamplePlan } from "./seed";
import { PLAN_VIEW_PARTS, loadPlanView, planViewFrom, shipByDatesFor, type PlanView } from "./view";

// A Thursday afternoon in Minneapolis, 23 days before the example plan starts on Saturday,
// December 19, 2026. No live signals: every outside source is down.
const NOW = new Date("2026-11-26T21:30:00Z");
const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const original = { ...HTTP_DEFAULTS };

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
let planId: string;
let data: PlanData;
let fetched: FetchStub;
/** The whole view, every part, at 23 days out. */
let view: PlanView<(typeof PLAN_VIEW_PARTS)[number]>;

function asSessionUser(row: User): SessionUser {
  const { passwordHash: _passwordHash, ...user } = row;
  void _passwordHash;
  return user;
}

async function addUser(email: string, name: string): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  await t.db.insert(schema.clocks).values({ userId: row.id, place: HOME, isHome: true });
  return asSessionUser(row);
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  stranger = await addUser("someone.else@example.com", "Someone Else");
  const seeded = await seedExamplePlan(lydia, { now: NOW });
  planId = seeded.planId!;
  data = (await findPlanData(lydia, planId))!;
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(schema.signalCache);
  HTTP_DEFAULTS.retries = 0;
  HTTP_DEFAULTS.retryDelayMs = 0;
  fetched = stubFetch(() => "network-error");
  vi.mocked(loadPlanHeadsUp).mockClear();
  view ??= await loadPlanView(lydia, planId, { now: NOW, include: PLAN_VIEW_PARTS });
  fetched.reset();
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
});

const tool = (key: string) => view.tools.find((entry) => entry.tool === key)!;
const headsUpItem = (ruleId: string) => view.headsUp.items.find((item) => item.ruleId === ruleId)!;

describe("the example plan, 23 days out: the hub", () => {
  it("is Hartley Family Christmas, in the words its headings use", () => {
    expect(view.plan).toMatchObject({
      id: planId,
      title: "Hartley Family Christmas",
      isExample: true,
      template: "family_event",
      placeText: "Orlando, Florida",
      datesText: "Dec 19–27",
      startDate: "2026-12-19",
      endDate: "2026-12-27",
      status: "upcoming",
      statusLabel: "Coming up",
      daysToGo: 23,
      countdown: "23 days to go",
      people: 9,
      href: `/plans/${planId}`,
    });
    expect(view.today).toBe("2026-11-26");
    expect(view.words).toMatchObject({ people: "guests", party: "household", timeline: "Schedule" });
    expect(view.words.tools).toMatchObject({ "send-ahead": "Send ahead", people: "Who's coming", page: "Share page" });
  });

  it("opens at three things left, as drawn, with a number behind them that is never the headline (finding D2)", () => {
    expect(view.progress).toMatchObject({ score: 84, pace: "needs_attention", paceLabel: "Needs attention", paceReason: "Find the minivan." });
    // A box that is on its way is settled (a tick on its tile), so it is not one of the things left.
    expect(view.thingsLeft.headline).toBe("3 things left");
    expect(view.thingsLeft.headline).not.toMatch(/84|%|ready/i);
    expect(view.thingsLeft.count).toBe(3);
    // Two she can do now; the groceries only wait for their order window.
    expect(view.thingsLeft.needsYouNow).toBe(2);
    expect(view.thingsLeft.items).toHaveLength(3);
    expect(Math.round(view.progress.breakdown.reduce((sum, row) => sum + row.points, 0))).toBe(84);
    // Nothing is booked for days the plan does not have.
    expect(view.outOfStep).toEqual([]);
  });

  it("puts the car first, with its date and the holiday reason", () => {
    const car = data.bookings.find((booking) => booking.kind === "car")!;
    expect(view.thingsLeft.next).toMatchObject({
      kind: "car",
      sentence: "Find the minivan.",
      detail: "Book by Dec 5. Holiday rentals sell out.",
      actionLabel: "Find a minivan",
      dueBy: "2026-12-05",
      waiting: false,
      target: { tool: "car", href: `/plans/${planId}/car`, bookingId: car.id },
    });
    expect(view.thingsLeft.items[0]).toBe(view.thingsLeft.next);
  });

  it("lists everything left as plain sentences: what she can do first, what is only waiting last", () => {
    expect(view.thingsLeft.items.map((thing) => [thing.sentence, thing.detail, thing.actionLabel, thing.waiting])).toEqual([
      ["Find the minivan.", "Book by Dec 5. Holiday rentals sell out.", "Find a minivan", false],
      ["Chris and Dana have not replied.", "Replies are due Nov 28.", "Send a nudge", false],
      ["The groceries can be ordered from Dec 12.", "Planned for Sat Dec 19. The order window is not open yet.", "See the plan", true],
    ]);
    // No chore among them: a to-do is not what the example is here to show.
    expect(view.thingsLeft.items.some((thing) => thing.kind === "task")).toBe(false);
    for (const thing of view.thingsLeft.items) {
      expect(thing.sentence).not.toMatch(/!/);
      expect(thing.target.href.startsWith(`/plans/${planId}`)).toBe(true);
    }
  });

  it("gives each of the ten tools its line", () => {
    expect(view.tools.map((entry) => [entry.label, entry.state, entry.note, entry.tone])).toEqual([
      ["Flights", "All 9 booked", null, "done"],
      ["Stay", "Booked: Lakeside house", null, "done"],
      ["Car", "Needs you", null, "needs_you"],
      ["Rides", "3 rides set", null, "done"],
      ["Food", "2 deliveries set", "1 more planned", "waiting"],
      ["Send ahead", "1 box on its way, arrives Dec 21", null, "done"],
      ["Who's coming", "7 of 9", "2 have not replied", "underway"],
      ["Schedule", "5 things planned", null, "done"],
      ["Money", "$4,642 so far", "$1,858 left of $6,500", "underway"],
      ["Share page", "Live", null, "done"],
    ]);
    expect(view.tools.map((entry) => entry.href)).toEqual(
      ["flights", "stay", "car", "rides", "food", "send-ahead", "people", "schedule", "money", "page"].map((path) => `/plans/${planId}/${path}`),
    );
    expect(view.tools.map((entry) => entry.kind)).toEqual(["flight", "lodging", "car", "ride", "meal", "shipment", null, null, null, null]);
  });

  it("marks exactly one tool as the next one, and it is the tool of the next thing", () => {
    expect(view.tools.filter((entry) => entry.isNext).map((entry) => entry.tool)).toEqual(["car"]);
    expect(tool("car").thing).toBe(view.thingsLeft.next);
    // Every tool's own thing is one of the things left, and a settled tool has none.
    for (const entry of view.tools) {
      if (entry.thing) expect(view.thingsLeft.items).toContain(entry.thing);
      if (entry.tone === "done") expect(entry.thing).toBeNull();
    }
  });

  it("says the same book-by day on the tile, in things left and in the booking rules", () => {
    const car = tool("car");
    expect(car.actBy).toMatchObject({ recommended: "2026-11-04", hard: "2026-12-05", line: "Book by Dec 5 (holiday week)", level: "caution" });
    expect(car.actBy!.hard).toBe(car.thing!.dueBy);
    expect(car.thing!.detail).toContain("Book by Dec 5");
    expect(car.actBy!.reason).toContain("Christmas");
    // Food: the order's own window, the same day in the sentence and in the rule.
    const food = tool("food");
    expect(food.thing!.sentence).toBe("The groceries can be ordered from Dec 12.");
    expect(food.actBy).toMatchObject({ opensOn: "2026-12-12", line: "Order window opens Dec 12" });
    expect(food.thing!.dueBy).toBe(food.actBy!.opensOn);
    // A settled tool has nothing to book by.
    expect(tool("flights").actBy).toBeNull();
    expect(tool("stay").actBy).toBeNull();
    expect(tool("people").actBy).toBeNull();
  });

  it("draws one figure whose hollow stars are the things left and whose ringed star is the next thing", () => {
    const hollow = view.figure.stars.filter((star) => star.state === "hollow" || star.state === "next");
    expect(view.figure.left).toBe(view.thingsLeft.count);
    expect(hollow).toHaveLength(view.thingsLeft.count);
    expect(view.figure.next?.thing).toBe(view.thingsLeft.next);
    // Most of the figure is lit and joined, as the first picture anyone sees should be (finding D2).
    // Ten stars, seven of them lit, as the trip is drawn: Food's own star is its two deliveries
    // (set), and the groceries are a star of their own, named, hollow until they are ordered.
    expect(view.figure.stars).toHaveLength(10);
    expect(view.figure.stars.filter((star) => star.state === "lit").map((star) => star.name)).toEqual(["Flights", "Stay", "Rides", "Food", "Send ahead", "Schedule", "Share page"]);
    expect(view.figure.stars.map((star) => [star.name, star.state]).filter(([, state]) => state !== "lit")).toEqual([
      ["Car", "next"],
      ["Who's coming", "hollow"],
      ["Groceries", "hollow"],
    ]);
    expect(describeConstellation(view.figure.stars)).toBe(
      "Seven stars are lit: Flights, Stay, Rides, Food, Send ahead, Schedule and Share page. Three are still dark: Car, Who's coming and Groceries.",
    );
    // Every hollow star stands for one sentence of the list, and every sentence has its star.
    expect(hollow.map((star) => star.thing?.key).sort()).toEqual(view.thingsLeft.items.map((thing) => thing.key).sort());
  });

  it("keeps the groceries' star in its place once they are ordered: it comes on, and nothing moves", () => {
    const groceries = data.bookings.find((booking) => booking.title === "Groceries for the first days")!;
    const ordered: PlanData = { ...data, bookings: data.bookings.map((booking) => (booking.id === groceries.id ? { ...booking, status: "booked" as const } : booking)) };
    const after = planViewFrom(ordered, lydia, { now: NOW });
    expect(after.thingsLeft.headline).toBe("2 things left");
    // The same ten slots, in the same order; one more of them lit.
    expect(after.figure.stars.map((star) => star.id)).toEqual(view.figure.stars.map((star) => star.id));
    expect(after.figure.stars.map((star) => star.mag)).toEqual(view.figure.stars.map((star) => star.mag));
    expect(after.figure.lit).toBe(8);
    expect(after.figure.stars.find((star) => star.id === `food:${groceries.id}`)?.state).toBe("lit");
    // Groceries alone (no other food planned) are simply what Food's own star stands for.
    const only: PlanData = { ...data, bookings: data.bookings.filter((booking) => booking.kind !== "meal" || booking.id === groceries.id) };
    const alone = planViewFrom(only, lydia, { now: NOW });
    expect(alone.figure.stars.some((star) => star.name === "Groceries")).toBe(false);
    expect(alone.figure.stars.find((star) => star.tool === "food")).toMatchObject({ name: "Food", state: "hollow" });
    expect(alone.figure.left).toBe(alone.thingsLeft.count);
  });

  it("is the wiring that matters: without the book-by dates and the holiday, the same plan says less", () => {
    const bare = computeReadiness(data, templateConfig(data.plan), NOW);
    expect(bare.nextAction?.detail).toBe("Book by Dec 5.");
    expect(view.thingsLeft.next?.detail).toBe("Book by Dec 5. Holiday rentals sell out.");
  });

  it("touches no outside source for the hub alone, and leaves the other parts null", async () => {
    const hub = await loadPlanView(lydia, planId, { now: NOW });
    expect(fetched.calls).toEqual([]);
    expect(loadPlanHeadsUp).not.toHaveBeenCalled();
    for (const part of PLAN_VIEW_PARTS) expect(hub[part], part).toBeNull();
    // The types say so too: a part that was not asked for cannot be read.
    // @ts-expect-error `money` is null on a view that did not include it
    void hub.money?.summary;
    expect(hub.thingsLeft).toEqual(view.thingsLeft);
    expect(hub.tools).toEqual(view.tools);
    // Asking for one part gives that part and no other.
    const money = await loadPlanView(lydia, planId, { now: NOW, include: ["money"] });
    expect(money.money.summary.line).toBe("$4,642 so far");
    expect(money.schedule).toBeNull();
    expect(fetched.calls).toEqual([]);
  });

  it("is only for the plan's owner", async () => {
    await expect(loadPlanView(stranger, planId, { now: NOW })).rejects.toThrow("NOT_FOUND");
    await expect(loadPlanView(lydia, "not-an-id", { now: NOW })).rejects.toThrow("NOT_FOUND");
  });
});

describe("one answer for the holiday", () => {
  it("is Christmas for the plan, and every date that depends on it says so", () => {
    expect(view.holiday).toMatchObject({ id: "christmas-new-year", name: "Christmas", tag: "holiday week" });
    expect(view.holiday).toEqual(planHolidayPeriod(data));
    // Heads up reads the plan with the same function.
    expect(planFacts(data, { now: NOW }).holiday).toEqual(view.holiday);
    // The book-by rules, asked with no option at all, agree with the view's.
    const car = data.bookings.find((booking) => booking.kind === "car")!;
    expect(actByFor("car", data, car, NOW)).toEqual(tool("car").actBy);
    for (const kind of ["flight", "lodging", "car"] as const) expect(view.booking[kind].actBy.holiday?.id, kind).toBe(view.holiday!.id);
    // And the reason shown in Heads up is that holiday.
    expect(headsUpItem("D1").explain).toContain("Christmas");
  });

  it("is no holiday for an ordinary week, everywhere at once", () => {
    const plain: PlanData = {
      ...data,
      plan: { ...data.plan, startDate: "2026-10-20", endDate: "2026-10-23" },
      bookings: data.bookings.filter((booking) => booking.kind === "car").map((booking) => ({ ...booking, actBy: {} })),
      arrivals: [],
      items: [],
      tasks: [],
    };
    const now = new Date("2026-09-01T15:00:00Z");
    const ordinary = planViewFrom(plain, lydia, { now, include: ["booking"] });
    expect(ordinary.holiday).toBeNull();
    expect(planFacts(plain, { now }).holiday).toBeNull();
    const car = ordinary.tools.find((entry) => entry.tool === "car")!;
    // A month ahead, not 45 days; no "(holiday week)"; no holiday reason in things left.
    expect(car.actBy).toMatchObject({ recommended: "2026-09-20", hard: "2026-10-13", line: "Book by Sep 20", holiday: null });
    expect(car.thing?.detail).toBe("Book by Sep 20.");
    expect(ordinary.booking.car.actBy.holiday).toBeNull();
  });
});

describe("the same people, counted the same everywhere", () => {
  it("nine on the list, seven coming, two yet to reply", () => {
    // Four people (two households) are met by an airport pickup that Rob drives: nobody is
    // left with a ride to settle, here or on the board.
    expect(view.whosComing).toEqual({ line: "9 guests · 7 coming · 2 no reply", total: 9, coming: 7, noReply: 2, notComing: 0, expected: 9, needRide: 0, rideNotSettled: 0 });
    expect(view.people.whosComing.line).toBe(view.whosComing.line);
    expect(view.people.whosComing).toMatchObject({ total: 9, coming: 7, noReply: 2, expected: 9 });
    expect(view.plan.people).toBe(9);
    // The tile, the page (as its organizer, a guest and anyone see it), and the list of things left.
    expect(tool("people")).toMatchObject({ state: "7 of 9", note: "2 have not replied" });
    expect(view.sharePage!.counts).toEqual({ people: 9, yes: 7, maybe: 0, no: 0, noReply: 2 });
    expect(view.sharePage!.asGuest.counts).toEqual({ people: 9, yes: 7, maybe: 0, no: 0 });
    expect(view.sharePage!.asAnyone.counts).toEqual(view.sharePage!.asGuest.counts);
    expect(view.sharePage!.asGuest.people).toHaveLength(9);
    expect(view.thingsLeft.items.find((thing) => thing.kind === "people")?.sentence).toBe("Chris and Dana have not replied.");
    expect(headsUpItem("D11").headline).toBe("Chris and Dana have not replied.");
    // Travel, beds, the board and the figure's people all count the same nine.
    expect(view.people.travel.rows).toHaveLength(9);
    expect(view.people.board.arrivals.counts).toEqual({ people: 9, haveRides: 9, planned: 0, needRide: 0, notKnown: 0 });
    expect(view.people.board.arrivals.summary).toMatch(/^9 arriving Saturday · 9 have rides/);
    // Nobody is left to ask about: the hub has no ride among its things left.
    expect(view.thingsLeft.items.find((thing) => thing.kind === "rides")).toBeUndefined();
    expect(view.people.board.departures.counts.people).toBe(9);
    expect(view.people.whereabouts.total).toBe(9);
    expect(tool("flights").state).toBe("All 9 booked");
    expect(view.people.whosComing.households.map((household) => [household.name, household.line])).toEqual([
      ["The Minneapolis Hartleys", "5 of 5 coming"],
      ["The Seattle Hartleys", "2 of 2 coming"],
      ["Dana and Chris", "No reply yet"],
    ]);
    expect(view.people.dietary).toBeTruthy();
    expect(view.people.sleeping.credit).toBe(1);
  });

  it("gives each household its own link to the page", () => {
    expect(view.people.householdLinks).toEqual(view.sharePage!.householdLinks);
    expect(view.sharePage!.householdLinks.map((link) => link.name)).toEqual(["The Minneapolis Hartleys", "The Seattle Hartleys", "Dana and Chris"]);
    for (const link of view.sharePage!.householdLinks) {
      const party = data.parties.find((candidate) => candidate.id === link.partyId)!;
      expect(link.path).toBe(`/${data.site!.slug}/g/${party.guestToken}`);
    }
  });
});

describe("the schedule and the money", () => {
  it("groups the whole timeline by day, with nothing in conflict", () => {
    const { days, timeline, conflicts, comingUp } = view.schedule;
    expect(days[0]).toMatchObject({ date: "2026-12-19", label: "Sat Dec 19", dayNumber: 1 });
    expect(days.at(-1)).toMatchObject({ date: "2026-12-27", dayNumber: 9 });
    // Every day of the plan is there, the empty ones too.
    expect(days.map((day) => day.date)).toHaveLength(9);
    expect(days.flatMap((day) => day.entries).filter((entry) => entry.part === "item")).toHaveLength(timeline.length);
    expect(days[0].entries.map((entry) => entry.title)).toContain("Flight DL 1482, Minneapolis to Orlando");
    expect(days[0].entries.map((entry) => entry.title)).toContain("Check in at Lakeside house");
    expect(conflicts).toEqual([]);
    expect(comingUp).toHaveLength(3);
    // Booked things are the organizer's own; only hand-made items can be public.
    expect(timeline.filter((item) => item.bookingId !== null).every((item) => item.visibility === "private")).toBe(true);
    // The box has gone, so there is no "send it by today" on the schedule.
    expect(timeline.some((item) => item.type === "shipment_due")).toBe(false);
  });

  it("says the same money on the tile and in the Money part", () => {
    expect(view.money.summary).toMatchObject({ line: "$4,642 so far", budgetLine: "$1,858 left of $6,500", spent: 428_000, planned: 36_200, overBudget: false });
    expect(tool("money").state).toBe(view.money.summary.line);
    expect(tool("money").note).toBe(view.money.summary.budgetLine);
    // A family get-together settles between households.
    expect(view.money.settleUp.by).toBe("party");
    expect(view.money.settleUp.currency).toBe("USD");
  });
});

describe("the booking tools", () => {
  it("proposes each search with the real airports, and builds its provider buttons", () => {
    const { flight, lodging, car, ride, meal } = view.booking;
    // The airport most people near each household fly from, not the nearest airstrip.
    expect(flight.proposals.map((proposal) => [proposal.title, proposal.summary.split(" · ")[0], proposal.status])).toEqual([
      // The organizer's own household: the search is hers.
      ["Your flights", "MSP to MCO", "covered"],
      ["Flights for the Seattle Hartleys", "SEA to MCO", "covered"],
      ["Flights for Dana and Chris", "PDX to MCO", "covered"],
    ]);
    expect(flight.proposals[0].fields.find((field) => field.key === "to")?.display).toBe("Orlando International Airport (MCO)");
    expect(lodging.proposals[0]).toMatchObject({ status: "covered", coveredBy: "Booked: Lakeside house" });
    expect(car.proposals[0]).toMatchObject({ status: "open", summary: "Orlando International Airport (MCO) · Sat Dec 19, 5:00 PM – Sun Dec 27, 8:30 AM · 5 seats" });
    expect(car.proposals[0].links.map((link) => link.actionLabel)).toEqual(["See cars on Kayak", "See cars on Expedia", "See cars on Turo"]);
    for (const proposal of [...flight.proposals, ...lodging.proposals, ...car.proposals, ...ride.proposals, ...meal.proposals]) {
      for (const link of proposal.links) expect(link.url).toMatch(/^https:\/\//);
    }
    expect(Object.values(view.booking).filter((entry) => !Array.isArray(entry)).map((entry) => (entry as { tool: string }).tool)).toEqual(["flights", "stay", "car", "rides", "food"]);
  });

  it("lists each booking with its state and its dates, and buttons only for what is still open", () => {
    expect(view.booking.flight.bookings.map((booking) => [booking.title, booking.statusLabel, booking.settled, booking.links.length])).toEqual([
      ["UA 1722 PDX to MCO", "Booked", true, 0],
      ["DL 1482 MSP to MCO", "Booked", true, 0],
      ["AS 1054 SEA to MCO", "Booked", true, 0],
    ]);
    const [car] = view.booking.car.bookings;
    expect(car).toMatchObject({ title: "A minivan in Orlando", statusLabel: "Needs you", settled: false });
    expect(car.actBy).toEqual(tool("car").actBy);
    expect(car.links.map((link) => link.provider)).toEqual(["kayak", "expedia", "turo"]);
    expect(view.booking.ride.bookings.map((booking) => [booking.statusLabel, booking.settled])).toEqual([["Booked", true]]);
    expect(view.booking.meal.bookings.map((booking) => [booking.title, booking.statusLabel])).toEqual([
      ["Groceries for the first days", "Planned"],
      ["Pizza night", "Booked"],
      ["Christmas Eve dinner", "Booked"],
    ]);
  });

  it("suggests what to do next, timed to the flights", () => {
    const steps = view.booking.nextSteps;
    expect(steps[0]).toMatchObject({
      bookingKind: "car",
      type: "book",
      sentence: "Pick up the car at MCO on Sat Dec 19 at 5:00 PM, once you have your bags.",
      actionLabel: "Find a car",
      bookingId: data.bookings.find((booking) => booking.kind === "car")!.id,
    });
    expect(steps.filter((step) => step.ruleKey.startsWith("flight:check-in:"))).toHaveLength(6);
    // Nothing about the box: it has gone.
    expect(steps.some((step) => step.bookingKind === "shipment")).toBe(false);
    expect(new Set(steps.map((step) => step.ruleKey)).size).toBe(steps.length);
  });
});

describe("send ahead: one ship-by day, everywhere", () => {
  it("keeps the dates the shipping module works out, on the box and in every place that shows them", () => {
    const box = data.bookings.find((booking) => booking.kind === "shipment")!;
    if (box.details.kind !== "shipment") throw new Error("not a shipment");
    const arithmetic = shipByPlanFromDetails(box.details)!;
    // The example's dates are the send-ahead arithmetic's own.
    expect([arithmetic.shipByDate, arithmetic.targetDeliveryDate, arithmetic.latestRiskyDate]).toEqual(["2026-12-10", "2026-12-21", "2026-12-15"]);
    expect([box.details.shipByDate, box.details.targetDeliveryDate, box.details.latestRiskyDate]).toEqual(["2026-12-10", "2026-12-21", "2026-12-15"]);

    const [item] = view.sendAhead.items;
    expect(view.sendAhead.items).toHaveLength(1);
    expect(item).toMatchObject({ bookingId: box.id, title: "Gift box to the lake house", direction: "outbound", shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-21", latestRiskyDate: "2026-12-15", planAgrees: true });
    expect(item.plan).toMatchObject({ shipByDate: item.shipByDate, targetDeliveryDate: item.targetDeliveryDate, headline: "Ship by Thu Dec 10 so it arrives Mon Dec 21" });
    // It is on its way: the ship-by day stays on record, and there is no "Ship by" line to show.
    expect(item.actBy).toMatchObject({ hard: "2026-12-10", line: null, level: "none" });
    expect(shipByDatesFor(box as never, data)).toEqual({ shipByDate: "2026-12-10", latestRiskyDate: "2026-12-15" });

    // It is on its way, so what every screen shows is the day it arrives: the same day.
    expect(item.status).toMatchObject({ stage: "shipped", line: "1 box on its way, arrives Dec 21" });
    expect(tool("send-ahead").state).toBe(item.status.line);
    // Sent and on time is settled: a tick on the tile, and nothing left to do about it.
    expect(tool("send-ahead")).toMatchObject({ tone: "done", thing: null });
    expect(headsUpItem("D18")).toMatchObject({ headline: "Your box is on its way and should arrive Mon Dec 21.", affects: { bookingId: box.id, date: item.targetDeliveryDate } });
    expect(item.tracking).toEqual([{ parcel: 0, number: "1Z999AA10123456784", url: expect.stringContaining("1Z999AA10123456784"), label: "Track on UPS" }]);

    // A new send-ahead would start from the house.
    expect(view.sendAhead.stayBookingId).toBe(data.bookings.find((booking) => booking.kind === "lodging")!.id);
    expect(view.sendAhead.defaults).toMatchObject({ destination: "vacation_rental", arrivalDate: "2026-12-19", departureDate: "2026-12-27", propertyName: "Lakeside house", destinationPostalCode: "34786" });
  });

  it("says the same ship-by day in things left, on the tile, in Send ahead, on the schedule, in next steps and in Heads up", async () => {
    // A second account whose box has not gone yet: back in the hallway, to send by Thu Dec 10.
    const other = await addUser("box.not.sent@example.com", "Lydia Hartley");
    const seeded = await seedExamplePlan(other, { now: NOW });
    const rows = (await findPlanData(other, seeded.planId!))!;
    const box = rows.bookings.find((booking) => booking.kind === "shipment")!;
    if (box.details.kind !== "shipment") throw new Error("not a shipment");
    const parcels = box.details.parcels.map(({ trackingNumber: _number, carrierDetected: _carrier, statusAt: _at, ...parcel }) => {
      void _number;
      void _carrier;
      void _at;
      return { ...parcel, status: "planned" as const };
    });
    await t.db.update(schema.bookings).set({ status: "planned", details: { ...box.details, parcels } }).where(eq(schema.bookings.id, box.id));

    const unsent = await loadPlanView(other, seeded.planId!, { now: NOW, include: ["schedule", "booking", "sendAhead", "headsUp"] });
    const [item] = unsent.sendAhead.items;
    expect(item).toMatchObject({ shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-21", latestRiskyDate: "2026-12-15", planAgrees: true });
    expect(item.plan?.headline).toBe("Ship by Thu Dec 10 so it arrives Mon Dec 21");
    expect(item.plan?.cuttingItClose).toBe("Cutting it close: Tue Dec 15");
    expect(item.status.stage).toBe("planned");
    expect(item.actBy).toMatchObject({ recommended: "2026-12-05", hard: "2026-12-10", line: "Ship by Dec 10" });

    const thing = unsent.thingsLeft.items.find((entry) => entry.kind === "send-ahead")!;
    expect(thing).toMatchObject({ sentence: "Send the box by Dec 10.", detail: "That gets it there by Dec 21.", dueBy: "2026-12-10", waiting: false });
    const tile = unsent.tools.find((entry) => entry.tool === "send-ahead")!;
    expect(tile).toMatchObject({ state: "Send by Dec 10", tone: "needs_you" });
    expect(tile.thing).toBe(thing);
    expect(tile.actBy?.hard).toBe(thing.dueBy);

    const due = unsent.schedule.timeline.find((entry) => entry.type === "shipment_due")!;
    expect(due).toMatchObject({ localDate: "2026-12-10", bookingId: box.id });
    const step = unsent.booking.nextSteps.find((entry) => entry.bookingKind === "shipment")!;
    expect(step).toMatchObject({ dueDate: "2026-12-10", sentence: "Gift box to the lake house: ship by Thu Dec 10 so it is waiting when you arrive." });
    const note = unsent.headsUp.items.find((entry) => entry.category === "shipping")!;
    expect(note).toMatchObject({ ruleId: "D17", headline: "Send the box by Thu Dec 10.", affects: { bookingId: box.id, date: "2026-12-10" } });
    expect(note.detail).toContain("That gets it there by Mon Dec 21.");
    // And it is now one more thing she can do today.
    expect(unsent.thingsLeft.needsYouNow).toBe(3);
    expect(unsent.figure.left).toBe(unsent.thingsLeft.count);
  });

  it("works a ship-by day out for a shipment saved without one, and says when the dates on record no longer match", () => {
    const box = data.bookings.find((booking) => booking.kind === "shipment")!;
    if (box.details.kind !== "shipment") throw new Error("not a shipment");
    const planned = box.details.parcels.map((parcel) => ({ ...parcel, status: "planned" as const }));
    const withBox = (details: typeof box.details): PlanData => ({ ...data, bookings: data.bookings.map((booking) => (booking.id === box.id ? { ...booking, status: "planned" as const, details } : booking)) });

    const { shipByDate: _shipBy, targetDeliveryDate: _target, latestRiskyDate: _risky, ...undated } = box.details;
    void _shipBy;
    void _target;
    void _risky;
    const fresh = planViewFrom(withBox({ ...undated, parcels: planned }), lydia, { now: NOW, include: ["sendAhead", "booking"] });
    expect(fresh.sendAhead.items[0]).toMatchObject({ shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-21", planAgrees: true });
    expect(fresh.sendAhead.items[0].actBy.line).toBe("Ship by Dec 10");
    expect(fresh.booking.nextSteps.find((step) => step.bookingKind === "shipment")?.dueDate).toBe("2026-12-10");

    // The arrival day moved after the dates were stored: the dates on record stay, flagged.
    const moved = planViewFrom(withBox({ ...box.details, parcels: planned, arrivalDate: "2026-12-22" }), lydia, { now: NOW, include: ["sendAhead"] });
    expect(moved.sendAhead.items[0]).toMatchObject({ shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-21", planAgrees: false });
    expect(moved.thingsLeft.items.find((thing) => thing.kind === "send-ahead")?.sentence).toBe("Send the box by Dec 10.");

    // Too little on record to work anything out: no dates, no plan, and nothing throws.
    const bare = planViewFrom(withBox({ kind: "shipment", direction: "outbound", labelLines: [], international: false, warnings: [], contents: [], parcels: [] }), lydia, { now: NOW, include: ["sendAhead"] });
    expect(bare.sendAhead.items[0]).toMatchObject({ shipByDate: null, targetDeliveryDate: null, plan: null, planAgrees: false });
    expect(bare.tools.find((entry) => entry.tool === "send-ahead")?.actBy).toBeNull();
  });
});

describe("the share page, and what guests are handed", () => {
  it("knows the page's state as its organizer manages it", () => {
    // Every account's example page ends in a random tail: never the bare, well-known address (finding S6).
    expect(view.sharePage!.slug).toMatch(/^hartley-christmas-[0-9a-z]{6}$/);
    expect(view.sharePage).toMatchObject({
      slug: data.site!.slug,
      path: `/${data.site!.slug}`,
      status: "published",
      statusLabel: "Live",
      isLive: true,
      title: "Hartley Family Christmas",
      access: "link",
      hasPasscode: false,
      repliesOpen: true,
      replyDeadline: "2026-11-28",
      viewCount: 31,
      unpublishOn: "2027-01-26",
    });
    expect(tool("page").state).toBe(view.sharePage!.statusLabel);
    expect(view.thingsLeft.items.find((thing) => thing.kind === "people")?.detail).toBe("Replies are due Nov 28.");
    expect(view.sharePage!.asGuest.viewer).toBe("guest");
    expect(view.sharePage!.asAnyone.viewer).toBe("everyone");
    expect(view.sharePage!.asAnyone.people).toEqual([]);
  });

  it("says the page is taken down from its take-down day on, as its visitors find it", () => {
    const page = (now: string) => planViewFrom(data, lydia, { now: new Date(now), include: ["sharePage"] }).sharePage!;
    // The example page comes down on Jan 26, 2027, by the calendar in Orlando.
    expect(page("2027-01-26T04:30:00Z")).toMatchObject({ status: "published", statusLabel: "Live", isLive: true });
    expect(page("2027-01-26T05:30:00Z")).toMatchObject({ status: "published", statusLabel: "Taken down", isLive: false });
    expect(planViewFrom(data, lydia, { now: new Date("2027-01-26T05:30:00Z"), include: ["sharePage"] }).tools.find((entry) => entry.tool === "page")?.state).toBe("Taken down");
  });

  it("puts no private field in anything built for guests", () => {
    const everything = JSON.stringify(data);
    const page = view.sharePage!;
    const forGuests: Record<string, string> = {
      "the page as a guest holds it": JSON.stringify(page.asGuest),
      "the page as anyone holds it": JSON.stringify(page.asAnyone),
      "the arrivals list to paste into a group text": `${view.people.board.arrivals.text}\n${view.people.board.departures.text}`,
      "the search links a household can be sent": JSON.stringify(Object.values(view.booking).flatMap((entry) => (Array.isArray(entry) ? [] : entry.proposals.flatMap((proposal) => proposal.links.map((link) => [link.url, link.unfilled]))))),
    };

    const secrets: Record<string, string[]> = {
      "confirmation codes": ["GH7K2M", "KXLPQD", "M4TR8Z", "HA-4417K29", "DP-20417", "HO-3391"],
      // Amounts as they are stored (minor units): the house, the pizza, the catering, the box, the budget.
      prices: ["384000", "14140", "61200", "4860", "650000"],
      emails: ["@example.com"],
      // Phone numbers of people and of the house's host. (The hosts' own numbers in the
      // page's Contact section are checked separately below.)
      "phone numbers": ["206-555-0113", "503-555-0190", "407-555-0118"],
      "private notes": ["Offered to do the evening airport run", "Needs a booster seat", "Marisol answers fastest", "Dana said yes in the family chat", "Deposit paid"],
      "access notes": ["Front door code", "4417, then", "heron-dock-22", "LakesideGuest", "Uses a cane"],
      "the rest of what is hers alone": ["1Z999AA10123456784", "Carries an EpiPen", "Walt is bringing the cribbage board", ...data.parties.map((party) => party.guestToken), "23A"],
    };
    for (const [what, text] of Object.entries(forGuests)) {
      for (const [kind, values] of Object.entries(secrets)) {
        for (const value of values) {
          // The fixture really holds it, so its absence means something.
          expect(everything, `the plan holds ${value}`).toContain(value);
          expect(text, `${what}: ${kind} (${value})`).not.toContain(value);
        }
      }
      for (const field of ["confirmationCode", "priceAmount", "privateNotes", "accessNotes", "guestToken", "passcodeHash", "email", "expenses", "viewCount", "rsvpAnswers", "messageToHost", "dietaryNote", "contactPhone"]) {
        expect(text, `${what}: ${field}`).not.toContain(`"${field}"`);
      }
      // And no amount of money in any form.
      expect(text, `${what}: an amount of money`).not.toMatch(/\$\s?\d/);
    }

    // The Contact section: the hosts typed their numbers for the people coming. A guest gets
    // them; someone with only the address gets the names.
    const contact = (shared: typeof page.asGuest) => shared.site.sections.find((section) => section.type === "contact")!.content as { people: { name: string; phone?: string }[] };
    expect(contact(page.asGuest).people).toEqual([
      { name: "Lydia", role: "Host", phone: "612-555-0142" },
      { name: "Rob", role: "Airport runs", phone: "612-555-0167" },
    ]);
    expect(contact(page.asAnyone).people).toEqual([
      { name: "Lydia", role: "Host" },
      { name: "Rob", role: "Airport runs" },
    ]);
    expect(forGuests["the page as anyone holds it"]).not.toMatch(/\d{3}-555-\d{4}/);
    expect(forGuests["the page as anyone holds it"]).not.toContain('"phone"');
    // Outside that section, a guest's copy has no phone number either.
    const guestWithoutContact = JSON.stringify({ ...page.asGuest, site: { ...page.asGuest.site, sections: page.asGuest.site.sections.filter((section) => section.type !== "contact") } });
    expect(guestWithoutContact).not.toMatch(/\d{3}-555-\d{4}/);
    // The stored rows were not touched by any of this.
    expect(data.site!.sections.find((section) => section.type === "contact")!.content).toMatchObject({ people: [{ phone: "612-555-0142" }, { phone: "612-555-0167" }] });
  });
});

describe("Heads up, as one part of the view", () => {
  it("says what the hub says, with the same button", () => {
    expect(view.headsUp.failed).toBe(false);
    expect(view.headsUp.items.map((item) => item.ruleId).slice(0, 3)).toEqual(["D1", "D11", "D18"]);
    expect(view.headsUp.items.map((item) => item.ruleId)).toEqual(expect.arrayContaining(["H6", "H2"]));
    expect(view.headsUp.top.map((item) => item.ruleId)).toEqual(["D1", "D11", "D18"]);
    const next = view.thingsLeft.next!;
    expect(headsUpItem("D1")).toMatchObject({ headline: next.sentence, detail: next.detail, action: { label: next.actionLabel, href: next.target.href, external: false }, severity: "caution" });
    // The one source that was asked, 23 days out, did not answer; the screen is told.
    expect(view.headsUp.unavailable).toEqual(["News"]);
    expect(view.headsUp.asOf).toBe(NOW.toISOString());
  });

  it("is the list the Heads up tab shows for this plan", async () => {
    const tab = await loadHeadsUp(lydia, { now: NOW });
    const mine = tab.plans.find((entry) => entry.planId === planId)!;
    expect(mine.items.map((item) => [item.key, item.headline, item.detail])).toEqual(view.headsUp.items.map((item) => [item.key, item.headline, item.detail]));
    // The example is a demonstration: its next thing is listed with its other notes, and nothing of it "needs you" (decision 1).
    expect(tab.sections[0].items).toEqual([]);
    expect(tab.sections[1].items.map((item) => item.headline)).toContain(view.thingsLeft.next!.sentence);
    expect(tab.counts.needsYou).toBe(0);
  });

  it("never takes the view down with it", async () => {
    vi.mocked(loadPlanHeadsUp).mockRejectedValueOnce(new Error("every source is on fire"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const shaky = await loadPlanView(lydia, planId, { now: NOW, include: ["headsUp", "money"] });
      expect(shaky.headsUp).toMatchObject({ failed: true, items: [], top: [], allClear: null, unavailable: ["Heads up"], planId });
      expect(shaky.thingsLeft).toEqual(view.thingsLeft);
      expect(shaky.tools).toEqual(view.tools);
      expect(shaky.money.summary.line).toBe("$4,642 so far");
      expect(errors).toHaveBeenCalledTimes(1);
    } finally {
      errors.mockRestore();
    }
  });
});

describe("other plans", () => {
  const base = { template: "trip" as const, origin: HOME, tz: "America/Chicago", currency: "USD" };

  it("a plan made a minute ago: a few plain things to do, each with a star, and nothing thrown", async () => {
    const kinds = templateConfig({ template: "trip" }).kinds.on;
    const [plan] = await t.db.insert(schema.plans).values({ ...base, ownerId: lydia.id, title: "Somewhere warm", expectedPeople: 2, kindsInUse: kinds }).returning();
    try {
      const fresh = await loadPlanView(lydia, plan.id, { now: NOW, include: ["schedule", "people", "money", "booking", "sendAhead", "sharePage"] });
      expect(fresh.plan).toMatchObject({ status: "draft", countdown: "No dates yet", datesText: null, placeText: null, people: 2 });
      expect(fresh.holiday).toBeNull();
      expect(fresh.thingsLeft.count).toBeGreaterThan(0);
      expect(fresh.thingsLeft.next).not.toBeNull();
      expect(fresh.figure.left).toBe(fresh.thingsLeft.count);
      expect(fresh.tools).toHaveLength(10);
      expect(fresh.tools.filter((entry) => entry.isNext)).toHaveLength(1);
      expect(fresh.schedule.days).toEqual([]);
      expect(fresh.people.whosComing.total).toBe(0);
      expect(fresh.money.summary.line).toBe("Nothing yet");
      expect(fresh.booking.flight.proposals.length).toBeGreaterThan(0);
      expect(fresh.sendAhead).toEqual({ items: [], defaults: null, stayBookingId: null });
      expect(fresh.sharePage).toBeNull();
      for (const thing of fresh.thingsLeft.items) expect(thing.sentence).not.toMatch(/!/);
    } finally {
      await t.db.delete(schema.plans).where(eq(schema.plans.id, plan.id));
    }
  });

  it("a work trip for one: no star for a tool that does not count, so the stars still match the list", async () => {
    const kinds = templateConfig({ template: "work", workMode: "travel" }).kinds.on;
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ...base, template: "work", workMode: "travel", ownerId: lydia.id, title: "Chicago for work", expectedPeople: 1, kindsInUse: kinds, startDate: "2027-03-08", endDate: "2027-03-10" })
      .returning();
    try {
      const work = await loadPlanView(lydia, plan.id, { now: NOW });
      expect(work.plan).toMatchObject({ status: "upcoming", datesText: "Mar 8–10" });
      expect(work.words.timeline).toBe("Schedule");
      expect(work.figure.left).toBe(work.thingsLeft.count);
      const hollow = work.figure.stars.filter((star) => star.state === "hollow" || star.state === "next");
      expect(hollow.every((star) => star.thing !== null)).toBe(true);
      expect(work.figure.next?.thing).toBe(work.thingsLeft.next);
    } finally {
      await t.db.delete(schema.plans).where(eq(schema.plans.id, plan.id));
    }
  });
});

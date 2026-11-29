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
import { createTestDb, type TestDb } from "@/db/testing";
import {
  actBySchema,
  bookingDetailsSchema,
  expenseSplitSchema,
  placeRefSchema,
  rsvpQuestionsSchema,
  siteSectionsSchema,
  validateRsvpAnswers,
} from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import { computeReadiness, toolStates } from "@/lib/readiness";
import { isValidSlug } from "@/lib/slugs";
import { templateConfig } from "@/lib/templates";
import { addDays, daysUntil, diffDays, isBusinessDay, localDateOf, nightsBetween, utcToZoned } from "@/lib/time";
import { buildExamplePlan, exampleDays, exampleFirstDay } from "./example-plan";
import { findPlanData } from "./queries";
import { seedExamplePlan } from "./seed";
import { exampleHasBegun, planStatus } from "./status";

// A Thursday afternoon in Minneapolis, 23 days before Saturday, December 19.
const NOW = new Date("2026-11-26T21:30:00Z");
const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };

let t: TestDb;
let user: { id: string; home: typeof home };
let data: PlanData;

async function addUser(email: string, zone = home) {
  const [row] = await t.db.insert(schema.users).values({ email, name: "Lydia Hartley", passwordHash: "x", home: zone }).returning();
  await t.db.insert(schema.clocks).values({ userId: row.id, place: zone, isHome: true });
  return { id: row.id, home: zone };
}

beforeAll(async () => {
  t = await createTestDb();
  user = await addUser("lydia@example.com");
  const seeded = await seedExamplePlan(user, { now: NOW });
  expect(seeded.created).toBe(true);
  data = (await findPlanData(user, seeded.planId!))!;
});
afterAll(() => t.close());

describe("the example plan", () => {
  it("is Hartley Family Christmas, marked as the example, 23 days out for 8 nights", () => {
    // (23 days for an account made on November 26: see "the example's dates" below.)
    expect(data.plan).toMatchObject({
      title: "Hartley Family Christmas",
      isExample: true,
      template: "family_event",
      workMode: null,
      ownerId: user.id,
      startDate: "2026-12-19",
      endDate: "2026-12-27",
      dateStatus: "fixed",
      tz: "America/New_York",
      expectedPeople: 9,
      currency: "USD",
      archivedAt: null,
    });
    expect(daysUntil(data.plan.startDate!, data.plan.tz, NOW)).toBe(23);
    expect(nightsBetween(data.plan.startDate!, data.plan.endDate!)).toBe(8);
    expect(planStatus(data.plan, NOW)).toBe("upcoming");
    expect(data.plan.destination).toMatchObject({ kind: "city", name: "Orlando", region: "Florida", countryCode: "US" });
    expect(data.plan.kindsInUse).toEqual(["flight", "lodging", "car", "ride", "meal", "shipment"]);
    expect(data.plan.replyDeadline).toBe("2026-11-28");
  });

  it("opens as the trip is drawn: three things left, the minivan first, and most of its stars lit (finding D2)", () => {
    // The seam BUILD-SPEC section 6 names: computeReadiness(planData, templateConfig(plan), now).
    const readiness = computeReadiness(data, templateConfig(data.plan), NOW);
    expect(readiness.leftOut).toEqual([]);
    expect(readiness.thingsLeft.map((thing) => [thing.kind, thing.sentence, thing.waiting])).toEqual([
      ["car", "Find the minivan.", false],
      ["people", "Chris and Dana have not replied.", false],
      ["food", "The groceries can be ordered from Dec 12.", true],
    ]);
    expect(readiness.nextAction).toMatchObject({ component: "car", sentence: "Find the minivan.", dueBy: "2026-12-05", gain: 10 });
    // No chore is left: a to-do is not what the example is here to show.
    expect(readiness.thingsLeft.some((thing) => thing.kind === "task")).toBe(false);
    // The quiet number behind it (never a headline): everything but the car, two replies and the groceries.
    expect(readiness.score).toBe(84);
    expect(readiness.pace).toBe("needs_attention");
    const points = Object.fromEntries(readiness.breakdown.map((row) => [row.component, row.points]));
    // (A box that is on its way is a tick on its tile; the ring counts it three quarters there until it lands.)
    expect(points).toMatchObject({ gettingThere: 15, lodging: 15, car: 0, rides: 5, shipAhead: 3.75, schedule: 10, site: 5, tasks: 10 });
    expect(points.meals).toBeCloseTo(8.33, 1);
    expect(points.people).toBeCloseTo(11.67, 1);
    // And the ten tiles: seven with a tick, as drawn.
    const tiles = Object.fromEntries(toolStates(data, templateConfig(data.plan), NOW).map((tile) => [tile.tool, [tile.state, tile.tone]]));
    expect(tiles).toMatchObject({
      flights: ["All 9 booked", "done"],
      stay: ["Booked: Lakeside house", "done"],
      car: ["Needs you", "needs_you"],
      rides: ["3 rides set", "done"],
      food: ["2 deliveries set", "waiting"],
      "send-ahead": ["1 box on its way, arrives Dec 21", "done"],
      people: ["7 of 9", "underway"],
      schedule: ["5 things planned", "done"],
      page: ["Live", "done"],
    });
  });

  it("has nine people in three households coming from three cities", () => {
    expect(data.people).toHaveLength(9);
    expect(data.parties.map((party) => party.name)).toEqual(["The Minneapolis Hartleys", "The Seattle Hartleys", "Dana and Chris"]);
    expect(data.parties.map((party) => party.origin?.name)).toEqual(["Minneapolis", "Seattle", "Portland"]);
    const sizes = data.parties.map((party) => data.people.filter((person) => person.partyId === party.id).length);
    expect(sizes).toEqual([5, 2, 2]);
    expect(data.people.filter((person) => person.role === "organizer").map((person) => person.name)).toEqual(["Lydia Hartley"]);
    expect(data.people.filter((person) => person.ageGroup === "child").map((person) => person.childAge).sort()).toEqual([11, 5, 8]);
    // Every household has its own secret link.
    expect(new Set(data.parties.map((party) => party.guestToken)).size).toBe(3);
  });

  it("has flights booked for all nine, both ways", () => {
    const flights = data.bookings.filter((booking) => booking.kind === "flight");
    expect(flights).toHaveLength(3);
    expect(flights.every((booking) => booking.status === "booked" && booking.confirmationCode)).toBe(true);
    expect(new Set(flights.flatMap((booking) => booking.personIds)).size).toBe(9);
    for (const booking of flights) {
      if (booking.details.kind !== "flight") throw new Error("not a flight");
      const { segments } = booking.details;
      // Out to Orlando on the first day, home from Orlando on the last.
      expect(segments.some((segment) => segment.destinationIata === "MCO" && utcToZoned(segment.arrivesAt, segment.destinationTz).date === "2026-12-19")).toBe(true);
      expect(segments.some((segment) => segment.originIata === "MCO" && utcToZoned(segment.departsAt, segment.originTz).date === "2026-12-27")).toBe(true);
      // Each leg lands after it takes off, and each connection leaves after the leg before lands.
      segments.forEach((segment, index) => {
        expect(Date.parse(segment.arrivesAt)).toBeGreaterThan(Date.parse(segment.departsAt));
        if (index > 0) expect(Date.parse(segment.departsAt)).toBeGreaterThan(Date.parse(segments[index - 1].arrivesAt));
      });
      expect(booking.startsAt?.toISOString()).toBe(new Date(segments[0].departsAt).toISOString());
      expect(booking.endsAt?.toISOString()).toBe(new Date(segments.at(-1)!.arrivesAt).toISOString());
    }
    // The canonical one: Alaska 1054 from Seattle.
    expect(flights.map((booking) => booking.title)).toContain("AS 1054 SEA to MCO");
  });

  it("has an arrival and a departure for each household, read from its flight", () => {
    expect(data.arrivals).toHaveLength(6);
    for (const party of data.parties) {
      const rows = data.arrivals.filter((arrival) => arrival.partyId === party.id);
      expect(rows.map((arrival) => arrival.direction).sort()).toEqual(["arrival", "departure"]);
      for (const row of rows) {
        const booking = data.bookings.find((candidate) => candidate.id === row.bookingId);
        if (booking?.details.kind !== "flight") throw new Error("arrival without its flight");
        const segment = booking.details.segments[row.segmentIndex!];
        // The segment an arrival points at lands in Orlando; a departure's leaves from it.
        expect(row.direction === "arrival" ? segment.destinationIata : segment.originIata).toBe("MCO");
        expect(row.scheduledAt?.toISOString()).toBe(new Date(row.direction === "arrival" ? segment.arrivesAt : segment.departsAt).toISOString());
        expect(row.tz).toBe("America/New_York");
        expect([...row.personIds].sort()).toEqual([...booking.personIds].sort());
        expect(row.toPlace?.iata).toBe("MCO");
      }
    }
  });

  it("has the lakeside house booked for eight nights, with everyone in a room", () => {
    const [house] = data.bookings.filter((booking) => booking.kind === "lodging");
    expect(house).toMatchObject({ status: "booked", title: "Lakeside house", priceAmount: 384_000, priceCurrency: "USD" });
    if (house.details.kind !== "lodging") throw new Error("not lodging");
    expect(house.details.lodgingType).toBe("rental");
    expect(nightsBetween(house.details.checkInDate!, house.details.checkOutDate!)).toBe(8);
    expect(house.details.checkInDate).toBe(data.plan.startDate);
    expect(house.personIds).toHaveLength(9);
    expect(house.details.rooms.flatMap((room) => room.personIds).sort()).toEqual(data.people.map((person) => person.id).sort());
    expect(data.people.every((person) => person.lodgingBookingId === house.id && person.room)).toBe(true);
    // The private part exists, so the share page has something real to keep hidden.
    expect(house.details.accessNotes).toContain("code");
    expect(house.details.place?.addressLines).toEqual(["418 Lakeshore Loop"]);
  });

  it("has the rental car needing booking, past its recommended date and before its hard one", () => {
    const [car] = data.bookings.filter((booking) => booking.kind === "car");
    expect(car.status).toBe("needed");
    expect(car.confirmationCode).toBeNull();
    // T minus 45 and T minus 14 (Dec 5 when the plan starts Dec 19).
    expect(car.actBy).toEqual({ recommended: "2026-11-04", hard: "2026-12-05" });
    const today = localDateOf(NOW, data.plan.tz);
    expect(car.actBy.recommended! < today && today < car.actBy.hard!).toBe(true);
  });

  it("has one airport pickup, settled: Rob meets the two households that land in the evening", () => {
    const rides = data.bookings.filter((booking) => booking.kind === "ride");
    expect(rides).toHaveLength(1);
    const [pickup] = rides;
    expect(pickup.status).toBe("booked");
    if (pickup.details.kind !== "ride") throw new Error("not a ride");
    expect(pickup.details.rideType).toBe("personal_pickup");
    expect(pickup.details.fromPlace?.iata).toBe("MCO");
    expect(pickup.details.passengerIds).toHaveLength(4);
    const met = data.arrivals.filter((arrival) => pickup.details.kind === "ride" && pickup.details.arrivalIds.includes(arrival.id));
    expect(met).toHaveLength(2);
    expect(met.every((arrival) => arrival.direction === "arrival" && arrival.rideNeed === "needs_ride" && arrival.rideBookingId === pickup.id)).toBe(true);
    // One run: they land within 45 minutes of each other, and the pickup is after the last one.
    const landings = met.map((arrival) => arrival.scheduledAt!.getTime());
    expect(Math.abs(landings[0] - landings[1])).toBeLessThanOrEqual(45 * 60_000);
    expect(Date.parse(pickup.details.pickupAt!.at)).toBeGreaterThan(Math.max(...landings));
    // Settled: who, when, where, and the driver. Rob is the one with the minivan.
    const rob = data.people.find((person) => person.name === "Rob Hartley")!;
    expect(pickup.details.driverPersonId).toBe(rob.id);
    expect(met.every((arrival) => arrival.driverPersonId === rob.id)).toBe(true);
    expect(data.people.filter((person) => person.canDrive && person.vehicleSeats).map((person) => person.name)).toEqual(["Rob Hartley"]);
    // Nobody else is waiting on a ride that does not exist.
    expect(data.arrivals.filter((arrival) => arrival.rideNeed === "needs_ride" || arrival.rideNeed === "unknown")).toHaveLength(2);
    // Going home, Ruth and Walt's flight leaves before the car goes back: Rob takes them, and
    // their own page says so instead of "you're in the rental car" (finding P5).
    const early = data.arrivals.find((arrival) => arrival.direction === "departure" && arrival.fromLabel === "Seattle")!;
    expect(early).toMatchObject({ rideNeed: "driver_assigned", driverPersonId: rob.id });
  });

  it("has two food deliveries set and a grocery order planned whose window is not open yet", () => {
    const meals = data.bookings.filter((booking) => booking.kind === "meal");
    expect(meals.map((booking) => [booking.title, booking.status])).toEqual([
      ["Groceries for the first days", "planned"],
      ["Pizza night", "booked"],
      ["Christmas Eve dinner", "booked"],
    ]);
    const groceries = meals[0];
    if (groceries.details.kind !== "meal") throw new Error("not a meal");
    expect(groceries.details.mealType).toBe("groceries");
    expect(groceries.details.orderOpensOn).toBe("2026-12-12");
    expect(groceries.actBy.opensOn).toBe("2026-12-12");
    expect(groceries.actBy.opensOn! > localDateOf(NOW, data.plan.tz)).toBe(true);
    for (const meal of meals) {
      if (meal.details.kind !== "meal") throw new Error("not a meal");
      expect(meal.details.headcount).toBe(9);
      expect(meal.details.dietarySummary).toBe("1 vegetarian, 1 nut allergy");
      expect(meal.details.deliverToPlace?.name).toBe("Lakeside house");
    }
    // The roll-up matches the people.
    expect(data.people.filter((person) => person.dietaryTags.includes("vegetarian"))).toHaveLength(1);
    expect(data.people.filter((person) => person.dietaryTags.includes("nut_allergy"))).toHaveLength(1);
  });

  it("has one box sent ahead and on its way, due on a delivery day on or after check-in", () => {
    const boxes = data.bookings.filter((booking) => booking.kind === "shipment");
    expect(boxes).toHaveLength(1);
    const [box] = boxes;
    if (box.details.kind !== "shipment") throw new Error("not a shipment");
    expect(box.status).toBe("booked");
    expect(box.details.parcels).toHaveLength(1);
    expect(box.details.parcels[0]).toMatchObject({ status: "shipped", trackingNumber: "1Z999AA10123456784" });
    // Product spec 15.1: a rental house, so not before check-in. Dec 19 is a Saturday: Monday Dec 21.
    expect(box.details.destinationType).toBe("vacation_rental");
    expect(box.details.targetDeliveryDate).toBe("2026-12-21");
    expect(box.details.targetDeliveryDate! >= data.plan.startDate!).toBe(true);
    expect(isBusinessDay(box.details.targetDeliveryDate!)).toBe(true);
    expect(box.details.shipByDate).toBe("2026-12-10");
    expect(box.details.propertyAnswers?.confirmed).toBe(true);
    expect(box.details.lodgingBookingId).toBe(data.bookings.find((booking) => booking.kind === "lodging")?.id);
  });

  it("has seven of nine replied", () => {
    const invited = data.people.filter((person) => person.rsvpStatus !== "not_invited");
    expect(invited).toHaveLength(9);
    expect(data.people.filter((person) => person.rsvpStatus === "yes")).toHaveLength(7);
    const waiting = data.people.filter((person) => person.rsvpStatus === "invited");
    expect(waiting.map((person) => person.name)).toEqual(["Chris Okafor", "Dana Hartley"]);
    expect(waiting.every((person) => person.rsvpAt === null)).toBe(true);
    expect(data.people.filter((person) => person.rsvpStatus === "yes").every((person) => person.rsvpAt && person.rsvpVia)).toBe(true);
  });

  it("has five key moments, each with its day and its place: two at a time, three for the whole day", () => {
    expect(data.items).toHaveLength(5);
    expect(data.items.every((item) => item.isKeyMoment && item.type === "event")).toBe(true);
    const timed = data.items.filter((item) => item.startsAt);
    expect(timed.map((item) => item.title)).toEqual(["Christmas Eve dinner", "Christmas morning brunch"]);
    // A whole day needs no hour to be settled: the other three are all-day, each at a place.
    expect(data.items.filter((item) => !item.startsAt).map((item) => [item.title, item.allDay, item.place?.name])).toEqual([
      ["Everyone arrives, pizza night", true, "Lakeside house"],
      ["A day at the parks", true, "Lake Buena Vista"],
      ["Beach day", true, "Cocoa Beach"],
    ]);
    for (const item of data.items) {
      expect(item.localDate >= data.plan.startDate! && item.localDate <= data.plan.endDate!).toBe(true);
      if (item.startsAt) expect(utcToZoned(item.startsAt, item.startTz).date).toBe(item.localDate);
      // Schedule items can be public: none carries a street, and the house has no coordinates.
      expect(item.place?.addressLines).toBeUndefined();
      if (item.place?.kind === "lodging") expect(item.place.lat).toBeUndefined();
    }
    expect(utcToZoned(timed[0].startsAt!, timed[0].startTz).time).toBe("18:00");
  });

  it("puts Christmas Eve dinner on December 24 and the brunch on December 25 (findings P5 and A20)", () => {
    const on = (title: string) => data.items.find((item) => item.title === title)!.localDate;
    expect(on("Christmas Eve dinner")).toBe("2026-12-24");
    expect(on("Christmas morning brunch")).toBe("2026-12-25");
    // The caterer delivers that evening, and the balance is due that day.
    const dinner = data.bookings.find((booking) => booking.title === "Christmas Eve dinner")!;
    expect(localDateOf(dinner.startsAt!, dinner.startTz!)).toBe("2026-12-24");
    expect(data.expenses.find((expense) => expense.status === "planned")!.date).toBe("2026-12-24");
  });

  it("has a published share page at an address nobody can guess: never the bare, well-known one (finding S6)", () => {
    expect(data.site).toMatchObject({ status: "published", access: "link", theme: "invitation", title: "Hartley Family Christmas", repliesOpen: true });
    // Even the very first account's: "hartley-christmas-" and six random characters.
    expect(data.site!.slug).toMatch(/^hartley-christmas-[0-9a-z]{6}$/);
    expect(data.site!.slug).not.toBe("hartley-christmas");
    expect(isValidSlug(data.site!.slug)).toBe(true);
    expect(data.site!.publishedAt!.getTime()).toBeLessThan(NOW.getTime());
    expect(data.site!.unpublishOn).toBe(addDays(data.plan.endDate!, 30));
    expect(data.site!.sections.filter((section) => section.enabled).map((section) => section.type)).toEqual([
      "cover", "announcement", "details", "schedule", "rsvp", "stay", "getting_there", "who", "bring", "weather", "local_time", "faq", "contact",
    ]);
  });

  it("has five essential tasks, all done, and three things to bring with two claimed", () => {
    const essential = data.tasks.filter((task) => task.essential);
    expect(essential).toHaveLength(5);
    expect(essential.every((task) => task.done && task.doneAt)).toBe(true);
    expect(essential.map((task) => task.title)).toEqual([
      "Ask about dietary needs",
      "Send everyone the link to the page",
      "Arrange airport pickups",
      "Confirm who cooks what",
      "Tell Marisol which day the box arrives",
    ]);
    const bring = data.tasks.filter((task) => task.kind === "bring");
    expect(bring).toHaveLength(3);
    expect(bring.filter((task) => task.claimedByPersonId)).toHaveLength(2);
    // The template's own tasks are all there, under their keys.
    const keys = data.tasks.map((task) => task.ruleKey).filter(Boolean);
    expect(keys.sort()).toEqual(templateConfig(data.plan).seededTasks.map((task) => task.ruleKey).sort());
  });

  it("has a few expenses: $4,280.00 paid so far, split by household, and one still to come", () => {
    expect(data.expenses).toHaveLength(5);
    const paid = data.expenses.filter((expense) => expense.status === "paid");
    expect(paid.reduce((sum, expense) => sum + expense.amount, 0)).toBe(428_000);
    expect(data.expenses.filter((expense) => expense.status === "planned").map((expense) => expense.amount)).toEqual([36_200]);
    expect(data.expenses.filter((expense) => expense.split.method === "by_party")).toHaveLength(4);
    // A booking with a price points at its expense, and the expense points back.
    for (const booking of data.bookings.filter((candidate) => candidate.priceAmount !== null)) {
      const expense = data.expenses.find((candidate) => candidate.id === booking.expenseId);
      expect(expense?.bookingId, booking.title).toBe(booking.id);
    }
    expect(data.settlements).toEqual([]);
    expect(data.handoffs).toEqual([]);
  });

  it("stores only shapes the domain schemas accept, and ids that point at rows of this plan", () => {
    const personIds = new Set(data.people.map((person) => person.id));
    expect(placeRefSchema.safeParse(data.plan.destination).success).toBe(true);
    expect(placeRefSchema.safeParse(data.plan.origin).success).toBe(true);
    for (const party of data.parties) expect(placeRefSchema.safeParse(party.origin).success).toBe(true);
    for (const booking of data.bookings) {
      expect(bookingDetailsSchema.safeParse(booking.details).success, booking.title).toBe(true);
      expect(actBySchema.safeParse(booking.actBy).success).toBe(true);
      expect(booking.personIds.every((id) => personIds.has(id)), booking.title).toBe(true);
      if (booking.paidByPersonId) expect(personIds.has(booking.paidByPersonId)).toBe(true);
    }
    for (const expense of data.expenses) {
      expect(expenseSplitSchema.safeParse(expense.split).success).toBe(true);
      expect(expense.split.parts.every((part) => personIds.has(part.personId))).toBe(true);
    }
    for (const arrival of data.arrivals) expect(arrival.personIds.every((id) => personIds.has(id))).toBe(true);
    for (const item of data.items) if (item.place) expect(placeRefSchema.safeParse(item.place).success).toBe(true);
    expect(siteSectionsSchema.safeParse(data.site!.sections).success).toBe(true);
    expect(rsvpQuestionsSchema.safeParse(data.site!.rsvpQuestions).success).toBe(true);
    // The answers people gave are answers to the page's own questions.
    for (const person of data.people.filter((candidate) => Object.keys(candidate.rsvpAnswers).length > 0)) {
      const checked = validateRsvpAnswers(data.site!.rsvpQuestions, person.rsvpAnswers);
      expect(checked.ok && Object.keys(checked.answers).length === Object.keys(person.rsvpAnswers).length, person.name).toBe(true);
    }
  });

  it("puts the destination's clock on Home, tagged with the plan, to leave a week after it ends", async () => {
    const clocks = await t.db.select().from(schema.clocks).where(eq(schema.clocks.userId, user.id));
    expect(clocks).toHaveLength(2);
    const orlando = clocks.find((clock) => !clock.isHome)!;
    expect(orlando).toMatchObject({ source: "plan", planId: data.plan.id, pinned: false, expiresOn: "2027-01-03" });
    expect(orlando.place.name).toBe("Orlando");
  });
});

describe("seeding again", () => {
  it("does not make a second example", async () => {
    const count = async (table: typeof schema.plans | typeof schema.people | typeof schema.bookings | typeof schema.sites | typeof schema.clocks) =>
      (await t.db.select().from(table)).length;
    const before = { plans: await count(schema.plans), people: await count(schema.people), bookings: await count(schema.bookings), sites: await count(schema.sites), clocks: await count(schema.clocks) };

    const again = await seedExamplePlan(user, { now: new Date(NOW.getTime() + 3 * 86_400_000) });
    expect(again).toEqual({ planId: data.plan.id, created: false });
    // Two at once (a double submit) are no different.
    const both = await Promise.all([seedExamplePlan(user), seedExamplePlan(user)]);
    expect(both.map((result) => result.created)).toEqual([false, false]);

    const after = { plans: await count(schema.plans), people: await count(schema.people), bookings: await count(schema.bookings), sites: await count(schema.sites), clocks: await count(schema.clocks) };
    expect(after).toEqual(before);
    // And the one that is there was not touched.
    const [plan] = await t.db.select().from(schema.plans).where(eq(schema.plans.id, data.plan.id));
    expect(plan.startDate).toBe("2026-12-19");
  });

  it("gives every account its own example at its own address", async () => {
    const other = await addUser("other@example.com", { kind: "home", name: "Tokyo", tz: "Asia/Tokyo" });
    const seeded = await seedExamplePlan(other, { now: NOW });
    expect(seeded.created).toBe(true);
    expect(seeded.planId).not.toBe(data.plan.id);
    const theirs = (await findPlanData(other, seeded.planId!))!;
    expect(theirs.site!.slug).toMatch(/^hartley-christmas-[0-9a-z]{6}$/);
    expect(isValidSlug(theirs.site!.slug)).toBe(true);
    expect(theirs.people).toHaveLength(9);
    // No row is shared between the two plans.
    const mine = new Set([...data.people, ...data.parties, ...data.bookings, ...data.tasks].map((row) => row.id));
    expect([...theirs.people, ...theirs.parties, ...theirs.bookings, ...theirs.tasks].some((row) => mine.has(row.id))).toBe(false);
    // One user's example is not the other's to load.
    expect(await findPlanData(user, seeded.planId!)).toBeNull();
    expect(await findPlanData(other, data.plan.id)).toBeNull();
  });

  it("leaves the example removed for someone who removed it, unless asked to bring it back", async () => {
    const gone = await addUser("gone@example.com");
    await t.db.update(schema.users).set({ exampleState: "removed" }).where(eq(schema.users.id, gone.id));
    expect(await seedExamplePlan(gone, { now: NOW })).toEqual({ planId: null, created: false });
    expect(await t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, gone.id))).toHaveLength(0);

    const back = await seedExamplePlan(gone, { now: NOW, restore: true });
    expect(back.created).toBe(true);
    const [account] = await t.db.select().from(schema.users).where(eq(schema.users.id, gone.id));
    expect(account.exampleState).toBe("seeded");
  });

  it("is put away by itself when its first day arrives, and comes back as a fresh one with fresh dates (decision 1)", async () => {
    const guest = await addUser("looking@example.com");
    const first = (await seedExamplePlan(guest, { now: NOW })).planId!;
    const [made] = await t.db.select().from(schema.plans).where(eq(schema.plans.id, first));
    // The day before it is still coming up; on its first day, and ever after, it is put away.
    expect(planStatus(made, new Date("2026-12-18T15:00:00Z"))).toBe("upcoming");
    expect(exampleHasBegun(made, new Date("2026-12-18T15:00:00Z"))).toBe(false);
    for (const moment of ["2026-12-19T15:00:00Z", "2026-12-24T15:00:00Z", "2026-12-27T15:00:00Z", "2027-03-01T15:00:00Z"]) {
      // Never under way, never finished (so never Travel day, and never kept in Your sky).
      expect(planStatus(made, new Date(moment)), moment).toBe("archived");
      expect(exampleHasBegun(made, new Date(moment)), moment).toBe(true);
    }
    // A plan of her own with the same dates is simply a plan.
    expect(planStatus({ ...made, isExample: false }, new Date("2026-12-24T15:00:00Z"))).toBe("in_progress");
    expect(planStatus({ ...made, isExample: false }, new Date("2027-03-01T15:00:00Z"))).toBe("past");

    // Seeding again before its days have come leaves the one that is there.
    expect(await seedExamplePlan(guest, { now: new Date("2026-12-10T15:00:00Z"), restore: true })).toEqual({ planId: first, created: false });
    // Sign-up's own call never replaces it, even afterwards.
    expect(await seedExamplePlan(guest, { now: new Date("2026-12-28T15:00:00Z") })).toEqual({ planId: first, created: false });
    // "Bring back the example" once its days have come: the old one makes way for a fresh one.
    const again = await seedExamplePlan(guest, { now: new Date("2026-12-28T15:00:00Z"), restore: true });
    expect(again.created).toBe(true);
    expect(again.planId).not.toBe(first);
    const plans = await t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, guest.id));
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ id: again.planId, isExample: true, startDate: "2027-12-19", endDate: "2027-12-27" });
    expect(planStatus(plans[0], new Date("2026-12-28T15:00:00Z"))).toBe("upcoming");
    // Nothing of the old one is left behind.
    expect(await t.db.select().from(schema.people).where(eq(schema.people.planId, first))).toHaveLength(0);
    expect(await t.db.select().from(schema.sites).where(eq(schema.sites.planId, first))).toHaveLength(0);
  });

  it("does nothing for an account that does not exist", async () => {
    expect(await seedExamplePlan({ id: "nobody000000", home }, { now: NOW })).toEqual({ planId: null, created: false });
  });
});

describe("the example's dates", () => {
  it("are the next Christmas week, 23 days out when the calendar allows, and always hold December 24 and 25", () => {
    const first = (today: string) => exampleFirstDay(today);
    // As drawn: an account made on or before November 26 gets December 19 to 27.
    expect(first("2026-11-26")).toBe("2026-12-19");
    expect(first("2026-06-01")).toBe("2026-12-19");
    expect(first("2027-01-02")).toBe("2027-12-19");
    // Nearer than that it starts 23 days from today, while Christmas Eve still falls after arrival day.
    expect(first("2026-11-27")).toBe("2026-12-20");
    expect(first("2026-11-29")).toBe("2026-12-22");
    expect(first("2026-11-30")).toBe("2026-12-23");
    // Closer still it starts December 23, until that is under ten days away; then it is next year's.
    expect(first("2026-12-05")).toBe("2026-12-23");
    expect(first("2026-12-13")).toBe("2026-12-23");
    expect(first("2026-12-14")).toBe("2027-12-19");
    expect(first("2026-12-25")).toBe("2027-12-19");
    expect(first("2026-12-31")).toBe("2027-12-19");

    // Whatever day of the year: never nearer than ten days, eight nights, and the two days inside it.
    for (let offset = 0; offset < 366; offset += 1) {
      const today = addDays("2026-01-01", offset);
      const start = first(today);
      expect(diffDays(today, start), today).toBeGreaterThanOrEqual(10);
      const days = exampleDays(start);
      expect(addDays(start, days.eve).endsWith("-12-24"), today).toBe(true);
      expect(addDays(start, days.morning).endsWith("-12-25"), today).toBe(true);
      // After arrival day and before the morning everyone flies home.
      expect(days.eve, today).toBeGreaterThanOrEqual(1);
      expect(days.morning, today).toBeLessThanOrEqual(7);
      // Four different days for the four moments after arrival.
      expect(new Set([days.eve, days.morning, days.parks, days.beach]).size, today).toBe(4);
      for (const day of [days.parks, days.beach]) expect(day >= 1 && day <= 7, today).toBe(true);
    }
  });

  it("builds a plan that makes sense whenever the account is made", () => {
    const moments = [
      "2026-11-26T21:30:00Z",
      "2026-11-27T04:59:00Z", // 11:59 PM in Orlando
      "2026-11-27T05:00:00Z", // midnight in Orlando
      "2026-11-29T15:00:00Z", // the week it starts 23 days out and not on the 19th
      "2026-03-07T12:00:00Z", // most of a year ahead
      "2026-12-08T12:00:00Z", // two weeks before
      "2026-12-20T12:00:00Z", // during Christmas week: next year's
    ];
    for (const moment of moments) {
      const now = new Date(moment);
      const rows = buildExamplePlan({ ownerId: "owner0000000", slug: "hartley-christmas-abc123", now });
      expect(daysUntil(rows.plan.startDate!, rows.plan.tz, now), moment).toBeGreaterThanOrEqual(10);
      expect(diffDays(rows.plan.startDate!, rows.plan.endDate!), moment).toBe(8);
      // Whatever the season, every booking still parses and the flights still make sense.
      for (const booking of rows.bookings) {
        expect(bookingDetailsSchema.safeParse(booking.details).success, `${moment} ${booking.title}`).toBe(true);
        if (booking.startsAt && booking.endsAt) expect(booking.endsAt.getTime(), booking.title).toBeGreaterThan(booking.startsAt.getTime());
      }
      // The dinner and the brunch are on their own dates, inside the plan, on different days from the two days out.
      const on = (title: string) => rows.items.find((item) => item.title === title)!.localDate;
      expect(on("Christmas Eve dinner").endsWith("-12-24"), moment).toBe(true);
      expect(on("Christmas morning brunch").endsWith("-12-25"), moment).toBe(true);
      expect(new Set(rows.items.map((item) => item.localDate)).size, moment).toBe(5);
      const box = rows.bookings.find((booking) => booking.kind === "shipment")!;
      if (box.details.kind !== "shipment") throw new Error("not a shipment");
      expect(box.details.targetDeliveryDate! >= rows.plan.startDate!, moment).toBe(true);
      expect(isBusinessDay(box.details.targetDeliveryDate!), moment).toBe(true);
      expect(box.details.targetDeliveryDate!.endsWith("-12-25"), moment).toBe(false);
    }
  });

  it("builds fresh ids every time", () => {
    const a = buildExamplePlan({ ownerId: "owner0000000", slug: "a-slug", now: NOW });
    const b = buildExamplePlan({ ownerId: "owner0000000", slug: "b-slug", now: NOW });
    expect(a.plan.id).not.toBe(b.plan.id);
    expect(a.people.map((person) => person.id)).not.toEqual(b.people.map((person) => person.id));
  });
});

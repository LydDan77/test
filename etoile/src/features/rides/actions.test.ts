import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const session: { user: unknown } = { user: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => session.user,
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import type { Booking, User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { cancelBooking, changeSearch, saveBooking } from "@/features/booking/actions";
import { flowModel } from "@/features/booking/model";
import { flowContext } from "@/features/booking/kinds";
import { seedExamplePlan } from "@/features/plans/seed";
import { loadPlanView } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { localDateOf, zonedToUtc } from "@/lib/time";
import { emptyBookingDetails } from "@/lib/domain";
import { addDays } from "@/lib/time";
import { addRide, choosePickup, keepRide, removeRide, settleRides, startCar, theyHaveIt } from "./actions";
import { driverChoices, findSubject, likelyDriver, ridesModel, type RideSubject } from "./model";
import { airportWords, dayWords, detailOf, headline, orphanWords, statusOf, tellLines } from "./words";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const ET = "America/New_York";

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
/** A fresh copy of the example plan for every test: three landings at Orlando, one pickup planned with nobody driving. */
let planId: string;
let strangerPlanId: string;

function asSessionUser(row: User): SessionUser {
  const { passwordHash: _passwordHash, ...user } = row;
  void _passwordHash;
  return user;
}

async function addUser(email: string, name: string): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  return asSessionUser(row);
}

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const entry of Array.isArray(value) ? value : [value]) data.append(name, entry);
  return data;
}

const load = async (user: SessionUser = lydia, id: string = planId) => {
  const view = await loadPlanView(user, id, { now: new Date(), include: ["people", "booking", "schedule"] });
  return { view, model: ridesModel(view), clock: flowContext(view, user).clock as (at: string, tz: string) => string };
};
const rides = async (id: string = planId): Promise<Booking[]> => t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, id), eq(schema.bookings.kind, "ride")));
const arrivals = async (id: string = planId) => t.db.select().from(schema.arrivals).where(and(eq(schema.arrivals.planId, id), eq(schema.arrivals.direction, "arrival")));
const person = async (name: string) => (await t.db.select().from(schema.people).where(eq(schema.people.planId, planId))).find((row) => row.name.startsWith(name))!;
const redirected = (to: RegExp) => expect.objectContaining({ message: expect.stringMatching(to) });

/**
 * The example plan the way these tests were written for it: its one airport pickup planned,
 * with nobody named to drive yet. (The example itself now opens with that pickup settled, Rob
 * driving: finding D2. Rides is tested from the unsettled state, which is where a real plan starts.)
 */
async function unsettlePickup(id: string): Promise<void> {
  for (const row of await rides(id)) {
    if (row.details.kind !== "ride" || row.details.rideType !== "personal_pickup") continue;
    const { driverPersonId: _driver, vehicleSeats: _seats, ...details } = row.details;
    void _driver;
    void _seats;
    await t.db.update(schema.bookings).set({ status: "planned", details }).where(eq(schema.bookings.id, row.id));
  }
  await t.db.update(schema.arrivals).set({ driverPersonId: null }).where(eq(schema.arrivals.planId, id));
  await t.db.update(schema.arrivals).set({ rideNeed: "rental_car" }).where(and(eq(schema.arrivals.planId, id), eq(schema.arrivals.direction, "departure"), eq(schema.arrivals.rideNeed, "driver_assigned")));
  await t.db.update(schema.tasks).set({ done: false, doneAt: null }).where(and(eq(schema.tasks.planId, id), eq(schema.tasks.ruleKey, "template:airport-pickups")));
}

/** The landing day of the example plan, at Orlando. */
const landingDay = (subject: RideSubject) => localDateOf(subject.moments[0].at.at, ET);

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  stranger = await addUser("someone.else@example.com", "Someone Else");
  strangerPlanId = (await seedExamplePlan(stranger, { now: new Date() })).planId!;
  await unsettlePickup(strangerPlanId);
});
afterAll(() => t.close());
beforeEach(async () => {
  session.user = lydia;
  await t.db.delete(schema.plans).where(eq(schema.plans.ownerId, lydia.id));
  await t.db.update(schema.users).set({ exampleState: "seeded" }).where(eq(schema.users.id, lydia.id));
  planId = (await seedExamplePlan(lydia, { now: new Date() })).planId!;
  await unsettlePickup(planId);
});

describe("the model, read off the example plan", () => {
  it("lists the landings earliest first, with landings that share a ride as one", async () => {
    const { view, model, clock } = await load();
    expect(model.arrivals.map((subject) => subject.firstNames)).toEqual([
      ["Lydia", "Rob", "Theo", "June", "Wes"],
      ["Dana", "Chris", "Ruth", "Walt"],
    ]);
    const [hosts, others] = model.arrivals;
    expect(hosts).toMatchObject({ how: "rental", open: false, yours: true });
    expect(others).toMatchObject({ how: "undecided", open: true, yours: false });
    expect(others.moments.map((moment) => `${moment.flight} from ${moment.otherEnd} ${clock(moment.at.at, moment.at.tz)}`)).toEqual(["UA 2041 from Portland 6:20 PM", "AS 1054 from Seattle 6:50 PM"]);
    expect(model.nextOpen?.key).toBe(others.key);
    expect(model.openCount).toBe(1);
    expect(model.arrivalsChosen).toBe(false);

    const words = headline(view, model);
    expect(words.title).toBe(`Nine people land at Orlando airport on ${dayWords(landingDay(hosts))}.`);
    expect(words.lead).toBe("Here’s who needs a ride.");
    expect(statusOf(view, others, clock)).toEqual({ kind: "wait", words: "Pickup planned, nobody is driving yet" });
    expect(airportWords(others.airport, { code: true })).toBe("Orlando airport (MCO)");
  });

  it("works each way back out from its flight, and offers who could drive", async () => {
    const { view, model, clock } = await load();
    // Three flights home, each with a leave-by time from the booking logic's own proposal.
    expect(model.departures).toHaveLength(3);
    const first = model.departures[0];
    expect(first.firstNames).toEqual(["Ruth", "Walt"]);
    expect(clock(first.moments[0].at.at, first.moments[0].at.tz)).toBe("8:15 AM");
    expect(first.pickupBecause).toMatch(/before the 8:15 AM flight/);
    expect(Date.parse(first.pickupAt!.at)).toBeLessThan(Date.parse(first.moments[0].at.at));

    const others = model.arrivals[1];
    const drivers = driverChoices(view, others);
    // Grown-ups who are not on those flights; the ones who drive first. No children, no passengers.
    expect(drivers.map((driver) => driver.firstName)).toEqual(["Lydia", "Rob"]);
    expect(drivers.find((driver) => driver.firstName === "Rob")).toMatchObject({ seats: 6, fits: true });
    expect(drivers.find((driver) => driver.personId === likelyDriver(others, drivers))?.firstName).toBe("Rob");
  });

  it("finds one landing of a shared ride by its own key, and nothing for a key that is not on the board", async () => {
    const { view, model } = await load();
    const group = model.arrivals[1];
    const one = findSubject(view, model, group.rows[0].key);
    expect(one?.firstNames).toEqual(["Dana", "Chris"]);
    expect(findSubject(view, model, "arrival:nothing-here")).toBeNull();
    expect(findSubject(view, model, `${group.rows[0].key}~${model.departures[0].rows[0].key}`)).toBeNull();
    // A row of somebody else's plan names nothing here.
    const theirs = await load(stranger, strangerPlanId);
    expect(findSubject(view, model, theirs.model.arrivals[1].key)).toBeNull();
  });
});

describe("choosePickup", () => {
  it("puts the pickup on record with its driver, door and time: a stop on the schedule, and each person's line", async () => {
    const before = await load();
    const subject = before.model.nextOpen!;
    const rob = await person("Rob");
    const day = landingDay(subject);

    await expect(choosePickup(null, form({ planId, ride: subject.key, driver: rob.id, door: "Door 4", date: day, time: "19:20" }))).rejects.toEqual(redirected(/^REDIRECT \/plans\/.+\/rides\?step=tell&chosen=1$/));

    // The planned pickup was theirs alone: it is changed in place, not doubled.
    const all = await rides();
    expect(all).toHaveLength(1);
    const [ride] = all;
    expect(ride).toMatchObject({ status: "booked", title: "Rob picks up Dana, Chris, Ruth and Walt", startTz: ET });
    expect(ride.details).toMatchObject({ kind: "ride", rideType: "personal_pickup", driverPersonId: rob.id, vehicleSeats: 6, fromPlace: { iata: "MCO", notes: "Door 4" }, toPlace: { name: "Lakeside house" } });
    expect(ride.details.kind === "ride" && ride.details.arrivalIds).toHaveLength(2);
    expect(ride.details.kind === "ride" && ride.details.passengerIds).toHaveLength(4);
    const met = (await arrivals()).filter((row) => row.rideBookingId === ride.id);
    expect(met).toHaveLength(2);
    // Who drives is read from the ride itself: the landings only say which ride meets them.
    for (const row of met) expect(row).toMatchObject({ rideNeed: "needs_ride", driverPersonId: null });

    const after = await load();
    const settled = after.model.arrivals[1];
    expect(settled).toMatchObject({ how: "pickup", settled: true, open: false, door: "Door 4", driver: { name: "Rob" } });
    expect(after.model.arrivalsChosen).toBe(true);
    expect(statusOf(after.view, settled, after.clock)).toEqual({ kind: "done", words: "Rob is picking them up at 7:20 PM" });
    // It is a stop on that day in the schedule, and the trip's tile says the rides are set.
    const stop = after.view.schedule.timeline.find((item) => item.type === "ride");
    expect(stop).toMatchObject({ localDate: day, title: "Rob drives from MCO to Lakeside house" });
    expect(after.view.tools.find((tool) => tool.tool === "rides")).toMatchObject({ tone: "done" });

    const lines = tellLines(after.view, after.model, after.clock).filter((line) => line.direction === "arrival");
    // One line for each household on the ride (a couple is told once), and one for the driver.
    expect(lines.map((line) => line.name)).toEqual(["Dana and Chris", "Ruth and Walt", "Rob"]);
    expect(lines[0].text).toBe(`Dana and Chris: Rob picks you up at door 4, Orlando airport, about 7:20 PM on ${dayWords(day)}.`);
    expect(lines[2].text).toMatch(/^Rob: You’re picking up Dana, Chris, Ruth and Walt at door 4, Orlando airport, about 7:20 PM on .+\. Leave by 6:30 PM\.$/);
  });

  it("says what is wrong under the field, and writes nothing", async () => {
    const { model } = await load();
    const subject = model.nextOpen!;
    const rob = await person("Rob");
    const ruth = await person("Ruth");
    const day = landingDay(subject);
    const send = (fields: Record<string, string>) => choosePickup(null, form({ planId, ride: subject.key, driver: rob.id, door: "", date: day, time: "19:20", ...fields }));

    expect(await send({ driver: "" })).toMatchObject({ ok: false, fieldErrors: { driver: ["Choose who is driving."] }, values: { time: "19:20" } });
    expect(await send({ time: "7pm" })).toMatchObject({ ok: false, fieldErrors: { time: ["Enter the time, like 7:15 PM."] } });
    expect(await send({ time: "17:00" })).toMatchObject({ ok: false, fieldErrors: { time: ["That’s before they land. Choose a later time."] } });
    // Someone on the flight cannot collect themselves, and an id from nowhere is nobody.
    expect(await send({ driver: ruth.id })).toMatchObject({ ok: false, fieldErrors: { driver: ["Choose someone from the list to drive."] } });
    expect(await send({ driver: "0000000000zz" })).toMatchObject({ ok: false, fieldErrors: { driver: ["Choose someone from the list to drive."] } });
    expect(await choosePickup(null, form({ planId, ride: "arrival:gone", driver: rob.id, door: "", date: day, time: "19:20" }))).toMatchObject({ ok: false, error: expect.stringMatching(/changed since you opened/) });

    const [ride] = await rides();
    expect(ride).toMatchObject({ status: "planned" });
    expect(ride.details).not.toHaveProperty("driverPersonId");
  });

  it("asks again when the pickup is later called off on its own screen", async () => {
    const before = await load();
    const subject = before.model.nextOpen!;
    const rob = await person("Rob");
    await expect(choosePickup(null, form({ planId, ride: subject.key, driver: rob.id, door: "", date: landingDay(subject), time: "19:20" }))).rejects.toThrow(/REDIRECT/);
    const [ride] = await rides();
    await expect(cancelBooking(null, form({ planId, bookingId: ride.id }))).rejects.toThrow(/REDIRECT/);

    const after = await load();
    // With no ride between them any more, the two landings half an hour apart are still offered as one.
    expect(after.model.arrivals).toHaveLength(2);
    expect(after.model.arrivals[1]).toMatchObject({ how: "undecided", open: true, driver: null, firstNames: ["Dana", "Chris", "Ruth", "Walt"] });
    expect(after.model.arrivals[1].rows.every((row) => row.runId !== null)).toBe(true);
    expect(statusOf(after.view, after.model.arrivals[1], after.clock)).toEqual({ kind: "wait", words: "Needs a ride" });
    expect(after.view.tools.find((tool) => tool.tool === "rides")).toMatchObject({ tone: "needs_you" });
    expect(after.view.schedule.timeline.find((item) => item.type === "ride")).toBeUndefined();
  });

  it("refuses another account's plan, and a driver from another plan", async () => {
    const theirs = await load(stranger, strangerPlanId);
    const subject = theirs.model.nextOpen!;
    const rob = await person("Rob");
    const day = landingDay(subject);
    // Lydia is signed in: the stranger's plan is not hers.
    await expect(choosePickup(null, form({ planId: strangerPlanId, ride: subject.key, driver: rob.id, door: "", date: day, time: "19:20" }))).rejects.toThrow("NOT_FOUND");
    // And her own plan does not know the stranger's rows.
    expect(await choosePickup(null, form({ planId, ride: subject.key, driver: rob.id, door: "", date: day, time: "19:20" }))).toMatchObject({ ok: false });
    expect((await rides(strangerPlanId))[0]).toMatchObject({ status: "planned" });
  });
});

describe("startCar", () => {
  it("plans a car for one landing of a shared pickup, and the search opens Uber and Lyft with both ends", async () => {
    const before = await load();
    const group = before.model.nextOpen!;
    const danaAndChris = group.rows[0];

    let to = "";
    try {
      await startCar(null, form({ planId, ride: danaAndChris.key }));
    } catch (error) {
      to = (error as Error).message;
    }
    expect(to).toMatch(/^REDIRECT \/plans\/.+\/rides\?for=b-[0-9a-z]{12}$/);
    const bookingId = to.split("for=b-")[1];

    const all = await rides();
    expect(all).toHaveLength(2);
    const car = all.find((ride) => ride.id === bookingId)!;
    const pickup = all.find((ride) => ride.id !== bookingId)!;
    expect(car).toMatchObject({ status: "planned", title: "Ride from the airport for Dana and Chris" });
    expect(car.details).toMatchObject({ kind: "ride", rideType: "rideshare", arrivalIds: [danaAndChris.arrivalId] });
    // Only what differs from the plan's own proposal is written: the time goes on following the flight.
    expect(car.details).not.toHaveProperty("pickupAt");
    // The pickup that was planned for all four now meets Ruth and Walt only.
    expect(pickup.title).toBe("Airport pickup for Ruth and Walt");
    expect(pickup.details.kind === "ride" && pickup.details.passengerIds).toHaveLength(2);
    expect(pickup.details.kind === "ride" && pickup.details.arrivalIds).toHaveLength(1);
    expect((await arrivals()).find((row) => row.id === danaAndChris.arrivalId)).toMatchObject({ rideNeed: "needs_ride", rideBookingId: bookingId, driverPersonId: null });

    const after = await load();
    const target = flowModel(after.view, "ride").open.find((entry) => entry.booking?.id === bookingId)!;
    expect(target.search.kind === "ride" && target.search.query).toMatchObject({ pickupTime: "18:50", passengers: 2, fromPlace: { iata: "MCO" }, toPlace: { name: "Lakeside house" } });
    expect(target.search.fields.find((field) => field.key === "pickup")?.because).toBe("30 minutes after they land");
    const uber = new URL(target.links.find((link) => link.provider === "uber")!.url);
    expect(uber.origin + uber.pathname).toBe("https://m.uber.com/ul/");
    expect(uber.searchParams.get("pickup[latitude]")).toBe("28.4322");
    expect(uber.searchParams.get("dropoff[latitude]")).toBe("28.4955");
    expect(uber.searchParams.get("dropoff[nickname]")).toBe("Lakeside house");
    const lyft = new URL(target.links.find((link) => link.provider === "lyft")!.url);
    expect(lyft.searchParams.get("destination[longitude]")).toBe("-81.5348");
    // What no link can carry is said plainly, to copy.
    expect(target.links[0].unfilled.map((item) => item.label)).toContain("Pick-up time");

    const [, second, third] = after.model.arrivals;
    expect(second).toMatchObject({ how: "car", settled: false, firstNames: ["Dana", "Chris"] });
    expect(third).toMatchObject({ how: "undecided", open: true, firstNames: ["Ruth", "Walt"] });
    expect(after.model.toReserve.map((subject) => subject.key)).toEqual([second.key]);
  });

  it("goes through the shared flow: a changed time, then the booking saved as an Uber", async () => {
    const before = await load();
    const row = before.model.nextOpen!.rows[0];
    await expect(startCar(null, form({ planId, ride: row.key }))).rejects.toThrow(/REDIRECT/);
    const car = (await rides()).find((ride) => ride.status === "planned" && ride.title.startsWith("Ride from the airport"))!;
    const target = `b-${car.id}`;
    const day = localDateOf(row.at!.at, ET);

    expect(await changeSearch(null, form({ planId, kind: "ride", target, row: "pickup", pickupDate: day, pickupTime: "19:05" }))).toMatchObject({ ok: true, target });
    expect(await changeSearch(null, form({ planId, kind: "ride", target, row: "pickup", pickupDate: day, pickupTime: "" }))).toMatchObject({ ok: false, fieldErrors: { pickupTime: ["Add the pick-up time, like 7:20 PM."] } });
    expect(await saveBooking(null, form({ planId, kind: "ride", target, via: "uber", pickupDate: day, pickupTime: "", code: "", price: "" }))).toMatchObject({ ok: false, fieldErrors: { pickupTime: ["Add the pick-up time, like 7:20 PM."] } });

    await expect(saveBooking(null, form({ planId, kind: "ride", target, via: "uber", pickupDate: day, pickupTime: "19:05", code: "", price: "41.80" }))).rejects.toEqual(redirected(new RegExp(`^REDIRECT /plans/${planId}/rides\\?booked=${car.id}$`)));
    const [saved] = (await rides()).filter((ride) => ride.id === car.id);
    expect(saved).toMatchObject({ status: "booked", title: "Uber from the airport for Dana and Chris", vendorName: "Uber", confirmationCode: null, priceAmount: 4180 });
    expect(saved.details).toMatchObject({ rideType: "rideshare", arrivalIds: [row.arrivalId], fromPlace: { iata: "MCO" }, toPlace: { name: "Lakeside house" } });

    const after = await load();
    const subject = after.model.arrivals.find((entry) => entry.ride?.id === car.id)!;
    expect(subject).toMatchObject({ how: "car", settled: true });
    expect(statusOf(after.view, subject, after.clock)).toEqual({ kind: "done", words: "Uber booked for 7:05 PM" });
    expect(tellLines(after.view, after.model, after.clock)[0].text).toMatch(/^Dana and Chris: An Uber is booked to bring you from Orlando airport to Lakeside house, at 7:05 PM on /);
  });

  it("refuses another account's plan", async () => {
    const theirs = await load(stranger, strangerPlanId);
    await expect(startCar(null, form({ planId: strangerPlanId, ride: theirs.model.nextOpen!.key }))).rejects.toThrow("NOT_FOUND");
    expect(await startCar(null, form({ planId, ride: theirs.model.nextOpen!.key }))).toMatchObject({ ok: false });
    expect(await rides(strangerPlanId)).toHaveLength(1);
  });
});

describe("theyHaveIt", () => {
  it("keeps the answer on their arrivals and takes the planned pickup away", async () => {
    const { model } = await load();
    const subject = model.nextOpen!;
    await expect(theyHaveIt(null, form({ planId, ride: subject.key, how: "own" }))).rejects.toEqual(redirected(/rides\?step=tell&chosen=1$/));
    expect(await rides()).toHaveLength(0);
    for (const row of (await arrivals()).filter((arrival) => subject.rows.some((mine) => mine.arrivalId === arrival.id))) {
      expect(row).toMatchObject({ rideNeed: "not_needed", rideBookingId: null, driverPersonId: null });
    }
    const after = await load();
    expect(after.model.arrivals.map((entry) => entry.how)).toEqual(["rental", "own", "own"]);
    expect(statusOf(after.view, after.model.arrivals[1], after.clock)).toEqual({ kind: "done", words: "They’ve got it" });
    expect(tellLines(after.view, after.model, after.clock)[0].text).toMatch(/^Dana and Chris: You’re making your own way from Orlando airport on .+\. We’re at Lakeside house, 418 Lakeshore Loop, Windermere, Florida 34786\.$/);
  });

  it("walks on to the next landing still to choose for", async () => {
    const { model } = await load();
    const group = model.nextOpen!;
    await expect(theyHaveIt(null, form({ planId, ride: group.rows[0].key, how: "own" }))).rejects.toEqual(redirected(new RegExp(`rides\\?ride=${encodeURIComponent(group.rows[1].key)}$`)));
    // The pickup stays for the two it still meets.
    const [pickup] = await rides();
    expect(pickup.title).toBe("Airport pickup for Ruth and Walt");
  });

  it("offers a rental car that is booked to those who share it, and keeps that answer", async () => {
    const before = await load();
    const [hosts, others] = before.model.arrivals;
    // The car is still to book: nobody is offered it, and the hosts' own answer says so.
    expect(hosts.rental).toBeNull();
    expect(statusOf(before.view, hosts, before.clock)).toEqual({ kind: "going", words: "Riding in the rental car, once it’s booked" });

    // The minivan is booked, picked up at Orlando airport, for the five hosts and for Dana and Chris.
    const [car] = await t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, planId), eq(schema.bookings.kind, "car")));
    const dana = await person("Dana");
    const chris = await person("Chris");
    const pickupAt = { at: new Date(Date.parse(hosts.moments[0].at.at) + 45 * 60_000).toISOString(), tz: ET };
    await t.db
      .update(schema.bookings)
      .set({ status: "booked", title: "Alamo minivan", personIds: [...car.personIds, dana.id, chris.id], details: { ...car.details, kind: "car", pickupPlace: hosts.airport!, pickupAt, driverPersonIds: [] } as Booking["details"] })
      .where(eq(schema.bookings.id, car.id));

    const booked = await load();
    expect(booked.model.arrivals[0]).toMatchObject({ how: "rental", rental: { bookingId: car.id, title: "Alamo minivan" } });
    expect(statusOf(booked.view, booked.model.arrivals[0], booked.clock)).toEqual({ kind: "done", words: "Riding in the rental car" });
    // Dana and Chris share it; Ruth and Walt do not.
    const danaAndChris = findSubject(booked.view, booked.model, others.rows[0].key)!;
    const ruthAndWalt = findSubject(booked.view, booked.model, others.rows[1].key)!;
    expect(danaAndChris.rental).toMatchObject({ bookingId: car.id });
    expect(ruthAndWalt.rental).toBeNull();
    expect(await theyHaveIt(null, form({ planId, ride: ruthAndWalt.key, how: "rental" }))).toMatchObject({ ok: false, error: expect.stringMatching(/no rental car booked for them/) });

    await expect(theyHaveIt(null, form({ planId, ride: danaAndChris.key, how: "rental" }))).rejects.toThrow(/REDIRECT/);
    expect((await arrivals()).find((row) => row.id === danaAndChris.rows[0].arrivalId)).toMatchObject({ rideNeed: "rental_car", rideBookingId: null });
    const after = await load();
    expect(after.model.arrivals.map((subject) => subject.how)).toEqual(["rental", "rental", "undecided"]);
    expect(tellLines(after.view, after.model, after.clock)[0].text).toMatch(/^Dana and Chris: You’re riding in the rental car from Orlando airport on /);
  });

  it("refuses the rental car when none is booked for them, an answer it does not know, and another account's plan", async () => {
    const { model } = await load();
    const subject = model.nextOpen!;
    expect(await theyHaveIt(null, form({ planId, ride: subject.key, how: "rental" }))).toMatchObject({ ok: false, error: expect.stringMatching(/no rental car booked/) });
    expect(await theyHaveIt(null, form({ planId, ride: subject.key, how: "helicopter" }))).toMatchObject({ ok: false, error: "Choose one of the answers." });
    expect(await theyHaveIt(null, form({ planId, ride: "arrival:gone", how: "own" }))).toMatchObject({ ok: false });
    await expect(theyHaveIt(null, form({ planId: strangerPlanId, ride: subject.key, how: "own" }))).rejects.toThrow("NOT_FOUND");
    expect(await rides()).toHaveLength(1);
  });
});

describe("addRide and removeRide", () => {
  const day = () => localDateOf(new Date(Date.now() + 5 * 86_400_000), ET);

  it("adds a ride for another moment, then one of us drives it", async () => {
    const lydiaRow = await person("Lydia");
    const rob = await person("Rob");
    let to = "";
    try {
      await addRide(null, form({ planId, what: "Dinner out", to: "Dockside Pizza, Windermere", from: "", date: day(), time: "18:00", people: [lydiaRow.id, rob.id, "not-a-person"] }));
    } catch (error) {
      to = (error as Error).message;
    }
    expect(to).toMatch(/^REDIRECT \/plans\/.+\/rides\?ride=ride%3A[0-9a-z]{12}$/);
    const key = decodeURIComponent(to.split("ride=")[1]);
    const dinner = (await rides()).find((ride) => ride.title === "Dinner out")!;
    expect(dinner).toMatchObject({ status: "planned", personIds: [lydiaRow.id, rob.id] });
    expect(dinner.details).toMatchObject({ fromPlace: { name: "Lakeside house" }, toPlace: { kind: "venue", name: "Dockside Pizza, Windermere" }, passengerIds: [lydiaRow.id, rob.id], arrivalIds: [] });

    const { view, model, clock } = await load();
    const subject = findSubject(view, model, key)!;
    expect(subject).toMatchObject({ direction: "other", how: "undecided", open: true, title: "Dinner out" });
    // For a ride that meets no flight, a rider may drive.
    expect(driverChoices(view, subject).map((driver) => driver.firstName)).toContain("Rob");

    await expect(choosePickup(null, form({ planId, ride: key, driver: rob.id, door: "", date: day(), time: "18:10" }))).rejects.toEqual(redirected(/\/rides$/));
    const after = await load();
    const settled = findSubject(after.view, after.model, key)!;
    expect(settled).toMatchObject({ how: "pickup", settled: true });
    expect(statusOf(after.view, settled, clock)).toEqual({ kind: "done", words: "Rob is driving at 6:10 PM" });
    expect((await rides()).find((ride) => ride.id === dinner.id)).toMatchObject({ status: "booked", title: "Dinner out" });
  });

  it("says what is missing, and refuses a day that has passed", async () => {
    const rob = await person("Rob");
    const send = (fields: Record<string, string>) => addRide(null, form({ planId, what: "", to: "The pier", from: "", date: day(), time: "18:00", people: rob.id, ...fields }));
    expect(await send({ to: "" })).toMatchObject({ ok: false, fieldErrors: { to: ["Say where you’re going."] }, values: { time: "18:00" } });
    expect(await send({ time: "" })).toMatchObject({ ok: false, fieldErrors: { time: ["Enter the time, like 6:30 PM."] } });
    expect(await send({ date: "2020-01-01" })).toMatchObject({ ok: false, fieldErrors: { date: ["That day has already passed. Choose a day still to come."] } });
    // Ids that are not people of this plan are dropped, and a ride needs somebody in it.
    expect(await send({ people: "0000000000zz" })).toMatchObject({ ok: false, fieldErrors: { people: ["Tick at least one person."] } });
    expect(await rides()).toHaveLength(1);
    await expect(addRide(null, form({ planId: strangerPlanId, what: "", to: "The pier", from: "", date: day(), time: "18:00", people: rob.id }))).rejects.toThrow("NOT_FOUND");
    expect(await rides(strangerPlanId)).toHaveLength(1);
  });

  it("takes a planned ride away again, and only one that meets no flight", async () => {
    const rob = await person("Rob");
    await expect(addRide(null, form({ planId, what: "", to: "The pier", from: "", date: day(), time: "09:00", people: rob.id }))).rejects.toThrow(/REDIRECT/);
    const pier = (await rides()).find((ride) => ride.title === "Ride to The pier")!;
    const { model } = await load();
    // The airport pickup is not removed this way: its landings would be left with nothing said.
    expect(await removeRide(null, form({ planId, ride: model.nextOpen!.key }))).toMatchObject({ ok: false });
    await expect(removeRide(null, form({ planId: strangerPlanId, ride: `ride:${pier.id}` }))).rejects.toThrow("NOT_FOUND");
    await expect(removeRide(null, form({ planId, ride: `ride:${pier.id}` }))).rejects.toEqual(redirected(/\/rides$/));
    expect((await rides()).map((ride) => ride.title)).toEqual(["Airport pickup for Ruth, Walt, Dana and Chris"]);
  });
});

describe("a driver who has since said they can't make it (decision 9, hand-over H-1)", () => {
  const day = () => localDateOf(new Date(Date.now() + 5 * 86_400_000), ET);

  it("opens the ride again and says why, without rewriting anything", async () => {
    const rob = await person("Rob");
    const lydiaRow = await person("Lydia");
    let to = "";
    try {
      await addRide(null, form({ planId, what: "Dinner out", to: "Dockside Pizza, Windermere", from: "", date: day(), time: "18:00", people: [lydiaRow.id, rob.id] }));
    } catch (error) {
      to = (error as Error).message;
    }
    const key = decodeURIComponent(to.split("ride=")[1]);
    await expect(choosePickup(null, form({ planId, ride: key, driver: rob.id, door: "", date: day(), time: "18:10" }))).rejects.toEqual(redirected(/\/rides$/));
    const before = await load();
    expect(statusOf(before.view, findSubject(before.view, before.model, key)!, before.clock)).toEqual({ kind: "done", words: "Rob is driving at 6:10 PM" });

    await t.db.update(schema.people).set({ rsvpStatus: "no" }).where(eq(schema.people.id, rob.id));
    const { view, model, clock } = await load();
    const subject = findSubject(view, model, key)!;
    expect(subject).toMatchObject({ how: "undecided", settled: false, open: true, driver: null, driverGone: "Rob" });
    expect(statusOf(view, subject, clock)).toEqual({ kind: "wait", words: "Rob can’t make it, so nobody is driving yet" });
    // He is not offered as the driver again, and the row itself still names him: nothing was rewritten.
    expect(driverChoices(view, subject).map((driver) => driver.firstName)).not.toContain("Rob");
    const row = (await rides()).find((ride) => ride.title === "Dinner out")!;
    expect(row.details).toMatchObject({ driverPersonId: rob.id });
  });

  it("says the same for an airport pickup he was driving", async () => {
    const rob = await person("Rob");
    const first = await load();
    const landing = first.model.arrivals.find((subject) => subject.how === "undecided" && subject.ride)!;
    await expect(choosePickup(null, form({ planId, ride: landing.key, driver: rob.id, door: "", date: landingDay(landing), time: "19:15" }))).rejects.toBeTruthy();
    await t.db.update(schema.people).set({ rsvpStatus: "no" }).where(eq(schema.people.id, rob.id));
    const { view, model, clock } = await load();
    const again = model.arrivals.find((subject) => subject.ride?.id === landing.ride!.id)!;
    expect(again).toMatchObject({ how: "undecided", driverGone: "Rob" });
    expect(statusOf(view, again, clock).words).toBe("Rob can’t make it, so nobody is driving yet");
  });
});

describe("a new plan, which starts out waiting for a ride to be arranged", () => {
  const MCO = { kind: "airport" as const, name: "Orlando International Airport", locality: "Orlando", countryCode: "US", lat: 28.4322, lon: -81.3083, tz: ET, iata: "MCO" };
  const ORLANDO = { kind: "city" as const, name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: ET };
  let tripId: string;
  let waitingId: string;

  /** A trip for one, as the new-plan flow makes it: a "Needs you" ride with nothing said, and (optionally) a flight typed in by hand. */
  async function makeTrip(options: { landing: boolean }) {
    const start = addDays(localDateOf(new Date(), ET), 30);
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: lydia.id, template: "trip", title: "Orlando in spring", origin: HOME, destination: ORLANDO, tz: ET, startDate: start, endDate: addDays(start, 4), expectedPeople: 1, kindsInUse: ["flight", "lodging", "ride"] })
      .returning();
    tripId = plan.id;
    const [party] = await t.db.insert(schema.parties).values({ planId: tripId, name: "Lydia" }).returning();
    await t.db.insert(schema.people).values({ planId: tripId, partyId: party.id, name: "Lydia Hartley", role: "organizer", rsvpStatus: "yes" });
    const [waiting] = await t.db.insert(schema.bookings).values({ planId: tripId, kind: "ride", status: "needed", title: "Rides", details: emptyBookingDetails("ride") }).returning();
    waitingId = waiting.id;
    if (options.landing) {
      await t.db.insert(schema.arrivals).values({ planId: tripId, partyId: party.id, personIds: [], direction: "arrival", mode: "flight", carrier: "UA", number: "612", toPlace: MCO, scheduledAt: zonedToUtc(`${start}T15:05`, ET), tz: ET, source: "organizer" });
    }
  }

  it("is not a ride of its own: the first car she plans takes its place", async () => {
    await makeTrip({ landing: true });
    const before = await load(lydia, tripId);
    expect(before.model.placeholders.map((booking) => booking.id)).toEqual([waitingId]);
    expect(before.model.others).toEqual([]);
    expect(headline(before.view, before.model)).toEqual({ title: `You land at Orlando airport on ${dayWords(localDateOf(before.model.arrivals[0].moments[0].at.at, ET))}.`, lead: "Here’s how you can get from there to where you’re staying." });

    await expect(startCar(null, form({ planId: tripId, ride: before.model.nextOpen!.key }))).rejects.toEqual(redirected(new RegExp(`rides\\?for=b-${waitingId}$`)));
    const all = await rides(tripId);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: waitingId, status: "planned", title: "Ride from the airport for Lydia" });
    const after = await load(lydia, tripId);
    expect(after.model.placeholders).toEqual([]);
    expect(after.model.arrivals[0]).toMatchObject({ how: "car", settled: false, yours: true, alone: true });
  });

  it("is let go when she has her own way from the airport, and Rides is done", async () => {
    await makeTrip({ landing: true });
    const before = await load(lydia, tripId);
    await expect(theyHaveIt(null, form({ planId: tripId, ride: before.model.nextOpen!.key, how: "own" }))).rejects.toEqual(redirected(/rides\?step=tell&chosen=1$/));
    expect(await rides(tripId)).toHaveLength(0);
    const after = await load(lydia, tripId);
    expect(statusOf(after.view, after.model.arrivals[0], after.clock)).toEqual({ kind: "done", words: "You’ve got it" });
    expect(after.model.allSettled).toBe(true);
    expect(after.view.tools.find((tool) => tool.tool === "rides")).toMatchObject({ tone: "done" });
    // Nobody but her to tell.
    expect(tellLines(after.view, after.model, after.clock)).toEqual([]);
  });

  it("can be told the trip needs no rides, and takes that back when she adds one", async () => {
    await makeTrip({ landing: false });
    expect((await load(lydia, tripId)).model).toMatchObject({ hasArrivals: false, openCount: 0 });
    await expect(settleRides(null, form({ planId: tripId, none: "1" }))).rejects.toEqual(redirected(/\/rides$/));
    expect(await rides(tripId)).toHaveLength(0);
    const [off] = await t.db.select().from(schema.plans).where(eq(schema.plans.id, tripId));
    expect(off.kindsNotNeeded).toEqual(["ride"]);
    expect((await load(lydia, tripId)).view.tools.find((tool) => tool.tool === "rides")).toMatchObject({ tone: "off" });

    const organizer = (await t.db.select().from(schema.people).where(eq(schema.people.planId, tripId)))[0];
    await expect(addRide(null, form({ planId: tripId, what: "", to: "The pier", from: "", date: addDays(localDateOf(new Date(), ET), 31), time: "09:00", people: organizer.id }))).rejects.toThrow(/REDIRECT/);
    const [on] = await t.db.select().from(schema.plans).where(eq(schema.plans.id, tripId));
    expect(on.kindsNotNeeded).toEqual([]);
    expect((await rides(tripId)).map((ride) => ride.title)).toEqual(["Ride to The pier"]);
  });

  it("refuses another account's plan", async () => {
    await expect(settleRides(null, form({ planId: strangerPlanId, none: "1" }))).rejects.toThrow("NOT_FOUND");
    const [theirs] = await t.db.select().from(schema.plans).where(eq(schema.plans.id, strangerPlanId));
    expect(theirs.kindsNotNeeded).not.toContain("ride");
  });
});

describe("a pickup the guests no longer count on (finding F5)", () => {
  /** She arranges the pickup, then the guests say on their own page that they have a ride after all. */
  async function arrangedThenWavedAway() {
    const { model } = await load();
    const subject = model.nextOpen!;
    const rob = await person("Rob");
    await expect(choosePickup(null, form({ planId, ride: subject.key, driver: rob.id, door: "", date: landingDay(subject), time: "19:20" }))).rejects.toThrow(/REDIRECT/);
    const [ride] = await rides();
    // What their own page writes when they answer "No, we're set": the landing needs no ride and points at none.
    await t.db.update(schema.arrivals).set({ rideNeed: "not_needed", rideBookingId: null, driverPersonId: null }).where(and(eq(schema.arrivals.planId, planId), eq(schema.arrivals.rideBookingId, ride.id)));
    return ride;
  }

  it("is asked about, in plain words, instead of sitting on the schedule in silence", async () => {
    const ride = await arrangedThenWavedAway();
    const { view, model, clock } = await load();
    expect(model.arrivals[1]).toMatchObject({ how: "own" });
    expect(model.orphans.map((subject) => subject.ride?.id)).toEqual([ride.id]);
    // It is not one of the "other rides" (dinner out): it was made for their landing.
    expect(model.others).toEqual([]);
    expect(model.allSettled).toBe(false);
    const words = orphanWords(view, model.orphans[0], clock);
    expect(words.title).toBe("Dana, Chris, Ruth and Walt no longer need this pickup.");
    expect(words.sub).toMatch(/^They said they’ve got their own ride\. Rob was driving at 7:20 PM on .+\. It’s still on the schedule until you take it off\.$/);
  });

  it("comes off the schedule when she takes it off", async () => {
    const ride = await arrangedThenWavedAway();
    const before = await load();
    expect(before.view.schedule.timeline.some((item) => item.bookingId === ride.id)).toBe(true);
    await expect(removeRide(null, form({ planId, ride: before.model.orphans[0].key }))).rejects.toEqual(redirected(/\/rides$/));
    expect(await rides()).toHaveLength(0);
    const after = await load();
    expect(after.model.orphans).toEqual([]);
    expect(after.view.schedule.timeline.some((item) => item.bookingId === ride.id)).toBe(false);
  });

  it("stays as a ride of its own when she keeps it, and is not asked about again", async () => {
    const ride = await arrangedThenWavedAway();
    const before = await load();
    await expect(keepRide(null, form({ planId, ride: before.model.orphans[0].key }))).rejects.toEqual(redirected(/\/rides$/));
    const [kept] = await rides();
    expect(kept.id).toBe(ride.id);
    expect(kept.details.kind === "ride" && kept.details.arrivalIds).toEqual([]);
    const after = await load();
    expect(after.model.orphans).toEqual([]);
    expect(after.model.others.map((subject) => subject.ride?.id)).toEqual([ride.id]);
  });

  it("only answers for a ride that is really one of these, on her own plan", async () => {
    await arrangedThenWavedAway();
    const { model } = await load();
    expect((await keepRide(null, form({ planId, ride: model.arrivals[0].key }))).ok).toBe(false);
    await expect(keepRide(null, form({ planId: strangerPlanId, ride: model.orphans[0].key }))).rejects.toThrow("NOT_FOUND");
  });

  it("says so when a flight's time moved after the pickup was set", async () => {
    const { model } = await load();
    const subject = model.nextOpen!;
    const rob = await person("Rob");
    await expect(choosePickup(null, form({ planId, ride: subject.key, driver: rob.id, door: "", date: landingDay(subject), time: "19:20" }))).rejects.toThrow(/REDIRECT/);
    expect((await load()).model.arrivals[1].timeOff).toBe(false);
    // Both flights now land three hours later than the pickup was set for.
    const [ride] = await rides();
    const met = (await arrivals()).filter((row) => row.rideBookingId === ride.id);
    for (const row of met) await t.db.update(schema.arrivals).set({ expectedAt: new Date(row.scheduledAt!.getTime() + 3 * 3_600_000) }).where(eq(schema.arrivals.id, row.id));
    const after = await load();
    const late = after.model.arrivals[1];
    expect(late.timeOff).toBe(true);
    expect(detailOf(after.view, late, after.clock)).toMatch(/The flight’s time has changed: the ride is still set for 7:20 PM\. Change it\./);
  });
});

describe("the way back is counted in what the screen says (finding F48)", () => {
  it("lists the flights home nobody has chosen a ride for", async () => {
    const { model } = await load();
    // In the example every way back is answered (the rental car).
    expect(model.backToChoose).toEqual([]);
    await t.db.update(schema.arrivals).set({ rideNeed: "unknown" }).where(and(eq(schema.arrivals.planId, planId), eq(schema.arrivals.direction, "departure")));
    const after = await load();
    expect(after.model.backToChoose.length).toBeGreaterThan(0);
    expect(after.model.backToChoose.every((subject) => subject.direction === "departure" && subject.how === "undecided")).toBe(true);
  });
});

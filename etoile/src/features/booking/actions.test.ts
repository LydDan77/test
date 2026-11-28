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
import { seedExamplePlan } from "@/features/plans/seed";
import { loadPlanView } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { enterpriseCar, notAConfirmation } from "@/lib/booking/fixtures/confirmations";
import { addDays, zonedToUtc } from "@/lib/time";
import { answerHandoff, cancelBooking, changeSearch, dismissNextStep, openSeller, readConfirmation, removeBooking, saveBooking, setTheirOwn, takeNextStep } from "./actions";
import { flowModel } from "./model";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
/** A fresh copy of the example plan for every test: nine people, flights booked, the car still to find. */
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

const view = (user: SessionUser = lydia, id: string = planId) => loadPlanView(user, id, { now: new Date(), include: ["booking", "people", "schedule"] });
const bookingsOf = async (kind: Booking["kind"], id: string = planId) => t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, id), eq(schema.bookings.kind, kind)));
const handoffs = async (id: string = planId) => t.db.select().from(schema.handoffs).where(eq(schema.handoffs.planId, id));
const carTarget = async () => flowModel(await view(), "car").open[0];

/** What a car's save form sends when everything is filled in. */
function carForm(extra: Record<string, string> = {}, start = "2026-12-19") {
  return { kind: "car", code: "K7QX2M", company: "Alamo", pickupDate: start, pickupTime: "17:00", returnDate: addDays(start, 8), returnTime: "08:30", price: "1,096.18", ...extra };
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  stranger = await addUser("someone.else@example.com", "Someone Else");
  strangerPlanId = (await seedExamplePlan(stranger, { now: new Date() })).planId!;
});
afterAll(() => t.close());
beforeEach(async () => {
  session.user = lydia;
  await t.db.delete(schema.plans).where(eq(schema.plans.ownerId, lydia.id));
  await t.db.update(schema.users).set({ exampleState: "seeded" }).where(eq(schema.users.id, lydia.id));
  planId = (await seedExamplePlan(lydia, { now: new Date() })).planId!;
});

describe("changeSearch", () => {
  it("saves a new pick-up time on the booking, and the search and its links follow", async () => {
    const before = await carTarget();
    const start = before.search.kind === "car" ? before.search.query.pickupDate! : "";
    const result = await changeSearch(null, form({ planId, kind: "car", target: before.key, row: "pickup", pickupPlace: "", pickupPlaceText: "", pickupDate: start, pickupTime: "18:30" }));
    expect(result).toMatchObject({ ok: true, target: before.key });

    const [car] = await bookingsOf("car");
    expect(car.status).toBe("planned");
    expect(car.details).toMatchObject({ kind: "car", vehicleClass: "minivan", seats: 7, pickupAt: { tz: "America/New_York" } });
    // Only what she changed is written: the place and the drop-off still follow the plan.
    expect(car.details).not.toHaveProperty("pickupPlace");
    expect(car.details).not.toHaveProperty("returnAt");

    const after = await carTarget();
    expect(after.search.kind === "car" && after.search.query.pickupTime).toBe("18:30");
    const line = (key: string) => after.search.fields.find((field) => field.key === key)!;
    expect(line("pickup").display).toContain("6:30 PM");
    // Her own choice has no "because"; the lines she left alone keep theirs.
    expect(line("pickup").because).toBeUndefined();
    expect(line("return").because).toMatch(/before your/);
    expect(after.links.find((link) => link.provider === "expedia")!.url).toContain("time1=0630PM");
    expect(before.links.find((link) => link.provider === "expedia")!.url).toContain("time1=0500PM");
  });

  it("says what is wrong under the field, and writes nothing", async () => {
    const target = await carTarget();
    const start = target.search.kind === "car" ? target.search.query.pickupDate! : "";
    const noTime = await changeSearch(null, form({ planId, kind: "car", target: target.key, row: "pickup", pickupDate: start, pickupTime: "" }));
    expect(noTime).toMatchObject({ ok: false, fieldErrors: { pickupTime: ["Add the time you’ll pick it up."] }, values: { pickupDate: start } });

    const tooLate = await changeSearch(null, form({ planId, kind: "car", target: target.key, row: "pickup", pickupDate: addDays(start, 30), pickupTime: "10:00" }));
    expect(tooLate.ok).toBe(false);
    expect(!tooLate.ok && tooLate.fieldErrors?.pickupDate?.[0]).toMatch(/after the drop-off/);

    const seats = await changeSearch(null, form({ planId, kind: "car", target: target.key, row: "car", seats: "40", childSeats: "0" }));
    expect(seats).toMatchObject({ ok: false, fieldErrors: { seats: ["Choose between 1 and 15 seats."] } });

    const [car] = await bookingsOf("car");
    expect(car.status).toBe("needed");
    expect(car.details).not.toHaveProperty("pickupAt");
  });

  it("refuses another account's plan, and a target that is not this plan's", async () => {
    await expect(changeSearch(null, form({ planId: strangerPlanId, kind: "car", target: "p-car:main", row: "car", seats: "5", childSeats: "0" }))).rejects.toThrow("NOT_FOUND");
    const [theirs] = await bookingsOf("car", strangerPlanId);
    const result = await changeSearch(null, form({ planId, kind: "car", target: `b-${theirs.id}`, row: "car", seats: "5", childSeats: "0" }));
    expect(result.ok).toBe(false);
    expect((await bookingsOf("car", strangerPlanId))[0].details).toEqual(theirs.details);
  });

  it("makes a planned booking the first time a proposed search is touched", async () => {
    await t.db.delete(schema.bookings).where(and(eq(schema.bookings.planId, planId), eq(schema.bookings.kind, "car")));
    const target = await carTarget();
    expect(target).toMatchObject({ key: "p-car:main", booking: null, status: "needed" });
    const result = await changeSearch(null, form({ planId, kind: "car", target: target.key, row: "car", seats: "8", childSeats: "1" }));
    const [car] = await bookingsOf("car");
    expect(result).toMatchObject({ ok: true, target: `b-${car.id}` });
    expect(car).toMatchObject({ status: "planned", title: "A car", details: { seats: 8, childSeats: 1 } });
    expect(car.personIds.length).toBeGreaterThan(0);
  });
});

describe("openSeller and answerHandoff", () => {
  it("records the visit with the address the plan worked out, and the booking is being looked for", async () => {
    const target = await carTarget();
    const kayak = target.links.find((link) => link.provider === "kayak")!;
    const result = await openSeller({ planId, kind: "car", target: target.key, provider: "kayak" });
    expect(result).toMatchObject({ ok: true, target: target.key, visit: { provider: "kayak", name: "Kayak", unfilled: kayak.unfilled } });

    const [handoff] = await handoffs();
    expect(handoff).toMatchObject({ provider: "kayak", url: kayak.url, linkGrade: "observed", outcome: null, resolvedAt: null, unfilled: kayak.unfilled });
    expect(handoff.url).toMatch(/^https:\/\/www\.kayak\.com\/cars\/MCO\//);
    expect((await bookingsOf("car"))[0]).toMatchObject({ status: "looking", provider: "kayak" });
    // The question is waiting, whenever she comes back.
    expect((await carTarget()).asking).toMatchObject({ handoffId: handoff.id, name: "Kayak" });
  });

  it("refuses a seller the search does not offer, and another account's plan", async () => {
    const target = await carTarget();
    expect((await openSeller({ planId, kind: "car", target: target.key, provider: "uber" })).ok).toBe(false);
    expect((await openSeller({ planId, kind: "car", target: target.key, provider: "" })).ok).toBe(false);
    expect((await openSeller({ planId, kind: "shipment", target: target.key, provider: "kayak" })).ok).toBe(false);
    await expect(openSeller({ planId: strangerPlanId, kind: "car", target: target.key, provider: "kayak" })).rejects.toThrow("NOT_FOUND");
    expect(await handoffs()).toHaveLength(0);
  });

  it("keeps it as still looking, remembers where, and never asks about that visit again", async () => {
    const target = await carTarget();
    const opened = await openSeller({ planId, kind: "car", target: target.key, provider: "kayak" });
    const handoffId = opened.ok ? opened.visit.handoffId : "";
    expect(await answerHandoff({ planId, handoffId, outcome: "still_looking" })).toMatchObject({ ok: true, outcome: "still_looking" });

    const now = await carTarget();
    expect(now.asking).toBeNull();
    expect(now.lookedAt).toMatchObject({ name: "Kayak" });
    expect(now.status).toBe("looking");
    const [row] = await handoffs();
    expect(row.outcome).toBe("still_looking");
    expect(row.resolvedAt).toBeInstanceOf(Date);

    // Answered once: a second answer changes nothing.
    expect(await answerHandoff({ planId, handoffId, outcome: "not_this_one" })).toMatchObject({ ok: true, outcome: "still_looking" });
    expect((await handoffs())[0].outcome).toBe("still_looking");
  });

  it("goes back to the choices on “Not this one”", async () => {
    const target = await carTarget();
    const opened = await openSeller({ planId, kind: "car", target: target.key, provider: "turo" });
    const handoffId = opened.ok ? opened.visit.handoffId : "";
    expect(await answerHandoff({ planId, handoffId, outcome: "not_this_one" })).toMatchObject({ ok: true, outcome: "not_this_one" });
    expect((await bookingsOf("car"))[0]).toMatchObject({ status: "planned", provider: null });
    const now = await carTarget();
    expect(now.asking).toBeNull();
    expect(now.lookedAt).toBeNull();
    expect(now.links.map((link) => link.provider)).toEqual(["kayak", "expedia", "turo"]);
  });

  it("answers two visits with one question", async () => {
    const target = await carTarget();
    const first = await openSeller({ planId, kind: "car", target: target.key, provider: "kayak" });
    const second = await openSeller({ planId, kind: "car", target: target.key, provider: "expedia" });
    expect(first.ok && second.ok && first.visit.handoffId !== second.visit.handoffId).toBe(true);
    await answerHandoff({ planId, handoffId: second.ok ? second.visit.handoffId : "", outcome: "still_looking" });
    expect((await handoffs()).map((row) => row.outcome)).toEqual(["still_looking", "still_looking"]);
    expect((await carTarget()).asking).toBeNull();
  });

  it("refuses an answer that is not one, a visit of another plan, and another account's plan", async () => {
    const target = await carTarget();
    const opened = await openSeller({ planId, kind: "car", target: target.key, provider: "kayak" });
    const handoffId = opened.ok ? opened.visit.handoffId : "";
    expect((await answerHandoff({ planId, handoffId, outcome: "maybe" })).ok).toBe(false);
    session.user = stranger;
    // Her visit, named from a plan of his: it is not that plan's.
    expect((await answerHandoff({ planId: strangerPlanId, handoffId, outcome: "booked" })).ok).toBe(false);
    await expect(answerHandoff({ planId, handoffId, outcome: "booked" })).rejects.toThrow("NOT_FOUND");
    expect((await handoffs())[0].outcome).toBeNull();
  });
});

describe("readConfirmation", () => {
  it("reads a pasted rental confirmation into the form, and marks what it was unsure of", async () => {
    const target = await carTarget();
    const result = await readConfirmation(null, form({ planId, kind: "car", target: target.key, text: enterpriseCar }));
    expect(result).toMatchObject({
      ok: true,
      values: { code: "1846302957COUNT", company: "Enterprise", pickupDate: "2026-12-19", pickupTime: "17:30", returnDate: "2026-12-27", returnTime: "07:30", price: "1096.18", vehicleClass: "minivan" },
    });
    // Nothing is kept: reading writes nothing.
    expect((await bookingsOf("car"))[0].status).toBe("needed");
  });

  it("takes a confirmation number typed on its own", async () => {
    const result = await readConfirmation(null, form({ planId, kind: "car", target: (await carTarget()).key, text: "k7qx2m" }));
    expect(result).toMatchObject({ ok: true, values: { code: "K7QX2M" }, unsure: [], notes: [] });
  });

  it("says so under the field when there is nothing to read", async () => {
    const target = await carTarget();
    expect(await readConfirmation(null, form({ planId, kind: "car", target: target.key, text: "" }))).toMatchObject({ ok: false, fieldErrors: { text: ["Paste the confirmation here, or type the confirmation number."] } });
    const thanks = await readConfirmation(null, form({ planId, kind: "car", target: target.key, text: "Thanks for booking with us!" }));
    expect(thanks).toMatchObject({ ok: false, values: { text: "Thanks for booking with us!" } });
    expect(!thanks.ok && thanks.fieldErrors?.text?.[0]).toMatch(/couldn’t find a confirmation number/);
    const letter = await readConfirmation(null, form({ planId, kind: "car", target: target.key, text: notAConfirmation }));
    expect(letter.ok).toBe(false);
  });

  it("refuses another account's plan", async () => {
    await expect(readConfirmation(null, form({ planId: strangerPlanId, kind: "car", text: enterpriseCar }))).rejects.toThrow("NOT_FOUND");
  });
});

describe("saveBooking: a car", () => {
  it("books it: the star comes on, one thing fewer is left, the price is under Money, the visit is answered", async () => {
    const before = await view();
    const target = flowModel(before, "car").open[0];
    const start = before.plan.startDate!;
    const opened = await openSeller({ planId, kind: "car", target: target.key, provider: "kayak" });
    const handoffId = opened.ok ? opened.visit.handoffId : "";
    await answerHandoff({ planId, handoffId, outcome: "booked" });

    const [car] = await bookingsOf("car");
    await expect(saveBooking(null, form({ planId, target: target.key, handoff: handoffId, ...carForm({ vehicleClass: "minivan" }, start) }))).rejects.toThrow(`REDIRECT /plans/${planId}/car?booked=${car.id}`);

    const [saved] = await bookingsOf("car");
    expect(saved).toMatchObject({
      id: car.id,
      status: "booked",
      title: "Alamo minivan",
      vendorName: "Alamo",
      provider: "Kayak",
      confirmationCode: "K7QX2M",
      priceAmount: 109_618,
      priceCurrency: "USD",
      startTz: "America/New_York",
      endTz: "America/New_York",
      details: { kind: "car", company: "Alamo", vehicleClass: "minivan", seats: 7, pickupPlace: { iata: "MCO" } },
    });
    expect(saved.startsAt!.toISOString()).toBe(zonedToUtc(`${start}T17:00`, "America/New_York").toISOString());
    expect(saved.expenseId).toBeTruthy();
    const [expense] = await t.db.select().from(schema.expenses).where(eq(schema.expenses.id, saved.expenseId!));
    expect(expense).toMatchObject({ planId, amount: 109_618, currency: "USD", category: "car_rental", merchant: "Alamo", bookingId: car.id, status: "paid" });
    expect((await handoffs())[0]).toMatchObject({ outcome: "booked" });

    const after = await view();
    expect(after.thingsLeft.count).toBe(before.thingsLeft.count - 1);
    expect(after.tools.find((tool) => tool.tool === "car")).toMatchObject({ tone: "done" });
    expect(after.figure.lit).toBe(before.figure.lit + 1);
    const model = flowModel(after, "car");
    expect(model.open).toHaveLength(0);
    expect(model.booked.map((item) => item.title)).toEqual(["Alamo minivan"]);
    // The pick-up and the return are on the schedule.
    expect(after.schedule.timeline.filter((item) => item.bookingId === car.id).length).toBeGreaterThanOrEqual(2);
  });

  it("puts each mistake under its field and writes nothing", async () => {
    const target = await carTarget();
    const start = "2026-12-19";
    const noCode = await saveBooking(null, form({ planId, target: target.key, ...carForm({ code: "" }, start) }));
    expect(noCode).toMatchObject({ ok: false, fieldErrors: { code: [expect.stringMatching(/confirmation number/)] }, values: { company: "Alamo", pickupTime: "17:00" } });

    const backwards = await saveBooking(null, form({ planId, target: target.key, ...carForm({ returnDate: "2026-12-01" }, start) }));
    expect(backwards).toMatchObject({ ok: false, fieldErrors: { returnDate: ["The drop-off is before the pick-up. Check the two days."] } });

    const money = await saveBooking(null, form({ planId, target: target.key, ...carForm({ price: "about 400 for two" }, start) }));
    expect(money).toMatchObject({ ok: false, fieldErrors: { price: ["Enter one amount, like 412.80."] } });

    const halfTime = await saveBooking(null, form({ planId, target: target.key, ...carForm({ pickupTime: "" }, start) }));
    expect(halfTime).toMatchObject({ ok: false, fieldErrors: { pickupTime: [expect.stringMatching(/pick-up time/)] } });

    expect((await bookingsOf("car"))[0].status).toBe("needed");
    expect(await t.db.select().from(schema.expenses).where(and(eq(schema.expenses.planId, planId), eq(schema.expenses.category, "car_rental")))).toHaveLength(0);
  });

  it("accepts “no code”, and a booking recorded from nothing", async () => {
    await expect(saveBooking(null, form({ planId, target: "new", ...carForm({ code: "", noCode: "on", price: "" }) }))).rejects.toThrow(/REDIRECT .*car\?booked=/);
    const cars = await bookingsOf("car");
    expect(cars).toHaveLength(2);
    expect(cars.find((car) => car.status === "booked")).toMatchObject({ confirmationCode: null, priceAmount: null, expenseId: null, title: "Alamo car" });
  });

  it("refuses another account's plan, a booking of another plan, and a kind with no flow", async () => {
    await expect(saveBooking(null, form({ planId: strangerPlanId, target: "new", ...carForm() }))).rejects.toThrow("NOT_FOUND");
    const [theirs] = await bookingsOf("car", strangerPlanId);
    const result = await saveBooking(null, form({ planId, target: `b-${theirs.id}`, ...carForm() }));
    expect(result.ok).toBe(false);
    const editing = await saveBooking(null, form({ planId, target: "", booking: theirs.id, ...carForm() }));
    expect(editing.ok).toBe(false);
    expect((await bookingsOf("car", strangerPlanId))[0]).toMatchObject({ status: "needed", confirmationCode: null });
    expect((await saveBooking(null, form({ planId, target: "new", ...carForm(), kind: "shipment" }))).ok).toBe(false);
  });

  it("holds what was typed when the save itself fails", async () => {
    const target = await carTarget();
    const broken = vi.spyOn(t.db, "transaction").mockRejectedValueOnce(new Error("the database went away"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await saveBooking(null, form({ planId, target: target.key, ...carForm() }));
    broken.mockRestore();
    quiet.mockRestore();
    // No field errors: that is how the screen knows to show "We couldn't save your booking just now."
    expect(result).toEqual({ ok: false, error: "We couldn’t save your booking just now.", values: expect.objectContaining({ code: "K7QX2M", company: "Alamo", pickupDate: "2026-12-19", price: "1,096.18" }) });
    expect((await bookingsOf("car"))[0].status).toBe("needed");
  });

  it("changes a booking that is already on record", async () => {
    const target = await carTarget();
    await expect(saveBooking(null, form({ planId, target: target.key, ...carForm() }))).rejects.toThrow(/REDIRECT/);
    const [car] = await bookingsOf("car");
    await expect(saveBooking(null, form({ planId, target: "", booking: car.id, ...carForm({ code: "NEWCODE1", company: "Hertz", price: "900" }) }))).rejects.toThrow(/REDIRECT/);
    const [changed] = await bookingsOf("car");
    expect(changed).toMatchObject({ id: car.id, status: "booked", confirmationCode: "NEWCODE1", vendorName: "Hertz", priceAmount: 90_000, expenseId: car.expenseId });
    const expenses = await t.db.select().from(schema.expenses).where(eq(schema.expenses.bookingId, car.id));
    expect(expenses.map((expense) => expense.amount)).toEqual([90_000]);
  });
});

describe("saveBooking: a flight with two legs for one household", () => {
  const leg = (index: number, values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([name, value]) => [`legs.${index}.${name}`, value]));
  const airport = (iata: string, tz: string) => JSON.stringify({ kind: "airport", name: iata, iata, tz });

  it("records every leg, and the household's arrival and departure are read from it", async () => {
    const before = await view();
    const start = before.plan.startDate!;
    const end = before.plan.endDate!;
    const portland = before.data.parties.find((party) => party.name.includes("Dana"))!;
    const people = before.data.people.filter((person) => person.partyId === portland.id).map((person) => person.id);
    // Their old booking is called off first: this is the one that replaces it.
    const old = before.data.bookings.find((booking) => booking.kind === "flight" && booking.personIds.includes(people[0]))!;
    await expect(cancelBooking(null, form({ planId, bookingId: old.id }))).rejects.toThrow(`REDIRECT /plans/${planId}/flights`);
    const between = await view();
    expect(flowModel(between, "flight").open.map((target) => target.title)).toEqual(["Flights for Dana and Chris"]);
    expect(between.data.arrivals.filter((row) => row.partyId === portland.id)).toHaveLength(0);

    const target = flowModel(between, "flight").open[0];
    const fields = {
      planId,
      kind: "flight",
      target: target.key,
      code: "h7tq2m",
      people,
      price: "1,044.80",
      "legs.count": "2",
      ...leg(0, { flight: "dl 1423", from: airport("PDX", "America/Los_Angeles"), to: airport("MCO", "America/New_York"), departDate: start, departTime: "06:15", arriveDate: start, arriveTime: "16:55" }),
      ...leg(1, { flight: "DL1876", from: "", fromText: "mco", to: airport("PDX", "America/Los_Angeles"), departDate: end, departTime: "11:05", arriveDate: "", arriveTime: "16:32" }),
    };
    await expect(saveBooking(null, form(fields))).rejects.toThrow(/REDIRECT .*flights\?booked=/);

    const flights = await bookingsOf("flight");
    const saved = flights.find((flight) => flight.confirmationCode === "h7tq2m".toUpperCase() || flight.confirmationCode === "h7tq2m")!;
    expect(saved).toMatchObject({ status: "booked", title: "DL 1423 PDX to MCO", vendorName: "Delta Air Lines", personIds: people, priceAmount: 104_480, startTz: "America/Los_Angeles", endTz: "America/Los_Angeles" });
    expect(saved.details).toMatchObject({
      kind: "flight",
      tripType: "round_trip",
      segments: [
        { airlineIata: "DL", flightNumber: "1423", originIata: "PDX", destinationIata: "MCO", originTz: "America/Los_Angeles", destinationTz: "America/New_York" },
        { airlineIata: "DL", flightNumber: "1876", originIata: "MCO", destinationIata: "PDX", originTz: "America/New_York" },
      ],
    });

    const after = await view();
    const rows = after.data.arrivals.filter((row) => row.partyId === portland.id);
    expect(rows.map((row) => [row.direction, row.bookingId, row.segmentIndex, row.mode, row.source, row.toPlace?.iata]).sort()).toEqual([
      ["arrival", saved.id, 0, "flight", "booking", "MCO"],
      ["departure", saved.id, 1, "flight", "booking", "MCO"],
    ]);
    // Rides, the stay dates and travel day read the same landing: it is on the board and on the schedule.
    const landing = after.people.board.arrivals.rows.find((row) => row.flight?.bookingId === saved.id);
    expect(landing?.flight).toMatchObject({ designator: "DL 1423" });
    expect(after.schedule.timeline.filter((item) => item.bookingId === saved.id)).toHaveLength(2);
    expect(flowModel(after, "flight").open).toHaveLength(0);
    expect(after.tools.find((tool) => tool.tool === "flights")).toMatchObject({ tone: "done" });
  });

  it("puts each leg's mistakes under that leg's fields", async () => {
    const result = await saveBooking(
      null,
      form({
        planId,
        kind: "flight",
        target: "new",
        code: "ABC123",
        "legs.count": "2",
        ...leg(0, { flight: "Alaska", from: airport("SEA", "America/Los_Angeles"), to: airport("SEA", "America/Los_Angeles"), departDate: "2026-12-19", departTime: "07:35", arriveDate: "2026-12-19", arriveTime: "16:10" }),
        ...leg(1, { flight: "AS 1055", from: airport("MCO", "America/New_York"), to: airport("SEA", "America/Los_Angeles"), departDate: "2026-12-27", departTime: "10:30", arriveDate: "2026-12-27", arriveTime: "06:00" }),
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        people: ["Tick who’s on this booking."],
        "legs.0.flight": [expect.stringMatching(/AS 1054/)],
        "legs.0.to": ["A flight lands at a different airport from the one it leaves."],
        "legs.1.arriveTime": [expect.stringMatching(/lands before it takes off/)],
      },
      values: { "legs.1.flight": "AS 1055" },
    });
    expect((await bookingsOf("flight")).filter((flight) => flight.confirmationCode === "ABC123")).toHaveLength(0);
  });
});

describe("setTheirOwn", () => {
  it("marks a household as booking its own, and takes it back", async () => {
    const before = await view();
    const seattle = before.data.bookings.find((booking) => booking.kind === "flight" && booking.title.startsWith("AS 1054"))!;
    await t.db.delete(schema.bookings).where(eq(schema.bookings.id, seattle.id));
    const target = flowModel(await view(), "flight").open[0];
    expect(target).toMatchObject({ booking: null, title: "Flights for the Seattle Hartleys", theirOwn: false });

    expect(await setTheirOwn(null, form({ planId, kind: "flight", target: target.key, own: "1" }))).toMatchObject({ ok: true, theirOwn: true });
    const marked = flowModel(await view(), "flight").open[0];
    expect(marked).toMatchObject({ theirOwn: true, status: "planned", title: "Flights for the Seattle Hartleys" });
    expect(marked.booking?.personIds).toEqual(target.search.personIds);
    // The address still names the proposal it grew from.
    expect(await setTheirOwn(null, form({ planId, kind: "flight", target: target.key, own: "0" }))).toMatchObject({ ok: true, theirOwn: false, target: marked.key });
    expect(flowModel(await view(), "flight").open[0].theirOwn).toBe(false);
    await expect(setTheirOwn(null, form({ planId: strangerPlanId, kind: "flight", target: target.key, own: "1" }))).rejects.toThrow("NOT_FOUND");
  });
});

describe("next steps", () => {
  it("turns a reminder into a to-do with its day, and stops suggesting it", async () => {
    const before = await view();
    const step = before.booking.nextSteps.find((candidate) => candidate.type === "remind")!;
    expect(await takeNextStep(null, form({ planId, ruleKey: step.ruleKey }))).toMatchObject({ ok: true, done: "reminder" });
    const [task] = await t.db.select().from(schema.tasks).where(and(eq(schema.tasks.planId, planId), eq(schema.tasks.ruleKey, step.ruleKey)));
    expect(task).toMatchObject({ title: step.task!.title, dueDate: step.task!.dueDate, done: false, source: "rule", bookingId: step.bookingId });
    expect((await view()).booking.nextSteps.map((candidate) => candidate.ruleKey)).not.toContain(step.ruleKey);
    // Taken twice (a double tap): still one to-do.
    expect(await takeNextStep(null, form({ planId, ruleKey: step.ruleKey }))).toMatchObject({ ok: true, done: "gone" });
  });

  it("remembers a step that was waved away", async () => {
    const step = (await view()).booking.nextSteps.find((candidate) => candidate.type === "remind")!;
    expect(await dismissNextStep(null, form({ planId, ruleKey: step.ruleKey }))).toMatchObject({ ok: true, done: "dismissed" });
    expect((await view()).booking.nextSteps.map((candidate) => candidate.ruleKey)).not.toContain(step.ruleKey);
    const [task] = await t.db.select().from(schema.tasks).where(and(eq(schema.tasks.planId, planId), eq(schema.tasks.ruleKey, step.ruleKey)));
    expect(task).toMatchObject({ done: true, essential: false });
  });

  it("opens the tool of a booking to make, on its search", async () => {
    const step = (await view()).booking.nextSteps.find((candidate) => candidate.type === "book" && candidate.bookingKind === "car")!;
    const [car] = await bookingsOf("car");
    await expect(takeNextStep(null, form({ planId, ruleKey: step.ruleKey }))).rejects.toThrow(`REDIRECT /plans/${planId}/car?for=b-${car.id}`);
  });

  it("makes the planned booking a step proposes, already filled in", async () => {
    // Dana and Chris no longer have a ride planned: the plan proposes one, timed to their landing.
    await t.db.delete(schema.bookings).where(and(eq(schema.bookings.planId, planId), eq(schema.bookings.kind, "ride")));
    const step = (await view()).booking.nextSteps.find((candidate) => candidate.type === "book" && candidate.bookingKind === "ride")!;
    expect(step.sentence).toMatch(/Plan a ride/);
    await expect(takeNextStep(null, form({ planId, ruleKey: step.ruleKey }))).rejects.toThrow(/REDIRECT \/plans\/.*\/rides\?for=b-/);
    const [ride] = await bookingsOf("ride");
    expect(ride).toMatchObject({ status: "planned", title: step.proposal!.title, personIds: step.proposal!.personIds, details: { kind: "ride", fromPlace: { iata: "MCO" } } });
    expect(ride.startsAt).toBeInstanceOf(Date);
    expect((await view()).booking.nextSteps.map((candidate) => candidate.ruleKey)).not.toContain(step.ruleKey);
  });

  it("does nothing with a key the plan does not propose, and refuses another account's plan", async () => {
    expect(await takeNextStep(null, form({ planId, ruleKey: "made:up" }))).toMatchObject({ ok: true, done: "gone" });
    expect(await dismissNextStep(null, form({ planId, ruleKey: "made:up" }))).toMatchObject({ ok: true, done: "gone" });
    expect(await t.db.select().from(schema.tasks).where(and(eq(schema.tasks.planId, planId), eq(schema.tasks.ruleKey, "made:up")))).toHaveLength(0);
    await expect(takeNextStep(null, form({ planId: strangerPlanId, ruleKey: "made:up" }))).rejects.toThrow("NOT_FOUND");
    await expect(dismissNextStep(null, form({ planId: strangerPlanId, ruleKey: "made:up" }))).rejects.toThrow("NOT_FOUND");
  });
});

describe("cancelBooking and removeBooking", () => {
  it("calls a booking off: it is left to do again", async () => {
    const before = await view();
    const flight = before.data.bookings.find((booking) => booking.kind === "flight" && booking.title.startsWith("AS 1054"))!;
    await expect(cancelBooking(null, form({ planId, bookingId: flight.id }))).rejects.toThrow(`REDIRECT /plans/${planId}/flights`);
    const after = await view();
    expect(after.data.bookings.find((booking) => booking.id === flight.id)?.status).toBe("cancelled");
    expect(after.data.arrivals.filter((row) => row.bookingId === flight.id)).toHaveLength(0);
    expect(after.thingsLeft.count).toBe(before.thingsLeft.count + 1);
    expect(flowModel(after, "flight").open.map((target) => target.title)).toEqual(["Flights for the Seattle Hartleys"]);
  });

  it("takes a booking off the plan", async () => {
    const [car] = await bookingsOf("car");
    await openSeller({ planId, kind: "car", target: `b-${car.id}`, provider: "kayak" });
    await expect(removeBooking(null, form({ planId, bookingId: car.id }))).rejects.toThrow(`REDIRECT /plans/${planId}/car`);
    expect(await bookingsOf("car")).toHaveLength(0);
    expect(await handoffs()).toHaveLength(0);
    // The plan proposes the search again.
    expect((await carTarget()).key).toBe("p-car:main");
  });

  it("refuses another account's plan and a booking of another plan", async () => {
    const [theirs] = await bookingsOf("car", strangerPlanId);
    await expect(cancelBooking(null, form({ planId: strangerPlanId, bookingId: theirs.id }))).rejects.toThrow("NOT_FOUND");
    await expect(removeBooking(null, form({ planId: strangerPlanId, bookingId: theirs.id }))).rejects.toThrow("NOT_FOUND");
    expect((await cancelBooking(null, form({ planId, bookingId: theirs.id }))).ok).toBe(false);
    expect((await removeBooking(null, form({ planId, bookingId: theirs.id }))).ok).toBe(false);
    expect(await bookingsOf("car", strangerPlanId)).toHaveLength(1);
  });
});

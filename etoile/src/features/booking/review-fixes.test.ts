import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// What the review of the booking flow found, each with a test that fails without its fix:
//   T2  a price in euros saved as dollars            T7  a removed booking's cost left in Money
//   T4  flights kept in the order they were typed    T8  no way to say "we don't need a car"
//   T5  a friend's own ticket put down as hers       D4  Flights opening on a screen with no button
//   P3  "Your flights are booked." with one way in   P1  seats for people she has not named yet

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
import { enterpriseCar, tapEuros } from "@/lib/booking/fixtures/confirmations";
import { addDays, localDateOf } from "@/lib/time";
import { answerAsk, cancelBooking, dismissNextStep, readConfirmation, removeBooking, saveBooking, setKindNeeded } from "./actions";
import { flowContext, kindSpec } from "./kinds";
import { costHint } from "./kinds/shared";
import { flowModel } from "./model";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
let planId: string;
let strangerPlanId: string;

function asSessionUser(row: User): SessionUser {
  const { passwordHash: _passwordHash, ...user } = row;
  void _passwordHash;
  return user;
}

async function addUser(email: string, name: string, extra: Partial<typeof schema.users.$inferInsert> = {}): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME, homeAirportIata: "MSP", ...extra }).returning();
  return asSessionUser(row);
}

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const entry of Array.isArray(value) ? value : [value]) data.append(name, entry);
  return data;
}

const view = (user: SessionUser = lydia, id: string = planId) => loadPlanView(user, id, { now: new Date(), include: ["booking", "people", "money"] });
const bookingsOf = async (kind: Booking["kind"], id: string = planId) => t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, id), eq(schema.bookings.kind, kind)));
const expensesOf = async (id: string = planId) => t.db.select().from(schema.expenses).where(eq(schema.expenses.planId, id));
const planRow = async (id: string = planId) => (await t.db.select().from(schema.plans).where(eq(schema.plans.id, id)))[0];
const leg = (index: number, values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([name, value]) => [`legs.${index}.${name}`, value]));

/** What a car's save form sends when everything is filled in, on the plan's own days. */
function carForm(start: string, extra: Record<string, string> = {}) {
  return { planId, kind: "car", code: "K7QX2M", company: "Alamo", pickupDate: start, pickupTime: "17:00", returnDate: addDays(start, 8), returnTime: "08:30", price: "1,096.18", ...extra };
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

describe("a price in another currency (finding T2)", () => {
  it("reads euros off the confirmation, shows them, and saves the cost in euros", async () => {
    const read = await readConfirmation(null, form({ planId, kind: "flight", target: "new", text: tapEuros }));
    expect(read).toMatchObject({ ok: true, values: { code: "R4T9KQ", price: "742.18", priceCurrency: "EUR" } });
    if (!read.ok) return;
    await expect(saveBooking(null, form({ planId, kind: "flight", target: "new", ...read.values }))).rejects.toThrow(/REDIRECT .*flights\?booked=/);

    const saved = (await bookingsOf("flight")).find((flight) => flight.confirmationCode === "R4T9KQ")!;
    expect(saved).toMatchObject({ priceAmount: 74_218, priceCurrency: "EUR" });
    const expense = (await expensesOf()).find((row) => row.bookingId === saved.id)!;
    expect(expense).toMatchObject({ amount: 74_218, currency: "EUR" });
    // Changing it later starts from euros again.
    const ctx = flowContext(await view(), lydia);
    expect(kindSpec("flight")!.record.form(null, saved, ctx).values).toMatchObject({ price: "742.18", priceCurrency: "EUR" });
    expect(kindSpec("flight")!.bookedRows(saved, ctx).find((row) => row.key === "price")?.value).toBe("€742.18");
  });

  it("keeps the plan's own currency when the form names none, or one nobody knows", async () => {
    const start = (await view()).plan.startDate!;
    await expect(saveBooking(null, form({ ...carForm(start), target: "new", priceCurrency: "ZZZ" }))).rejects.toThrow(/REDIRECT/);
    const car = (await bookingsOf("car")).find((row) => row.confirmationCode === "K7QX2M")!;
    expect(car).toMatchObject({ priceAmount: 109_618, priceCurrency: "USD" });
  });

  it("lets her say it was dollars after all", async () => {
    const start = (await view()).plan.startDate!;
    await expect(saveBooking(null, form({ ...carForm(start), target: "new", price: "900", priceCurrency: "EUR" }))).rejects.toThrow(/REDIRECT/);
    const car = (await bookingsOf("car")).find((row) => row.confirmationCode === "K7QX2M")!;
    expect(car).toMatchObject({ priceAmount: 90_000, priceCurrency: "EUR" });
    await expect(saveBooking(null, form({ ...carForm(start), target: "", booking: car.id, price: "900", priceCurrency: "USD" }))).rejects.toThrow(/REDIRECT/);
    expect((await expensesOf()).find((row) => row.bookingId === car.id)).toMatchObject({ amount: 90_000, currency: "USD" });
  });
});

describe("the order of a booking's flights (finding T4)", () => {
  it("stores them in the order they fly, whatever order they were typed in", async () => {
    const lydiaRow = (await view()).data.people.find((person) => person.role === "organizer")!;
    const fields = {
      planId,
      kind: "flight",
      target: "new",
      code: "Q7XK2P",
      people: lydiaRow.id,
      "legs.count": "2",
      // The flight home was typed first.
      ...leg(0, { flight: "JL 10", fromText: "NRT", toText: "ORD", departDate: "2027-01-03", departTime: "17:00", arriveDate: "2027-01-03", arriveTime: "13:40" }),
      ...leg(1, { flight: "JL 9", fromText: "ORD", toText: "NRT", departDate: "2026-12-29", departTime: "12:45", arriveDate: "2026-12-30", arriveTime: "16:30" }),
    };
    await expect(saveBooking(null, form(fields))).rejects.toThrow(/REDIRECT/);
    const saved = (await bookingsOf("flight")).find((flight) => flight.confirmationCode === "Q7XK2P")!;
    expect(saved.details.kind === "flight" && saved.details.segments.map((segment) => `${segment.airlineIata} ${segment.flightNumber} ${segment.originIata}-${segment.destinationIata}`)).toEqual(["JL 9 ORD-NRT", "JL 10 NRT-ORD"]);
    expect(saved).toMatchObject({ title: "JL 9 ORD to NRT", startTz: "America/Chicago", endTz: "America/Chicago" });
    expect(saved.startsAt!.getTime()).toBeLessThan(saved.endsAt!.getTime());
    expect(saved.details.kind === "flight" && saved.details.tripType).toBe("round_trip");
  });
});

describe("who paid (finding T5)", () => {
  const flightFor = (people: string[], extra: Record<string, string> = {}) => ({
    planId,
    kind: "flight",
    target: "new",
    code: "DL3182",
    people,
    price: "318.20",
    "legs.count": "1",
    ...leg(0, { flight: "DL 2210", fromText: "PDX", toText: "MCO", departDate: "2026-12-19", departTime: "07:00", arriveDate: "2026-12-19", arriveTime: "15:55" }),
    ...extra,
  });

  it("puts a friend's own ticket down as the friend's: nobody owes anybody", async () => {
    const before = await view();
    const dana = before.data.people.find((person) => person.name.startsWith("Dana"))!;
    const ctx = flowContext(before, lydia);
    const spec = kindSpec("flight")!;
    // The form asks, with "I did" first, and a confirmation that names Dana alone starts on Dana.
    const blank = spec.record.form(null, null, ctx);
    const field = blank.fields.find((entry) => entry.type !== "repeat" && entry.name === "paidBy");
    expect(field).toMatchObject({ type: "select", label: "Who paid?" });
    expect(field && field.type === "select" && field.options[0]).toMatchObject({ label: "I did" });
    const read = spec.record.fromParsed({ kind: "flight", confidence: 1, warnings: [], segments: [], fields: { passengerNames: ["DANA HARTLEY"] } }, blank, ctx);
    expect(read.values).toMatchObject({ people: dana.id, paidBy: dana.id });

    await expect(saveBooking(null, form(flightFor([dana.id], { paidBy: dana.id })))).rejects.toThrow(/REDIRECT/);
    const saved = (await bookingsOf("flight")).find((flight) => flight.confirmationCode === "DL3182")!;
    expect(saved.paidByPersonId).toBe(dana.id);
    const expense = (await expensesOf()).find((row) => row.bookingId === saved.id)!;
    expect(expense).toMatchObject({ amount: 31_820, paidByPersonId: dana.id, split: { method: "none" } });
    // Money: nothing is owed to the organizer for it.
    const after = await view();
    const owedToHer = after.money.settleUp.payments.filter((payment) => payment.amount === 31_820);
    expect(owedToHer).toEqual([]);
  });

  it("is hers when she says so, and the people it is for share it", async () => {
    const before = await view();
    const dana = before.data.people.find((person) => person.name.startsWith("Dana"))!;
    const me = before.data.people.find((person) => person.role === "organizer")!;
    await expect(saveBooking(null, form(flightFor([dana.id], { paidBy: me.id })))).rejects.toThrow(/REDIRECT/);
    const saved = (await bookingsOf("flight")).find((flight) => flight.confirmationCode === "DL3182")!;
    const expense = (await expensesOf()).find((row) => row.bookingId === saved.id)!;
    expect(expense.paidByPersonId).toBe(me.id);
    expect(expense.split.method).not.toBe("none");
    // Said otherwise later: the cost becomes Dana's, and stops being shared.
    await expect(saveBooking(null, form({ ...flightFor([dana.id], { paidBy: dana.id }), target: "", booking: saved.id }))).rejects.toThrow(/REDIRECT/);
    expect((await expensesOf()).find((row) => row.bookingId === saved.id)).toMatchObject({ paidByPersonId: dana.id, split: { method: "none" } });
  });

  it("never takes a payer who is not on this plan", async () => {
    const dana = (await view()).data.people.find((person) => person.name.startsWith("Dana"))!;
    const theirs = (await view(stranger, strangerPlanId)).data.people[0];
    await expect(saveBooking(null, form(flightFor([dana.id], { paidBy: theirs.id })))).rejects.toThrow(/REDIRECT/);
    const saved = (await bookingsOf("flight")).find((flight) => flight.confirmationCode === "DL3182")!;
    // Not theirs: it falls back to the one traveler the booking is for.
    expect((await expensesOf()).find((row) => row.bookingId === saved.id)?.paidByPersonId).toBe(dana.id);
  });
});

describe("a removed booking's cost (finding T7)", () => {
  it("goes out of Money with the booking, so recording it again counts it once", async () => {
    const start = (await view()).plan.startDate!;
    const before = (await expensesOf()).length;
    await expect(saveBooking(null, form({ ...carForm(start), target: "new" }))).rejects.toThrow(/REDIRECT/);
    const car = (await bookingsOf("car")).find((row) => row.confirmationCode === "K7QX2M")!;
    expect((await expensesOf()).filter((row) => row.bookingId === car.id)).toHaveLength(1);

    await expect(removeBooking(null, form({ planId, bookingId: car.id }))).rejects.toThrow(`REDIRECT /plans/${planId}/car`);
    expect(await expensesOf()).toHaveLength(before);

    await expect(saveBooking(null, form({ ...carForm(start), target: "new" }))).rejects.toThrow(/REDIRECT/);
    expect(await expensesOf()).toHaveLength(before + 1);
  });

  it("stays when the booking is only called off: it is still on record, canceled", async () => {
    const start = (await view()).plan.startDate!;
    await expect(saveBooking(null, form({ ...carForm(start), target: "new" }))).rejects.toThrow(/REDIRECT/);
    const car = (await bookingsOf("car")).find((row) => row.confirmationCode === "K7QX2M")!;
    await expect(cancelBooking(null, form({ planId, bookingId: car.id }))).rejects.toThrow(/REDIRECT/);
    expect((await expensesOf()).filter((row) => row.bookingId === car.id)).toHaveLength(1);
  });

  it("goes when the price is taken off the booking", async () => {
    const start = (await view()).plan.startDate!;
    await expect(saveBooking(null, form({ ...carForm(start), target: "new" }))).rejects.toThrow(/REDIRECT/);
    const car = (await bookingsOf("car")).find((row) => row.confirmationCode === "K7QX2M")!;
    await expect(saveBooking(null, form({ ...carForm(start, { price: "" }), target: "", booking: car.id }))).rejects.toThrow(/REDIRECT/);
    expect((await expensesOf()).filter((row) => row.bookingId === car.id)).toHaveLength(0);
    expect((await bookingsOf("car")).find((row) => row.id === car.id)).toMatchObject({ priceAmount: null, expenseId: null });
  });
});

describe("\"We don't need one for this trip\" (finding T8, decision 13)", () => {
  it("takes the car off the things left, says so on its tile, and brings it back", async () => {
    const before = await view();
    expect(before.thingsLeft.items.some((item) => item.kind === "car")).toBe(true);

    await expect(setKindNeeded(null, form({ planId, kind: "car", needed: "0" }))).rejects.toThrow(`REDIRECT /plans/${planId}/car`);
    expect((await planRow()).kindsNotNeeded).toEqual(["car"]);
    const after = await view();
    expect(after.thingsLeft.items.some((item) => item.kind === "car")).toBe(false);
    expect(after.thingsLeft.count).toBe(before.thingsLeft.count - 1);
    expect(after.tools.find((tool) => tool.tool === "car")).toMatchObject({ state: "Not needed" });
    // Said twice: still said once.
    await expect(setKindNeeded(null, form({ planId, kind: "car", needed: "0" }))).rejects.toThrow(/REDIRECT/);
    expect((await planRow()).kindsNotNeeded).toEqual(["car"]);

    await expect(setKindNeeded(null, form({ planId, kind: "car", needed: "1" }))).rejects.toThrow(/REDIRECT/);
    expect((await planRow()).kindsNotNeeded).toEqual([]);
    expect((await view()).thingsLeft.items.some((item) => item.kind === "car")).toBe(true);
  });

  it("works for a stay and for flights, and for nothing else", async () => {
    await expect(setKindNeeded(null, form({ planId, kind: "lodging", needed: "0" }))).rejects.toThrow(`REDIRECT /plans/${planId}/stay`);
    await expect(setKindNeeded(null, form({ planId, kind: "flight", needed: "0" }))).rejects.toThrow(`REDIRECT /plans/${planId}/flights`);
    expect([...(await planRow()).kindsNotNeeded].sort()).toEqual(["flight", "lodging"]);
    expect((await setKindNeeded(null, form({ planId, kind: "meal", needed: "0" }))).ok).toBe(false);
    expect((await setKindNeeded(null, form({ planId, kind: "shipment", needed: "0" }))).ok).toBe(false);
    await expect(setKindNeeded(null, form({ planId: strangerPlanId, kind: "car", needed: "0" }))).rejects.toThrow("NOT_FOUND");
    expect((await planRow(strangerPlanId)).kindsNotNeeded).toEqual([]);
  });

  it("\"No car needed\" beside the suggestion to find the car is the same answer", async () => {
    const step = (await view()).booking.nextSteps.find((candidate) => candidate.type === "book" && candidate.bookingKind === "car")!;
    expect(step).toBeDefined();
    expect(await dismissNextStep(null, form({ planId, ruleKey: step.ruleKey }))).toMatchObject({ ok: true, done: "dismissed" });
    expect((await planRow()).kindsNotNeeded).toEqual(["car"]);
    expect((await view()).thingsLeft.items.some((item) => item.kind === "car")).toBe(false);
  });

  it("is taken back by booking one after all", async () => {
    await expect(setKindNeeded(null, form({ planId, kind: "car", needed: "0" }))).rejects.toThrow(/REDIRECT/);
    const loaded = await view();
    const start = loaded.plan.startDate!;
    // The car the plan was waiting for is the one she books.
    await expect(saveBooking(null, form({ ...carForm(start), target: flowModel(loaded, "car").open[0].key }))).rejects.toThrow(/REDIRECT/);
    expect((await planRow()).kindsNotNeeded).toEqual([]);
    expect((await view()).tools.find((tool) => tool.tool === "car")).toMatchObject({ tone: "done" });
  });
});

describe("Flights' first step is one question (finding D4, decision 12)", () => {
  const CHICAGO = { kind: "home" as const, name: "Chicago", tz: "America/Chicago" };
  const ASHEVILLE = { kind: "city" as const, name: "Asheville", region: "North Carolina", countryCode: "US", lat: 35.5951, lon: -82.5515, tz: "America/New_York" };
  let dana: SessionUser;
  let tripId: string;
  let zoeId: string;
  let theirPartyId: string;

  beforeEach(async () => {
    await t.db.delete(schema.users).where(eq(schema.users.email, "dana@example.com"));
    // A new account: its home is only a guess from the phone's clock, and it has no home airport.
    dana = await addUser("dana@example.com", "Dana Reyes", { home: CHICAGO, homeAirportIata: null });
    session.user = dana;
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: dana.id, template: "family_event", title: "Get-together in Asheville", origin: CHICAGO, destination: ASHEVILLE, startDate: "2027-01-08", endDate: "2027-01-13", tz: ASHEVILLE.tz, expectedPeople: 5, kindsInUse: ["flight", "lodging", "car"] })
      .returning();
    tripId = plan.id;
    const [mine] = await t.db.insert(schema.parties).values({ planId: tripId, name: "Reyes household", sortOrder: 0 }).returning();
    const [theirs] = await t.db.insert(schema.parties).values({ planId: tripId, name: "The Okafors", sortOrder: 1, origin: { kind: "city", name: "Denver", region: "Colorado", countryCode: "US", lat: 39.7392, lon: -104.9903, tz: "America/Denver" } }).returning();
    theirPartyId = theirs.id;
    const [me] = await t.db.insert(schema.people).values({ planId: tripId, partyId: mine.id, name: "Dana Reyes", role: "organizer" }).returning();
    zoeId = me.id;
    await t.db.insert(schema.people).values({ planId: tripId, partyId: theirs.id, name: "Chris Okafor" });
  });

  const load = async () => {
    const loaded = await loadPlanView(dana, tripId, { now: new Date(), include: ["booking"] });
    return { view: loaded, model: flowModel(loaded, "flight"), ctx: flowContext(loaded, dana), spec: kindSpec("flight")! };
  };
  const placeOf = (iata: string, name: string, tz: string) => JSON.stringify({ kind: "airport", name, iata, tz });

  it("asks which airport, offers the city's own, and has one button", async () => {
    const { model, ctx, spec } = await load();
    const hers = model.open.find((target) => target.search.personIds.includes(zoeId))!;
    expect(spec.ready(hers, ctx)).toBe(false);
    const ask = spec.ask!(hers, ctx)!;
    expect(ask).toMatchObject({ rowKey: "from", title: "Which airport are you flying from?", button: "Next: the search", suggestionsTitle: "Airports for Chicago" });
    expect(ask.suggestions.map((suggestion) => suggestion.key)).toEqual(["ORD", "MDW"]);
    expect(ask.suggestions[0].title).toBe("O'Hare International Airport (ORD)");
    expect(ask.remember).toMatchObject({ label: "Remember this as my home airport" });
    expect(ask.fields).toHaveLength(1);
    // The four seats she planned for and has not named yet are hers to search for (finding P1).
    expect(hers.search.query).toMatchObject({ adults: 4 });
  });

  it("saves the answer, remembers it as her home airport, and goes on to the search", async () => {
    const { model, ctx, spec } = await load();
    const hers = model.open.find((target) => target.search.personIds.includes(zoeId))!;
    const ask = spec.ask!(hers, ctx)!;
    await expect(answerAsk(null, form({ planId: tripId, kind: "flight", target: hers.key, row: ask.rowKey, ...ask.suggestions[0].values, remember: "on" }))).rejects.toThrow(new RegExp(`REDIRECT /plans/${tripId}/flights\\?for=b-`));

    const [user] = await t.db.select().from(schema.users).where(eq(schema.users.id, dana.id));
    expect(user.homeAirportIata).toBe("ORD");
    const after = await load();
    const again = after.model.open.find((target) => target.search.personIds.includes(zoeId))!;
    expect(again.booking?.details).toMatchObject({ kind: "flight", search: { originIata: "ORD" } });
    expect(after.spec.ask!(again, after.ctx)).toBeNull();
    expect(after.spec.ready(again, after.ctx)).toBe(true);
    // Written like the other airport, and nothing goes on saying "we don't know" (findings F20, T22).
    const from = after.spec.rows(again, after.ctx).find((row) => row.key === "from")!;
    expect(from.value).toBe("O'Hare International Airport (ORD)");
    expect(from.change?.title).toBe("Which airport are you leaving from?");
    expect(again.search.missing.join(" ")).not.toMatch(/We don't know which airport/);
    expect(after.spec.question(again, after.ctx).title).toBe("Ready to search for 4 seats to Asheville.");
  });

  it("does not remember it when she unticks the box, and never for another household", async () => {
    const { model, ctx, spec } = await load();
    const hers = model.open.find((target) => target.search.personIds.includes(zoeId))!;
    await expect(answerAsk(null, form({ planId: tripId, kind: "flight", target: hers.key, row: "from", from: placeOf("MDW", "Chicago Midway International Airport", "America/Chicago") }))).rejects.toThrow(/REDIRECT/);
    expect((await t.db.select().from(schema.users).where(eq(schema.users.id, dana.id)))[0].homeAirportIata).toBeNull();

    const theirs = (await load()).model.open.find((target) => target.search.partyIds.includes(theirPartyId))!;
    const theirAsk = spec.ask!(theirs, ctx);
    // Denver has its own airport nearby: the plan already knows where they fly from, so nothing is asked.
    if (theirAsk) {
      expect(theirAsk.title).toBe("Which airport are they flying from?");
      expect(theirAsk.remember).toBeUndefined();
    }
    await expect(answerAsk(null, form({ planId: tripId, kind: "flight", target: theirs.key, row: "from", from: placeOf("DEN", "Denver International Airport", "America/Denver"), remember: "on" }))).rejects.toThrow(/REDIRECT/);
    expect((await t.db.select().from(schema.users).where(eq(schema.users.id, dana.id)))[0].homeAirportIata).toBeNull();
  });

  it("still remembers it when the box is sent twice (the form drawn again after a mistake)", async () => {
    const { model } = await load();
    const hers = model.open.find((target) => target.search.personIds.includes(zoeId))!;
    await expect(answerAsk(null, form({ planId: tripId, kind: "flight", target: hers.key, row: "from", from: placeOf("ORD", "O'Hare International Airport", "America/Chicago"), remember: ["on", "on"] }))).rejects.toThrow(/REDIRECT/);
    expect((await t.db.select().from(schema.users).where(eq(schema.users.id, dana.id)))[0].homeAirportIata).toBe("ORD");
  });

  it("says what is wrong when nothing was chosen, and writes nothing", async () => {
    const { model } = await load();
    const hers = model.open.find((target) => target.search.personIds.includes(zoeId))!;
    const result = await answerAsk(null, form({ planId: tripId, kind: "flight", target: hers.key, row: "from", from: "", fromText: "somewhere" }));
    expect(result).toMatchObject({ ok: false, fieldErrors: { from: ["Choose the airport from the list."] } });
    expect((await t.db.select().from(schema.bookings).where(eq(schema.bookings.planId, tripId))).some((row) => row.details.kind === "flight" && row.details.search?.originIata)).toBe(false);
  });

  it("says which way is booked when only one is in (finding P3)", async () => {
    const fields = {
      planId: tripId,
      kind: "flight",
      target: "new",
      code: "K8WZ4N",
      people: zoeId,
      "legs.count": "1",
      ...leg(0, { flight: "UA 5342", fromText: "ORD", toText: "AVL", departDate: "2027-01-08", departTime: "09:42", arriveDate: "2027-01-08", arriveTime: "12:30" }),
    };
    await expect(saveBooking(null, form(fields))).rejects.toThrow(/REDIRECT/);
    const { view: loaded, ctx, spec } = await load();
    const saved = loaded.data.bookings.find((booking) => booking.confirmationCode === "K8WZ4N")!;
    expect(spec.onRecord!(saved, ctx)).toMatchObject({ said: "Your flight there is booked." });
    // The trip still has the way home to add, and that is what the screen is told to say.
    expect(loaded.tools.find((tool) => tool.tool === "flights")?.thing).not.toBeNull();
    expect(spec.bookedLine(saved, ctx)).toMatch(/· Dana, one way$/);
  });
});

describe("the day a booking's cost is dated (hand-over H-7, finding T28)", () => {
  it("is today where she is, not by the calendar of the place she is going", async () => {
    const plan = await planRow();
    const today = (tz: string) => localDateOf(new Date(), tz);
    // A home far enough from Orlando that the two calendars disagree right now.
    const far = ["Pacific/Kiritimati", "Pacific/Pago_Pago"].find((tz) => today(tz) !== today(plan.tz))!;
    const away = { ...lydia, home: { ...HOME, tz: far } };
    await t.db.update(schema.users).set({ home: away.home }).where(eq(schema.users.id, lydia.id));
    session.user = away;
    try {
      await expect(saveBooking(null, form({ ...carForm(plan.startDate!), target: "new" }))).rejects.toThrow(/REDIRECT/);
      const car = (await bookingsOf("car")).find((row) => row.confirmationCode === "K7QX2M")!;
      const [cost] = (await expensesOf()).filter((row) => row.bookingId === car.id);
      expect(cost.date).toBe(today(far));
      expect(cost.date).not.toBe(today(plan.tz));
    } finally {
      await t.db.update(schema.users).set({ home: HOME }).where(eq(schema.users.id, lydia.id));
    }
  });
});

describe("who shares a cost is said before it is saved (hand-over H-8, finding F11)", () => {
  it("names the households a flight for another household is shared by, or says nobody owes anybody", async () => {
    const v = await view();
    const people = v.data.people;
    const organizer = people.find((person) => person.role === "organizer")!;
    const own = people.filter((person) => person.partyId === organizer.partyId).map((person) => person.id);
    const others = people.filter((person) => person.partyId !== organizer.partyId);
    const twoHouseholds = [...own, others[0].id];

    // Only her own household: nothing to share.
    expect(costHint(v, { kind: "flight", personIds: own })).toBe("We’ll add it under Money. It’s only for your own household, so nobody owes anybody.");
    // Hers and another household: shared by the two.
    expect(costHint(v, { kind: "car", personIds: twoHouseholds })).toBe("We’ll add it under Money, shared by the 2 households it’s for. You can change the split there.");
    // Nobody named on a car or a ride: it is her own cost, and no split is promised.
    expect(costHint(v, { kind: "ride", personIds: [] })).toBe("We’ll add it under Money.");
    // The form shows it under the price, and the save does what the line said: the example's
    // car is for her own five, so it is not split.
    const spec = kindSpec("car")!;
    const target = flowModel(v, "car").open[0];
    const formSpec = spec.record.form(target, null, flowContext(v, lydia));
    const price = formSpec.fields.find((field) => field.type === "money" && field.name === "price");
    expect(price && "hint" in price ? price.hint : "").toBe("We’ll add it under Money. It’s only for your own household, so nobody owes anybody.");
    await expect(saveBooking(null, form({ ...carForm(v.plan.startDate!), target: target.key }))).rejects.toThrow(/REDIRECT/);
    const car = (await bookingsOf("car")).find((row) => row.confirmationCode === "K7QX2M")!;
    expect((await expensesOf()).find((row) => row.bookingId === car.id)?.split).toMatchObject({ method: "none" });
  });
});

describe("the Car search says where its answers came from (finding A21)", () => {
  it("says \"from your flights\" only when a flight timed it, and \"from your dates\" when there are none", async () => {
    const spec = kindSpec("car")!;
    const withFlights = await view();
    expect(spec.question(flowModel(withFlights, "car").open[0], flowContext(withFlights, lydia)).lead).toMatch(/^We filled this in from your flights\./);

    // No flights on the plan at all: the car is timed by the trip's own days.
    await t.db.delete(schema.arrivals).where(eq(schema.arrivals.planId, planId));
    await t.db.delete(schema.bookings).where(and(eq(schema.bookings.planId, planId), eq(schema.bookings.kind, "flight")));
    const without = await view();
    expect(spec.question(flowModel(without, "car").open[0], flowContext(without, lydia)).lead).toMatch(/^We filled this in from your dates\./);
  });
});

describe("what is used on the paste", () => {
  it("reads the car confirmation with the plan's own currency carried", async () => {
    const read = await readConfirmation(null, form({ planId, kind: "car", target: "new", text: enterpriseCar }));
    expect(read).toMatchObject({ ok: true, values: { price: "1096.18", priceCurrency: "USD" } });
  });
});

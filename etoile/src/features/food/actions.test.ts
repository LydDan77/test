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
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { changeSearch, readConfirmation, saveBooking } from "@/features/booking/actions";
import { flowContext, kindSpec } from "@/features/booking/kinds";
import { flowModel } from "@/features/booking/model";
import { draftSite, neededBooking } from "@/features/plans/internal";
import { seedExamplePlan } from "@/features/plans/seed";
import { loadPlanView } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { instacartGroceries } from "@/lib/booking/fixtures/confirmations";
import { addDays, formatDate, localDateOf, utcToZoned } from "@/lib/time";
import { planMeal, saveMeal } from "./actions";
import { dietLine, foodNights, mealTitle, sortOf } from "./meals";

// Food: the nights of the trip, the ways to feed one, and an order on the shared booking flow.

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const ORLANDO = { kind: "city" as const, name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
/** A new family get-together with nothing booked: four people, 30 days out for 4 nights. */
let planId: string;
let strangerPlanId: string;
let start: string;
let end: string;
let peopleIds: string[];
let strangerPersonId: string;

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

const view = (id: string = planId, user: SessionUser = lydia) => loadPlanView(user, id, { now: new Date(), include: ["booking", "people", "schedule"] });
const meals = async (id: string = planId) => t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, id), eq(schema.bookings.kind, "meal")));
const foodTile = async () => (await view()).tools.find((tool) => tool.tool === "food")!;

async function newPlan(owner: SessionUser): Promise<string> {
  const [plan] = await t.db
    .insert(schema.plans)
    .values({ ownerId: owner.id, template: "family_event", title: "Cousins in Orlando", origin: HOME, destination: ORLANDO, tz: ORLANDO.tz, startDate: start, endDate: end, expectedPeople: 4, kindsInUse: ["flight", "lodging", "car", "ride", "meal", "shipment"] })
    .returning();
  const [ours] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "The Hartleys", sortOrder: 0 }).returning();
  const people = await t.db
    .insert(schema.people)
    .values([
      { planId: plan.id, partyId: ours.id, name: "Lydia Hartley", role: "organizer", rsvpStatus: "yes" },
      { planId: plan.id, partyId: ours.id, name: "Rob Hartley", rsvpStatus: "yes", dietaryTags: ["vegetarian"] },
      { planId: plan.id, partyId: ours.id, name: "Ruth Hartley", rsvpStatus: "yes", dietaryTags: ["vegetarian"] },
      { planId: plan.id, partyId: ours.id, name: "Walt Hartley", rsvpStatus: "invited", dietaryTags: ["nut_allergy"] },
    ])
    .returning();
  if (owner.id === lydia.id) peopleIds = people.map((person) => person.id);
  else strangerPersonId = people[2].id;
  await t.db.insert(schema.bookings).values(plan.kindsInUse.map((kind) => neededBooking(plan, kind)));
  await t.db.insert(schema.sites).values(draftSite(plan, `cousins-${plan.id}`, owner.name));
  return plan.id;
}

/** Records where they are staying, as Stay's save form does. */
async function recordStay(): Promise<void> {
  const target = flowModel(await view(), "lodging").open[0];
  await expect(
    saveBooking(null, form({ planId, kind: "lodging", target: target.key, code: "HMXQ4T9RPA", name: "Lakefront House", address: "2218 Heron Cove Lane, Kissimmee, FL 34746", checkInDate: start, checkInTime: "16:00", checkOutDate: end, checkOutTime: "11:00", lodgingType: "rental" })),
  ).rejects.toThrow(/^REDIRECT/);
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  stranger = await addUser("someone.else@example.com", "Someone Else");
  start = addDays(localDateOf(new Date(), ORLANDO.tz), 30);
  end = addDays(start, 4);
  strangerPlanId = await newPlan(stranger);
});
afterAll(() => t.close());
beforeEach(async () => {
  session.user = lydia;
  await t.db.delete(schema.plans).where(eq(schema.plans.ownerId, lydia.id));
  planId = await newPlan(lydia);
});

describe("the nights", () => {
  it("are every evening of the trip, with nothing planned on a new plan", async () => {
    const loaded = await view();
    const food = foodNights(loaded);
    expect(food.nights.map((night) => night.date)).toEqual([start, addDays(start, 1), addDays(start, 2), addDays(start, 3)]);
    expect(food.nights[0]).toMatchObject({ name: "Arrival night", called: "Arrival night", isArrival: true, items: [], sorted: false });
    expect(food.nights[1].called).toMatch(/day night$/);
    // The "Needs you" meal a plan starts with is not something planned for any night.
    expect(await meals()).toMatchObject([{ status: "needed" }]);
    expect(food.sorted).toBe(0);
    expect(dietLine(loaded.people.dietary)).toBe("4 people to feed: 1 nut allergy, 2 vegetarians.");
  });

  it("show what the example plan already has", async () => {
    const { planId: example } = await seedExamplePlan(lydia, { now: new Date() });
    const food = foodNights(await view(example!));
    const arrival = food.nights.find((night) => night.isArrival)!;
    expect(arrival.items.map((item) => [item.sort, item.settled])).toEqual(expect.arrayContaining([["delivered", true], ["groceries", false]]));
    expect(arrival.sorted).toBe(true);
    expect(arrival.line).toContain("Groceries (planned)");
    expect(food.nights.length).toBe(8);
  });
});

describe("planMeal", () => {
  it("plans groceries for arrival night: the order waits until its window opens, and says when", async () => {
    await expect(planMeal(null, form({ planId, night: start, sort: "groceries" }))).rejects.toThrow(/^REDIRECT \/plans\/.+\/food\?for=b-/);
    // The plan's own "Needs you" meal became the order: there is still one row.
    const [order] = await meals();
    expect(order).toMatchObject({ status: "planned", title: "Groceries delivered", details: { kind: "meal", mealType: "groceries" } });
    expect(utcToZoned(order.startsAt!, "America/New_York")).toMatchObject({ date: start, time: "18:30" });
    // Only the kind and the evening are written: where it goes follows the plan.
    expect(order.details).not.toHaveProperty("deliverToPlace");
    expect(order.details).not.toHaveProperty("headcount");

    const loaded = await view();
    const target = flowModel(loaded, "meal").open.find((entry) => entry.booking?.id === order.id)!;
    const spec = kindSpec("meal")!;
    const ctx = flowContext(loaded, lydia);
    // The window is not open yet: it is planned, not "ready to order" (finding F34).
    expect(spec.question(target, ctx).title).toBe("Groceries for arrival night are planned.");
    const opens = formatDate(addDays(start, -5), { weekday: true });
    expect(spec.bookBy?.(target, ctx)).toBe(`Ordering opens ${opens}. Heads up will say when.`);
    expect(target.links.map((link) => link.provider)).toEqual(["instacart"]);
    expect(target.links[0].note).toContain(`Ordering opens ${opens}`);
    // It is on its night as planned, and the trip counts it as waiting, not as needing her.
    expect(foodNights(loaded).nights[0]).toMatchObject({ sorted: false, line: "Groceries (planned)", items: [{ sort: "groceries", settled: false, waiting: true }] });
    expect(loaded.thingsLeft.items.find((item) => item.kind === "food")).toMatchObject({ waiting: true });

    // Tapping the same choice again opens the same order rather than making another.
    await expect(planMeal(null, form({ planId, night: start, sort: "groceries" }))).rejects.toThrow(`REDIRECT /plans/${planId}/food?for=b-${order.id}`);
    expect(await meals()).toHaveLength(1);
  });

  it("delivers to the stay's address once one is recorded, even for an order planned before it", async () => {
    await expect(planMeal(null, form({ planId, night: start, sort: "delivered" }))).rejects.toThrow(/^REDIRECT/);
    const [order] = await meals();
    const before = flowModel(await view(), "meal").open.find((entry) => entry.booking?.id === order.id)!;
    expect(before.search.kind === "meal" && before.search.query.deliverToPlace).toBeUndefined();

    await recordStay();
    const loaded = await view();
    const after = flowModel(loaded, "meal").open.find((entry) => entry.booking?.id === order.id)!;
    const spec = kindSpec("meal")!;
    const ctx = flowContext(loaded, lydia);
    expect(after.search.kind === "meal" && after.search.query).toMatchObject({ deliverToPlace: { name: "Lakefront House", addressLines: ["2218 Heron Cove Lane"] }, headcount: 4, dietarySummary: "2 vegetarian, 1 nut allergy" });
    const rows = Object.fromEntries(spec.rows(after, ctx).map((row) => [row.key, row]));
    expect(rows.deliverTo).toMatchObject({ value: "Lakefront House", sub: "2218 Heron Cove Lane, Kissimmee, FL 34746", because: "Where you’re staying".replace("’", "'") });
    expect(rows.for).toMatchObject({ value: "4 people", sub: "Can’t eat everything: 2 vegetarian, 1 nut allergy" });
    // What a delivery site cannot take in a link is there to copy.
    expect(after.links[0].unfilled).toEqual(expect.arrayContaining([{ label: "Deliver to", value: "2218 Heron Cove Lane, Kissimmee, FL 34746" }]));
    expect(spec.question(after, ctx).lead).toContain("It goes to Lakefront House");
  });

  it("settles a night in one tap when someone is cooking", async () => {
    const night = addDays(start, 1);
    await expect(planMeal(null, form({ planId, night, sort: "cooking" }))).rejects.toThrow(/^REDIRECT \/plans\/.+\/food\?booked=/);
    const [meal] = await meals();
    expect(meal).toMatchObject({ status: "booked", title: "We’re cooking", guestProvided: false, details: { kind: "meal", headcount: 4 } });
    expect(meal.details).not.toHaveProperty("mealType");
    expect(sortOf(meal)).toBe("cooking");
    expect(utcToZoned(meal.startsAt!, "America/New_York")).toMatchObject({ date: night, time: "18:30" });

    const loaded = await view();
    expect(foodNights(loaded).nights[1]).toMatchObject({ sorted: true, line: "We’re cooking" });
    // The trip says a meal is set (not "a delivery"), Food is done, and the schedule calls it what it is.
    expect(await foodTile()).toMatchObject({ state: "1 meal set", tone: "done" });
    expect(loaded.thingsLeft.items.filter((item) => item.kind === "food")).toHaveLength(0);
    expect(loaded.schedule.timeline.find((item) => item.bookingId === meal.id)).toMatchObject({ type: "meal", title: "We’re cooking", localDate: night });
    const spec = kindSpec("meal")!;
    expect(spec.onRecord?.(meal, flowContext(loaded, lydia))).toMatchObject({ said: "Dinner is sorted.", noCode: true });
  });

  it("refuses a night that is not the trip's, a choice it does not know, and a plan with no dates", async () => {
    expect(await planMeal(null, form({ planId, night: addDays(start, 40), sort: "cooking" }))).toMatchObject({ ok: false, error: expect.stringMatching(/isn’t part of this trip/) });
    expect(await planMeal(null, form({ planId, night: "tomorrow", sort: "cooking" }))).toMatchObject({ ok: false });
    expect(await planMeal(null, form({ planId, night: start, sort: "table" }))).toMatchObject({ ok: false, error: "Choose one of the ways to feed everyone." });
    await t.db.update(schema.plans).set({ startDate: null, endDate: null }).where(eq(schema.plans.id, planId));
    expect(await planMeal(null, form({ planId, night: start, sort: "cooking" }))).toMatchObject({ ok: false, error: expect.stringMatching(/dates first/) });
    expect(await meals()).toMatchObject([{ status: "needed" }]);
  });

  it("refuses another account's plan", async () => {
    await expect(planMeal(null, form({ planId: strangerPlanId, night: start, sort: "cooking" }))).rejects.toThrow("NOT_FOUND");
    expect(await meals(strangerPlanId)).toMatchObject([{ status: "needed" }]);
  });
});

describe("saveMeal", () => {
  it("books a table: it is on its night, on the trip and on the schedule", async () => {
    await expect(saveMeal(null, form({ planId, night: start, sort: "table", name: "Luigi’s Trattoria", time: "19:15", headcount: "4", code: "" }))).rejects.toThrow(/^REDIRECT \/plans\/.+\/food\?booked=/);
    const [table] = await meals();
    expect(table).toMatchObject({ status: "booked", title: "Table at Luigi’s Trattoria", vendorName: "Luigi’s Trattoria", confirmationCode: null, guestProvided: false, details: { vendorName: "Luigi’s Trattoria", headcount: 4 } });
    expect(sortOf(table)).toBe("table");
    expect(utcToZoned(table.startsAt!, "America/New_York")).toMatchObject({ date: start, time: "19:15" });
    expect([...table.personIds].sort()).toEqual([...peopleIds].sort());

    const loaded = await view();
    expect(foodNights(loaded).nights[0]).toMatchObject({ sorted: true, line: "Table at Luigi’s Trattoria" });
    expect(await foodTile()).toMatchObject({ state: "1 meal set", tone: "done" });
    expect(loaded.schedule.timeline.find((item) => item.bookingId === table.id)).toMatchObject({ title: "Table at Luigi’s Trattoria" });
    // The plan no longer suggests food for arrival night.
    expect(loaded.booking.nextSteps.some((step) => step.bookingKind === "meal")).toBe(false);

    // Changing it goes through the shared save step, with the table's own short form.
    const spec = kindSpec("meal")!;
    const ctx = flowContext(loaded, lydia);
    expect(spec.record.form(null, table, ctx).fields.map((field) => field.name)).toEqual(["name", "date", "time", "headcount", "code"]);
    await expect(saveBooking(null, form({ planId, kind: "meal", target: "", booking: table.id, name: "Luigi’s Trattoria", date: addDays(start, 1), time: "20:00", headcount: "6", code: "R-88" }))).rejects.toThrow(/^REDIRECT/);
    const [moved] = await meals();
    expect(moved).toMatchObject({ id: table.id, status: "booked", confirmationCode: "R-88", details: { headcount: 6 } });
    expect(utcToZoned(moved.startsAt!, "America/New_York")).toMatchObject({ date: addDays(start, 1), time: "20:00" });
    expect(sortOf(moved)).toBe("table");
  });

  it("keeps who is bringing it, by name, and only a person of this plan", async () => {
    await expect(saveMeal(null, form({ planId, night: addDays(start, 2), sort: "bringing", who: peopleIds[2], whoName: "", what: "Lasagna", time: "" }))).rejects.toThrow(/^REDIRECT/);
    const [meal] = await meals();
    expect(meal).toMatchObject({ status: "booked", title: "Ruth is bringing lasagna", guestProvided: true, details: { vendorName: "Ruth Hartley", list: [{ name: "Lasagna" }] } });
    expect(sortOf(meal)).toBe("bringing");

    // An id from someone else's plan names nobody here.
    await expect(saveMeal(null, form({ planId, night: addDays(start, 3), sort: "bringing", who: strangerPersonId, whoName: "", what: "", time: "18:00" }))).rejects.toThrow(/^REDIRECT/);
    const other = (await meals()).find((row) => row.id !== meal.id)!;
    expect(other.title).toBe("Someone’s bringing dinner");
    expect(other.details).not.toHaveProperty("vendorName");
  });

  it("says what is wrong under the field, keeps what was typed, and writes nothing", async () => {
    const result = await saveMeal(null, form({ planId, night: start, sort: "table", name: "  ", time: "late", headcount: "0", code: "" }));
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: { name: ["Add the restaurant’s name, like Luigi’s Trattoria."], time: ["Add the time, like 7:00 PM."], headcount: ["Choose between 1 and 200 people."] },
      values: { time: "late", headcount: "0" },
    });
    expect(await saveMeal(null, form({ planId, night: addDays(start, -30), sort: "table", name: "Luigi’s", time: "19:00", headcount: "4" }))).toMatchObject({ ok: false, values: { name: "Luigi’s" } });
    expect(await saveMeal(null, form({ planId, night: start, sort: "cooking" }))).toMatchObject({ ok: false });
    expect(await meals()).toMatchObject([{ status: "needed" }]);
  });

  it("refuses another account's plan", async () => {
    await expect(saveMeal(null, form({ planId: strangerPlanId, night: start, sort: "table", name: "Luigi’s", time: "19:00", headcount: "4" }))).rejects.toThrow("NOT_FOUND");
    expect(await meals(strangerPlanId)).toMatchObject([{ status: "needed" }]);
  });
});

describe("someone who was bringing dinner says they can't make it (decision 9, hand-over H-1)", () => {
  it("opens the night again and says why; her next choice for the night takes its place", async () => {
    const night = addDays(start, 2);
    await expect(saveMeal(null, form({ planId, night, sort: "bringing", who: peopleIds[2], whoName: "", what: "Lasagna", time: "" }))).rejects.toThrow(/^REDIRECT/);
    const sortedBefore = foodNights(await view()).nights.find((entry) => entry.date === night)!;
    expect(sortedBefore).toMatchObject({ sorted: true, line: "Ruth is bringing lasagna" });
    expect(sortedBefore.items[0]).toMatchObject({ settled: true, declined: null });

    await t.db.update(schema.people).set({ rsvpStatus: "no" }).where(eq(schema.people.id, peopleIds[2]));
    const open = foodNights(await view()).nights.find((entry) => entry.date === night)!;
    expect(open).toMatchObject({ sorted: false, line: "Ruth can’t make it now, so dinner is open again" });
    expect(open.items[0]).toMatchObject({ settled: false, declined: "Ruth", title: "Ruth was bringing lasagna", statusLabel: "Ruth can’t make it now" });
    // Nothing was rewritten when she said no.
    expect((await meals())[0]).toMatchObject({ status: "booked", title: "Ruth is bringing lasagna" });

    // "We're cooking" for that night: one answer for the night, not two.
    await expect(planMeal(null, form({ planId, night, sort: "cooking" }))).rejects.toThrow(/^REDIRECT/);
    const rows = await meals();
    expect(rows.map((row) => row.title)).toEqual(["We’re cooking"]);
    expect(foodNights(await view()).nights.find((entry) => entry.date === night)).toMatchObject({ sorted: true, line: "We’re cooking" });
  });
});

describe("an order on the shared flow", () => {
  it("changes when it arrives and what to look for, and the seller's link follows", async () => {
    await expect(planMeal(null, form({ planId, night: start, sort: "delivered" }))).rejects.toThrow(/^REDIRECT/);
    const [order] = await meals();
    const key = `b-${order.id}`;
    expect(await changeSearch(null, form({ planId, kind: "meal", target: key, row: "what", search: "Pizza" }))).toMatchObject({ ok: true });
    expect(await changeSearch(null, form({ planId, kind: "meal", target: key, row: "when", date: addDays(start, 1), start: "19:00" }))).toMatchObject({ ok: true });
    expect(await changeSearch(null, form({ planId, kind: "meal", target: key, row: "for", headcount: "6" }))).toMatchObject({ ok: true });
    expect(await changeSearch(null, form({ planId, kind: "meal", target: key, row: "deliverTo", address: "12 Pine St, Bend, OR 97701" }))).toMatchObject({ ok: true });
    const target = flowModel(await view(), "meal").open.find((entry) => entry.booking?.id === order.id)!;
    expect(target.search.kind === "meal" && target.search.query).toMatchObject({ mealType: "restaurant_delivery", searchText: "Pizza", date: addDays(start, 1), windowStart: "19:00", windowEnd: "20:00", headcount: 6, deliverToPlace: { addressLines: ["12 Pine St"] } });
    expect(target.links.find((link) => link.provider === "doordash")?.url).toBe("https://www.doordash.com/search/store/Pizza/");

    const wrong = await changeSearch(null, form({ planId, kind: "meal", target: key, row: "when", date: "", start: "soon" }));
    expect(wrong).toMatchObject({ ok: false, fieldErrors: { date: ["Choose the day it should arrive."], start: ["Add the time it should arrive, like 6:30 PM."] } });
    expect((await changeSearch(null, form({ planId, kind: "meal", target: key, row: "for", headcount: "0" }))).ok).toBe(false);
  });

  it("reads a pasted order and saves it: ordered, with its store and its total under Money", async () => {
    await recordStay();
    await expect(planMeal(null, form({ planId, night: start, sort: "groceries" }))).rejects.toThrow(/^REDIRECT/);
    const [order] = await meals();
    const key = `b-${order.id}`;
    const read = await readConfirmation(null, form({ planId, kind: "meal", target: key, text: instacartGroceries }));
    expect(read).toMatchObject({ ok: true, values: { code: "IC-48213907", vendor: "Publix", start: "18:00", end: "19:00", price: "218.12", mealType: "groceries", site: "Instacart" } });

    await expect(saveBooking(null, form({ planId, kind: "meal", target: key, code: "IC-48213907", vendor: "Publix", date: start, start: "18:00", end: "19:00", price: "218.12", mealType: "groceries", site: "Instacart" }))).rejects.toThrow(/^REDIRECT \/plans\/.+\/food\?booked=/);
    const [saved] = await meals();
    expect(saved).toMatchObject({
      status: "booked",
      title: "Groceries from Publix",
      provider: "Instacart",
      confirmationCode: "IC-48213907",
      priceAmount: 21_812,
      details: { mealType: "groceries", vendorName: "Publix", orderNumber: "IC-48213907", headcount: 4, dietarySummary: "2 vegetarian, 1 nut allergy", deliverToPlace: { addressLines: ["2218 Heron Cove Lane"] } },
    });
    expect(sortOf(saved)).toBe("groceries");
    const loaded = await view();
    expect(foodNights(loaded).nights[0]).toMatchObject({ sorted: true, line: "Groceries from Publix" });
    expect(await foodTile()).toMatchObject({ state: "1 delivery set", tone: "done" });
    const spec = kindSpec("meal")!;
    expect(spec.onRecord?.(saved, flowContext(loaded, lydia))).toMatchObject({ said: "Your groceries are ordered.", status: "Ordered with Instacart" });

    const mistakes = await saveBooking(null, form({ planId, kind: "meal", target: "new", code: "", vendor: "", date: "", start: "", price: "a lot", mealType: "restaurant_delivery" }));
    expect(mistakes).toMatchObject({ ok: false, fieldErrors: { code: ["Enter the order number, or tick No code."], date: ["Choose the day it arrives."], start: ["Add the time it arrives, like 6:30 PM."], price: ["Enter one amount, like 412.80."] } });
  });
});

describe("what someone is bringing, in her words (finding F34)", () => {
  it("keeps the capital of a name, and lowers a plain first word a phone capitalised", () => {
    expect(mealTitle("bringing", "Dan", "Dan’s famous chili & cornbread")).toBe("Dan is bringing Dan’s famous chili & cornbread");
    expect(mealTitle("bringing", "Dan", "Dan's famous chili & cornbread")).toBe("Dan is bringing Dan's famous chili & cornbread");
    expect(mealTitle("bringing", "Ruth", "Lasagna")).toBe("Ruth is bringing lasagna");
    expect(mealTitle("bringing", "Ruth", "BBQ ribs")).toBe("Ruth is bringing BBQ ribs");
    expect(mealTitle("bringing", "Ruth", "Caesar Salad")).toBe("Ruth is bringing Caesar Salad");
    expect(mealTitle("bringing", null, "")).toBe("Someone’s bringing dinner");
  });
});

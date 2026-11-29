import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
// She lives in Chicago: a cost is dated by her own calendar, not by the plan's place.
const currentUser = { id: "", name: "Lydia", home: { kind: "home" as const, name: "Chicago", tz: "America/Chicago" } };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => currentUser,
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

import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { emptyBookingDetails } from "@/lib/domain";
import { parseBookingDetails } from "@/lib/domain";
import { localDateOf } from "@/lib/time";
import { addBookingCost, addCost, markClaims, markPaid, removeCost, setProjectCode, undoPaid, updateCost } from "./actions";

let t: TestDb;
/** Lydia's family get-together (three households), her trip (three people), her work event, and a stranger's plan. */
let familyId: string;
let tripId: string;
let workId: string;
let otherPlanId: string;
let lydiaUserId: string;
let strangerUserId: string;

/** The family plan: households and people. */
let hartleys: string;
let okafors: string;
let reyes: string;
let lydia: string;
let rob: string;
let tom: string;
let ann: string;
let megan: string;
/** The trip: Lydia, Sam and Jo, each a party of one. */
let tripLydia: string;
let tripSam: string;
let tripJo: string;
/** The work event: Lydia and Priya. */
let workLydia: string;
let workPriya: string;
/** The stranger's plan: a person, a cost, a booking with a price and a payment. */
let otherPerson: string;
let otherPerson2: string;
let otherExpense: string;
let otherBooking: string;
let otherSettlement: string;

const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };
const orlando = { kind: "city" as const, name: "Orlando", tz: "America/New_York" };

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const one of value) data.append(name, one);
    else data.set(name, value);
  }
  return data;
}

const costsOf = (plan: string) => t.db.select().from(schema.expenses).where(eq(schema.expenses.planId, plan));
const costById = async (id: string) => (await t.db.select().from(schema.expenses).where(eq(schema.expenses.id, id)))[0];
const paymentsOf = (plan: string) => t.db.select().from(schema.settlements).where(eq(schema.settlements.planId, plan));
const bookingById = async (id: string) => (await t.db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];

/** The form as the screen sends it for groceries Lydia paid for, shared the usual way, with anything changed on top. */
const groceries = (fields: Record<string, string | string[]> = {}) =>
  form({ planId: familyId, amount: "186.40", currency: "USD", what: "Groceries at Publix", note: "", paidBy: lydia, date: "2026-12-20", category: "", split: "all", status: "paid", ...fields });

async function person(planId: string, partyId: string, name: string, extra: Partial<typeof schema.people.$inferInsert> = {}): Promise<string> {
  const [row] = await t.db.insert(schema.people).values({ planId, partyId, name, ...extra }).returning();
  return row.id;
}

async function party(planId: string, name: string, sortOrder: number): Promise<string> {
  const [row] = await t.db.insert(schema.parties).values({ planId, name, sortOrder }).returning();
  return row.id;
}

beforeAll(async () => {
  t = await createTestDb();
  const [lydiaUser] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia", passwordHash: "x", home }).returning();
  const [stranger] = await t.db.insert(schema.users).values({ email: "stranger@example.com", name: "Sam", passwordHash: "x", home }).returning();
  lydiaUserId = lydiaUser.id;
  strangerUserId = stranger.id;
  currentUser.id = lydiaUserId;

  const [family] = await t.db
    .insert(schema.plans)
    .values({ ownerId: lydiaUserId, template: "family_event", title: "Christmas", origin: home, destination: orlando, tz: orlando.tz, startDate: "2026-12-19", endDate: "2026-12-27" })
    .returning();
  familyId = family.id;
  hartleys = await party(familyId, "Hartley household", 0);
  okafors = await party(familyId, "Okafor household", 1);
  reyes = await party(familyId, "Reyes household", 2);
  lydia = await person(familyId, hartleys, "Lydia Hartley", { role: "organizer", rsvpStatus: "yes" });
  rob = await person(familyId, hartleys, "Rob Hartley");
  tom = await person(familyId, okafors, "Tom Okafor");
  ann = await person(familyId, okafors, "Ann Okafor");
  megan = await person(familyId, reyes, "Megan Reyes");

  const [trip] = await t.db.insert(schema.plans).values({ ownerId: lydiaUserId, template: "trip", title: "Lisbon", origin: home, tz: "Europe/Lisbon", currency: "USD" }).returning();
  tripId = trip.id;
  tripLydia = await person(tripId, await party(tripId, "Lydia", 0), "Lydia", { role: "organizer" });
  tripSam = await person(tripId, await party(tripId, "Sam", 1), "Sam");
  tripJo = await person(tripId, await party(tripId, "Jo", 2), "Jo");

  const [work] = await t.db
    .insert(schema.plans)
    .values({ ownerId: lydiaUserId, template: "work", workMode: "event", title: "Kickoff", origin: home, tz: "America/Chicago", budgetTotal: 2_200_000, projectCode: "Q1-KICK" })
    .returning();
  workId = work.id;
  const team = await party(workId, "Sales", 0);
  workLydia = await person(workId, team, "Lydia Hartley", { role: "organizer" });
  workPriya = await person(workId, team, "Priya Shah");

  const [other] = await t.db.insert(schema.plans).values({ ownerId: strangerUserId, template: "trip", title: "Theirs", origin: home, tz: home.tz }).returning();
  otherPlanId = other.id;
  otherPerson = await person(otherPlanId, await party(otherPlanId, "Them", 0), "Sam", { role: "organizer" });
  otherPerson2 = await person(otherPlanId, await party(otherPlanId, "Also them", 1), "Kit");
  const [expense] = await t.db
    .insert(schema.expenses)
    .values({ planId: otherPlanId, date: "2026-12-01", merchant: "Their dinner", category: "meals", amount: 9000, currency: "USD", paidByPersonId: otherPerson, split: { method: "equal", parts: [{ personId: otherPerson }, { personId: otherPerson2 }] } })
    .returning();
  otherExpense = expense.id;
  const [booking] = await t.db
    .insert(schema.bookings)
    .values({ planId: otherPlanId, kind: "car", status: "booked", title: "Their car", priceAmount: 30_000, priceCurrency: "USD", details: emptyBookingDetails("car") })
    .returning();
  otherBooking = booking.id;
  const [settlement] = await t.db.insert(schema.settlements).values({ planId: otherPlanId, fromPersonId: otherPerson2, toPersonId: otherPerson, amount: 1000, currency: "USD" }).returning();
  otherSettlement = settlement.id;
});
afterAll(() => t.close());

beforeEach(async () => {
  currentUser.id = lydiaUserId;
  for (const planId of [familyId, tripId, workId]) {
    await t.db.delete(schema.settlements).where(eq(schema.settlements.planId, planId));
    await t.db.delete(schema.bookings).where(eq(schema.bookings.planId, planId));
    await t.db.delete(schema.expenses).where(eq(schema.expenses.planId, planId));
    await t.db.delete(schema.arrivals).where(eq(schema.arrivals.planId, planId));
    await t.db.delete(schema.tasks).where(eq(schema.tasks.planId, planId));
  }
  await t.db.update(schema.people).set({ rsvpStatus: "invited" }).where(eq(schema.people.id, megan));
  await t.db.update(schema.plans).set({ projectCode: "Q1-KICK" }).where(eq(schema.plans.id, workId));
});

describe("addCost", () => {
  it("adds a cost shared the way a family get-together shares: evenly by household, among everyone", async () => {
    const result = await addCost(null, groceries({ amount: "1,234.50" }));
    expect(result).toMatchObject({ ok: true });
    const [row] = await costsOf(familyId);
    expect(row).toMatchObject({
      merchant: "Groceries at Publix",
      description: null,
      amount: 123_450,
      currency: "USD",
      date: "2026-12-20",
      // Guessed from what it was called.
      category: "meals",
      paidByPersonId: lydia,
      paymentMethod: "personal_card",
      reimbursable: false,
      status: "paid",
    });
    expect(row.split.method).toBe("by_party");
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([lydia, rob, tom, ann, megan].sort());
    expect(result.ok && result.expenseId).toBe(row.id);
  });

  it("leaves out someone who said they can't come, and shares evenly by person on a trip", async () => {
    await t.db.update(schema.people).set({ rsvpStatus: "no" }).where(eq(schema.people.id, megan));
    await addCost(null, groceries());
    expect((await costsOf(familyId))[0].split.parts.map((part) => part.personId).sort()).toEqual([lydia, rob, tom, ann].sort());

    expect(await addCost(null, form({ planId: tripId, amount: "90", what: "Tram tickets", paidBy: tripSam, date: "2027-03-02", split: "all" }))).toMatchObject({ ok: true });
    const [row] = await costsOf(tripId);
    expect(row).toMatchObject({ amount: 9000, paidByPersonId: tripSam, category: "rideshare_taxi" });
    expect(row.split.method).toBe("equal");
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([tripLydia, tripSam, tripJo].sort());
  });

  it("shares it among only the households ticked", async () => {
    await addCost(null, groceries({ split: "some", sharers: [okafors, reyes] }));
    const [row] = await costsOf(familyId);
    expect(row.split.method).toBe("by_party");
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([tom, ann, megan].sort());
  });

  it("takes exact amounts per household, and gives each household's amount to its members", async () => {
    const result = await addCost(null, groceries({ split: "exact", [`exact:${hartleys}`]: "100", [`exact:${okafors}`]: "50.40", [`exact:${reyes}`]: "36" }));
    expect(result).toMatchObject({ ok: true });
    const [row] = await costsOf(familyId);
    expect(row.split.method).toBe("exact");
    const owed = (ids: string[]) => row.split.parts.filter((part) => ids.includes(part.personId)).reduce((sum, part) => sum + (part.amount ?? 0), 0);
    expect(owed([lydia, rob])).toBe(10_000);
    expect(owed([tom, ann])).toBe(5_040);
    expect(owed([megan])).toBe(3_600);
    expect(row.split.parts.reduce((sum, part) => sum + (part.amount ?? 0), 0)).toBe(18_640);
  });

  it("refuses exact amounts that do not add up, says by how much, and keeps what was typed", async () => {
    const short = await addCost(null, groceries({ split: "exact", [`exact:${hartleys}`]: "100", [`exact:${okafors}`]: "50" }));
    expect(short).toMatchObject({ ok: false });
    if (!short.ok) {
      expect(short.fieldErrors?.exact?.[0]).toBe("These add up to $150.00. $36.40 is still left to share");
      expect(short.values).toMatchObject({ amount: "186.40", what: "Groceries at Publix", split: "exact", [`exact:${hartleys}`]: "100" });
    }
    const over = await addCost(null, groceries({ split: "exact", [`exact:${hartleys}`]: "200" }));
    expect(!over.ok && over.fieldErrors?.exact?.[0]).toBe("These add up to $200.00, which is $13.60 more than the cost");
    const none = await addCost(null, groceries({ split: "exact" }));
    expect(!none.ok && none.fieldErrors?.exact?.[0]).toContain("Say who owes what");
    expect(await costsOf(familyId)).toHaveLength(0);
  });

  it("can leave a cost unshared, and can mark it as not paid yet", async () => {
    await addCost(null, groceries({ split: "none", notPaid: "on", note: "For   the week" }));
    const [row] = await costsOf(familyId);
    expect(row).toMatchObject({ split: { method: "none", parts: [] }, status: "planned", description: "For the week" });
  });

  it("says what is wrong with the amount, the name, the day and who paid, beside each", async () => {
    const cases: [Record<string, string>, string, string][] = [
      [{ amount: "" }, "amount", "Enter what it cost, like 42.50"],
      [{ amount: "12 for 2" }, "amount", "Enter the amount as one number, like 42.50"],
      [{ amount: "0" }, "amount", "Enter what it cost, as an amount above zero"],
      [{ amount: "-5" }, "amount", "Enter what it cost, as an amount above zero"],
      [{ what: "" }, "what", "Say what it was for"],
      [{ what: "x".repeat(121) }, "what", "Use a shorter name"],
      [{ date: "tomorrow" }, "date", "Choose the day again"],
      [{ paidBy: "" }, "paidBy", "Say who paid"],
      [{ paidBy: "company" }, "paidBy", "Say who paid"],
      [{ split: "thirds" }, "split", "Say how it’s shared"],
      [{ split: "keep" }, "split", "Say how it’s shared"],
      [{ category: "bribes" }, "category", "Choose what kind of cost it is again"],
      [{ currency: "XXX" }, "currency", "Choose the currency again"],
      [{ split: "some" }, "sharers", "Tick at least one, or choose another way to share it"],
    ];
    for (const [fields, field, message] of cases) {
      const result = await addCost(null, groceries(fields));
      expect(result, JSON.stringify(fields)).toMatchObject({ ok: false });
      if (!result.ok) expect(result.fieldErrors?.[field]?.[0], JSON.stringify(fields)).toBe(message);
    }
    expect(await costsOf(familyId)).toHaveLength(0);
  });

  it("never takes a person or a household from another plan", async () => {
    // Someone else's person as the payer.
    const payer = await addCost(null, groceries({ paidBy: otherPerson }));
    expect(!payer.ok && payer.fieldErrors?.paidBy?.[0]).toContain("no longer on the list");
    // A person of her own trip is not a person of the family plan either.
    expect(await addCost(null, groceries({ paidBy: tripSam }))).toMatchObject({ ok: false });
    // Households of another plan are not households here: nothing is ticked.
    const sharers = await addCost(null, groceries({ split: "some", sharers: [otherPerson, "junk", tripSam] }));
    expect(!sharers.ok && sharers.fieldErrors?.sharers?.[0]).toContain("Tick at least one");
    // An exact amount for someone else's person counts for nothing.
    const exact = await addCost(null, groceries({ split: "exact", [`exact:${otherPerson}`]: "186.40" }));
    expect(exact).toMatchObject({ ok: false });
    expect(await costsOf(familyId)).toHaveLength(0);
    expect(await costsOf(otherPlanId)).toHaveLength(1);
  });

  it("keeps each cost in its own currency", async () => {
    expect(await addCost(null, groceries({ amount: "12,50", currency: "EUR", what: "Pastéis de nata" }))).toMatchObject({ ok: true });
    expect((await costsOf(familyId))[0]).toMatchObject({ amount: 1250, currency: "EUR" });
    // Yen have no cents: "12.5" is not an amount of them.
    const yen = await addCost(null, groceries({ amount: "12.5", currency: "JPY" }));
    expect(!yen.ok && yen.fieldErrors?.amount?.[0]).toContain("one number");
  });

  it("at work, the company covers it: nothing is split, and what a person paid can be claimed back", async () => {
    expect(await addCost(null, form({ planId: workId, amount: "84.20", what: "Team lunch", paidBy: workPriya, date: "2027-01-12", split: "none", claim: "on", attendees: [workPriya, workLydia, otherPerson] }))).toMatchObject({ ok: true });
    expect(await addCost(null, form({ planId: workId, amount: "4,300", what: "Hotel block", paidBy: "company", date: "2027-01-12", split: "none", claim: "on" }))).toMatchObject({ ok: true });
    const rows = await costsOf(workId);
    const lunch = rows.find((row) => row.merchant === "Team lunch")!;
    expect(lunch).toMatchObject({ paidByPersonId: workPriya, paymentMethod: "personal_card", reimbursable: true, status: "paid", projectCode: "Q1-KICK", split: { method: "none", parts: [] } });
    // Who was there: only people of this plan.
    expect(lunch.attendeeIds.sort()).toEqual([workPriya, workLydia].sort());
    const hotel = rows.find((row) => row.merchant === "Hotel block")!;
    // The company's own card: there is nothing to claim back.
    expect(hotel).toMatchObject({ paidByPersonId: null, paymentMethod: "company_card", reimbursable: false, category: "lodging" });
    // The company cannot be owed a share by anyone.
    const shared = await addCost(null, form({ planId: workId, amount: "50", what: "Cab", paidBy: "company", date: "2027-01-12", split: "all" }));
    expect(!shared.ok && shared.fieldErrors?.paidBy?.[0]).toContain("which person paid");
  });

  it("refuses a plan that belongs to another account", async () => {
    await expect(addCost(null, groceries({ planId: otherPlanId, paidBy: otherPerson }))).rejects.toThrow("NOT_FOUND");
    await expect(addCost(null, groceries({ planId: "not-a-plan" }))).rejects.toThrow("NOT_FOUND");
    expect(await costsOf(otherPlanId)).toHaveLength(1);
  });
});

describe("updateCost", () => {
  async function added(fields: Record<string, string | string[]> = {}): Promise<string> {
    const result = await addCost(null, groceries(fields));
    if (!result.ok) throw new Error(result.error);
    return result.expenseId;
  }

  it("changes what it was, who paid and the split, to exact amounts", async () => {
    const expenseId = await added();
    const result = await updateCost(null, groceries({ expenseId, amount: "200", what: "Groceries and wine", paidBy: tom, split: "exact", [`exact:${hartleys}`]: "150", [`exact:${reyes}`]: "50" }));
    expect(result).toMatchObject({ ok: true, expenseId });
    const row = await costById(expenseId);
    expect(row).toMatchObject({ amount: 20_000, merchant: "Groceries and wine", paidByPersonId: tom, category: "meals" });
    expect(row.split.method).toBe("exact");
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([lydia, rob, megan].sort());
    expect(await costsOf(familyId)).toHaveLength(1);
  });

  it("leaves alone a split this form cannot say, when asked to keep it", async () => {
    const expenseId = await added();
    const shares = { method: "shares" as const, parts: [{ personId: lydia, share: 2 }, { personId: tom, share: 1 }] };
    await t.db.update(schema.expenses).set({ split: shares }).where(eq(schema.expenses.id, expenseId));
    expect(await updateCost(null, groceries({ expenseId, amount: "99", split: "keep" }))).toMatchObject({ ok: true });
    expect(await costById(expenseId)).toMatchObject({ amount: 9900, split: shares });
  });

  it("at work, records where a claim stands", async () => {
    const made = await addCost(null, form({ planId: workId, amount: "84.20", what: "Team lunch", paidBy: workPriya, date: "2027-01-12", split: "none", claim: "on" }));
    if (!made.ok) throw new Error(made.error);
    const fields = { planId: workId, expenseId: made.expenseId, amount: "84.20", what: "Team lunch", paidBy: workPriya, date: "2027-01-12", split: "none", category: "meals" };
    await updateCost(null, form({ ...fields, claim: "on", status: "submitted" }));
    expect(await costById(made.expenseId)).toMatchObject({ status: "submitted", reimbursable: true });
    // Not to be claimed after all: there is no claim to be anywhere.
    await updateCost(null, form({ ...fields, status: "reimbursed" }));
    expect(await costById(made.expenseId)).toMatchObject({ status: "paid", reimbursable: false });
  });

  it("says so when the cost is gone, and never touches a cost of another plan", async () => {
    expect(await updateCost(null, groceries({ expenseId: "nothing-here" }))).toMatchObject({ ok: false, error: "That cost is no longer in Money." });
    // Her own plan with someone else's cost: the same answer as none.
    expect(await updateCost(null, groceries({ expenseId: otherExpense, amount: "1" }))).toMatchObject({ ok: false, error: "That cost is no longer in Money." });
    expect(await costById(otherExpense)).toMatchObject({ amount: 9000, merchant: "Their dinner" });
    await expect(updateCost(null, groceries({ planId: otherPlanId, expenseId: otherExpense, paidBy: otherPerson }))).rejects.toThrow("NOT_FOUND");
  });

  it("keeps a mistake from changing anything", async () => {
    const expenseId = await added();
    const result = await updateCost(null, groceries({ expenseId, amount: "" }));
    expect(result).toMatchObject({ ok: false });
    expect(await costById(expenseId)).toMatchObject({ amount: 18_640 });
  });
});

describe("removeCost", () => {
  it("takes the cost out, sends her back to Money, and leaves the booking it came from", async () => {
    const [booking] = await t.db.insert(schema.bookings).values({ planId: familyId, kind: "car", status: "booked", title: "Minivan", vendorName: "Alamo", priceAmount: 61_240, priceCurrency: "USD", details: emptyBookingDetails("car") }).returning();
    const made = await addBookingCost(null, form({ planId: familyId, bookingId: booking.id }));
    if (!made.ok) throw new Error(made.error);
    expect((await bookingById(booking.id)).expenseId).toBe(made.expenseId);

    await expect(removeCost(null, form({ planId: familyId, expenseId: made.expenseId }))).rejects.toThrow(`REDIRECT /plans/${familyId}/money`);
    expect(await costsOf(familyId)).toHaveLength(0);
    // The booking keeps its price and is no longer tied to a cost.
    expect(await bookingById(booking.id)).toMatchObject({ priceAmount: 61_240, expenseId: null });
  });

  it("refuses a cost that is not hers", async () => {
    expect(await removeCost(null, form({ planId: familyId, expenseId: otherExpense }))).toMatchObject({ ok: false, error: "That cost is no longer in Money." });
    await expect(removeCost(null, form({ planId: otherPlanId, expenseId: otherExpense }))).rejects.toThrow("NOT_FOUND");
    expect(await costsOf(otherPlanId)).toHaveLength(1);
  });
});

describe("addBookingCost", () => {
  it("turns a booking's price into a cost in one go, shared among the people it covers", async () => {
    const [booking] = await t.db
      .insert(schema.bookings)
      .values({ planId: familyId, kind: "car", status: "booked", title: "Minivan, Dec 19 to 27", vendorName: "Alamo", priceAmount: 61_240, priceCurrency: "USD", personIds: [lydia, rob, tom, otherPerson], details: emptyBookingDetails("car") })
      .returning();
    const result = await addBookingCost(null, form({ planId: familyId, bookingId: booking.id }));
    expect(result).toMatchObject({ ok: true });
    const [row] = await costsOf(familyId);
    expect(row).toMatchObject({ merchant: "Alamo", description: "Minivan, Dec 19 to 27", amount: 61_240, currency: "USD", category: "car_rental", paidByPersonId: lydia, bookingId: booking.id, status: "paid" });
    expect(row.split.method).toBe("by_party");
    // Only people of this plan, whatever the booking's list says.
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([lydia, rob, tom].sort());
    expect((await bookingById(booking.id)).expenseId).toBe(row.id);

    // Pressed twice: nothing is added twice.
    expect(await addBookingCost(null, form({ planId: familyId, bookingId: booking.id }))).toMatchObject({ ok: false, error: "That one is already in Money." });
    expect(await costsOf(familyId)).toHaveLength(1);
  });

  it("counts a booking that is only planned as not paid yet, and shares it with everyone when it names nobody", async () => {
    const [booking] = await t.db.insert(schema.bookings).values({ planId: familyId, kind: "meal", status: "planned", title: "Groceries", priceAmount: 21_000, priceCurrency: "USD", details: emptyBookingDetails("meal") }).returning();
    expect(await addBookingCost(null, form({ planId: familyId, bookingId: booking.id }))).toMatchObject({ ok: true });
    const [row] = await costsOf(familyId);
    expect(row).toMatchObject({ merchant: "Groceries", description: null, category: "meals", status: "planned" });
    expect(row.split.parts).toHaveLength(5);
  });

  it("shares a stay between the people sleeping there, and never with someone who lives nearby (F11)", async () => {
    // Megan (the Reyes household) lives nearby: she is "already there", and sleeps at home.
    await t.db.insert(schema.arrivals).values({ planId: familyId, partyId: reyes, direction: "arrival", mode: "local", personIds: [megan], tz: orlando.tz });
    const house = parseBookingDetails("lodging", { lodgingType: "rental", propertyName: "Lakeview Retreat", checkInDate: "2026-12-19", checkOutDate: "2026-12-27" });
    if (!house.ok) throw new Error(house.error);
    // The booking itself names nobody: "everyone" as far as the stay is concerned.
    const [stay] = await t.db.insert(schema.bookings).values({ planId: familyId, kind: "lodging", status: "booked", title: "Lakeview Retreat", vendorName: "Vrbo", priceAmount: 270_993, priceCurrency: "USD", details: house.details }).returning();
    expect(await addBookingCost(null, form({ planId: familyId, bookingId: stay.id }))).toMatchObject({ ok: true });
    const [row] = await costsOf(familyId);
    // The Hartleys and the Okafors sleep there; Megan owes nothing for a house she is not sleeping in.
    expect(row.split.method).toBe("by_party");
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([lydia, rob, tom, ann].sort());
    expect(row.split.parts.map((part) => part.personId)).not.toContain(megan);
  });

  it("does not share a stay at all when only her own household sleeps there (F11)", async () => {
    const house = parseBookingDetails("lodging", { lodgingType: "rental", propertyName: "Lakeview Retreat", checkInDate: "2026-12-19", checkOutDate: "2026-12-27" });
    if (!house.ok) throw new Error(house.error);
    const [stay] = await t.db
      .insert(schema.bookings)
      .values({ planId: familyId, kind: "lodging", status: "booked", title: "Lakeview Retreat", priceAmount: 270_993, priceCurrency: "USD", personIds: [lydia, rob], details: house.details })
      .returning();
    expect(await addBookingCost(null, form({ planId: familyId, bookingId: stay.id }))).toMatchObject({ ok: true });
    const [row] = await costsOf(familyId);
    expect(row.split).toEqual({ method: "none", parts: [] });
  });

  it("dates the cost by her own calendar, not by the plan's place (T28)", async () => {
    const [booking] = await t.db.insert(schema.bookings).values({ planId: tripId, kind: "flight", status: "booked", title: "TAP to Lisbon", priceAmount: 84_000, priceCurrency: "USD", details: emptyBookingDetails("flight") }).returning();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // 8:00 PM on Sat Nov 28 in Chicago is already Sun Nov 29 in Lisbon.
      vi.setSystemTime(new Date("2026-11-29T02:00:00Z"));
      expect(localDateOf(new Date(), "Europe/Lisbon")).toBe("2026-11-29");
      expect(await addBookingCost(null, form({ planId: tripId, bookingId: booking.id }))).toMatchObject({ ok: true });
    } finally {
      vi.useRealTimers();
    }
    expect((await costsOf(tripId))[0].date).toBe("2026-11-28");
  });

  it("refuses a booking with no price, a booking of another plan, and another account's plan", async () => {
    const [bare] = await t.db.insert(schema.bookings).values({ planId: familyId, kind: "car", status: "booked", title: "Minivan", details: emptyBookingDetails("car") }).returning();
    const noPrice = await addBookingCost(null, form({ planId: familyId, bookingId: bare.id }));
    expect(!noPrice.ok && noPrice.error).toMatch(/^We don’t have a price for that booking yet\./);
    expect(await addBookingCost(null, form({ planId: familyId, bookingId: otherBooking }))).toMatchObject({ ok: false, error: "That booking is no longer part of this plan." });
    await expect(addBookingCost(null, form({ planId: otherPlanId, bookingId: otherBooking }))).rejects.toThrow("NOT_FOUND");
    expect(await costsOf(familyId)).toHaveLength(0);
    expect((await bookingById(otherBooking)).expenseId).toBeNull();
  });
});

describe("a booking's price added through the form", () => {
  it("ties the cost to its booking, shared the way she chose, and adds it once", async () => {
    const [booking] = await t.db.insert(schema.bookings).values({ planId: familyId, kind: "meal", status: "booked", title: "Table at Va Bene Caffè", vendorName: "Va Bene Caffè", priceAmount: 18_600, priceCurrency: "USD", details: emptyBookingDetails("meal") }).returning();
    // "Share it another way": only the Hartleys and the Okafors, as the form sends it.
    const sent = () => groceries({ bookingId: booking.id, amount: "186.00", what: "Va Bene Caffè", note: "Table at Va Bene Caffè", split: "some", sharers: [hartleys, okafors] });
    const result = await addCost(null, sent());
    if (!result.ok) throw new Error(result.error);
    const row = await costById(result.expenseId);
    expect(row).toMatchObject({ bookingId: booking.id, merchant: "Va Bene Caffè", amount: 18_600, category: "meals" });
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([lydia, rob, tom, ann].sort());
    expect((await bookingById(booking.id)).expenseId).toBe(result.expenseId);
    // Sent twice, or added with one tap afterwards: it is in Money once.
    expect(await addCost(null, sent())).toMatchObject({ ok: false, error: "That one is already in Money." });
    expect(await addBookingCost(null, form({ planId: familyId, bookingId: booking.id }))).toMatchObject({ ok: false, error: "That one is already in Money." });
    expect(await costsOf(familyId)).toHaveLength(1);
  });

  it("only counts a booking of this plan", async () => {
    expect(await addCost(null, groceries({ bookingId: otherBooking }))).toMatchObject({ ok: false, error: "That booking is no longer part of this plan." });
    expect(await costsOf(familyId)).toHaveLength(0);
    expect((await bookingById(otherBooking)).expenseId).toBeNull();
  });
});

describe("sharing by person on a plan that shares by household", () => {
  it("gives every person one share, so a household of two pays twice what one person does", async () => {
    const result = await addCost(null, groceries({ amount: "500", split: "each" }));
    if (!result.ok) throw new Error(result.error);
    const row = await costById(result.expenseId);
    expect(row.split.method).toBe("equal");
    expect(row.split.parts.map((part) => part.personId).sort()).toEqual([lydia, rob, tom, ann, megan].sort());
  });
});

describe("setProjectCode", () => {
  it("puts the code on the plan and on every expense, and ticks the plan's own to-do (T16)", async () => {
    await t.db.update(schema.plans).set({ projectCode: null }).where(eq(schema.plans.id, workId));
    await t.db.insert(schema.tasks).values({ planId: workId, kind: "todo", title: "Note the project code", essential: true, source: "template", ruleKey: "template:project-code" });
    const lunch = await addCost(null, form({ planId: workId, amount: "42", currency: "USD", what: "Lunch", note: "", paidBy: workLydia, date: "2027-01-12", category: "meals", split: "none", claim: "on", status: "paid" }));
    if (!lunch.ok) throw new Error(lunch.error);
    expect((await costById(lunch.expenseId)).projectCode).toBeNull();

    await expect(setProjectCode(null, form({ planId: workId, projectCode: "  ACME  2027 " }))).rejects.toThrow(`REDIRECT /plans/${workId}/money`);
    expect((await t.db.select().from(schema.plans).where(eq(schema.plans.id, workId)))[0].projectCode).toBe("ACME 2027");
    expect((await costById(lunch.expenseId)).projectCode).toBe("ACME 2027");
    expect((await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, workId)))[0]).toMatchObject({ done: true });

    // Corrected: the expenses that carried the old code follow it.
    await expect(setProjectCode(null, form({ planId: workId, projectCode: "ACME-2027" }))).rejects.toThrow("REDIRECT");
    expect((await costById(lunch.expenseId)).projectCode).toBe("ACME-2027");
    // Taken off again: the to-do is open again.
    await expect(setProjectCode(null, form({ planId: workId, projectCode: "" }))).rejects.toThrow("REDIRECT");
    expect((await t.db.select().from(schema.plans).where(eq(schema.plans.id, workId)))[0].projectCode).toBeNull();
    expect((await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, workId)))[0]).toMatchObject({ done: false, doneAt: null });
  });

  it("refuses a code that is too long, a plan that is not for work, and somebody else's plan", async () => {
    expect(await setProjectCode(null, form({ planId: workId, projectCode: "X".repeat(61) }))).toMatchObject({ ok: false, fieldErrors: { projectCode: ["Use a shorter project code"] } });
    expect(await setProjectCode(null, form({ planId: familyId, projectCode: "ACME" }))).toMatchObject({ ok: false, error: "Only a work plan has a project code." });
    await expect(setProjectCode(null, form({ planId: otherPlanId, projectCode: "ACME" }))).rejects.toThrow("NOT_FOUND");
    expect((await t.db.select().from(schema.plans).where(eq(schema.plans.id, workId)))[0].projectCode).toBe("Q1-KICK");
  });
});

describe("markPaid and undoPaid", () => {
  /** Lydia paid $300 for all three households: the other two owe her household $100 each. */
  async function dinner(): Promise<void> {
    const result = await addCost(null, groceries({ amount: "300", what: "Dinner out" }));
    if (!result.ok) throw new Error(result.error);
  }

  it("records the payment that settles up, with the amount worked out on the server", async () => {
    await dinner();
    // Whatever the browser says about the amount is not read.
    const result = await markPaid(null, form({ planId: familyId, currency: "USD", fromId: okafors, toId: hartleys, amount: "1" }));
    expect(result).toMatchObject({ ok: true });
    const [row] = await paymentsOf(familyId);
    expect(row).toMatchObject({ amount: 10_000, currency: "USD" });
    // Between two people of those two households.
    expect([tom, ann]).toContain(row.fromPersonId);
    expect([lydia, rob]).toContain(row.toPersonId);

    // Pressed again: that one is settled, and nothing is recorded twice.
    expect(await markPaid(null, form({ planId: familyId, currency: "USD", fromId: okafors, toId: hartleys }))).toMatchObject({ ok: false, error: "That one is already settled. Nothing was changed." });
    expect(await paymentsOf(familyId)).toHaveLength(1);

    // The other household still owes; then everything is even.
    expect(await markPaid(null, form({ planId: familyId, currency: "USD", fromId: reyes, toId: hartleys }))).toMatchObject({ ok: true });
    expect(await paymentsOf(familyId)).toHaveLength(2);
  });

  it("settles between people on a trip", async () => {
    await addCost(null, form({ planId: tripId, amount: "90", what: "Tram tickets", paidBy: tripSam, date: "2027-03-02", split: "all" }));
    expect(await markPaid(null, form({ planId: tripId, currency: "USD", fromId: tripJo, toId: tripSam }))).toMatchObject({ ok: true });
    expect((await paymentsOf(tripId))[0]).toMatchObject({ fromPersonId: tripJo, toPersonId: tripSam, amount: 3000 });
  });

  it("refuses a payment nobody owes, the wrong way round, in another currency, or with ids from elsewhere", async () => {
    await dinner();
    const refused = { ok: false };
    expect(await markPaid(null, form({ planId: familyId, currency: "USD", fromId: hartleys, toId: okafors }))).toMatchObject(refused);
    expect(await markPaid(null, form({ planId: familyId, currency: "EUR", fromId: okafors, toId: hartleys }))).toMatchObject(refused);
    expect(await markPaid(null, form({ planId: familyId, currency: "USD", fromId: otherPerson2, toId: otherPerson }))).toMatchObject(refused);
    expect(await markPaid(null, form({ planId: familyId, currency: "USD", fromId: "junk", toId: "" }))).toMatchObject(refused);
    expect(await paymentsOf(familyId)).toHaveLength(0);
    await expect(markPaid(null, form({ planId: otherPlanId, currency: "USD", fromId: otherPerson2, toId: otherPerson }))).rejects.toThrow("NOT_FOUND");
    expect(await paymentsOf(otherPlanId)).toHaveLength(1);
  });

  it("undoes a payment marked by mistake, and only one of her own", async () => {
    await dinner();
    const paid = await markPaid(null, form({ planId: familyId, currency: "USD", fromId: okafors, toId: hartleys }));
    if (!paid.ok) throw new Error(paid.error);
    expect(await undoPaid(null, form({ planId: familyId, settlementId: paid.settlementId }))).toMatchObject({ ok: true });
    expect(await paymentsOf(familyId)).toHaveLength(0);
    // It is owed again.
    expect(await markPaid(null, form({ planId: familyId, currency: "USD", fromId: okafors, toId: hartleys }))).toMatchObject({ ok: true });

    expect(await undoPaid(null, form({ planId: familyId, settlementId: otherSettlement }))).toMatchObject({ ok: false, error: "That payment is no longer on record." });
    expect(await undoPaid(null, form({ planId: familyId, settlementId: "junk" }))).toMatchObject({ ok: false });
    await expect(undoPaid(null, form({ planId: otherPlanId, settlementId: otherSettlement }))).rejects.toThrow("NOT_FOUND");
    expect(await paymentsOf(otherPlanId)).toHaveLength(1);
  });
});

describe("markClaims", () => {
  it("marks what can be claimed back as submitted, then as paid back, and nothing else", async () => {
    await addCost(null, form({ planId: workId, amount: "84.20", what: "Team lunch", paidBy: workPriya, date: "2027-01-12", split: "none", claim: "on" }));
    await addCost(null, form({ planId: workId, amount: "30", what: "Cab", paidBy: workLydia, date: "2027-01-12", split: "none", claim: "on" }));
    await addCost(null, form({ planId: workId, amount: "4,300", what: "Hotel block", paidBy: "company", date: "2027-01-12", split: "none" }));
    await addCost(null, form({ planId: workId, amount: "12", what: "Coffee", paidBy: workLydia, date: "2027-01-12", split: "none" }));

    expect(await markClaims(null, form({ planId: workId, to: "reimbursed" }))).toMatchObject({ ok: false, error: "Nothing is waiting to be paid back." });
    expect(await markClaims(null, form({ planId: workId, to: "submitted" }))).toMatchObject({ ok: true, changed: 2 });
    const statusOf = async (what: string) => (await costsOf(workId)).find((row) => row.merchant === what)?.status;
    expect(await statusOf("Team lunch")).toBe("submitted");
    expect(await statusOf("Cab")).toBe("submitted");
    // The company's own, and what was never to be claimed, stay as they were.
    expect(await statusOf("Hotel block")).toBe("paid");
    expect(await statusOf("Coffee")).toBe("paid");
    expect(await markClaims(null, form({ planId: workId, to: "submitted" }))).toMatchObject({ ok: false, error: "There’s nothing left to submit." });
    expect(await markClaims(null, form({ planId: workId, to: "reimbursed" }))).toMatchObject({ ok: true, changed: 2 });
    expect(await statusOf("Team lunch")).toBe("reimbursed");
  });

  it("refuses an unknown answer and another account's plan", async () => {
    expect(await markClaims(null, form({ planId: workId, to: "approved" }))).toMatchObject({ ok: false });
    await expect(markClaims(null, form({ planId: otherPlanId, to: "submitted" }))).rejects.toThrow("NOT_FOUND");
  });
});

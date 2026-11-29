import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const session: { user: Record<string, unknown> | null } = { user: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => {
    if (!session.user) throw new Error("REDIRECT /sign-in");
    return session.user;
  },
}));
const refresh = vi.fn();
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), refresh: () => refresh() }));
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
import { bookingDetailsSchema, emptyBookingDetails, rsvpQuestionsSchema, siteSectionsSchema, type PlaceRef } from "@/lib/domain";
import { newId } from "@/lib/ids";
import { addDays, localDateOf } from "@/lib/time";
import { archivePlan, createPlan, deletePlan, duplicatePlan, removeExamplePlan, restoreExamplePlan, restorePlan, setTaskDone, updatePlan } from "./actions";
import { findPlanData } from "./queries";
import { planViewFrom } from "./view";
import { seedExamplePlan } from "./seed";

// A home she has chosen from the list: it has coordinates and a country (decision 12).
const chicago: PlaceRef = { kind: "home", name: "Chicago", region: "Illinois", countryCode: "US", lat: 41.85003, lon: -87.65005, tz: "America/Chicago" };
/** A new account's home: only a guess from the phone's clock. A city's name and a zone, nothing else. */
const guessedChicago: PlaceRef = { kind: "home", name: "Chicago", tz: "America/Chicago" };
const orlando: PlaceRef = { kind: "city", name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };
const lisbon: PlaceRef = { kind: "city", name: "Lisbon", region: "Lisbon District", countryCode: "PT", lat: 38.72509, lon: -9.1498, tz: "Europe/Lisbon" };
const austin: PlaceRef = { kind: "city", name: "Austin", region: "Texas", countryCode: "US", lat: 30.26715, lon: -97.74306, tz: "America/Chicago" };

type TestUser = Omit<typeof schema.users.$inferSelect, "passwordHash">;
let t: TestDb;
let lydia: TestUser;
let mallory: TestUser;

async function addUser(email: string, name: string): Promise<TestUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: chicago }).returning();
  await t.db.insert(schema.clocks).values({ userId: row.id, place: chicago, isHome: true });
  const { passwordHash: _hash, ...user } = row;
  void _hash;
  return user;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const place = (ref: PlaceRef) => JSON.stringify(ref);
const as = (user: TestUser) => {
  session.user = user;
};
/** Dates far enough out that "today" never catches up with these tests. */
const inDays = (days: number) => addDays(localDateOf(new Date(), "America/New_York"), days);

async function created(fields: Record<string, string>): Promise<string> {
  const result = await createPlan(null, form(fields));
  if (!result.ok) throw new Error(`createPlan failed: ${result.error}`);
  return result.planId;
}

const clocksOf = (userId: string) => t.db.select().from(schema.clocks).where(eq(schema.clocks.userId, userId));
const planRow = async (planId: string) => (await t.db.select().from(schema.plans).where(eq(schema.plans.id, planId)))[0];

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  mallory = await addUser("mallory@example.com", "Mallory Quill");
});
afterAll(() => t.close());
beforeEach(async () => {
  // Every test starts with no plans, so that a plan's clock is never hidden behind an earlier
  // test's clock for the same place (one place, one clock: see the clock tests).
  await t.db.delete(schema.plans);
  await t.db.update(schema.users).set({ exampleState: "seeded" });
  as(lydia);
  refresh.mockClear();
});

describe("createPlan", () => {
  it("makes a family get-together from what, where, when and who", async () => {
    const result = await createPlan(
      null,
      form({
        template: "family_event",
        place: place(orlando),
        startDate: "2027-12-18",
        endDate: "2027-12-26",
        people: "9",
        names: "Rob Hartley\nTheo Hartley\nRuth Hartley <ruth@example.com>\nDana Okafor, dana@example.com\nChris Okafor\nLydia Hartley",
      }),
    );
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(refresh).toHaveBeenCalledTimes(1);

    const data = (await findPlanData(lydia, result.planId))!;
    expect(data.plan).toMatchObject({
      ownerId: lydia.id,
      template: "family_event",
      workMode: null,
      // The dates include Christmas, so that is what the plan is called.
      title: "Christmas in Orlando",
      startDate: "2027-12-18",
      endDate: "2027-12-26",
      dateStatus: "fixed",
      tz: "America/New_York",
      expectedPeople: 9,
      currency: "USD",
      replyDeadline: "2027-11-27",
      kindsInUse: ["flight", "lodging", "car", "ride", "meal", "shipment"],
      kindsNotNeeded: [],
      isExample: false,
      archivedAt: null,
    });
    expect(data.plan.destination).toEqual(orlando);
    // People set out from the organizer's home unless told otherwise.
    expect(data.plan.origin).toEqual(chicago);

    // The organizer and everyone named, once each; a family shares a household by last name.
    expect(data.people.map((person) => person.name)).toEqual(["Chris Okafor", "Dana Okafor", "Lydia Hartley", "Rob Hartley", "Ruth Hartley", "Theo Hartley"]);
    expect(data.parties.map((party) => party.name)).toEqual(["Hartley household", "Okafor household"]);
    const hartleys = data.parties[0];
    expect(data.people.filter((person) => person.partyId === hartleys.id)).toHaveLength(4);
    expect(hartleys.origin).toEqual(chicago);
    const organizer = data.people.find((person) => person.role === "organizer")!;
    expect(organizer).toMatchObject({ name: "Lydia Hartley", email: "lydia@example.com", rsvpStatus: "yes", rsvpVia: "organizer" });
    expect(data.people.find((person) => person.name === "Ruth Hartley")).toMatchObject({ email: "ruth@example.com", role: "guest", rsvpStatus: "not_invited" });
    expect(data.people.find((person) => person.name === "Dana Okafor")?.email).toBe("dana@example.com");

    // A "Needs you" booking for each tool the template switches on, in the fixed order.
    expect(data.bookings.map((booking) => [booking.kind, booking.status, booking.title])).toEqual([
      ["flight", "needed", "Flights to Orlando"],
      ["lodging", "needed", "A place to stay in Orlando"],
      ["car", "needed", "A car in Orlando"],
      ["ride", "needed", "Rides"],
      ["meal", "needed", "Food"],
      ["shipment", "needed", "Send ahead"],
    ].sort((a, b) => data.bookings.findIndex((x) => x.kind === a[0]) - data.bookings.findIndex((x) => x.kind === b[0])));
    expect(data.bookings.map((booking) => booking.kind).sort()).toEqual(["car", "flight", "lodging", "meal", "ride", "shipment"]);
    for (const booking of data.bookings) {
      expect(booking.details).toEqual(emptyBookingDetails(booking.kind));
      expect(bookingDetailsSchema.safeParse(booking.details).success).toBe(true);
    }

    // The template's tasks, with due dates worked out from the plan's dates. Orlando is not abroad.
    expect(data.tasks.map((task) => [task.title, task.essential, task.dueDate, task.source, task.ruleKey])).toEqual([
      ["Ask about dietary needs", true, "2027-12-04", "template", "template:dietary"],
      ["Arrange airport pickups", true, "2027-12-11", "template", "template:airport-pickups"],
      ["Confirm who cooks what", true, "2027-12-11", "template", "template:who-cooks"],
      ["Hold the mail", false, "2027-12-15", "template", "template:hold-mail"],
    ]);
    expect(data.tasks.every((task) => !task.done)).toBe(true);

    // A draft share page at a free, readable address.
    expect(data.site).toMatchObject({
      slug: "christmas-in-orlando",
      status: "draft",
      access: "link",
      theme: "invitation",
      accent: "evergreen",
      title: "Christmas in Orlando",
      hostLine: "Hosted by Lydia Hartley",
      repliesOpen: true,
      replyDeadline: "2027-11-27",
      whoIsComing: "first_names",
      publishedAt: null,
      unpublishOn: "2028-01-25",
      viewCount: 0,
    });
    expect(siteSectionsSchema.safeParse(data.site!.sections).success).toBe(true);
    expect(rsvpQuestionsSchema.safeParse(data.site!.rsvpQuestions).success).toBe(true);
    expect(data.site!.rsvpQuestions).toHaveLength(3);

    // Nothing else yet.
    expect([data.arrivals, data.handoffs, data.items, data.expenses, data.settlements]).toEqual([[], [], [], [], []]);

    // And the destination's clock is on Home.
    const clock = (await clocksOf(lydia.id)).find((row) => row.planId === result.planId);
    expect(clock).toMatchObject({ source: "plan", isHome: false, pinned: false, expiresOn: "2028-01-02" });
    expect(clock?.place).toEqual(orlando);
  });

  it("makes a draft when the dates are not known yet, from a place used as typed", async () => {
    const planId = await created({ template: "trip", placeText: "Grandma's lake house", startDate: "", endDate: "" });
    const data = (await findPlanData(lydia, planId))!;
    expect(data.plan).toMatchObject({
      template: "trip",
      title: "Trip to Grandma's lake house",
      startDate: null,
      endDate: null,
      dateStatus: "undecided",
      replyDeadline: null,
      // The usual count for a trip.
      expectedPeople: 2,
      // An unmatched place borrows the zone of where the plan sets out.
      tz: "America/Chicago",
      kindsInUse: ["flight", "lodging", "car", "ride"],
    });
    expect(data.plan.destination).toEqual({ kind: "venue", name: "Grandma's lake house", tz: "America/Chicago" });
    expect(data.people.map((person) => person.name)).toEqual(["Lydia Hartley"]);
    // Everyone on a trip starts as a group of one.
    expect(data.parties.map((party) => party.name)).toEqual(["Lydia Hartley"]);
    expect(data.bookings).toHaveLength(4);
    expect(data.tasks.map((task) => task.dueDate)).toEqual([null, null, null]);
    expect(data.site).toMatchObject({ status: "draft", theme: "postcard", slug: "trip-to-grandmas-lake-house", replyDeadline: null, unpublishOn: null, repliesOpen: false, hostLine: null });
    // The clock waits until the place is matched.
    expect((await clocksOf(lydia.id)).some((clock) => clock.planId === planId)).toBe(false);
  });

  it("asks one more thing of work, and builds a work event with its own defaults", async () => {
    const missing = await createPlan(null, form({ template: "work", place: place(austin), startDate: "2028-01-12", endDate: "2028-01-15" }));
    expect(missing).toMatchObject({ ok: false, error: "Say whether you are traveling or hosting", fieldErrors: { workMode: ["Say whether you are traveling or hosting"] } });

    const planId = await created({ template: "work", workMode: "event", place: place(austin), startDate: "2028-01-12", endDate: "2028-01-15", title: "Q1 Sales Kickoff", names: "Ana Lopez\nBen Okoro" });
    const data = (await findPlanData(lydia, planId))!;
    expect(data.plan).toMatchObject({ template: "work", workMode: "event", title: "Q1 Sales Kickoff", expectedPeople: 10, replyDeadline: "2027-12-29", kindsInUse: ["flight", "lodging", "ride", "meal", "shipment"] });
    expect(data.bookings.map((booking) => booking.kind).sort()).toEqual(["flight", "lodging", "meal", "ride", "shipment"]);
    // Work pages start behind a passcode; teams are not guessed from names.
    expect(data.site).toMatchObject({ access: "passcode", theme: "agenda", whoIsComing: "hidden", slug: "q1-sales-kickoff", passcodeHash: null, status: "draft" });
    expect(data.parties.map((party) => party.name).sort()).toEqual(["Ana Lopez", "Ben Okoro", "Lydia Hartley"]);
    expect(data.tasks.find((task) => task.ruleKey === "template:submit-expenses")?.dueDate).toBe("2028-01-22");

    const solo = (await findPlanData(lydia, await created({ template: "work", workMode: "travel", place: place(austin) })))!;
    expect(solo.plan).toMatchObject({ workMode: "travel", expectedPeople: 1, title: "Work trip to Austin", kindsInUse: ["flight", "lodging", "ride"] });
  });

  it("seeds the passport check only when the plan leaves the country, and takes another origin", async () => {
    const abroad = (await findPlanData(lydia, await created({ template: "trip", place: place(lisbon), startDate: "2028-04-10", endDate: "2028-04-17", people: "2" })))!;
    expect(abroad.tasks.map((task) => task.ruleKey)).toContain("template:passport");
    expect(abroad.plan.tz).toBe("Europe/Lisbon");
    expect(abroad.site!.sections.filter((section) => section.enabled).map((section) => section.type)).toContain("travel_notes");

    const fromLisbon = (await findPlanData(lydia, await created({ template: "trip", place: place(orlando), origin: place(lisbon), title: "Back to Orlando" })))!;
    expect(fromLisbon.plan.origin).toEqual(lisbon);
    expect(fromLisbon.tasks.map((task) => task.ruleKey)).toContain("template:passport");
  });

  it("counts the larger of the number given and the names given, and treats one date as one day", async () => {
    const data = (await findPlanData(lydia, await created({ template: "trip", place: place(orlando), startDate: "2028-06-01", people: "2", names: "Ana\nBea\nCy\nDee", title: "Day out" })))!;
    expect(data.people).toHaveLength(5);
    expect(data.plan.expectedPeople).toBe(5);
    expect(data.plan).toMatchObject({ startDate: "2028-06-01", endDate: "2028-06-01", dateStatus: "fixed" });
    // "In or out" joins a trip's page for three or more.
    expect(data.site!.sections.find((section) => section.type === "rsvp")?.enabled).toBe(true);
  });

  it("finds another address when the readable one is taken", async () => {
    const first = (await findPlanData(lydia, await created({ template: "trip", place: place(orlando), title: "Beach week" })))!;
    const second = (await findPlanData(lydia, await created({ template: "trip", place: place(orlando), title: "Beach week" })))!;
    as(mallory);
    const third = (await findPlanData(mallory, await created({ template: "trip", place: place(orlando), title: "Beach Week!" })))!;
    expect([first.site!.slug, second.site!.slug, third.site!.slug]).toEqual(["beach-week", "beach-week-2", "beach-week-3"]);
    // A name that is a reserved word or says nothing still gets a real address.
    const reserved = (await findPlanData(mallory, await created({ template: "trip", place: place(orlando), title: "Plans" })))!;
    expect(reserved.site!.slug).toBe("plans-my-plan");
  });

  it("returns what was typed with a plain sentence when something is missing or wrong", async () => {
    const before = (await t.db.select().from(schema.plans)).length;
    const cases: [Record<string, string>, string, string][] = [
      [{ place: place(orlando) }, "template", "Choose what you are planning"],
      [{ template: "wedding", place: place(orlando) }, "template", "Choose what you are planning"],
      [{ template: "trip" }, "place", "Say where it is. A city is enough."],
      [{ template: "trip", place: "{not json" }, "place", "Choose the place from the list again."],
      [{ template: "trip", place: JSON.stringify({ kind: "city", name: "Nowhere", tz: "EST" }) }, "place", "Choose the place from the list again."],
      [{ template: "trip", place: place(orlando), startDate: "2028-02-10", endDate: "2028-02-01" }, "endDate", "The last day cannot be before the first."],
      [{ template: "trip", place: place(orlando), endDate: "2028-02-01" }, "startDate", "Choose the first day too."],
      [{ template: "trip", place: place(orlando), startDate: "2028-02-30" }, "startDate", "Use a real date in the form YYYY-MM-DD"],
      [{ template: "trip", place: place(orlando), people: "0" }, "people", "Count at least yourself"],
      [{ template: "trip", place: place(orlando), people: "a few" }, "people", "Enter how many people are coming"],
      [{ template: "trip", place: place(orlando), people: "2.5" }, "people", "Enter a whole number of people"],
      [{ template: "work", workMode: "remote", place: place(orlando) }, "workMode", "Say whether you are traveling or hosting"],
      [{ template: "trip", place: place(orlando), people: "100000" }, "people", "That is more people than a plan can hold"],
      [{ template: "trip", place: place(orlando), title: "x".repeat(121) }, "title", "Use a shorter name"],
    ];
    for (const [fields, field, message] of cases) {
      const result = await createPlan(null, form(fields));
      expect(result.ok, JSON.stringify(fields)).toBe(false);
      if (result.ok) continue;
      expect(result.error, JSON.stringify(fields)).toBe(message);
      expect(result.fieldErrors?.[field], field).toBeTruthy();
      expect(result.error).not.toContain("!");
      for (const [name, value] of Object.entries(fields)) expect(result.values?.[name]).toBe(value);
    }
    expect((await t.db.select().from(schema.plans)).length).toBe(before);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks for a name when the name was on screen and left empty, instead of making the plan under its own guess (finding F27)", async () => {
    // (Days with no holiday in them, so the suggestion is the plain one.)
    const fields = { template: "family_event", place: place(orlando), startDate: "2028-06-10", endDate: "2028-06-13", people: "4" };
    // The flow's last step shows the name: an empty one is a mistake, said under its field.
    const refused = await createPlan(null, form({ ...fields, title: "", named: "1" }));
    expect(refused).toMatchObject({ ok: false, error: "Give the plan a name.", fieldErrors: { title: ["Give the plan a name."] }, values: { place: place(orlando) } });
    expect(await t.db.select().from(schema.plans)).toHaveLength(0);
    // Spaces are not a name either.
    expect(await createPlan(null, form({ ...fields, title: "   ", named: "1" }))).toMatchObject({ ok: false, fieldErrors: { title: ["Give the plan a name."] } });
    // With a name it is made; and a caller that never showed a name still gets the suggestion.
    expect(await createPlan(null, form({ ...fields, title: "Grandma June’s 80th", named: "1" }))).toMatchObject({ ok: true });
    const guessed = await created(fields);
    expect((await planRow(guessed)).title).toBe("Family get-together in Orlando");
  });

  it("refuses a date in a year nobody plans for: a year half typed never becomes a plan (finding A1)", async () => {
    const fields = { template: "trip", place: place(orlando) };
    for (const [startDate, endDate, field] of [
      ["0002-01-15", "", "startDate"],
      ["0202-01-15", "0202-01-20", "startDate"],
      ["2027-01-15", "0020-01-20", "endDate"],
      ["9999-01-15", "", "startDate"],
    ] as const) {
      const result = await createPlan(null, form({ ...fields, startDate, endDate }));
      expect(result, startDate).toMatchObject({ ok: false });
      if (!result.ok) expect(Object.keys(result.fieldErrors ?? {}), startDate).toEqual([field]);
    }
    expect(await t.db.select().from(schema.plans)).toHaveLength(0);
    // The same guard on a change of dates.
    const planId = await created({ ...fields, startDate: inDays(30), endDate: inDays(33) });
    expect(await updatePlan(null, form({ planId, startDate: "0002-01-15", endDate: "" }))).toMatchObject({ ok: false, fieldErrors: { startDate: ["Check the year of the first day"] } });
    expect((await planRow(planId)).startDate).toBe(inDays(30));
  });

  it("stops at 200 plans with a sentence, not a plan (finding S12)", async () => {
    const rows = Array.from({ length: 200 }, (_, index) => ({ ownerId: lydia.id, template: "trip" as const, title: `Plan ${index + 1}`, origin: chicago, tz: chicago.tz }));
    await t.db.insert(schema.plans).values(rows);
    // The example does not count toward the limit; her own two hundred do.
    await seedExamplePlan(lydia);
    const refused = await createPlan(null, form({ template: "trip", place: place(orlando), title: "One too many" }));
    expect(refused).toMatchObject({ ok: false, values: { title: "One too many" } });
    if (!refused.ok) expect(refused.error).toMatch(/^You have 200 plans, which is as many as one account holds\./);
    expect(await duplicatePlan(null, form({ planId: (await t.db.select().from(schema.plans).where(eq(schema.plans.title, "Plan 1")))[0].id }))).toMatchObject({ ok: false });
    expect((await t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, lydia.id))).filter((plan) => !plan.isExample)).toHaveLength(200);
    // Somebody else is not held back by her two hundred.
    as(mallory);
    expect(await createPlan(null, form({ template: "trip", place: place(orlando) }))).toMatchObject({ ok: true });
    // And once she deletes one, she can make one again.
    as(lydia);
    const [gone] = await t.db.select().from(schema.plans).where(eq(schema.plans.title, "Plan 200"));
    await deletePlan(null, form({ planId: gone.id }));
    expect(await createPlan(null, form({ template: "trip", place: place(orlando), title: "Room again" }))).toMatchObject({ ok: true });
  });

  it("needs someone signed in", async () => {
    session.user = null;
    await expect(createPlan(null, form({ template: "trip", place: place(orlando) }))).rejects.toThrow("REDIRECT /sign-in");
  });
});

describe("home is asked, never assumed (decision 12)", () => {
  // A new account: home is only the guess made from the phone's clock.
  let nora: TestUser;
  const reload = async () => {
    const [row] = await t.db.select().from(schema.users).where(eq(schema.users.id, nora.id));
    const { passwordHash: _hash, ...user } = row;
    void _hash;
    nora = user;
    as(nora);
  };
  const minneapolis: PlaceRef = { kind: "city", name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

  beforeEach(async () => {
    await t.db.delete(schema.users).where(eq(schema.users.email, "nora@example.com"));
    const [row] = await t.db.insert(schema.users).values({ email: "nora@example.com", name: "Nora Lind", passwordHash: "x", home: guessedChicago }).returning();
    await t.db.insert(schema.clocks).values({ userId: row.id, place: guessedChicago, isHome: true });
    const { passwordHash: _hash, ...user } = row;
    void _hash;
    nora = user;
    as(nora);
  });

  it("a plan made before she has said where home is starts from the guess, and is not treated as a trip abroad or at home", async () => {
    const planId = await created({ template: "trip", place: place(lisbon), startDate: "2028-04-10", endDate: "2028-04-17", people: "1" });
    const data = (await findPlanData(nora, planId))!;
    // The guess: a name and a zone. No country, so nothing is decided from it.
    expect(data.plan.origin).toEqual(guessedChicago);
    expect(data.tasks.map((task) => task.ruleKey)).not.toContain("template:passport");
    // A starting place typed by hand is no better than the guess: the guess stands, and home is still not known.
    const typed = await created({ template: "trip", place: place(orlando), originText: "My flat" });
    expect((await planRow(typed)).origin).toEqual(guessedChicago);
    await reload();
    expect(nora.home).toEqual(guessedChicago);
  });

  it("her answer to “Where are you starting from?” becomes her home, and every earlier plan takes it", async () => {
    // Made before she answered: Lisbon, from the guess. No passport to-do, no home airport.
    const lisbonTrip = await created({ template: "trip", place: place(lisbon), startDate: "2028-04-10", endDate: "2028-04-17", people: "1" });
    expect(nora.homeAirportIata).toBeNull();

    // The next plan asks, and she picks Minneapolis from the list.
    const rome: PlaceRef = { kind: "city", name: "Rome", region: "Lazio", countryCode: "IT", lat: 41.89193, lon: 12.51133, tz: "Europe/Rome" };
    const romeTrip = await created({ template: "trip", place: place(rome), origin: place(minneapolis), startDate: "2028-06-01", endDate: "2028-06-08", people: "1" });
    await reload();
    // It is her home now: a place with coordinates and a country, her airport, and the home clock.
    expect(nora.home).toMatchObject({ kind: "home", name: "Minneapolis", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" });
    expect(nora.homeAirportIata).toBe("MSP");
    const clocks = await clocksOf(nora.id);
    expect(clocks.filter((clock) => clock.isHome).map((clock) => clock.place.name)).toEqual(["Minneapolis"]);

    // The new plan starts there and knows it is abroad.
    const romeData = (await findPlanData(nora, romeTrip))!;
    expect(romeData.plan.origin).toMatchObject({ kind: "home", name: "Minneapolis", countryCode: "US" });
    expect(romeData.tasks.map((task) => task.ruleKey)).toContain("template:passport");
    expect(romeData.parties[0].origin).toMatchObject({ name: "Minneapolis", lat: 44.97997 });

    // And the plan made earlier takes the new home too: its starting point, her own household's,
    // and the passport to-do it never got (findings T1 and P4).
    const lisbonData = (await findPlanData(nora, lisbonTrip))!;
    expect(lisbonData.plan.origin).toMatchObject({ kind: "home", name: "Minneapolis", countryCode: "US", lat: 44.97997 });
    expect(lisbonData.plan.tz).toBe("Europe/Lisbon");
    expect(lisbonData.parties[0].origin).toMatchObject({ name: "Minneapolis" });
    expect(lisbonData.tasks.filter((task) => task.ruleKey === "template:passport")).toHaveLength(1);
    // Nothing it already had was doubled.
    const keys = lisbonData.tasks.map((task) => task.ruleKey).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);

    // Once home is known, a starting place given for one plan is that plan's alone.
    const fromLisbon = await created({ template: "trip", place: place(orlando), origin: place(lisbon), title: "Back to Orlando" });
    expect((await planRow(fromLisbon)).origin).toEqual(lisbon);
    await reload();
    expect(nora.home.name).toBe("Minneapolis");
  });

  it("never touches somebody else's plans, nor the example", async () => {
    as(mallory);
    const theirs = await created({ template: "trip", place: place(lisbon) });
    as(nora);
    const example = (await seedExamplePlan(nora)).planId!;
    await created({ template: "trip", place: place(orlando), origin: place(minneapolis) });
    expect((await planRow(theirs)).origin).toEqual(chicago);
    expect((await planRow(example)).origin).toMatchObject({ name: "Minneapolis", kind: "city" });
  });
});

describe("updatePlan", () => {
  let planId: string;
  const update = (fields: Record<string, string>) => updatePlan(null, form({ planId, ...fields }));

  beforeEach(async () => {
    planId = await created({ template: "family_event", placeText: "Somewhere warm", title: `Reunion ${newId()}` });
    refresh.mockClear();
  });

  it("changes only the fields that are sent", async () => {
    const before = await planRow(planId);
    expect(await update({ title: "Hartley reunion" })).toEqual({ ok: true, planId });
    const after = await planRow(planId);
    expect(after.title).toBe("Hartley reunion");
    const { title: _a, updatedAt: _b, ...restBefore } = before;
    const { title: _c, updatedAt: _d, ...restAfter } = after;
    void _a; void _b; void _c; void _d;
    expect(restAfter).toEqual(restBefore);
    expect(refresh).toHaveBeenCalledTimes(1);
    // Sending nothing changes nothing and is not an error.
    expect(await update({})).toEqual({ ok: true, planId });
    expect((await planRow(planId)).title).toBe("Hartley reunion");
  });

  it("lets the share page's title follow the plan's until the person gives the page its own", async () => {
    const title = (await planRow(planId)).title;
    const site = async () => (await t.db.select().from(schema.sites).where(eq(schema.sites.planId, planId)))[0];
    expect((await site()).title).toBe(title);
    await update({ title: "Hartley reunion 2028" });
    expect((await site()).title).toBe("Hartley reunion 2028");

    await t.db.update(schema.sites).set({ title: "Come to the lake" }).where(eq(schema.sites.planId, planId));
    await update({ title: "Reunion (working title)" });
    expect((await site()).title).toBe("Come to the lake");
    // The address never changes by itself: people may already have the link.
    expect((await site()).slug).toMatch(/^reunion-/);
  });

  it("turns a draft into a dated plan, and moves the dates nobody has touched", async () => {
    const start = inDays(60);
    const end = inDays(64);
    expect(await update({ startDate: start, endDate: end })).toMatchObject({ ok: true });
    const data = (await findPlanData(lydia, planId))!;
    expect(data.plan).toMatchObject({ startDate: start, endDate: end, dateStatus: "fixed", replyDeadline: addDays(start, -21) });
    expect(data.site).toMatchObject({ replyDeadline: addDays(start, -21), unpublishOn: addDays(end, 30) });
    expect(data.tasks.find((task) => task.ruleKey === "template:dietary")?.dueDate).toBe(addDays(start, -14));

    // The person sets their own deadline and their own due date, and ticks a task off.
    await update({ replyDeadline: addDays(start, -10) });
    const dietary = data.tasks.find((task) => task.ruleKey === "template:dietary")!;
    const pickups = data.tasks.find((task) => task.ruleKey === "template:airport-pickups")!;
    const mail = data.tasks.find((task) => task.ruleKey === "template:hold-mail")!;
    await t.db.update(schema.tasks).set({ dueDate: addDays(start, -40) }).where(eq(schema.tasks.id, dietary.id));
    await t.db.update(schema.tasks).set({ done: true, doneAt: new Date() }).where(eq(schema.tasks.id, mail.id));

    // Then the whole plan moves a week later.
    await update({ startDate: addDays(start, 7), endDate: addDays(end, 7) });
    const moved = (await findPlanData(lydia, planId))!;
    expect(moved.plan.replyDeadline).toBe(addDays(start, -10));
    expect(moved.site?.replyDeadline).toBe(addDays(start, -10));
    expect(moved.site?.unpublishOn).toBe(addDays(end, 37));
    expect(moved.tasks.find((task) => task.id === dietary.id)?.dueDate).toBe(addDays(start, -40));
    expect(moved.tasks.find((task) => task.id === pickups.id)?.dueDate).toBe(addDays(start, 0));
    expect(moved.tasks.find((task) => task.id === mail.id)?.dueDate).toBe(addDays(start, -3));
  });

  it("goes back to a draft when the dates are cleared", async () => {
    await update({ startDate: inDays(60), endDate: inDays(64) });
    expect(await update({ startDate: "", endDate: "" })).toMatchObject({ ok: true });
    const data = (await findPlanData(lydia, planId))!;
    expect(data.plan).toMatchObject({ startDate: null, endDate: null, dateStatus: "undecided", replyDeadline: null });
    expect(data.site?.unpublishOn).toBeNull();
    expect(data.tasks.every((task) => task.dueDate === null)).toBe(true);
  });

  it("marks dates as tentative only when there are dates", async () => {
    expect(await update({ dateStatus: "tentative" })).toMatchObject({ ok: false, error: "Choose the dates first." });
    await update({ startDate: inDays(60), endDate: inDays(64) });
    expect(await update({ dateStatus: "tentative" })).toMatchObject({ ok: true });
    expect((await planRow(planId)).dateStatus).toBe("tentative");
    // New dates do not make tentative dates firm by themselves.
    await update({ startDate: inDays(70), endDate: inDays(74) });
    expect((await planRow(planId)).dateStatus).toBe("tentative");
    expect(await update({ startDate: inDays(80), endDate: inDays(70) })).toMatchObject({ ok: false, error: "The last day cannot be before the first." });
  });

  it("follows a new destination: its zone, and its clock on Home", async () => {
    const clock = async () => (await clocksOf(lydia.id)).find((row) => row.planId === planId);
    // "Somewhere warm" was used as typed, so there is no clock yet.
    expect(await clock()).toBeUndefined();

    await update({ place: place(lisbon), startDate: inDays(60), endDate: inDays(64) });
    expect(await planRow(planId)).toMatchObject({ tz: "Europe/Lisbon" });
    expect(await clock()).toMatchObject({ source: "plan", expiresOn: inDays(71) });
    expect((await clock())?.place).toEqual(lisbon);

    await update({ place: place(orlando) });
    expect((await planRow(planId)).tz).toBe("America/New_York");
    expect((await clock())?.place).toEqual(orlando);
    await update({ endDate: inDays(66), startDate: inDays(60) });
    expect((await clock())?.expiresOn).toBe(inDays(73));

    // Clearing the destination takes the clock away and falls back to the origin's zone.
    await update({ place: "", placeText: "" });
    expect(await planRow(planId)).toMatchObject({ destination: null, tz: "America/Chicago" });
    expect(await clock()).toBeUndefined();
  });

  it("gives a tool its Needs-you booking the first time it is switched on, and never a second", async () => {
    await update({ template: "work", workMode: "travel" });
    const kinds = async () => (await t.db.select().from(schema.bookings).where(eq(schema.bookings.planId, planId))).map((booking) => booking.kind).sort();
    const before = await kinds();
    await t.db.delete(schema.bookings).where(eq(schema.bookings.planId, planId));

    expect(await update({ kindsInUse: "ride, flight" })).toMatchObject({ ok: true });
    // Stored in the fixed order whatever order was sent. Nothing new: both were already in use.
    expect((await planRow(planId)).kindsInUse).toEqual(["flight", "ride"]);
    expect(await kinds()).toEqual([]);

    await update({ kindsInUse: "flight,ride,car", kindsNotNeeded: "shipment" });
    expect(await planRow(planId)).toMatchObject({ kindsInUse: ["flight", "car", "ride"], kindsNotNeeded: ["shipment"] });
    expect(await kinds()).toEqual(["car"]);
    await update({ kindsInUse: "flight,ride" });
    await update({ kindsInUse: "flight,ride,car" });
    expect(await kinds()).toEqual(["car"]);

    expect(await update({ kindsInUse: "flight,submarine" })).toMatchObject({ ok: false });
    expect(await update({ kindsInUse: "flight,flight" })).toMatchObject({ ok: false });
    expect(await update({ kindsInUse: "" })).toMatchObject({ ok: true });
    expect((await planRow(planId)).kindsInUse).toEqual([]);
    expect(before).toHaveLength(6);
  });

  it("lets a page that was never put up follow a new name to a new address, and leaves a shared one alone (finding F27)", async () => {
    const planId = await created({ template: "family_event", place: place(orlando), startDate: "2028-06-10", endDate: "2028-06-13" });
    const slugOf = async () => (await t.db.select().from(schema.sites).where(eq(schema.sites.planId, planId)))[0].slug;
    expect(await slugOf()).toBe("family-get-together-in-orlando");
    await updatePlan(null, form({ planId, title: "Grandma June’s 80th" }));
    expect(await slugOf()).toBe("grandma-junes-80th");
    // Once the page has been put up, its address is out in the world: a rename leaves it.
    await t.db.update(schema.sites).set({ status: "published", publishedAt: new Date() }).where(eq(schema.sites.planId, planId));
    await updatePlan(null, form({ planId, title: "June turns eighty" }));
    expect(await slugOf()).toBe("grandma-junes-80th");
    // An address she chose herself is hers, draft or not.
    const other = await created({ template: "trip", place: place(austin), title: "Austin weekend" });
    await t.db.update(schema.sites).set({ slug: "our-austin-trip" }).where(eq(schema.sites.planId, other));
    await updatePlan(null, form({ planId: other, title: "Austin long weekend" }));
    expect((await t.db.select().from(schema.sites).where(eq(schema.sites.planId, other)))[0].slug).toBe("our-austin-trip");
  });

  it("moves her own schedule with the first day when she asks, each thing keeping its time of day; bookings never move (finding F13)", async () => {
    const planId = await created({ template: "family_event", place: place(orlando), startDate: "2028-12-19", endDate: "2028-12-24" });
    const ET = "America/New_York";
    await t.db.insert(schema.itineraryItems).values([
      { planId, type: "event", title: "The party", localDate: "2028-12-20", startTz: ET, startsAt: new Date("2028-12-20T23:00:00Z"), endsAt: new Date("2028-12-21T02:00:00Z"), endTz: ET },
      { planId, type: "event", title: "Goodbye breakfast", localDate: "2028-12-24", startTz: ET, allDay: true },
    ]);
    const [flight] = await t.db
      .insert(schema.bookings)
      .values({ planId, kind: "flight", status: "booked", title: "DL 1482", startsAt: new Date("2028-12-19T17:45:00Z"), startTz: "America/Chicago", endsAt: new Date("2028-12-24T19:40:00Z"), endTz: "America/Chicago", details: emptyBookingDetails("flight") })
      .returning();
    const items = async () => (await t.db.select().from(schema.itineraryItems).where(eq(schema.itineraryItems.planId, planId))).sort((a, b) => a.localDate.localeCompare(b.localDate));

    // Not asked: the dates move and the schedule stays where it is.
    await updatePlan(null, form({ planId, startDate: "2028-12-26", endDate: "2028-12-31" }));
    expect((await items()).map((item) => item.localDate)).toEqual(["2028-12-20", "2028-12-24"]);
    await updatePlan(null, form({ planId, startDate: "2028-12-19", endDate: "2028-12-24" }));

    // Asked: a week later, the party is a week later at the same hour, and the all-day thing on its new day.
    await updatePlan(null, form({ planId, startDate: "2028-12-26", endDate: "2028-12-31", moveSchedule: "1" }));
    const moved = await items();
    expect(moved.map((item) => [item.title, item.localDate])).toEqual([
      ["The party", "2028-12-27"],
      ["Goodbye breakfast", "2028-12-31"],
    ]);
    expect(moved[0].startsAt!.toISOString()).toBe("2028-12-27T23:00:00.000Z");
    expect(moved[0].endsAt!.toISOString()).toBe("2028-12-28T02:00:00.000Z");
    expect(moved[1].startsAt).toBeNull();
    // The flight is on the day it was booked for.
    const [same] = await t.db.select().from(schema.bookings).where(eq(schema.bookings.id, flight.id));
    expect(same.startsAt!.toISOString()).toBe("2028-12-19T17:45:00.000Z");

    // Across the day the clocks change, a thing keeps its time of day (6 PM stays 6 PM).
    await t.db.update(schema.itineraryItems).set({ localDate: "2029-03-09", startsAt: new Date("2029-03-09T23:00:00Z"), endsAt: null }).where(eq(schema.itineraryItems.title, "The party"));
    await updatePlan(null, form({ planId, startDate: "2029-01-02", endDate: "2029-01-07", moveSchedule: "1" }));
    const later = (await items()).find((item) => item.title === "The party")!;
    expect(later.localDate).toBe("2029-03-16");
    expect(later.startsAt!.toISOString()).toBe("2029-03-16T22:00:00.000Z");
  });

  it("after the dates move, what is booked for the old days stops reading as settled, and the trip says so first (findings F13, T6, P18)", async () => {
    const denver: PlaceRef = { kind: "city", name: "Denver", region: "Colorado", countryCode: "US", lat: 39.73915, lon: -104.9847, tz: "America/Denver" };
    const planId = await created({ template: "trip", place: place(denver), startDate: "2028-03-10", endDate: "2028-03-14", people: "1" });
    // Flights out on Mar 10 and home on Mar 13, and a hotel for all four nights: both with a confirmation.
    const before = (await findPlanData(lydia, planId))!;
    const flight = before.bookings.find((booking) => booking.kind === "flight")!;
    const stay = before.bookings.find((booking) => booking.kind === "lodging")!;
    const me = before.people[0].id;
    await t.db
      .update(schema.bookings)
      .set({
        status: "booked",
        title: "UA 1 ORD to DEN",
        personIds: [me],
        confirmationCode: "ABC123",
        startsAt: new Date("2028-03-10T15:00:00Z"),
        startTz: "America/Chicago",
        endsAt: new Date("2028-03-13T23:00:00Z"),
        endTz: "America/Chicago",
        details: bookingDetailsSchema.parse({
          kind: "flight",
          tripType: "round_trip",
          segments: [
            { airlineIata: "UA", flightNumber: "1", originIata: "ORD", originTz: "America/Chicago", departsAt: "2028-03-10T15:00:00.000Z", destinationIata: "DEN", destinationTz: "America/Denver", arrivesAt: "2028-03-10T17:30:00.000Z" },
            { airlineIata: "UA", flightNumber: "2", originIata: "DEN", originTz: "America/Denver", departsAt: "2028-03-13T20:00:00.000Z", destinationIata: "ORD", destinationTz: "America/Chicago", arrivesAt: "2028-03-13T23:00:00.000Z" },
          ],
        }),
      })
      .where(eq(schema.bookings.id, flight.id));
    await t.db
      .update(schema.bookings)
      .set({ status: "booked", title: "The Curtis Denver", personIds: [me], confirmationCode: "H-1", details: bookingDetailsSchema.parse({ kind: "lodging", lodgingType: "hotel", propertyName: "The Curtis Denver", checkInDate: "2028-03-10", checkOutDate: "2028-03-14" }) })
      .where(eq(schema.bookings.id, stay.id));

    const NOW = new Date("2028-01-05T18:00:00Z");
    const view = async () => planViewFrom((await findPlanData(lydia, planId))!, lydia, { now: NOW });
    const settled = await view();
    expect(settled.outOfStep).toEqual([]);
    const tile = (which: Awaited<ReturnType<typeof view>>, key: string) => which.tools.find((entry) => entry.tool === key)!;
    expect([tile(settled, "flights").tone, tile(settled, "stay").tone]).toEqual(["done", "done"]);
    const litBefore = settled.figure.lit;
    const leftBefore = settled.thingsLeft.count;

    // She moves the trip three days later.
    expect(await updatePlan(null, form({ planId, startDate: "2028-03-13", endDate: "2028-03-17" }))).toMatchObject({ ok: true });
    const moved = await view();
    expect(moved.outOfStep.map((entry) => [entry.tool, entry.sentence])).toEqual([
      ["flights", "Your flights are for Mar 10–13, outside the trip’s dates."],
      ["stay", "Your stay is for Mar 10–14, outside the trip’s dates."],
    ]);
    // Neither tile shows a tick any more; the first is the one that needs her.
    expect([tile(moved, "flights").tone, tile(moved, "stay").tone]).toEqual(["underway", "underway"]);
    expect(tile(moved, "flights")).toMatchObject({ state: "Booked for other dates", isNext: true });
    expect(tile(moved, "stay")).toMatchObject({ state: "Booked for other dates", isNext: false });
    // They are the first things left, and the first is the plan's next thing.
    expect(moved.thingsLeft.count).toBe(leftBefore + 2);
    expect(moved.thingsLeft.items.slice(0, 2).map((thing) => [thing.kind, thing.sentence, thing.actionLabel, thing.target.href])).toEqual([
      ["flights", "Your flights are for Mar 10–13, outside the trip’s dates.", "Look at the flights", `/plans/${planId}/flights`],
      ["stay", "Your stay is for Mar 10–14, outside the trip’s dates.", "Look at the stay", `/plans/${planId}/stay`],
    ]);
    expect(moved.thingsLeft.next).toBe(moved.thingsLeft.items[0]);
    expect(moved.thingsLeft.headline).toBe(`${leftBefore + 2} things left`);
    // The figure agrees: two stars that were lit are hollow again, and the count is the count.
    expect(moved.figure.lit).toBe(litBefore - 2);
    expect(moved.figure.left).toBe(moved.thingsLeft.count);
    expect(moved.figure.next?.tool).toBe("flights");

    // She puts the dates back: everything reads as settled again, with nothing left over.
    await updatePlan(null, form({ planId, startDate: "2028-03-10", endDate: "2028-03-14" }));
    const back = await view();
    expect(back.outOfStep).toEqual([]);
    expect([tile(back, "flights").tone, tile(back, "stay").tone]).toEqual(["done", "done"]);
    expect(back.figure.lit).toBe(litBefore);
    expect(back.thingsLeft.count).toBe(leftBefore);
  });

  it("lets a name she never typed follow a new place or new dates, and leaves a name of her own alone", async () => {
    const denver: PlaceRef = { kind: "city", name: "Denver", region: "Colorado", countryCode: "US", lat: 39.73915, lon: -104.9847, tz: "America/Denver" };
    const honolulu: PlaceRef = { kind: "city", name: "Honolulu", region: "Hawaii", countryCode: "US", lat: 21.30694, lon: -157.85833, tz: "Pacific/Honolulu" };
    const planId = await created({ template: "trip", place: place(denver), startDate: "2028-03-10", endDate: "2028-03-14" });
    expect((await planRow(planId)).title).toBe("Trip to Denver");
    await updatePlan(null, form({ planId, place: place(honolulu) }));
    expect((await planRow(planId)).title).toBe("Trip to Honolulu");
    // Its page, never put up, follows too: title and address.
    const [site] = await t.db.select().from(schema.sites).where(eq(schema.sites.planId, planId));
    expect(site).toMatchObject({ title: "Trip to Honolulu", slug: "trip-to-honolulu" });
    // New dates that take in a holiday rename it the same way.
    await updatePlan(null, form({ planId, startDate: "2028-12-20", endDate: "2028-12-27" }));
    expect((await planRow(planId)).title).toBe("Christmas in Honolulu");
    // A name of her own stays where she put it.
    await updatePlan(null, form({ planId, title: "Our winter escape" }));
    await updatePlan(null, form({ planId, place: place(denver), startDate: "2028-03-10", endDate: "2028-03-14" }));
    expect((await planRow(planId)).title).toBe("Our winter escape");
  });

  it("changes the kind of plan without touching what is in it", async () => {
    expect(await update({ template: "work" })).toMatchObject({ ok: false, error: "Say whether you are traveling or hosting." });
    expect(await update({ template: "work", workMode: "event" })).toMatchObject({ ok: true });
    expect(await planRow(planId)).toMatchObject({ template: "work", workMode: "event", kindsInUse: ["flight", "lodging", "car", "ride", "meal", "shipment"] });
    expect(await update({ workMode: "travel" })).toMatchObject({ ok: true });
    expect((await planRow(planId)).workMode).toBe("travel");
    // Leaving work drops the mode.
    await update({ template: "trip" });
    expect(await planRow(planId)).toMatchObject({ template: "trip", workMode: null });
    const data = (await findPlanData(lydia, planId))!;
    expect(data.bookings).toHaveLength(6);
    expect(data.site?.theme).toBe("invitation");
  });

  it("reads money, people, and the work fields, and clears what is sent empty", async () => {
    expect(await update({ budget: "$6,500", people: "12", currency: "USD", projectCode: " ACME-42 ", purpose: "Annual reunion" })).toMatchObject({ ok: true });
    expect(await planRow(planId)).toMatchObject({ budgetTotal: 650_000, expectedPeople: 12, projectCode: "ACME-42", purpose: "Annual reunion" });
    expect(await update({ budget: "", projectCode: "", purpose: "" })).toMatchObject({ ok: true });
    expect(await planRow(planId)).toMatchObject({ budgetTotal: null, projectCode: null, purpose: null, expectedPeople: 12 });

    expect(await update({ budget: "lots" })).toMatchObject({ ok: false, error: "Enter the budget as an amount, such as 2,500." });
    expect(await update({ budget: "-5" })).toMatchObject({ ok: false });
    expect(await update({ people: "0" })).toMatchObject({ ok: false, error: "Count at least yourself" });
    expect(await update({ people: "" })).toMatchObject({ ok: false, error: "Count at least yourself" });
    expect(await update({ people: "lots" })).toMatchObject({ ok: false, error: "Enter how many people are coming" });
    expect(await update({ template: "cruise" })).toMatchObject({ ok: false, error: "Choose what you are planning" });
    expect(await update({ currency: "dollars" })).toMatchObject({ ok: false });
    expect(await update({ title: "" })).toMatchObject({ ok: false, error: "Give the plan a name" });
    expect(await update({ place: "{broken" })).toMatchObject({ ok: false, error: "Choose the place from the list again." });
    expect(await planRow(planId)).toMatchObject({ budgetTotal: null, expectedPeople: 12 });
  });

  it("never changes another person's plan", async () => {
    const before = await planRow(planId);
    as(mallory);
    await expect(update({ title: "Mine now", startDate: inDays(5), endDate: inDays(6), place: place(lisbon) })).rejects.toThrow("NOT_FOUND");
    await expect(updatePlan(null, form({ planId: "", title: "x" }))).rejects.toThrow("NOT_FOUND");
    await expect(updatePlan(null, form({ title: "x" }))).rejects.toThrow("NOT_FOUND");
    expect(await planRow(planId)).toEqual(before);
    expect((await clocksOf(mallory.id)).some((clock) => clock.planId === planId)).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("duplicatePlan", () => {
  it("starts the example again with its people, tasks and page, and nothing that belonged to the occasion", async () => {
    const original = (await findPlanData(lydia, (await seedExamplePlan(lydia)).planId!))!;
    const result = await duplicatePlan(null, form({ planId: original.plan.id }));
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.planId).not.toBe(original.plan.id);
    const copy = (await findPlanData(lydia, result.planId))!;

    expect(copy.plan).toMatchObject({
      title: "Hartley Family Christmas, next time",
      template: "family_event",
      startDate: null,
      endDate: null,
      dateStatus: "undecided",
      replyDeadline: null,
      expectedPeople: 9,
      tz: "America/New_York",
      budgetTotal: 650_000,
      kindsInUse: original.plan.kindsInUse,
      // A copy of the example is a plan of the person's own.
      isExample: false,
      archivedAt: null,
    });
    expect(copy.plan.destination).toEqual(original.plan.destination);
    expect(copy.plan.origin).toEqual(original.plan.origin);

    // The same households and people, as new rows with new secret links.
    expect(copy.parties.map((party) => party.name)).toEqual(original.parties.map((party) => party.name));
    expect(copy.people.map((person) => person.name)).toEqual(original.people.map((person) => person.name));
    const oldIds = new Set([...original.parties, ...original.people, ...original.tasks, ...original.bookings].map((row) => row.id));
    expect([...copy.parties, ...copy.people, ...copy.tasks, ...copy.bookings].some((row) => oldIds.has(row.id))).toBe(false);
    const oldTokens = new Set(original.parties.map((party) => party.guestToken));
    expect(copy.parties.some((party) => oldTokens.has(party.guestToken))).toBe(false);
    // Each person is in the copy of their own household.
    for (const person of copy.people) {
      const was = original.people.find((candidate) => candidate.name === person.name)!;
      const household = copy.parties.find((party) => party.id === person.partyId)!;
      expect(household.name).toBe(original.parties.find((party) => party.id === was.partyId)!.name);
      // What is known about them carries over; what they said about last time does not.
      expect(person).toMatchObject({ ageGroup: was.ageGroup, childAge: was.childAge, dietaryTags: was.dietaryTags, canDrive: was.canDrive, email: was.email, role: was.role });
      expect(person).toMatchObject({ rsvpAnswers: {}, messageToHost: null, lodgingBookingId: null, room: null, guestToken: null });
      expect(person.rsvpStatus).toBe(person.role === "organizer" ? "yes" : "not_invited");
    }

    // The to-do list, nothing ticked, nothing claimed, no dates.
    expect(copy.tasks.map((task) => [task.title, task.kind, task.essential, task.ruleKey])).toEqual(original.tasks.map((task) => [task.title, task.kind, task.essential, task.ruleKey]));
    expect(copy.tasks.every((task) => !task.done && task.doneAt === null && task.dueDate === null && task.claimedByPersonId === null && task.bookingId === null)).toBe(true);
    const assigned = copy.tasks.find((task) => task.title === "Arrange airport pickups")!;
    expect(copy.people.find((person) => person.id === assigned.assigneePersonId)?.name).toBe("Rob Hartley");

    // Fresh "Needs you" bookings, and none of last time's travel, schedule or money.
    expect(copy.bookings.map((booking) => booking.status)).toEqual(Array(6).fill("needed"));
    expect(copy.bookings.every((booking) => booking.confirmationCode === null && booking.priceAmount === null)).toBe(true);
    expect([copy.arrivals, copy.items, copy.expenses, copy.settlements, copy.handoffs]).toEqual([[], [], [], [], []]);

    // The page keeps its look, sections and questions, as a draft at a new address.
    expect(copy.site).toMatchObject({
      status: "draft",
      // Called for next time, never "… copy" (finding F49), until she names it.
      slug: "hartley-family-christmas-next-time",
      title: "Hartley Family Christmas, next time",
      theme: original.site!.theme,
      accent: original.site!.accent,
      subtitle: original.site!.subtitle,
      hostLine: original.site!.hostLine,
      publishedAt: null,
      announcement: null,
      viewCount: 0,
      replyDeadline: null,
      unpublishOn: null,
    });
    expect(copy.site!.sections).toEqual(original.site!.sections);
    expect(copy.site!.rsvpQuestions).toEqual(original.site!.rsvpQuestions);

    // The original is exactly as it was.
    const untouched = (await findPlanData(lydia, original.plan.id))!;
    expect(untouched).toEqual(original);

    // Giving the copy dates brings the template's due dates back.
    await updatePlan(null, form({ planId: copy.plan.id, startDate: "2028-12-18", endDate: "2028-12-26" }));
    const dated = (await findPlanData(lydia, copy.plan.id))!;
    expect(dated.tasks.find((task) => task.ruleKey === "template:dietary")?.dueDate).toBe("2028-12-04");
    expect(dated.plan.replyDeadline).toBe("2028-11-27");
  });

  it("names a copy for next time, once, and leaves last time's reminders behind (finding F49)", async () => {
    const planId = await created({ template: "family_event", place: place(orlando), startDate: inDays(40), endDate: inDays(45), title: "Grandma June’s 80th" });
    // A reminder a rule wrote about these dates, and a to-do of her own.
    await t.db.insert(schema.tasks).values([
      { planId, title: "USPS can hold your mail Dec 19–23. Ask any time from Nov 28", source: "rule", ruleKey: "rule:hold-mail", essential: false },
      { planId, title: "Borrow the long table from Ruth", source: "user", essential: false },
    ]);
    const first = await duplicatePlan(null, form({ planId }));
    if (!first.ok) throw new Error("no copy");
    const copy = (await findPlanData(lydia, first.planId))!;
    expect(copy.plan.title).toBe("Grandma June’s 80th, next time");
    expect(copy.site!.slug).toBe("grandma-junes-80th-next-time");
    const titles = copy.tasks.map((task) => task.title);
    expect(titles).toContain("Borrow the long table from Ruth");
    expect(titles.some((title) => /USPS|Dec 19/.test(title))).toBe(false);
    expect(copy.tasks.every((task) => task.source !== "rule" && task.dueDate === null)).toBe(true);
    // A copy of the copy does not stammer.
    const second = await duplicatePlan(null, form({ planId: first.planId }));
    if (!second.ok) throw new Error("no second copy");
    expect((await planRow(second.planId)).title).toBe("Grandma June’s 80th, next time");
    // A name at the limit still fits, whole words and all.
    const long = await created({ template: "trip", place: place(austin), title: "A".repeat(120) });
    const third = await duplicatePlan(null, form({ planId: long }));
    if (!third.ok) throw new Error("no third copy");
    const title = (await planRow(third.planId)).title;
    expect(title.length).toBeLessThanOrEqual(120);
    expect(title.endsWith(", next time")).toBe(true);
  });

  it("never copies another person's plan", async () => {
    const mine = await created({ template: "trip", place: place(orlando), title: "Private trip" });
    const count = (await t.db.select().from(schema.plans)).length;
    as(mallory);
    await expect(duplicatePlan(null, form({ planId: mine }))).rejects.toThrow("NOT_FOUND");
    expect((await t.db.select().from(schema.plans)).length).toBe(count);
  });
});

describe("archivePlan and restorePlan", () => {
  it("puts a plan away and brings it back, and its clock with it", async () => {
    const planId = await created({ template: "trip", place: place(lisbon), startDate: inDays(40), endDate: inDays(45), title: "Lisbon in spring" });
    const clock = async () => (await clocksOf(lydia.id)).find((row) => row.planId === planId);
    expect(await clock()).toBeDefined();

    expect(await archivePlan(null, form({ planId }))).toEqual({ ok: true, planId });
    const archived = await planRow(planId);
    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(await clock()).toBeUndefined();
    // Nothing else is lost.
    expect((await findPlanData(lydia, planId))!.bookings).toHaveLength(4);
    // Archiving twice keeps the first time.
    await archivePlan(null, form({ planId }));
    expect((await planRow(planId)).archivedAt).toEqual(archived.archivedAt);

    expect(await restorePlan(null, form({ planId }))).toEqual({ ok: true, planId });
    expect((await planRow(planId)).archivedAt).toBeNull();
    expect(await clock()).toMatchObject({ source: "plan", expiresOn: inDays(52) });
    expect(await restorePlan(null, form({ planId }))).toEqual({ ok: true, planId });
  });

  it("never archives or restores another person's plan", async () => {
    const planId = await created({ template: "trip", place: place(orlando), title: "Keep out" });
    as(mallory);
    await expect(archivePlan(null, form({ planId }))).rejects.toThrow("NOT_FOUND");
    expect((await planRow(planId)).archivedAt).toBeNull();
    await t.db.update(schema.plans).set({ archivedAt: new Date() }).where(eq(schema.plans.id, planId));
    await expect(restorePlan(null, form({ planId }))).rejects.toThrow("NOT_FOUND");
    expect((await planRow(planId)).archivedAt).not.toBeNull();
  });
});

describe("deletePlan", () => {
  it("deletes the plan with everything in it, its page and its clock, and nothing else", async () => {
    const keep = await created({ template: "trip", place: place(lisbon), startDate: inDays(30), endDate: inDays(33), title: "Keep me" });
    const planId = await created({ template: "family_event", place: place(austin), startDate: inDays(50), endDate: inDays(52), names: "Ana Lopez", title: "Delete me" });
    expect((await clocksOf(lydia.id)).some((clock) => clock.planId === planId)).toBe(true);

    expect(await deletePlan(null, form({ planId }))).toEqual({ ok: true });
    expect(await planRow(planId)).toBeUndefined();
    for (const table of [schema.parties, schema.people, schema.bookings, schema.tasks, schema.sites] as const) {
      expect(await t.db.select().from(table).where(eq(table.planId, planId))).toEqual([]);
    }
    expect((await clocksOf(lydia.id)).some((clock) => clock.planId === planId)).toBe(false);
    // The address is free again.
    expect(await t.db.select().from(schema.sites).where(eq(schema.sites.slug, "delete-me"))).toEqual([]);

    expect((await findPlanData(lydia, keep))!.bookings).toHaveLength(4);
    expect((await clocksOf(lydia.id)).some((clock) => clock.planId === keep)).toBe(true);
    expect((await t.db.select().from(schema.users).where(eq(schema.users.id, lydia.id)))[0].exampleState).toBe("seeded");
    // Deleting it again is the not-found page: it is gone.
    await expect(deletePlan(null, form({ planId }))).rejects.toThrow("NOT_FOUND");
  });

  it("never deletes another person's plan", async () => {
    const planId = await created({ template: "trip", place: place(orlando), title: "Not yours" });
    as(mallory);
    await expect(deletePlan(null, form({ planId }))).rejects.toThrow("NOT_FOUND");
    expect(await planRow(planId)).toBeDefined();
    expect((await findPlanData(lydia, planId))!.site).not.toBeNull();
  });
});

describe("removeExamplePlan", () => {
  it("removes the person's example in one go, remembers that, and leaves everyone else's alone", async () => {
    const mine = (await seedExamplePlan(lydia)).planId!;
    const theirs = (await seedExamplePlan(mallory)).planId!;
    const ownPlan = await created({ template: "trip", place: place(orlando), title: "My real trip" });
    expect((await clocksOf(lydia.id)).some((clock) => clock.planId === mine)).toBe(true);

    expect(await removeExamplePlan(null, new FormData())).toEqual({ ok: true });
    expect(await planRow(mine)).toBeUndefined();
    expect(await t.db.select().from(schema.people).where(eq(schema.people.planId, mine))).toEqual([]);
    expect(await t.db.select().from(schema.sites).where(eq(schema.sites.planId, mine))).toEqual([]);
    expect((await clocksOf(lydia.id)).some((clock) => clock.planId === mine)).toBe(false);
    const state = async (userId: string) => (await t.db.select().from(schema.users).where(eq(schema.users.id, userId)))[0].exampleState;
    expect(await state(lydia.id)).toBe("removed");

    // Her own plans stay, and so does Mallory's example.
    expect(await planRow(ownPlan)).toBeDefined();
    expect(await planRow(theirs)).toBeDefined();
    expect(await state(mallory.id)).toBe("seeded");
    expect((await findPlanData(mallory, theirs))!.people).toHaveLength(9);

    // A second tap is harmless, and signing up again would not bring it back.
    expect(await removeExamplePlan(null)).toEqual({ ok: true });
    expect(await seedExamplePlan(lydia)).toEqual({ planId: null, created: false });
  });

  it("is remembered when the example is deleted like any other plan", async () => {
    as(mallory);
    const theirs = (await seedExamplePlan(mallory)).planId!;
    expect(await deletePlan(null, form({ planId: theirs }))).toEqual({ ok: true });
    expect((await t.db.select().from(schema.users).where(eq(schema.users.id, mallory.id)))[0].exampleState).toBe("removed");
  });

  it("can be brought back, once", async () => {
    const first = (await seedExamplePlan(lydia)).planId!;
    await removeExamplePlan(null);
    expect(await planRow(first)).toBeUndefined();

    const back = await restoreExamplePlan(null);
    expect(back).toMatchObject({ ok: true });
    if (!back.ok) return;
    expect(back.planId).not.toBe(first);
    expect(await planRow(back.planId)).toMatchObject({ isExample: true, ownerId: lydia.id, title: "Hartley Family Christmas" });
    expect((await t.db.select().from(schema.users).where(eq(schema.users.id, lydia.id)))[0].exampleState).toBe("seeded");
    // Asking again gives the same one, not a second.
    expect(await restoreExamplePlan(null)).toEqual({ ok: true, planId: back.planId });
    expect((await t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, lydia.id))).filter((plan) => plan.isExample)).toHaveLength(1);
  });
});

describe("a plan made close to its dates", () => {
  it("starts with nothing overdue: no reply deadline in the past, no to-do due before today", async () => {
    const today = localDateOf(new Date(), "America/Chicago");
    // Ten days out: the usual reply deadline (21 days before) and "Ask about dietary needs" (14 days before) are both behind us.
    const planId = await created({ template: "family_event", place: place(orlando), startDate: inDays(10), endDate: inDays(14), people: "4", names: "Mark Hartley\nCarol Okafor" });
    const data = (await findPlanData(lydia, planId))!;
    expect(data.plan.replyDeadline! >= today).toBe(true);
    expect(data.site?.replyDeadline).toBe(data.plan.replyDeadline);
    const due = data.tasks.map((task) => task.dueDate).filter((date): date is string => date !== null);
    expect(due.length).toBeGreaterThan(0);
    expect(due.every((date) => date >= today)).toBe(true);
    // And things left never says "This was due" on the day it was made.
    const view = planViewFrom(data, lydia, { now: new Date() });
    expect(view.thingsLeft.items.filter((thing) => thing.kind === "task").map((thing) => thing.detail).join(" ")).not.toContain("This was due");
    // The new plan's page is still a draft, and an invite is a link to it (finding D28).
    expect(view.thingsLeft.items.filter((thing) => thing.kind === "people").map((thing) => [thing.sentence, thing.actionLabel])).toEqual([["Publish the page, then invite your guests.", "Review and publish"]]);

    // Moving the dates out again brings the usual dates back: they still follow the plan.
    const moved = await updatePlan(null, form({ planId, startDate: inDays(200), endDate: inDays(204) }));
    expect(moved.ok).toBe(true);
    const after = (await findPlanData(lydia, planId))!;
    expect(after.plan.replyDeadline).toBe(addDays(inDays(200), -21));
    expect(after.tasks.find((task) => task.ruleKey === "template:dietary")?.dueDate).toBe(addDays(inDays(200), -14));
  });
});

describe("leaving for Trips when the screen a form was sent from is about to go", () => {
  it("deletes the plan and goes to Trips instead of refreshing a page that no longer exists", async () => {
    const planId = await created({ template: "trip", place: place(lisbon), title: "Gone from its own screen" });
    await expect(deletePlan(null, form({ planId, leave: "trips" }))).rejects.toThrow("REDIRECT /plans");
    expect(await planRow(planId)).toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(1); // createPlan's own, and no second one
  });

  it("removes the example and goes to Trips", async () => {
    const mine = (await seedExamplePlan(lydia)).planId!;
    await expect(removeExamplePlan(null, form({ leave: "trips" }))).rejects.toThrow("REDIRECT /plans");
    expect(await planRow(mine)).toBeUndefined();
    expect((await t.db.select().from(schema.users).where(eq(schema.users.id, lydia.id)))[0].exampleState).toBe("removed");
  });

  it("goes nowhere a browser names: anything but the one word is ignored", async () => {
    const planId = await created({ template: "trip", place: place(lisbon), title: "Stays put" });
    expect(await deletePlan(null, form({ planId, leave: "https://evil.example" }))).toEqual({ ok: true });
    expect(await planRow(planId)).toBeUndefined();
  });

  it("still refuses another person's plan before anything else", async () => {
    const planId = await created({ template: "trip", place: place(orlando), title: "Not yours either" });
    as(mallory);
    await expect(deletePlan(null, form({ planId, leave: "trips" }))).rejects.toThrow("NOT_FOUND");
    expect(await planRow(planId)).toBeDefined();
  });
});

describe("setTaskDone", () => {
  const tasksOf = (planId: string) => t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, planId));

  it("ticks a to-do off from the trip, which takes it out of things left, and can bring it back", async () => {
    const planId = await created({ template: "family_event", place: place(orlando), startDate: inDays(60), endDate: inDays(64), people: "4" });
    const task = (await tasksOf(planId)).find((row) => row.ruleKey === "template:dietary")!;
    const leftBefore = planViewFrom((await findPlanData(lydia, planId))!, lydia, { now: new Date() }).thingsLeft;
    const thing = leftBefore.items.find((item) => item.target.taskId === task.id)!;
    expect(thing).toMatchObject({ kind: "task", actionLabel: "Mark done", target: { tool: "hub", href: `/plans/${planId}` } });
    refresh.mockClear();

    expect(await setTaskDone(null, form({ planId, taskId: task.id }))).toEqual({ ok: true, taskId: task.id, done: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    const done = (await tasksOf(planId)).find((row) => row.id === task.id)!;
    expect(done.done).toBe(true);
    expect(done.doneAt).toBeInstanceOf(Date);
    const leftAfter = planViewFrom((await findPlanData(lydia, planId))!, lydia, { now: new Date() }).thingsLeft;
    expect(leftAfter.count).toBe(leftBefore.count - 1);
    expect(leftAfter.items.some((item) => item.target.taskId === task.id)).toBe(false);

    // Twice is harmless, and "false" undoes it.
    expect(await setTaskDone(null, form({ planId, taskId: task.id, done: "true" }))).toMatchObject({ ok: true, done: true });
    expect(await setTaskDone(null, form({ planId, taskId: task.id, done: "false" }))).toEqual({ ok: true, taskId: task.id, done: false });
    const undone = (await tasksOf(planId)).find((row) => row.id === task.id)!;
    expect(undone).toMatchObject({ done: false, doneAt: null });
  });

  it("says a plain sentence for an id that is not a to-do of this plan, and changes nothing", async () => {
    const planId = await created({ template: "trip", place: place(lisbon), startDate: inDays(40), endDate: inDays(44) });
    const other = await created({ template: "trip", place: place(austin), startDate: inDays(70), endDate: inDays(72) });
    const theirs = (await tasksOf(other))[0];

    // Junk never reaches the database.
    expect(await setTaskDone(null, form({ planId, taskId: "'; drop table tasks; --" }))).toMatchObject({ ok: false, error: "Choose the to-do again", fieldErrors: { taskId: ["Choose the to-do again"] } });
    expect(await setTaskDone(null, form({ planId, taskId: "" }))).toMatchObject({ ok: false });
    expect(await setTaskDone(null, form({ planId, taskId: theirs.id, done: "perhaps" }))).toMatchObject({ ok: false, error: "Say whether it is done" });
    // A real to-do, of another of her own plans: it is not part of this one.
    expect(await setTaskDone(null, form({ planId, taskId: theirs.id }))).toMatchObject({ ok: false, error: "That to-do is no longer part of this plan." });
    expect((await tasksOf(other)).every((row) => !row.done)).toBe(true);
    expect((await tasksOf(planId)).every((row) => !row.done)).toBe(true);
  });

  it("never touches a to-do in another person's plan", async () => {
    const planId = await created({ template: "trip", place: place(orlando), startDate: inDays(40), endDate: inDays(44) });
    const task = (await tasksOf(planId))[0];
    as(mallory);
    await expect(setTaskDone(null, form({ planId, taskId: task.id }))).rejects.toThrow("NOT_FOUND");
    // Nor by naming her own plan with the other person's to-do.
    const hers = await created({ template: "trip", place: place(lisbon), startDate: inDays(40), endDate: inDays(44) });
    expect(await setTaskDone(null, form({ planId: hers, taskId: task.id }))).toMatchObject({ ok: false, error: "That to-do is no longer part of this plan." });
    expect((await tasksOf(planId)).find((row) => row.id === task.id)!.done).toBe(false);
  });

  it("needs someone signed in", async () => {
    session.user = null;
    await expect(setTaskDone(null, form({ planId: "x", taskId: "y" }))).rejects.toThrow("REDIRECT /sign-in");
  });
});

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
import { changeSearch, readConfirmation, saveBooking } from "@/features/booking/actions";
import { flowContext, kindSpec } from "@/features/booking/kinds";
import { flowModel } from "@/features/booking/model";
import { draftSite, neededBooking } from "@/features/plans/internal";
import { loadPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { loadPlanView } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { toPublicPlanData } from "@/lib/guest";
import { addDays, formatDate, localDateOf, utcToZoned } from "@/lib/time";
import { addStay } from "./actions";

// Stay on the shared booking flow: the search and its Change sheets, a pasted confirmation, the
// save, and what the rest of the plan does with the address once it is on record.

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const ORLANDO = { kind: "city" as const, name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
/** A new trip with nothing booked: four people in two groups, 30 days out for 8 nights. */
let planId: string;
let strangerPlanId: string;
let start: string;
let end: string;
let peopleIds: string[];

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

const view = (id: string = planId, user: SessionUser = lydia) => loadPlanView(user, id, { now: new Date(), include: ["booking", "people", "schedule", "sendAhead"] });
const stays = async (id: string = planId) => t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, id), eq(schema.bookings.kind, "lodging")));
const stayTarget = async () => flowModel(await view(), "lodging").open[0];

/** A confirmation as a hotel sends it, for the plan's own dates. */
function confirmation(): string {
  const long = (date: string) => formatDate(date, { weekday: "long", month: "long", year: true });
  return `Your reservation is confirmed

Lakefront Family House with Pool and Dock
Entire home hosted by Marisol

Check-In: ${long(start)}
Check-in time: 4:00 PM
Check-Out: ${long(end)}
Check-out time: 10:00 AM

Address
2218 Heron Cove Lane, Kissimmee, FL 34746

Confirmation code
HMXQ4T9RPA

Total (USD)              $4,564.13`;
}

/** What Stay's save form sends when everything is filled in. */
function stayForm(extra: Record<string, string | string[]> = {}): Record<string, string | string[]> {
  return {
    kind: "lodging",
    code: "HMXQ4T9RPA",
    name: "Lakefront Family House",
    address: "2218 Heron Cove Lane, Kissimmee, FL 34746",
    checkInDate: start,
    checkInTime: "16:00",
    checkOutDate: end,
    checkOutTime: "10:00",
    price: "4,564.13",
    access: "Door code 4471. The wifi password is on the fridge.",
    lodgingType: "rental",
    ...extra,
  };
}

async function newTrip(owner: SessionUser): Promise<string> {
  const [plan] = await t.db
    .insert(schema.plans)
    .values({ ownerId: owner.id, template: "trip", title: "Orlando with the cousins", origin: HOME, destination: ORLANDO, tz: ORLANDO.tz, startDate: start, endDate: end, expectedPeople: 4, kindsInUse: ["flight", "lodging", "car", "ride", "meal"] })
    .returning();
  const [ours] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "The Hartleys", sortOrder: 0 }).returning();
  const [theirs] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "The Okafors", sortOrder: 1 }).returning();
  const people = await t.db
    .insert(schema.people)
    .values([
      { planId: plan.id, partyId: ours.id, name: "Lydia Hartley", role: "organizer", rsvpStatus: "yes" },
      { planId: plan.id, partyId: ours.id, name: "Rob Hartley", rsvpStatus: "yes", dietaryTags: ["vegetarian"] },
      { planId: plan.id, partyId: theirs.id, name: "Ben Okafor", rsvpStatus: "yes", dietaryTags: ["vegetarian"] },
      { planId: plan.id, partyId: theirs.id, name: "Ada Okafor", rsvpStatus: "invited", dietaryTags: ["nut_allergy"] },
    ])
    .returning();
  if (owner.id === lydia.id) peopleIds = people.map((person) => person.id);
  // As a new plan starts: one "Needs you" booking for each tool it uses, and a share page.
  await t.db.insert(schema.bookings).values(plan.kindsInUse.map((kind) => neededBooking(plan, kind)));
  await t.db.insert(schema.sites).values({ ...draftSite(plan, `cousins-${plan.id}`, owner.name), status: "published" });
  return plan.id;
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  stranger = await addUser("someone.else@example.com", "Someone Else");
  start = addDays(localDateOf(new Date(), ORLANDO.tz), 30);
  end = addDays(start, 8);
  strangerPlanId = await newTrip(stranger);
});
afterAll(() => t.close());
beforeEach(async () => {
  session.user = lydia;
  await t.db.delete(schema.plans).where(eq(schema.plans.ownerId, lydia.id));
  planId = await newTrip(lydia);
});

describe("the search", () => {
  it("is filled in from the plan: where, the nights, beds for everyone, one house for four", async () => {
    const loaded = await view();
    const target = flowModel(loaded, "lodging").open[0];
    const spec = kindSpec("lodging")!;
    const ctx = flowContext(loaded, lydia);
    expect(target).toMatchObject({ status: "needed", booking: { status: "needed" } });
    expect(spec.ready(target, ctx)).toBe(true);
    expect(spec.question(target, ctx).title).toBe("Ready to look for a place for four.");
    const rows = Object.fromEntries(spec.rows(target, ctx).map((row) => [row.key, row]));
    expect(rows.where).toMatchObject({ value: "Orlando, Florida", because: "Where you're going" });
    expect(rows.nights).toMatchObject({ value: "8 nights" });
    expect(rows.beds).toMatchObject({ value: "4 people" });
    expect(rows.kind).toMatchObject({ value: "Hotel rooms" });
    // Hotels first for hotel rooms, and every link carries the place and both days.
    expect(target.links.map((link) => link.provider).slice(0, 3)).toEqual(["booking", "hotels", "expedia"]);
    expect(target.links[0].url).toContain(`checkin=${start}`);
  });

  it("changes what matters: one house for everyone puts whole homes first", async () => {
    const before = await stayTarget();
    const result = await changeSearch(null, form({ planId, kind: "lodging", target: before.key, row: "kind", type: "rental", rooms: "2" }));
    const [stay] = await stays();
    expect(result).toMatchObject({ ok: true, target: `b-${stay.id}` });
    expect(before.key).toBe(`b-${stay.id}`);
    expect(stay).toMatchObject({ status: "planned", details: { lodgingType: "rental", rooms: [] } });
    // Only what she changed is written: the place and the days still follow the plan.
    expect(stay.details).not.toHaveProperty("place");
    expect(stay.details).not.toHaveProperty("checkInDate");
    const after = await stayTarget();
    expect(after.links.map((link) => link.provider).slice(0, 2)).toEqual(["vrbo", "airbnb"]);
  });

  it("changes the nights, where it should be, and who needs a bed", async () => {
    let target = await stayTarget();
    expect(await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "nights", checkInDate: addDays(start, -1), checkOutDate: end }))).toMatchObject({ ok: true });
    target = await stayTarget();
    expect(target.search.kind === "lodging" && target.search.query.checkInDate).toBe(addDays(start, -1));
    expect((await stays())[0].details).not.toHaveProperty("checkOutDate");

    expect(await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "where", area: "water", place: "", placeText: "" }))).toMatchObject({ ok: true });
    const loaded = await view();
    target = flowModel(loaded, "lodging").open[0];
    const spec = kindSpec("lodging")!;
    const ctx = flowContext(loaded, lydia);
    expect(spec.rows(target, ctx).find((row) => row.key === "where")).toMatchObject({ value: "Orlando, Florida", sub: "On the water" });
    expect(spec.assure?.(target, ctx)?.text).toMatch(/tick Waterfront or Beachfront/);
    // The link still searches the plan's own place: a link cannot carry "on the water".
    expect(decodeURIComponent(target.links[0].url)).toContain("Orlando");

    // Near the airport people fly into: the search moves there, and the links with it.
    expect(await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "where", area: "airport", place: "", placeText: "" }))).toMatchObject({ ok: true });
    const near = await view();
    target = flowModel(near, "lodging").open[0];
    expect(spec.rows(target, flowContext(near, lydia)).find((row) => row.key === "where")?.value).toMatch(/^Near .+ \(MCO\)$/);
    expect(decodeURIComponent(target.links[0].url)).toMatch(/Orlando International Airport/);

    expect(await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "beds", who: [peopleIds[0], peopleIds[1]] }))).toMatchObject({ ok: true });
    expect((await stays())[0].personIds).toEqual([peopleIds[0], peopleIds[1]]);
    target = await stayTarget();
    expect(target.search.kind === "lodging" && target.search.query.adults).toBe(2);
  });

  it("says what is wrong under the field, and writes nothing", async () => {
    const target = await stayTarget();
    const backwards = await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "nights", checkInDate: end, checkOutDate: start }));
    expect(backwards.ok).toBe(false);
    expect(!backwards.ok && backwards.fieldErrors?.checkOutDate?.[0]).toMatch(/not after check-in/);
    const nobody = await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "beds", who: "someone-elses-id" }));
    expect(nobody).toMatchObject({ ok: false, fieldErrors: { who: ["Tick at least one person who needs a bed."] } });
    const typed = await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "where", area: "anywhere", place: "", placeText: "Somewhere nice" }));
    expect(typed).toMatchObject({ ok: false, fieldErrors: { place: ["Choose the place from the list, or leave it empty."] } });
    expect(await stays()).toMatchObject([{ status: "needed", personIds: [] }]);
  });

  it("refuses another account's plan", async () => {
    const [theirs] = await stays(strangerPlanId);
    await expect(changeSearch(null, form({ planId: strangerPlanId, kind: "lodging", target: `b-${theirs.id}`, row: "kind", type: "rental", rooms: "1" }))).rejects.toThrow("NOT_FOUND");
    // Nor can her own plan be used to reach their booking.
    expect((await changeSearch(null, form({ planId, kind: "lodging", target: `b-${theirs.id}`, row: "kind", type: "rental", rooms: "1" }))).ok).toBe(false);
    expect(await stays(strangerPlanId)).toMatchObject([{ status: "needed", details: theirs.details }]);
  });
});

describe("saving a stay", () => {
  it("reads a pasted confirmation into the form", async () => {
    const target = await stayTarget();
    const read = await readConfirmation(null, form({ planId, kind: "lodging", target: target.key, text: confirmation() }));
    expect(read).toMatchObject({
      ok: true,
      values: { code: "HMXQ4T9RPA", name: "Lakefront Family House with Pool and Dock", address: "2218 Heron Cove Lane, Kissimmee, FL 34746", checkInDate: start, checkInTime: "16:00", checkOutDate: end, checkOutTime: "10:00", price: "4564.13", lodgingType: "rental" },
    });
  });

  it("records the place, its address, the times and how to get in, and the rest of the plan picks the address up", async () => {
    const target = await stayTarget();
    await expect(saveBooking(null, form({ planId, target: target.key, ...stayForm() }))).rejects.toThrow(/^REDIRECT \/plans\/.+\/stay\?booked=/);

    const [stay] = await stays();
    expect(stay).toMatchObject({
      status: "booked",
      title: "Lakefront Family House",
      confirmationCode: "HMXQ4T9RPA",
      priceAmount: 456_413,
      startTz: "America/New_York",
      details: {
        kind: "lodging",
        lodgingType: "rental",
        propertyName: "Lakefront Family House",
        place: { kind: "lodging", name: "Lakefront Family House", addressLines: ["2218 Heron Cove Lane"], locality: "Kissimmee", region: "FL", postalCode: "34746", tz: "America/New_York" },
        checkInDate: start,
        checkInTime: "16:00",
        checkOutDate: end,
        checkOutTime: "10:00",
        accessNotes: "Door code 4471. The wifi password is on the fridge.",
      },
    });
    // Everyone the search was for sleeps there.
    expect([...stay.personIds].sort()).toEqual([...peopleIds].sort());
    // 4:00 PM in Orlando.
    expect(utcToZoned(stay.startsAt!, "America/New_York")).toMatchObject({ date: start, time: "16:00" });
    expect(utcToZoned(stay.endsAt!, "America/New_York")).toMatchObject({ date: end, time: "10:00" });

    const after = await view();
    // Stay is settled, and its tile says what is booked.
    expect(flowModel(after, "lodging").open).toHaveLength(0);
    expect(after.tools.find((tool) => tool.tool === "stay")).toMatchObject({ state: "Booked: Lakefront Family House", tone: "done" });
    // Food delivers there, Rides go there, and Send ahead starts from it.
    expect(after.booking.meal.proposals[0].query.deliverToPlace).toMatchObject({ name: "Lakefront Family House", addressLines: ["2218 Heron Cove Lane"] });
    expect(after.booking.ride.proposals[0].query.toPlace).toMatchObject({ name: "Lakefront Family House", postalCode: "34746" });
    expect(after.sendAhead.stayBookingId).toBe(stay.id);
    expect(JSON.stringify(after.sendAhead.defaults)).toContain("2218 Heron Cove Lane");
    // Check-in and check-out are on the schedule, and everyone has a bed for all 8 nights.
    expect(after.schedule.timeline.filter((item) => item.bookingId === stay.id).map((item) => item.type)).toEqual(["check_in", "check_out"]);
    expect(after.people.sleeping.gaps).toHaveLength(0);
    expect(after.people.sleeping.people.every((person) => person.nights.length === 8 && person.uncovered.length === 0)).toBe(true);
    // The cost is under Money.
    const expenses = await t.db.select().from(schema.expenses).where(eq(schema.expenses.planId, planId));
    expect(expenses).toMatchObject([{ amount: 456_413, category: "lodging", bookingId: stay.id }]);
  });

  it("keeps how to get in away from every shared page", async () => {
    const target = await stayTarget();
    await expect(saveBooking(null, form({ planId, target: target.key, ...stayForm() }))).rejects.toThrow(/^REDIRECT/);
    const data = await loadPlanData(lydia, planId);
    for (const viewer of ["guest", "everyone"] as const) {
      const shared = JSON.stringify(toPublicPlanData(data, viewer));
      expect(shared).not.toContain("4471");
      expect(shared).not.toContain("wifi");
      expect(shared).not.toContain("HMXQ4T9RPA");
    }
  });

  it("says what is missing under each field, and keeps what was typed", async () => {
    const target = await stayTarget();
    const result = await saveBooking(null, form({ planId, target: target.key, ...stayForm({ code: "", name: "", checkOutDate: addDays(start, -2), checkInTime: "teatime" }) }));
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        code: ["Enter the confirmation number, or tick No code."],
        name: ["Add the name of the place, like Lakeside house."],
        checkOutDate: ["That’s before check-in. Check the two days."],
        checkInTime: ["Add the time, like 4:00 PM."],
      },
      values: { address: "2218 Heron Cove Lane, Kissimmee, FL 34746" },
    });
    expect(await stays()).toMatchObject([{ status: "needed" }]);
  });

  it("needs no code and no price for a stay with family, and says it its own way", async () => {
    const target = await stayTarget();
    await changeSearch(null, form({ planId, kind: "lodging", target: target.key, row: "kind", type: "family_home", rooms: "1" }));
    const loaded = await view();
    const family = flowModel(loaded, "lodging").open[0];
    const spec = kindSpec("lodging")!;
    const ctx = flowContext(loaded, lydia);
    expect(family.links).toHaveLength(0);
    expect(spec.pasteOut?.(family, ctx)).toMatchObject({ label: "Add the address", type: true });
    expect(spec.record.form(family, null, ctx).fields.map((field) => field.name)).not.toContain("code");

    await expect(saveBooking(null, form({ planId, target: family.key, kind: "lodging", name: "Grandma’s house", address: "12 Pine St, Bend, OR 97701", checkInDate: start, checkInTime: "", checkOutDate: end, checkOutTime: "", access: "", lodgingType: "family_home" }))).rejects.toThrow(/^REDIRECT/);
    const [stay] = await stays();
    expect(stay).toMatchObject({ status: "booked", confirmationCode: null, details: { lodgingType: "family_home", checkInTime: "16:00", checkOutTime: "11:00" } });
    expect(spec.onRecord?.(stay, ctx)).toMatchObject({ said: "Your place to stay is set.", noCode: true });
  });

  it("lets her say who sleeps in which place, and everything agrees about it (finding F10)", async () => {
    const spec = kindSpec("lodging")!;
    // The house for the whole trip, for everyone.
    const target = await stayTarget();
    const before = flowContext(await view(), lydia);
    // The question is on the form from the first stay on: it is the one place it can be answered.
    expect(spec.record.form(target, null, before).fields.map((field) => field.name)).toContain("who");
    await expect(saveBooking(null, form({ planId, target: target.key, ...stayForm() }))).rejects.toThrow(/^REDIRECT/);
    const [house] = await stays();
    expect([...house.personIds].sort()).toEqual([...peopleIds].sort());

    // Ben sleeps at Grandma's instead, the same nights.
    const grandma = { kind: "lodging", name: "Grandma June’s house", address: "", checkInDate: start, checkInTime: "", checkOutDate: end, checkOutTime: "", access: "", lodgingType: "family_home", who: peopleIds[2] };
    await expect(saveBooking(null, form({ planId, target: "new", ...grandma }))).rejects.toThrow(/^REDIRECT/);

    const all = await stays();
    const first = all.find((row) => row.id === house.id) as Booking;
    const second = all.find((row) => row.id !== house.id) as Booking;
    // He left the house when he was ticked into Grandma's: nobody sleeps in two places at once.
    expect(second.personIds).toEqual([peopleIds[2]]);
    expect(first.personIds).not.toContain(peopleIds[2]);
    expect(first.personIds).toHaveLength(3);
    const [ben] = await t.db.select().from(schema.people).where(eq(schema.people.id, peopleIds[2]));
    expect(ben.lodgingBookingId).toBe(second.id);

    // "Who sleeps where", the stay's own row and the form to change it all say the same.
    const after = await view();
    const ctx = flowContext(after, lydia);
    const sleeping = after.people.sleeping.people.find((person) => person.personId === peopleIds[2])!;
    expect(new Set(sleeping.nights.map((night) => night.placeName))).toEqual(new Set(["Grandma June’s house"]));
    expect(spec.bookedRows(second, ctx).find((row) => row.key === "who")?.value).toBe("Ben");
    expect(spec.bookedRows(first, ctx).find((row) => row.key === "who")?.value).toBe("Ada, Lydia and Rob");
    const change = spec.record.form(null, first, ctx);
    expect(change.fields.map((field) => field.name)).toContain("who");
    expect(change.values.who.split(",").sort()).toEqual([peopleIds[0], peopleIds[1], peopleIds[3]].sort());

    // Changing her mind on the house's own form brings him back, and he leaves Grandma's.
    await expect(saveBooking(null, form({ planId, target: "", booking: first.id, ...stayForm({ who: peopleIds }) }))).rejects.toThrow(/^REDIRECT/);
    const again = await stays();
    expect(again.find((row) => row.id === second.id)?.personIds).toEqual([]);
    const back = (await view()).people.sleeping.people.find((person) => person.personId === peopleIds[2])!;
    expect(new Set(back.nights.map((night) => night.placeName))).toEqual(new Set(["Lakefront Family House"]));
  });

  it("takes someone unticked out of the stay's own rooms too, so nothing goes on saying they sleep here (finding F10)", async () => {
    const spec = kindSpec("lodging")!;
    const target = await stayTarget();
    await expect(saveBooking(null, form({ planId, target: target.key, ...stayForm() }))).rejects.toThrow(/^REDIRECT \/plans\/.+\/stay\?booked=[a-z0-9]+$/);
    const [house] = await stays();
    // Rooms were given out (as the example plan's house has them): a room names its people.
    const rooms = [
      { label: "Lake room", personIds: [peopleIds[0], peopleIds[1]] },
      { label: "Bunk room", personIds: [peopleIds[2]] },
      { label: "Loft", personIds: [peopleIds[3]] },
    ];
    await t.db.update(schema.bookings).set({ details: { ...house.details, rooms } as Booking["details"] }).where(eq(schema.bookings.id, house.id));

    // Ben is unticked on the house's own form. The stay was booked already: this is a change,
    // and the screen is told so (it says "saved" quietly; no star is shown coming on again).
    const staying = [peopleIds[0], peopleIds[1], peopleIds[3]];
    await expect(saveBooking(null, form({ planId, target: "", booking: house.id, ...stayForm({ who: staying }) }))).rejects.toThrow(`REDIRECT /plans/${planId}/stay?changed=${house.id}`);

    const [saved] = await stays();
    expect([...saved.personIds].sort()).toEqual([...staying].sort());
    expect(saved.details.kind === "lodging" && saved.details.rooms).toEqual([
      { label: "Lake room", personIds: [peopleIds[0], peopleIds[1]] },
      { label: "Loft", personIds: [peopleIds[3]] },
    ]);
    const after = await view();
    const ben = after.people.sleeping.people.find((person) => person.personId === peopleIds[2])!;
    expect(ben.nights.every((night) => night.bookingId !== house.id)).toBe(true);
    expect(spec.bookedRows(saved, flowContext(after, lydia)).find((row) => row.key === "who")?.value).toBe("Ada, Lydia and Rob");
  });

  it("keeps people in a stay on other nights: a hotel the night before is not a second bed for the same night", async () => {
    const target = await stayTarget();
    await expect(saveBooking(null, form({ planId, target: target.key, ...stayForm({ checkInDate: addDays(start, 1) }) }))).rejects.toThrow(/^REDIRECT/);
    const [house] = await stays();
    const hotel = stayForm({ code: "83124477", name: "Hampton Inn Orlando Airport", address: "", checkInDate: start, checkOutDate: addDays(start, 1), price: "", access: "", lodgingType: "hotel", who: peopleIds });
    await expect(saveBooking(null, form({ planId, target: "new", ...hotel }))).rejects.toThrow(/^REDIRECT/);
    const kept = (await stays()).find((row) => row.id === house.id) as Booking;
    expect([...kept.personIds].sort()).toEqual([...peopleIds].sort());
  });

  it("changes a stay on record, and asks who sleeps where once there are two", async () => {
    // The house is free from the second night on.
    const target = await stayTarget();
    await expect(saveBooking(null, form({ planId, target: target.key, ...stayForm({ checkInDate: addDays(start, 1) }) }))).rejects.toThrow(/^REDIRECT/);
    const [first] = await stays();

    // A hotel for the first night, for two of them.
    const hotel = stayForm({ code: "83124477", name: "Hampton Inn Orlando Airport", address: "5460 Gateway Village Circle, Orlando, FL 32812", checkInDate: start, checkOutDate: addDays(start, 1), checkOutTime: "11:00", price: "", access: "", lodgingType: "hotel" });
    const loaded = await view();
    const spec = kindSpec("lodging")!;
    expect(spec.record.form(null, null, flowContext(loaded, lydia)).fields.map((field) => field.name)).toContain("who");
    const nobody = await saveBooking(null, form({ planId, target: "new", ...hotel, who: "" }));
    expect(nobody).toMatchObject({ ok: false, fieldErrors: { who: ["Tick who’s sleeping here."] } });
    await expect(saveBooking(null, form({ planId, target: "new", ...hotel, who: [peopleIds[2], peopleIds[3]] }))).rejects.toThrow(/^REDIRECT/);

    const all = await stays();
    expect(all).toHaveLength(2);
    const second = all.find((row) => row.id !== first.id) as Booking;
    expect(second.personIds).toEqual([peopleIds[2], peopleIds[3]]);
    const after = await view();
    expect(flowModel(after, "lodging").booked.map((item) => item.title).sort()).toEqual(["Hampton Inn Orlando Airport", "Lakefront Family House"]);
    const ben = after.people.sleeping.people.find((person) => person.name === "Ben Okafor")!;
    expect(ben.nights[0]).toMatchObject({ date: start, placeName: "Hampton Inn Orlando Airport", state: "booked" });
    expect(ben.nights[1]).toMatchObject({ date: addDays(start, 1), placeName: "Lakefront Family House" });
    // The other two have nowhere on the first night, and the plan says so.
    expect(after.people.sleeping.gaps).toMatchObject([{ from: start, to: start, names: ["Lydia", "Rob"] }]);
    expect(after.thingsLeft.items.some((item) => item.kind === "stay" && /Lydia and Rob have nowhere to stay/.test(item.sentence))).toBe(true);

    // Changing the first one keeps its address (and so its place) when the address is not touched.
    await expect(saveBooking(null, form({ planId, target: "", booking: first.id, ...stayForm({ checkInDate: addDays(start, 1), checkOutTime: "11:00", who: peopleIds }) }))).rejects.toThrow(/^REDIRECT/);
    const [changed] = (await stays()).filter((row) => row.id === first.id);
    expect(changed.details).toMatchObject({ checkOutTime: "11:00", place: { addressLines: ["2218 Heron Cove Lane"] } });
  });

  it("refuses another account's plan, and a booking that is not this plan's", async () => {
    const [needed] = await stays(strangerPlanId);
    await expect(saveBooking(null, form({ planId: strangerPlanId, target: `b-${needed.id}`, ...stayForm() }))).rejects.toThrow("NOT_FOUND");
    expect(await stays(strangerPlanId)).toMatchObject([{ status: "needed" }]);

    session.user = stranger;
    await expect(saveBooking(null, form({ planId: strangerPlanId, target: `b-${needed.id}`, ...stayForm({ name: "Their house" }) }))).rejects.toThrow(/^REDIRECT/);
    session.user = lydia;
    const [theirs] = await stays(strangerPlanId);
    // Named by id from her own plan, it is not one of that plan's bookings: nothing is written.
    const result = await saveBooking(null, form({ planId, target: "", booking: theirs.id, ...stayForm({ name: "Mine now" }) }));
    expect(result.ok).toBe(false);
    const aimed = await saveBooking(null, form({ planId, target: `b-${theirs.id}`, ...stayForm({ name: "Mine now" }) }));
    expect(aimed.ok).toBe(false);
    expect((await stays(strangerPlanId))[0].title).toBe("Their house");
    await t.db.update(schema.bookings).set({ status: "needed", title: needed.title, details: needed.details, confirmationCode: null }).where(eq(schema.bookings.id, theirs.id));
  });
});

describe("addStay", () => {
  it("starts another place as a search of its own, and opens the one already started rather than a second", async () => {
    await expect(addStay(null, form({ planId }))).rejects.toThrow(/^REDIRECT \/plans\/.+\/stay\?for=b-/);
    const stay = (await stays()).find((row) => row.status === "planned")!;
    expect(stay).toMatchObject({ title: "Another place to stay", details: { kind: "lodging" } });
    await expect(addStay(null, form({ planId }))).rejects.toThrow(`REDIRECT /plans/${planId}/stay?for=b-${stay.id}`);
    expect(await stays()).toHaveLength(2);
    // It reads as a search with the plan's own dates, ready to change.
    const target = flowModel(await view(), "lodging").open.find((entry) => entry.booking?.id === stay.id)!;
    expect(target.search.kind === "lodging" && target.search.query.checkInDate).toBe(start);
  });

  it("refuses a plan that is not hers, and a form with no plan", async () => {
    await expect(addStay(null, form({ planId: strangerPlanId }))).rejects.toThrow("NOT_FOUND");
    expect(await stays(strangerPlanId)).toHaveLength(1);
    expect(await addStay(null, form({}))).toMatchObject({ ok: false });
  });
});

describe("the example plan", () => {
  it("shows the stay that is booked, with how to get in, as rows", async () => {
    const { planId: example } = await seedExamplePlan(lydia, { now: new Date() });
    const loaded = await view(example!);
    const model = flowModel(loaded, "lodging");
    expect(model.open).toHaveLength(0);
    expect(model.booked).toHaveLength(1);
    const spec = kindSpec("lodging")!;
    const rows = Object.fromEntries(spec.bookedRows(model.booked[0].booking, flowContext(loaded, lydia)).map((row) => [row.key, row]));
    expect(rows.place).toMatchObject({ label: "House", value: "Lakeside house" });
    expect(rows.checkOut.sub).toBe("8 nights");
    expect(rows.who.value).toBe("All 9 of you");
    expect(rows.access).toMatchObject({ label: "Getting in", sub: "Private: only you see this." });
    expect(loaded.tools.find((tool) => tool.tool === "stay")?.state).toBe("Booked: Lakeside house");
  });
});

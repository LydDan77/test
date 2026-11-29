import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const currentUser = { id: "", name: "Lydia" };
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
import { parseBookingDetails } from "@/lib/domain";
import { isToken } from "@/lib/ids";
import {
  addPeople,
  markArrival,
  markInvited,
  newHouseholdLink,
  recordReply,
  removeArrival,
  removeHousehold,
  removePersonFromPlan,
  saveArrival,
  updateHousehold,
  updatePerson,
} from "./actions";

let t: TestDb;
/** Lydia's plan, and a stranger's. */
let planId: string;
let otherPlanId: string;
let lydiaId: string;
let strangerId: string;
/** In Lydia's plan. */
let hostPartyId: string;
let lydiaPersonId: string;
/** In the stranger's plan. */
let otherPartyId: string;
let otherPersonId: string;

const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };
const orlando = { kind: "city" as const, name: "Orlando", tz: "America/New_York" };

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const peopleOf = (plan: string) => t.db.select().from(schema.people).where(eq(schema.people.planId, plan));
const partiesOf = (plan: string) => t.db.select().from(schema.parties).where(eq(schema.parties.planId, plan));
const arrivalsOf = (plan: string) => t.db.select().from(schema.arrivals).where(eq(schema.arrivals.planId, plan));

/** A household with people in Lydia's plan, straight into the database. */
async function household(name: string, names: string[], reply: "not_invited" | "invited" | "yes" = "not_invited") {
  const [party] = await t.db.insert(schema.parties).values({ planId, name, sortOrder: 5 }).returning();
  const people = await t.db
    .insert(schema.people)
    .values(names.map((person) => ({ planId, partyId: party.id, name: person, rsvpStatus: reply })))
    .returning();
  return { party, people };
}

beforeAll(async () => {
  t = await createTestDb();
  const [lydia] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia", passwordHash: "x", home }).returning();
  const [stranger] = await t.db.insert(schema.users).values({ email: "stranger@example.com", name: "Sam", passwordHash: "x", home }).returning();
  lydiaId = lydia.id;
  strangerId = stranger.id;

  const [plan] = await t.db
    .insert(schema.plans)
    .values({ ownerId: lydia.id, template: "family_event", title: "Hartley Family Christmas", origin: home, destination: orlando, tz: orlando.tz, startDate: "2026-12-19", endDate: "2026-12-27" })
    .returning();
  planId = plan.id;
  const [hosts] = await t.db.insert(schema.parties).values({ planId, name: "The Minneapolis Hartleys", sortOrder: 0 }).returning();
  hostPartyId = hosts.id;
  const [me] = await t.db.insert(schema.people).values({ planId, partyId: hosts.id, name: "Lydia Hartley", role: "organizer", rsvpStatus: "yes" }).returning();
  lydiaPersonId = me.id;

  const [other] = await t.db.insert(schema.plans).values({ ownerId: stranger.id, template: "trip", title: "Sam's trip", origin: home, tz: home.tz }).returning();
  otherPlanId = other.id;
  const [otherParty] = await t.db.insert(schema.parties).values({ planId: other.id, name: "Sam" }).returning();
  otherPartyId = otherParty.id;
  const [otherPerson] = await t.db.insert(schema.people).values({ planId: other.id, partyId: otherParty.id, name: "Sam Stone", role: "organizer" }).returning();
  otherPersonId = otherPerson.id;
});
afterAll(() => t.close());
beforeEach(() => {
  currentUser.id = lydiaId;
});

describe("addPeople", () => {
  it("adds a household from a pasted list, naming it after the family", async () => {
    const result = await addPeople(null, form({ planId, names: "Ruth Hartley\nWalt Hartley <walt@example.com>" }));
    expect(result).toMatchObject({ ok: true, partyName: "Hartley household", added: ["Ruth Hartley", "Walt Hartley"], skipped: [] });
    if (!result.ok) return;
    const people = (await peopleOf(planId)).filter((person) => person.partyId === result.partyId).sort((a, b) => a.name.localeCompare(b.name));
    expect(people.map((person) => [person.name, person.email, person.rsvpStatus, person.role])).toEqual([
      ["Ruth Hartley", null, "not_invited", "guest"],
      ["Walt Hartley", "walt@example.com", "not_invited", "guest"],
    ]);
    const party = (await partiesOf(planId)).find((row) => row.id === result.partyId);
    expect(party?.sortOrder).toBeGreaterThan(0);
    expect(isToken(party?.guestToken)).toBe(true);
  });

  it("takes names on one line, the household's name, where they come from and the extras", async () => {
    const result = await addPeople(
      null,
      form({
        planId,
        names: "Megan Cole, Toby Cole",
        partyName: "The Coles",
        originText: "Atlanta",
        details: JSON.stringify([
          { name: "Megan Cole", contact: "404-555-0101", diet: "nuts" },
          { name: "toby cole", age: "child", contact: "toby@example.com" },
        ]),
      }),
    );
    expect(result).toMatchObject({ ok: true, partyName: "The Coles" });
    if (!result.ok) return;
    const party = (await partiesOf(planId)).find((row) => row.id === result.partyId);
    expect(party?.origin).toMatchObject({ name: "Atlanta", tz: "America/Chicago" });
    const people = (await peopleOf(planId)).filter((person) => person.partyId === result.partyId);
    expect(people.find((person) => person.name === "Megan Cole")).toMatchObject({ phone: "404-555-0101", dietaryTags: ["nut_allergy"], ageGroup: "adult" });
    expect(people.find((person) => person.name === "Toby Cole")).toMatchObject({ email: "toby@example.com", ageGroup: "child" });
  });

  it("adds to a household that is already there, and never adds the same name twice", async () => {
    const { party } = await household("Dana and Chris", ["Dana Hartley"]);
    const result = await addPeople(null, form({ planId, partyId: party.id, names: "Dana Hartley\nChris Okafor" }));
    expect(result).toMatchObject({ ok: true, partyId: party.id, added: ["Chris Okafor"], skipped: ["Dana Hartley"] });
    const again = await addPeople(null, form({ planId, partyId: party.id, names: "Chris Okafor" }));
    expect(again).toMatchObject({ ok: false, error: "Chris Okafor is already on the list." });
  });

  it("asks for a name, and says which contact it could not read", async () => {
    expect(await addPeople(null, form({ planId, names: "  \n " }))).toMatchObject({ ok: false, fieldErrors: { names: ["Enter at least one name"] } });
    const before = (await peopleOf(planId)).length;
    const bad = await addPeople(null, form({ planId, names: "Nora Vale", details: JSON.stringify([{ name: "Nora Vale", contact: "ask her" }]) }));
    expect(bad).toMatchObject({ ok: false, error: "Check the phone number or email for Nora.", values: { names: "Nora Vale" } });
    expect((await peopleOf(planId)).length).toBe(before);
  });

  it("refuses another account's plan, and a household of another plan", async () => {
    await expect(addPeople(null, form({ planId: otherPlanId, names: "Mallory" }))).rejects.toThrow("NOT_FOUND");
    expect(await addPeople(null, form({ planId, partyId: otherPartyId, names: "Mallory" }))).toMatchObject({ ok: false, error: "That household is no longer part of this plan." });
    expect((await peopleOf(otherPlanId)).map((person) => person.name)).toEqual(["Sam Stone"]);
    expect((await peopleOf(planId)).some((person) => person.name === "Mallory")).toBe(false);
  });
});

describe("updatePerson", () => {
  it("changes one fact at a time", async () => {
    const { people } = await household("Pat", ["Pat Lowe"]);
    const personId = people[0].id;
    const find = async () => (await peopleOf(planId)).find((person) => person.id === personId)!;

    expect(await updatePerson(null, form({ planId, personId, field: "contact", phone: "612 555 0100", email: "Pat@Example.com" }))).toMatchObject({ ok: true });
    expect(await find()).toMatchObject({ phone: "612 555 0100", email: "pat@example.com" });

    expect(await updatePerson(null, form({ planId, personId, field: "age", ageGroup: "child", childAge: "8" }))).toMatchObject({ ok: true });
    expect(await find()).toMatchObject({ ageGroup: "child", childAge: 8 });

    expect(await updatePerson(null, form({ planId, personId, field: "diet", diet: "Vegetarian. No mushrooms either." }))).toMatchObject({ ok: true });
    expect(await find()).toMatchObject({ dietaryTags: ["vegetarian"], dietaryNote: "Vegetarian. No mushrooms either." });

    expect(await updatePerson(null, form({ planId, personId, field: "driving", canDrive: "yes", vehicleSeats: "4" }))).toMatchObject({ ok: true });
    expect(await find()).toMatchObject({ canDrive: true, vehicleSeats: 4 });

    expect(await updatePerson(null, form({ planId, personId, field: "note", privateNotes: "Likes the window seat.\nAllergic to cats." }))).toMatchObject({ ok: true });
    expect((await find()).privateNotes).toBe("Likes the window seat.\nAllergic to cats.");

    expect(await updatePerson(null, form({ planId, personId, field: "name", name: "Pat  Lowe-Hart" }))).toMatchObject({ ok: true });
    expect((await find()).name).toBe("Pat Lowe-Hart");
    // What was not sent is left alone.
    expect(await find()).toMatchObject({ phone: "612 555 0100", ageGroup: "child" });
  });

  it("says what is wrong with a field and gives back what was typed", async () => {
    const { people } = await household("Quinn", ["Quinn Ames"]);
    const personId = people[0].id;
    expect(await updatePerson(null, form({ planId, personId, field: "name", name: "" }))).toMatchObject({ ok: false, fieldErrors: { name: ["Enter a name"] } });
    expect(await updatePerson(null, form({ planId, personId, field: "contact", phone: "soon", email: "" }))).toMatchObject({
      ok: false,
      fieldErrors: { phone: ["Enter a phone number, digits only is fine"] },
      values: { phone: "soon" },
    });
    expect(await updatePerson(null, form({ planId, personId, field: "age", ageGroup: "child", childAge: "40" }))).toMatchObject({ ok: false, fieldErrors: { childAge: ["Enter an age from 0 to 17"] } });
    expect(await updatePerson(null, form({ planId, personId, field: "everything" }))).toMatchObject({ ok: false });
  });

  it("refuses another account's plan, and a person of another plan", async () => {
    await expect(updatePerson(null, form({ planId: otherPlanId, personId: otherPersonId, field: "name", name: "Hacked" }))).rejects.toThrow("NOT_FOUND");
    expect(await updatePerson(null, form({ planId, personId: otherPersonId, field: "name", name: "Hacked" }))).toMatchObject({ ok: false, error: "That person is no longer part of this plan." });
    expect((await peopleOf(otherPlanId))[0].name).toBe("Sam Stone");
  });
});

describe("updateHousehold", () => {
  it("renames it, says where it comes from, and keeps a note", async () => {
    const { party } = await household("The Lakes", ["Ada Lake"]);
    const find = async () => (await partiesOf(planId)).find((row) => row.id === party.id)!;
    expect(await updateHousehold(null, form({ planId, partyId: party.id, field: "name", name: "The Seattle Lakes" }))).toMatchObject({ ok: true });
    const seattle = { kind: "city", name: "Seattle", region: "Washington", countryCode: "US", lat: 47.6, lon: -122.3, tz: "America/Los_Angeles" };
    expect(await updateHousehold(null, form({ planId, partyId: party.id, field: "origin", origin: JSON.stringify(seattle) }))).toMatchObject({ ok: true });
    expect(await updateHousehold(null, form({ planId, partyId: party.id, field: "note", notes: "Said yes in the family chat." }))).toMatchObject({ ok: true });
    expect(await find()).toMatchObject({ name: "The Seattle Lakes", origin: { name: "Seattle", tz: "America/Los_Angeles" }, notes: "Said yes in the family chat." });
  });

  it("refuses an empty name, a place that is not one, another plan's household and another account's plan", async () => {
    const { party } = await household("The Reeds", ["Bo Reed"]);
    expect(await updateHousehold(null, form({ planId, partyId: party.id, field: "name", name: "" }))).toMatchObject({ ok: false, fieldErrors: { name: ["Enter a name"] } });
    expect(await updateHousehold(null, form({ planId, partyId: party.id, field: "origin", origin: "{not json" }))).toMatchObject({ ok: false, fieldErrors: { origin: ["Choose the place from the list again"] } });
    expect(await updateHousehold(null, form({ planId, partyId: otherPartyId, field: "name", name: "Mine now" }))).toMatchObject({ ok: false, error: "That household is no longer part of this plan." });
    await expect(updateHousehold(null, form({ planId: otherPlanId, partyId: otherPartyId, field: "name", name: "Mine now" }))).rejects.toThrow("NOT_FOUND");
    expect((await partiesOf(otherPlanId))[0].name).toBe("Sam");
  });
});

describe("recordReply and markInvited", () => {
  it("records a reply for one person, as the organizer", async () => {
    const { people } = await household("Tom", ["Tom Vance"], "invited");
    const result = await recordReply(null, form({ planId, personId: people[0].id, reply: "yes" }));
    expect(result).toEqual({ ok: true, changed: 1 });
    const tom = (await peopleOf(planId)).find((person) => person.id === people[0].id)!;
    expect(tom).toMatchObject({ rsvpStatus: "yes", rsvpVia: "organizer" });
    expect(tom.rsvpAt).toBeInstanceOf(Date);
  });

  it("records one reply for a whole household, and takes it back", async () => {
    const { party, people } = await household("The Birds", ["Ida Bird", "Lou Bird"], "invited");
    expect(await recordReply(null, form({ planId, partyId: party.id, reply: "no" }))).toEqual({ ok: true, changed: 2 });
    const ids = people.map((person) => person.id);
    expect((await peopleOf(planId)).filter((person) => ids.includes(person.id)).map((person) => person.rsvpStatus)).toEqual(["no", "no"]);
    expect(await recordReply(null, form({ planId, partyId: party.id, reply: "none" }))).toEqual({ ok: true, changed: 2 });
    const back = (await peopleOf(planId)).filter((person) => ids.includes(person.id));
    expect(back.map((person) => [person.rsvpStatus, person.rsvpAt, person.rsvpVia])).toEqual([
      ["invited", null, null],
      ["invited", null, null],
    ]);
  });

  it("leaves the organizer as she is when a reply is recorded for her household", async () => {
    const [rob] = await t.db.insert(schema.people).values({ planId, partyId: hostPartyId, name: "Rob Hartley", rsvpStatus: "invited" }).returning();
    expect(await recordReply(null, form({ planId, partyId: hostPartyId, reply: "no" }))).toEqual({ ok: true, changed: 1 });
    const now = await peopleOf(planId);
    expect(now.find((person) => person.id === rob.id)?.rsvpStatus).toBe("no");
    expect(now.find((person) => person.id === lydiaPersonId)?.rsvpStatus).toBe("yes");
    await t.db.delete(schema.people).where(eq(schema.people.id, rob.id));
  });

  it("marks a household as sent its link, once", async () => {
    const { party, people } = await household("The Finches", ["Mo Finch", "Di Finch"]);
    await t.db.update(schema.people).set({ rsvpStatus: "yes" }).where(eq(schema.people.id, people[1].id));
    expect(await markInvited(null, form({ planId, partyId: party.id }))).toEqual({ ok: true, changed: 1 });
    const now = (await peopleOf(planId)).filter((person) => person.partyId === party.id);
    expect(now.map((person) => person.rsvpStatus).sort()).toEqual(["invited", "yes"]);
    expect(await markInvited(null, form({ planId, partyId: party.id }))).toEqual({ ok: true, changed: 0 });
  });

  it("refuses an answer that is not one, another plan's people and another account's plan", async () => {
    expect(await recordReply(null, form({ planId, personId: lydiaPersonId, reply: "definitely" }))).toMatchObject({ ok: false, error: "Choose one of the answers." });
    expect(await recordReply(null, form({ planId, personId: otherPersonId, reply: "no" }))).toMatchObject({ ok: false, error: "That person is no longer part of this plan." });
    expect(await recordReply(null, form({ planId, partyId: otherPartyId, reply: "no" }))).toMatchObject({ ok: false });
    expect(await markInvited(null, form({ planId, partyId: otherPartyId }))).toMatchObject({ ok: false });
    await expect(recordReply(null, form({ planId: otherPlanId, personId: otherPersonId, reply: "no" }))).rejects.toThrow("NOT_FOUND");
    await expect(markInvited(null, form({ planId: otherPlanId, partyId: otherPartyId }))).rejects.toThrow("NOT_FOUND");
    expect((await peopleOf(otherPlanId))[0].rsvpStatus).toBe("not_invited");
  });
});

describe("newHouseholdLink", () => {
  it("replaces the household's token, so the old link stops working", async () => {
    const { party } = await household("The Wrens", ["Al Wren"]);
    const result = await newHouseholdLink(null, form({ planId, partyId: party.id }));
    expect(result).toEqual({ ok: true, partyId: party.id });
    const after = (await partiesOf(planId)).find((row) => row.id === party.id)!;
    expect(after.guestToken).not.toBe(party.guestToken);
    expect(isToken(after.guestToken)).toBe(true);
  });

  it("refuses another plan's household and another account's plan", async () => {
    const before = (await partiesOf(otherPlanId))[0].guestToken;
    expect(await newHouseholdLink(null, form({ planId, partyId: otherPartyId }))).toMatchObject({ ok: false });
    await expect(newHouseholdLink(null, form({ planId: otherPlanId, partyId: otherPartyId }))).rejects.toThrow("NOT_FOUND");
    expect((await partiesOf(otherPlanId))[0].guestToken).toBe(before);
  });
});

describe("removing", () => {
  it("removes a person, with their mentions, and the household of one with them", async () => {
    const { party, people } = await household("Uma", ["Uma Park"]);
    const details = parseBookingDetails("lodging", { lodgingType: "rental", propertyName: "Lakeside house", rooms: [{ label: "Loft", personIds: [people[0].id] }] });
    if (!details.ok) throw new Error(details.error);
    const [stay] = await t.db
      .insert(schema.bookings)
      .values({ planId, kind: "lodging", status: "booked", title: "Lakeside house", personIds: [people[0].id, lydiaPersonId], details: details.details })
      .returning();

    await expect(removePersonFromPlan(null, form({ planId, personId: people[0].id }))).rejects.toThrow(`REDIRECT /plans/${planId}/people`);
    expect((await peopleOf(planId)).some((person) => person.id === people[0].id)).toBe(false);
    expect((await partiesOf(planId)).some((row) => row.id === party.id)).toBe(false);
    const [after] = await t.db.select().from(schema.bookings).where(eq(schema.bookings.id, stay.id));
    expect(after.personIds).toEqual([lydiaPersonId]);
    expect(after.details).toMatchObject({ rooms: [{ label: "Loft", personIds: [] }] });
  });

  it("keeps a household that still has someone in it", async () => {
    const { party, people } = await household("The Stones", ["Vi Stone", "Cy Stone"]);
    await expect(removePersonFromPlan(null, form({ planId, personId: people[0].id }))).rejects.toThrow("REDIRECT");
    expect((await partiesOf(planId)).some((row) => row.id === party.id)).toBe(true);
    expect((await peopleOf(planId)).filter((person) => person.partyId === party.id).map((person) => person.name)).toEqual(["Cy Stone"]);
  });

  it("will not remove the person planning, or someone with payments recorded", async () => {
    expect(await removePersonFromPlan(null, form({ planId, personId: lydiaPersonId }))).toMatchObject({ ok: false, error: "That’s you. The person planning stays on the list." });
    const { people } = await household("Wes", ["Wes Dale"]);
    await t.db.insert(schema.expenses).values({ planId, date: "2026-12-01", merchant: "Dockside Pizza", category: "meals", amount: 4200, currency: "USD", paidByPersonId: people[0].id, split: { method: "none", parts: [] } });
    expect(await removePersonFromPlan(null, form({ planId, personId: people[0].id }))).toMatchObject({ ok: false, error: "Wes has payments recorded in Money. Sort those out there first." });
    expect((await peopleOf(planId)).some((person) => person.id === people[0].id)).toBe(true);
  });

  it("removes a household with its people and how it arrives", async () => {
    const { party, people } = await household("The Yorks", ["Xan York", "Zed York"]);
    await t.db.insert(schema.arrivals).values({ planId, partyId: party.id, direction: "arrival", mode: "drive" });
    await expect(removeHousehold(null, form({ planId, partyId: party.id }))).rejects.toThrow(`REDIRECT /plans/${planId}/people`);
    expect((await partiesOf(planId)).some((row) => row.id === party.id)).toBe(false);
    const ids = people.map((person) => person.id);
    expect((await peopleOf(planId)).some((person) => ids.includes(person.id))).toBe(false);
    expect((await arrivalsOf(planId)).some((arrival) => arrival.partyId === party.id)).toBe(false);
  });

  it("removes nobody from a household when one of them has payments recorded, or when it is the organizer's", async () => {
    const { party, people } = await household("The Abbots", ["Flo Abbot", "Gus Abbot"]);
    await t.db.insert(schema.expenses).values({ planId, date: "2026-12-01", merchant: "Grocer", category: "meals", amount: 900, currency: "USD", split: { method: "equal", parts: [{ personId: people[1].id }] } });
    expect(await removeHousehold(null, form({ planId, partyId: party.id }))).toMatchObject({ ok: false, error: "Gus has payments recorded in Money. Sort those out there first." });
    expect((await peopleOf(planId)).filter((person) => person.partyId === party.id)).toHaveLength(2);
    expect(await removeHousehold(null, form({ planId, partyId: hostPartyId }))).toMatchObject({ ok: false, error: "You’re in this household. The person planning stays on the list." });
  });

  it("refuses another plan's people and another account's plan", async () => {
    expect(await removePersonFromPlan(null, form({ planId, personId: otherPersonId }))).toMatchObject({ ok: false, error: "That person is no longer part of this plan." });
    expect(await removeHousehold(null, form({ planId, partyId: otherPartyId }))).toMatchObject({ ok: false });
    await expect(removePersonFromPlan(null, form({ planId: otherPlanId, personId: otherPersonId }))).rejects.toThrow("NOT_FOUND");
    await expect(removeHousehold(null, form({ planId: otherPlanId, partyId: otherPartyId }))).rejects.toThrow("NOT_FOUND");
    expect(await peopleOf(otherPlanId)).toHaveLength(1);
    expect(await partiesOf(otherPlanId)).toHaveLength(1);
  });
});

describe("arrivals typed in by hand", () => {
  it("saves 'driving, about 4 PM' at the plan's place, and changes it on a second save", async () => {
    const { party } = await household("The Dales", ["Ruth Dale", "Hal Dale"]);
    const first = await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "drive", date: "2026-12-19", time: "16:00", from: "Atlanta" }));
    expect(first).toMatchObject({ ok: true });
    const [row] = (await arrivalsOf(planId)).filter((arrival) => arrival.partyId === party.id);
    // 4 PM in Orlando is 21:00 UTC in December.
    expect(row).toMatchObject({ mode: "drive", direction: "arrival", fromLabel: "Atlanta", tz: "America/New_York", source: "organizer", rideNeed: "unknown", personIds: [] });
    expect(row.scheduledAt?.toISOString()).toBe("2026-12-19T21:00:00.000Z");

    const second = await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "flight", date: "2026-12-19", time: "18:50", flight: "as1054", from: "Seattle", rideNeed: "needs_ride" }));
    expect(second).toMatchObject({ ok: true, arrivalId: row.id });
    const rows = (await arrivalsOf(planId)).filter((arrival) => arrival.partyId === party.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ mode: "flight", carrier: "AS", number: "1054", fromLabel: "Seattle", rideNeed: "needs_ride" });
  });

  it("keeps the way home apart from the way there, and 'already there' needs no time or ride", async () => {
    const { party } = await household("The Elms", ["Kit Elm"]);
    await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "local", date: "2026-12-19", time: "10:00" }));
    await saveArrival(null, form({ planId, partyId: party.id, direction: "departure", mode: "other", date: "2026-12-27", time: "09:30" }));
    const rows = (await arrivalsOf(planId)).filter((arrival) => arrival.partyId === party.id);
    expect(rows.find((row) => row.direction === "arrival")).toMatchObject({ mode: "local", scheduledAt: null, tz: null, rideNeed: "not_needed" });
    expect(rows.find((row) => row.direction === "departure")?.scheduledAt?.toISOString()).toBe("2026-12-27T14:30:00.000Z");
  });

  it("leaves a flight on record as the truth: only the ride answer is saved", async () => {
    const { party } = await household("The Firs", ["Jo Fir"]);
    const details = parseBookingDetails("flight", { tripType: "one_way", segments: [] });
    if (!details.ok) throw new Error(details.error);
    const [flight] = await t.db.insert(schema.bookings).values({ planId, kind: "flight", status: "booked", title: "A flight", details: details.details }).returning();
    const [linked] = await t.db.insert(schema.arrivals).values({ planId, partyId: party.id, direction: "arrival", mode: "flight", bookingId: flight.id, segmentIndex: 0, rideNeed: "rental_car" }).returning();

    // "No ride needed" says the same as "renting a car": the finer answer stays.
    await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "drive", date: "2026-12-20", time: "09:00", rideNeed: "not_needed" }));
    let [row] = await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.id, linked.id));
    expect(row).toMatchObject({ mode: "flight", bookingId: flight.id, scheduledAt: null, rideNeed: "rental_car" });

    await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "flight", rideNeed: "needs_ride" }));
    [row] = await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.id, linked.id));
    expect(row).toMatchObject({ mode: "flight", bookingId: flight.id, rideNeed: "needs_ride" });

    expect(await removeArrival(null, form({ planId, arrivalId: linked.id }))).toMatchObject({ ok: false, error: "This comes from a flight you saved. Change the flight in Flights." });
  });

  it("says what is wrong: no way of travelling, a time with no day, a day that is not one", async () => {
    const { party } = await household("The Gales", ["Ty Gale"]);
    const base = { planId, partyId: party.id, direction: "arrival" };
    expect(await saveArrival(null, form({ ...base, mode: "" }))).toMatchObject({ ok: false, fieldErrors: { mode: ["Choose how they are travelling"] } });
    expect(await saveArrival(null, form({ ...base, mode: "drive", time: "16:00" }))).toMatchObject({ ok: false, fieldErrors: { date: ["Choose the day too"] }, values: { time: "16:00" } });
    expect(await saveArrival(null, form({ ...base, mode: "drive", date: "2026-02-31" }))).toMatchObject({ ok: false, fieldErrors: { date: ["Choose a real day"] } });
    expect((await arrivalsOf(planId)).some((arrival) => arrival.partyId === party.id)).toBe(false);
  });

  it("marks where they have got to on the day, and takes the mark back", async () => {
    const { party } = await household("The Hales", ["Em Hale"]);
    const saved = await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "flight", date: "2026-12-19", time: "15:05" }));
    if (!saved.ok) throw new Error(saved.error);
    expect(await markArrival(null, form({ planId, arrivalId: saved.arrivalId, status: "landed" }))).toEqual({ ok: true });
    let [row] = await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.id, saved.arrivalId));
    expect(row).toMatchObject({ status: "landed", statusBy: "Lydia" });
    expect(row.statusAt).toBeInstanceOf(Date);
    expect(await markArrival(null, form({ planId, arrivalId: saved.arrivalId, status: "scheduled" }))).toEqual({ ok: true });
    [row] = await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.id, saved.arrivalId));
    expect(row).toMatchObject({ status: "scheduled", statusAt: null, statusBy: null });
    expect(await markArrival(null, form({ planId, arrivalId: saved.arrivalId, status: "teleported" }))).toMatchObject({ ok: false });

    expect(await removeArrival(null, form({ planId, arrivalId: saved.arrivalId }))).toEqual({ ok: true });
    expect(await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.id, saved.arrivalId))).toHaveLength(0);
  });

  it("refuses another plan's household or arrival, and another account's plan", async () => {
    const [theirs] = await t.db.insert(schema.arrivals).values({ planId: otherPlanId, partyId: otherPartyId, direction: "arrival", mode: "drive" }).returning();
    const fields = { direction: "arrival", mode: "drive", date: "2026-12-19", time: "16:00" };

    expect(await saveArrival(null, form({ planId, partyId: otherPartyId, ...fields }))).toMatchObject({ ok: false, error: "That household is no longer part of this plan." });
    expect(await removeArrival(null, form({ planId, arrivalId: theirs.id }))).toMatchObject({ ok: false, error: "That is no longer on the list." });
    expect(await markArrival(null, form({ planId, arrivalId: theirs.id, status: "arrived" }))).toMatchObject({ ok: false });

    await expect(saveArrival(null, form({ planId: otherPlanId, partyId: otherPartyId, ...fields }))).rejects.toThrow("NOT_FOUND");
    await expect(removeArrival(null, form({ planId: otherPlanId, arrivalId: theirs.id }))).rejects.toThrow("NOT_FOUND");
    await expect(markArrival(null, form({ planId: otherPlanId, arrivalId: theirs.id, status: "arrived" }))).rejects.toThrow("NOT_FOUND");

    const [after] = await t.db.select().from(schema.arrivals).where(and(eq(schema.arrivals.id, theirs.id), eq(schema.arrivals.planId, otherPlanId)));
    expect(after).toMatchObject({ mode: "drive", status: "unknown", scheduledAt: null });
  });

  it("lets the stranger do all of it to their own plan", async () => {
    currentUser.id = strangerId;
    expect(await recordReply(null, form({ planId: otherPlanId, personId: otherPersonId, reply: "yes" }))).toEqual({ ok: true, changed: 1 });
    await expect(recordReply(null, form({ planId, personId: lydiaPersonId, reply: "no" }))).rejects.toThrow("NOT_FOUND");
  });
});

describe("a pasted list of attendees (T9, T10)", () => {
  let workPlanId: string;
  beforeAll(async () => {
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: lydiaId, template: "work", workMode: "event", title: "Q1 Kickoff", origin: home, destination: orlando, tz: orlando.tz, startDate: "2027-01-12", endDate: "2027-01-15" })
      .returning();
    workPlanId = plan.id;
    const [mine] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "Lydia Hartley", sortOrder: 0 }).returning();
    await t.db.insert(schema.people).values({ planId: plan.id, partyId: mine.id, name: "Lydia Hartley", role: "organizer", rsvpStatus: "yes" });
  });

  it("makes each line a person on their own, with their own link, on a work plan", async () => {
    const names = ["محمد بن عبد الله الهاشمي", "Priya Shah", "Marcus Lee", "Dana Okafor <dana@example.com>"];
    const result = await addPeople(null, form({ planId: workPlanId, names: names.join("\n") }));
    expect(result).toMatchObject({ ok: true, made: 4, added: ["محمد بن عبد الله الهاشمي", "Priya Shah", "Marcus Lee", "Dana Okafor"] });
    const parties = (await partiesOf(workPlanId)).filter((party) => party.name !== "Lydia Hartley");
    // Four people, four of their own: never one team named after the first.
    expect(parties.map((party) => party.name).sort()).toEqual(["Dana Okafor", "Marcus Lee", "Priya Shah", "محمد بن عبد الله الهاشمي"].sort());
    expect(new Set(parties.map((party) => party.guestToken)).size).toBe(4);
    const people = (await peopleOf(workPlanId)).filter((person) => person.role !== "organizer");
    expect(new Set(people.map((person) => person.partyId)).size).toBe(4);
    for (const person of people) expect(parties.find((party) => party.id === person.partyId)?.name).toBe(person.name);
    expect(people.find((person) => person.name === "Dana Okafor")?.email).toBe("dana@example.com");
  });

  it("makes one team of them when she says they travel together", async () => {
    const result = await addPeople(null, form({ planId: workPlanId, names: "Jules Martin\nKenji Sato\nWen Li", together: "1", suggestedName: "Jules, Kenji and Wen" }));
    expect(result).toMatchObject({ ok: true, made: 1, partyName: "Jules, Kenji and Wen" });
    if (!result.ok) return;
    const team = (await peopleOf(workPlanId)).filter((person) => person.partyId === result.partyId);
    expect(team.map((person) => person.name).sort()).toEqual(["Jules Martin", "Kenji Sato", "Wen Li"]);
  });

  it("keeps a line one person whatever punctuation is in it, and turns “Last, First” round", async () => {
    const result = await addPeople(null, form({ planId: workPlanId, names: 'Robert"); DROP TABLE people;--\nHaddad, Omar\nJohn Smith, Jr.' }));
    expect(result).toMatchObject({ ok: true, made: 3, added: ['Robert"); DROP TABLE people;--', "Omar Haddad", "John Smith Jr."] });
  });

  it("keeps the names typed together as one household at a family get-together, under the name the form promised", async () => {
    const result = await addPeople(null, form({ planId, names: "Bernadette Roy\nD’Arcy Roy\nMaxine Vale\nLydia Hartley", suggestedName: "Bernadette’s household" }));
    // Lydia is already on the list: three are added, and the name is the one that was promised.
    expect(result).toMatchObject({ ok: true, made: 1, partyName: "Bernadette’s household", added: ["Bernadette Roy", "D’Arcy Roy", "Maxine Vale"], skipped: ["Lydia Hartley"] });
  });

  it("never names a household after an emoji (F30)", async () => {
    const result = await addPeople(null, form({ planId, names: "Grandma June 🎂" }));
    expect(result).toMatchObject({ ok: true, partyName: "Grandma June", added: ["Grandma June 🎂"] });
    const pair = await addPeople(null, form({ planId, names: "Mia Kowalski 🦄\nSam Kowalski ⚽" }));
    expect(pair).toMatchObject({ ok: true, partyName: "Kowalski household" });
  });

  it("counts someone added to her own household as coming with her: nobody to send a link to (F30)", async () => {
    const result = await addPeople(null, form({ planId, partyId: hostPartyId, names: "Mia Hartley\nSam Hartley" }));
    expect(result).toMatchObject({ ok: true, made: 0 });
    const kids = (await peopleOf(planId)).filter((person) => person.name === "Mia Hartley" || person.name === "Sam Hartley");
    expect(kids.map((person) => [person.rsvpStatus, person.rsvpVia])).toEqual([["yes", "organizer"], ["yes", "organizer"]]);
  });
});

describe("a travel day far from the trip (F17)", () => {
  it("is refused with the trip's own dates, and a day just before or after is fine", async () => {
    const { party } = await household("The Álvarez household", ["Inés Álvarez", "Leo Álvarez"], "yes");
    const tooEarly = await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "flight", date: "2026-11-01", time: "15:40", flight: "", from: "", rideNeed: "" }));
    expect(tooEarly).toMatchObject({ ok: false, error: "That’s a long way from the trip (Dec 19–27). Check the day.", fieldErrors: { date: [expect.any(String)] } });
    expect((await arrivalsOf(planId)).filter((arrival) => arrival.partyId === party.id)).toEqual([]);
    expect(await saveArrival(null, form({ planId, partyId: party.id, direction: "departure", mode: "drive", date: "2027-03-01", time: "", flight: "", from: "", rideNeed: "" }))).toMatchObject({ ok: false });
    expect(await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "drive", date: "2026-12-17", time: "16:00", flight: "", from: "", rideNeed: "" }))).toMatchObject({ ok: true });
  });
});

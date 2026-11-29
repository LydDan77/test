import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const currentUser = { id: "", name: "Lydia Hartley" };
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
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { planViewFrom } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { findGuestByToken } from "@/lib/guest";
import { markInvited, newHouseholdLink, recordReply, saveArrival } from "./actions";
import { householdMessage, peopleModel, rideShape, showsRide, sourceWords, travelLine, travelWords, type PeopleView } from "./model";

// The example plan every account starts with, 23 days before it begins: nine people in three
// households, seven coming, two (Dana and Chris) with the link and no reply, and all nine on
// flights that are on record.
const NOW = new Date("2026-11-26T21:30:00Z");
const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const ORIGIN = "https://etoile.test";

let t: TestDb;
let lydia: SessionUser;
let planId: string;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function viewAt(now: Date = NOW): Promise<PeopleView> {
  const data = await findPlanData(lydia, planId);
  if (!data) throw new Error("The example plan is gone");
  return planViewFrom(data, lydia, { now, include: ["people", "sharePage"] });
}

beforeAll(async () => {
  t = await createTestDb();
  const [row] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia Hartley", passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  const { passwordHash: _hash, ...user } = row as User;
  void _hash;
  lydia = user;
  currentUser.id = user.id;
  const seeded = await seedExamplePlan(lydia, { now: NOW });
  planId = seeded.planId!;
});
afterAll(() => t.close());

describe("the example plan's list", () => {
  it("opens with the count and who has not replied, and one thing to do about it", async () => {
    const model = peopleModel(await viewAt());
    expect(model.people).toHaveLength(9);
    expect(model.sentence.title).toBe("7 of 9 are coming.");
    expect(model.sentence.lead).toMatch(/^(Chris and Dana|Dana and Chris) haven’t replied\.$/);
    expect(model.people.filter((person) => person.status.label === "Coming")).toHaveLength(7);
    expect(model.people.filter((person) => person.waiting).map((person) => person.first).sort()).toEqual(["Chris", "Dana"]);
    expect(model.action).toMatchObject({ icon: "nudge", href: `/plans/${planId}/people/send` });
    expect(model.action?.label).toMatch(/^Nudge (Chris and Dana|Dana and Chris)$/);
    expect(model.justYou).toBe(false);
    expect(model.pageIsLive).toBe(true);
  });

  it("lists three households, the organizer first in hers, each person with a word and a shape", async () => {
    const model = peopleModel(await viewAt());
    expect(model.households.map((household) => [household.name, household.people.length, household.send])).toEqual([
      ["The Minneapolis Hartleys", 5, "done"],
      ["The Seattle Hartleys", 2, "done"],
      ["Dana and Chris", 2, "nudge"],
    ]);
    expect(model.households[0].sub).toBe("From Minneapolis · 5 of 5 coming");
    expect(model.households[0].people[0]).toMatchObject({ name: "Lydia Hartley", you: true, status: { label: "Coming", shape: "done" } });
    expect(model.households[0].people.filter((person) => person.sub === "Child")).toHaveLength(3);
    expect(model.households[2].people.every((person) => person.status.shape === "wait" && person.status.label === "No reply yet")).toBe(true);
    expect(model.households.every((household) => !household.solo)).toBe(true);
    // Everyone has a tint, and a place to go.
    expect(model.people.every((person) => person.href === `/plans/${planId}/people/${person.personId}`)).toBe(true);
  });

  it("writes the household's message around its own link: a nudge once they have it", async () => {
    const view = await viewAt();
    const model = peopleModel(view);
    const waiting = model.households[2];
    const message = householdMessage(view, waiting, ORIGIN)!;
    expect(message.kind).toBe("nudge");
    expect(message.url).toMatch(new RegExp(`^${ORIGIN}/hartley-christmas[a-z0-9-]*/g/[A-Za-z0-9_-]{43}$`));
    expect(message.text).toContain("a quick nudge about Hartley Family Christmas");
    expect(message.text.endsWith(`\n${message.url}`)).toBe(true);
    // A household that has replied still has its link, with the first message's words.
    expect(householdMessage(view, model.households[1], ORIGIN)).toMatchObject({ kind: "invite" });
  });

  it("puts the arrivals in the order they land, each with its flight and its ride", async () => {
    const view = await viewAt();
    const rows = view.people.board.arrivals.rows;
    expect(rows.map((row) => [row.who, travelLine(row)])).toEqual([
      ["The Minneapolis Hartleys (5)", "DL 1482 from MSP"],
      ["Dana and Chris (2)", "UA 2041 from PDX, changing at DEN"],
      ["The Seattle Hartleys (2)", "AS 1054 from SEA"],
    ]);
    // The example's one airport run is settled: Rob drives it.
    expect(rows.map((row) => [showsRide(row), rideShape(row), row.ride.label])).toEqual([
      [true, "done", "Renting a car"],
      [true, "done", "Rob is driving"],
      [true, "done", "Rob is driving"],
    ]);
    // The same run while it is only planned, with nobody named to drive: under way, not done.
    const planned = planViewFrom(
      {
        ...view.data,
        bookings: view.data.bookings.map((booking) => (booking.details.kind === "ride" ? { ...booking, status: "planned" as const, details: { ...booking.details, driverPersonId: undefined } } : booking)),
        arrivals: view.data.arrivals.map((arrival) => (arrival.direction === "arrival" ? { ...arrival, driverPersonId: null } : arrival)),
      },
      lydia,
      { now: NOW, include: ["people", "sharePage"] },
    );
    expect(planned.people.board.arrivals.rows.map((row) => [rideShape(row), row.ride.label])).toEqual([
      ["done", "Renting a car"],
      ["going", "Pickup planned"],
      ["going", "Pickup planned"],
    ]);
    // A flight on record needs no "where this came from".
    expect(rows.map(sourceWords)).toEqual([null, null, null]);
    expect(view.people.board.departures.rows.map((row) => travelLine(row))).toEqual(["AS 1055 to SEA", "DL 1483 to MSP", "UA 1138 to PDX, changing at DEN"]);
  });

  it("says each person's travel in plain words", async () => {
    const view = await viewAt();
    const ruth = view.people.travel.rows.find((row) => row.name === "Ruth Hartley")!;
    expect(travelWords(ruth)).toBe("Arrives AS 1054, Sat 6:50 PM. Staying: Lakeside house, 8 nights. Leaves AS 1055, Sun 8:15 AM.");
    expect(travelWords({ ...ruth, overall: { value: "not_coming", label: "Not coming" } })).toBeNull();
    const nothing = { ...ruth, arrival: { missing: true, label: "Missing", row: null }, departure: { missing: true, label: "Missing", row: null }, lodging: { missing: true, label: "Missing", stay: null } };
    expect(travelWords(nothing)).toBe("No travel or stay yet.");
    expect(travelWords({ ...nothing, lodging: ruth.lodging })).toBe("No arrival yet. Staying: Lakeside house, 8 nights. No trip home yet.");
  });
});

describe("what changes the list", () => {
  it("a reply recorded for the household changes the sentence and the button", async () => {
    const before = peopleModel(await viewAt());
    const party = before.households[2];
    expect(await recordReply(null, form({ planId, partyId: party.partyId, reply: "yes" }))).toEqual({ ok: true, changed: 2 });
    const after = peopleModel(await viewAt());
    expect(after.sentence).toEqual({ title: "All 9 are coming.", lead: "Everyone has replied." });
    expect(after.households[2].send).toBe("done");
    // Nothing left to ask anyone, and everyone has a way there.
    expect(after.action).toBeNull();
    await recordReply(null, form({ planId, partyId: party.partyId, reply: "none" }));
    expect(peopleModel(await viewAt()).sentence.title).toBe("7 of 9 are coming.");
  });

  it("stops asking for replies once the trip is over", async () => {
    const after = peopleModel(await viewAt(new Date("2027-01-05T18:00:00Z")));
    expect(after.over).toBe(true);
    expect(after.action).toBeNull();
    expect(after.sentence).toEqual({ title: "7 of 9 said yes.", lead: "This one is over. The list stays here as it was." });
  });

  it("a household added without travel is asked for its link first, then for how it arrives", async () => {
    const [party] = await t.db.insert(schema.parties).values({ planId, name: "Megan Cole", sortOrder: 9 }).returning();
    const [megan] = await t.db.insert(schema.people).values({ planId, partyId: party.id, name: "Megan Cole" }).returning();

    let view = await viewAt();
    let model = peopleModel(view);
    const household = model.households.find((entry) => entry.partyId === party.id)!;
    expect(household).toMatchObject({ solo: true, send: "invite", sendLine: "Not sent yet", href: `/plans/${planId}/people/${megan.id}` });
    expect(householdMessage(view, household, ORIGIN)).toMatchObject({ kind: "invite", nudge: expect.stringContaining("a quick nudge") });
    expect(householdMessage(view, household, ORIGIN)?.text).toContain("Hi Megan, here’s our page for Hartley Family Christmas.");
    expect(model.sentence.lead).toMatch(/Megan hasn’t been sent the page yet\.$/);
    expect(model.action).toMatchObject({ label: "Send the page", icon: "send" });
    expect(view.people.board.arrivals.missing.map((missing) => missing.partyId)).toEqual([party.id]);

    // Copying her link counts as sending it; then a reply; then the one thing left is her way there.
    expect(await markInvited(null, form({ planId, partyId: party.id }))).toEqual({ ok: true, changed: 1 });
    expect(peopleModel(await viewAt()).households.find((entry) => entry.partyId === party.id)).toMatchObject({ send: "nudge", sendLine: "Sent. No reply yet." });
    await recordReply(null, form({ planId, personId: megan.id, reply: "yes" }));
    await recordReply(null, form({ planId, partyId: peopleModel(await viewAt()).households[2].partyId, reply: "yes" }));
    model = peopleModel(await viewAt());
    expect(model.action).toEqual({ label: "Add how Megan arrives", href: `/plans/${planId}/people/arrive/${party.id}`, icon: "arrive" });

    // Typed in by hand, it takes its place on the board by its time, and says where it came from.
    expect(await saveArrival(null, form({ planId, partyId: party.id, direction: "arrival", mode: "drive", date: "2026-12-19", time: "14:00", from: "Tampa" }))).toMatchObject({ ok: true });
    view = await viewAt();
    const rows = view.people.board.arrivals.rows;
    expect(rows[0]).toMatchObject({ who: "Megan", timeText: "About 2:00 PM" });
    expect(travelLine(rows[0])).toBe("Driving from Tampa");
    expect(sourceWords(rows[0])).toBe("You added this");
    expect(showsRide(rows[0])).toBe(false);
    expect(peopleModel(view).action?.icon).not.toBe("arrive");
  });
});

describe("a household's link", () => {
  it("opens the plan's page for that household, until a new link replaces it", async () => {
    const view = await viewAt();
    const household = peopleModel(view).households[1];
    const [site] = await t.db.select().from(schema.sites).where(eq(schema.sites.planId, planId));
    const token = (path: string | null) => path!.split("/g/")[1];
    const old = token(household.linkPath);

    expect(await findGuestByToken(site.slug, old)).toMatchObject({ party: { id: household.partyId, name: "The Seattle Hartleys" } });

    expect(await newHouseholdLink(null, form({ planId, partyId: household.partyId }))).toMatchObject({ ok: true });
    const fresh = token(peopleModel(await viewAt()).households[1].linkPath);
    expect(fresh).not.toBe(old);
    // The old link has stopped working; the new one opens the same household's page.
    expect(await findGuestByToken(site.slug, old)).toBeNull();
    expect(await findGuestByToken(site.slug, fresh)).toMatchObject({ party: { id: household.partyId } });
  });
});

describe("a reply typed on the page under a name (S1)", () => {
  it("shows as not confirmed, with why, until she records the same reply herself", async () => {
    const before = peopleModel(await viewAt());
    const dana = before.people.find((person) => person.first === "Dana")!;
    await t.db.update(schema.people).set({ rsvpStatus: "yes", rsvpVia: "site_form", rsvpAt: NOW, needsHostConfirmation: true }).where(eq(schema.people.id, dana.personId));
    const model = peopleModel(await viewAt());
    expect(model.people.find((person) => person.personId === dana.personId)).toMatchObject({ unconfirmed: true, status: { label: "Coming, not confirmed", shape: "going" }, sub: "Typed on the page under this name, without their own link." });
    expect(model.people.filter((person) => person.unconfirmed)).toHaveLength(1);
    // She records it herself: confirmed.
    expect(await recordReply(null, form({ planId, personId: dana.personId, reply: "yes" }))).toMatchObject({ ok: true });
    expect(peopleModel(await viewAt()).people.find((person) => person.personId === dana.personId)).toMatchObject({ unconfirmed: false, status: { label: "Coming" } });
    await t.db.update(schema.people).set({ rsvpStatus: "invited", rsvpVia: null, rsvpAt: null }).where(eq(schema.people.id, dana.personId));
  });
});

describe("her own household (F30)", () => {
  it("is never sent a link, and its people are not counted among those still to invite", async () => {
    const model = peopleModel(await viewAt());
    const hers = model.households.find((household) => household.yours)!;
    expect(hers.people.some((person) => person.you)).toBe(true);
    expect(hers).toMatchObject({ send: "done", sendLine: "Your own household" });
    expect(model.households.filter((household) => household.yours)).toHaveLength(1);
    // A child added to it without a reply does not turn the screen's one button into "Send the page".
    const [kid] = await t.db.insert(schema.people).values({ planId, partyId: hers.partyId, name: "Mia Hartley", ageGroup: "child", rsvpStatus: "not_invited" }).returning();
    const after = peopleModel(await viewAt());
    expect(after.action?.icon).toBe("nudge");
    expect(after.households.find((household) => household.yours)).toMatchObject({ send: "done" });
    await t.db.delete(schema.people).where(eq(schema.people.id, kid.id));
  });
});

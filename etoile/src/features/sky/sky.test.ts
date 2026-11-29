// Your sky, the keepsake and the week after a trip: what is kept, who may have the picture,
// and what Heads up says afterwards. Driven through the trip every account's example is made
// from ("Hartley Family Christmas": nine invited, seven said yes), as a plan of her own, on a
// private database. The made-up example itself is never kept (decision 1): see "what is never
// kept", below.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), refresh: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

// The moment a request believes it is (outside production a cookie can say so): each test sets it.
const request: { now: Date | null } = { now: null };
vi.mock("@/lib/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request")>()),
  requestNow: async () => request.now ?? new Date(),
}));

import { eq } from "drizzle-orm";
import { keepsakeSvg, moonCorner } from "@/components/sky/keepsake-image";
import { schema } from "@/db";
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { dismissHeadsUp, markHeadsUpDone, muteHeadsUpKind, restoreHeadsUp, unmuteHeadsUpKind } from "@/features/heads-up/actions";
import { loadHeadsUp, loadHeadsUpPage } from "@/features/heads-up/queries";
import { loadKeptTrips } from "@/features/home/kept";
import { findExamplePlan, findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { planViewFrom } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { PRESETS, layoutConstellation } from "@/lib/constellation";
import { emptyBookingDetails } from "@/lib/domain";
import { HTTP_DEFAULTS } from "@/lib/intel/http";
import { seg } from "@/lib/people/testing";
import { stubFetch } from "@/lib/intel/providers/test-support";
import { saveWhoWasThere } from "./actions";
import { AFTER_PARTS, KEPT_BUCKET, KEPT_RULE, afterTrip, inYourSky, keepsakeFrom, keptFrom, keptNote, keptNoteKey, nightWords, pictureOf, sendWords, skyFact, somethingWasDone, whereLine, whoWasThere } from "./keep";
import { loadKeepsake, loadYourSky } from "./queries";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const SEEDED = new Date("2026-11-26T21:30:00Z"); // the example starts Dec 19 and ends Dec 27
const BEFORE = SEEDED;
const DURING = new Date("2026-12-22T18:00:00Z");
const AFTER = new Date("2026-12-29T18:00:00Z"); // two days after its last day
const LATER = new Date("2027-01-20T18:00:00Z"); // long after the wrap-up week
const original = { ...HTTP_DEFAULTS };

let t: TestDb;
let lydia: SessionUser;
let other: SessionUser;
let planId: string;

const currentUser: { id: string | null } = { id: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => {
    if (!currentUser.id) throw new Error("REDIRECT /sign-in");
    return { id: currentUser.id };
  },
}));

async function addUser(email: string, name: string): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  const { passwordHash: _hash, ...user } = row as User;
  void _hash;
  return user;
}

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

async function viewAt(now: Date) {
  const data = await findPlanData(lydia, planId);
  if (!data) throw new Error("the example plan is missing");
  return planViewFrom(data, lydia, { now, include: AFTER_PARTS });
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  other = await addUser("someone@example.com", "Someone Else");
  planId = await seedAsHerOwn();
});

/** The seeded trip, as a plan of her own: the example itself is never kept, so these tests make it hers. */
async function seedAsHerOwn(): Promise<string> {
  await seedExamplePlan(lydia, { now: SEEDED });
  const id = (await findExamplePlan(lydia))!.id;
  await t.db.update(schema.plans).set({ isExample: false }).where(eq(schema.plans.id, id));
  return id;
}
afterAll(() => t.close());
beforeEach(async () => {
  currentUser.id = lydia.id;
  await t.db.delete(schema.signalCache);
  await t.db.delete(schema.briefingStates);
  HTTP_DEFAULTS.retries = 0;
  HTTP_DEFAULTS.retryDelayMs = 0;
  // No network: every outside source is down. The plans' own facts remain.
  stubFetch(() => "network-error");
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
});

describe("what is kept", () => {
  it("nothing before the trip is over", async () => {
    expect(keptFrom(await viewAt(BEFORE))).toBeNull();
    expect(keptFrom(await viewAt(DURING))).toBeNull();
    expect(keepsakeFrom(await viewAt(DURING), lydia.home, DURING)).toBeNull();
  });

  it("a get-together is kept as its people: one star for everyone who came, named, in the plan's own slots", async () => {
    const view = await viewAt(AFTER);
    const kept = keptFrom(view)!;
    expect(kept.gathering).toBe(true);
    expect(kept.came).toBe(7);
    expect(kept.lit).toBe(7);
    expect(kept.who).toBe("Seven of us");
    expect(kept.name).toBe("Hartley Family Christmas");
    expect(kept.where).toBe("Orlando, Florida · Dec 19–27, 2026");
    expect(kept.when).toBe("December 2026");
    expect(kept.daysSinceEnd).toBe(2);
    // Nine were invited: the figure keeps nine slots, so every star stays where the trip's own figure has it.
    expect(kept.stars).toHaveLength(view.data.people.length);
    expect(kept.stars.filter((star) => star.state === "gone")).toHaveLength(2);
    // Nothing is kept hollow, and the two who never said yes are not named.
    expect(kept.stars.every((star) => star.state === "lit" || star.state === "gone")).toBe(true);
    const names = kept.stars.map((star) => star.name).filter(Boolean);
    expect(names).toHaveLength(7);
    expect(names).toContain("Lydia");
    expect(names.join(" ")).not.toMatch(/Dana|Chris/);
  });

  it("the strip, Your sky and the keepsake hold the same stars", async () => {
    const strip = await loadKeptTrips(lydia, { now: AFTER, limit: 6 });
    const sky = await loadYourSky(lydia, { now: AFTER });
    const picture = await loadKeepsake(lydia, planId, { now: AFTER });
    expect(strip.total).toBe(1);
    expect(strip.trips[0].stars).toEqual(sky.newest!.stars);
    expect(picture!.stars).toEqual(sky.newest!.stars);
    expect(sky.total).toBe(1);
    expect(sky.earlier).toEqual([]);
  });

  it("a trip of her own is kept as its things, and names nothing and nobody", async () => {
    await t.db.update(schema.plans).set({ template: "trip" }).where(eq(schema.plans.id, planId));
    try {
      const kept = keptFrom(await viewAt(AFTER))!;
      expect(kept.gathering).toBe(false);
      expect(kept.who).toBeUndefined();
      expect(kept.lit).toBeGreaterThan(0);
      expect(kept.stars.every((star) => star.name === undefined)).toBe(true);
      const picture = pictureOf(await viewAt(AFTER), lydia.home, AFTER);
      // its line of facts never counts people: only the true thing from that sky
      expect(picture.facts).toHaveLength(1);
      expect(picture.facts[0]).toMatch(/moon/i);
      expect(picture.send.offered).toBe(false);
    } finally {
      await t.db.update(schema.plans).set({ template: "family_event" }).where(eq(schema.plans.id, planId));
    }
  });

  it("a plan in which nothing was ever lit keeps nothing", async () => {
    await t.db.update(schema.people).set({ rsvpStatus: "invited" }).where(eq(schema.people.planId, planId));
    try {
      expect(keptFrom(await viewAt(AFTER))).toBeNull();
      expect((await loadYourSky(lydia, { now: AFTER })).newest).toBeNull();
    } finally {
      await t.db.delete(schema.people).where(eq(schema.people.planId, planId));
      await t.db.delete(schema.plans).where(eq(schema.plans.id, planId));
      planId = await seedAsHerOwn();
    }
  });
});

describe("what is never kept", () => {
  it("the made-up example: a trip that did not happen is not in her sky, on any screen, however long it is left alone (findings F3, D19)", async () => {
    const fresh = await addUser("fresh@example.com", "Lydia Hartley");
    await seedExamplePlan(fresh, { now: SEEDED });
    const example = (await findExamplePlan(fresh))!;
    for (const now of [DURING, AFTER, LATER, new Date("2027-01-24T16:00:00Z")]) {
      const sky = await loadYourSky(fresh, { now });
      expect([sky.newest, sky.earlier, sky.total, sky.after]).toEqual([null, [], 0, null]);
      // nor is it "your first one": the empty sky waits for a plan of her own
      expect(sky.coming).toBeNull();
      expect(await loadKeptTrips(fresh, { now, limit: 6 })).toEqual({ trips: [], total: 0 });
      // and Heads up never says it is in her sky
      const page = await loadHeadsUpPage(fresh, { now });
      expect(page.sections.flatMap((section) => section.items).some((item) => item.ruleId === KEPT_RULE)).toBe(false);
    }
    // Before it begins it is not what her sky is waiting for either.
    expect((await loadYourSky(fresh, { now: BEFORE })).coming).toBeNull();
    // Even read as a finished plan, the example keeps nothing.
    const data = (await findPlanData(fresh, example.id))!;
    const view = planViewFrom(data, fresh, { now: AFTER, include: AFTER_PARTS });
    const asIfOver = { ...view, plan: { ...view.plan, status: "past" as const } };
    expect(asIfOver.plan.isExample).toBe(true);
    expect(keptFrom(asIfOver)).toBeNull();
    expect(keepsakeFrom(asIfOver, fresh.home, AFTER)).toBeNull();
    expect(keptNote(asIfOver, AFTER)).toBeNull();
    expect(afterTrip(asIfOver, fresh)?.headline ?? null).toBeNull();
  });

  it("a plan in which nothing was done: the star that is lit from the start is no reason to keep it (finding T11)", async () => {
    const solo = await addUser("solo@example.com", "Maggie Torres");
    const SEATTLE = { kind: "city" as const, name: "Seattle", region: "Washington", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };
    const trip = async (title: string, expectedPeople: number) => {
      const [plan] = await t.db
        .insert(schema.plans)
        .values({ ownerId: solo.id, template: "work", workMode: "travel", title, origin: HOME, destination: SEATTLE, tz: SEATTLE.tz, startDate: "2026-12-08", endDate: "2026-12-10", expectedPeople, kindsInUse: ["flight", "lodging"] })
        .returning();
      const [party] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "Maggie Torres", origin: HOME }).returning();
      await t.db.insert(schema.people).values({ planId: plan.id, partyId: party.id, name: "Maggie Torres", role: "organizer", rsvpStatus: "yes" });
      // A place to stay is still to find: a thing left, and a hollow star.
      await t.db.insert(schema.bookings).values({ planId: plan.id, kind: "lodging", status: "needed", title: "A place to stay", details: emptyBookingDetails("lodging") });
      return plan.id;
    };
    const now = new Date("2026-12-12T18:00:00Z");
    const viewOf = async (id: string) => planViewFrom((await findPlanData(solo, id))!, solo, { now, include: AFTER_PARTS });

    // For one, with nothing booked: Who's coming is "1 of 1" from the start, and that is all.
    const empty = await trip("Work trip to Seattle", 1);
    const emptyView = await viewOf(empty);
    expect(emptyView.figure.stars.filter((star) => star.state === "lit").map((star) => star.id)).toEqual(["people"]);
    expect(somethingWasDone(emptyView)).toBe(false);
    expect(keptFrom(emptyView)).toBeNull();
    expect(keptNote(emptyView, now)).toBeNull();
    // For two, with nothing booked: the same answer, not the opposite one.
    const two = await trip("Trip to Milwaukee", 2);
    expect(keptFrom(await viewOf(two))).toBeNull();

    // One count everywhere (finding T12): neither is in her sky, on the strip or on the screen.
    expect((await loadKeptTrips(solo, { now, limit: 6 })).total).toBe(0);
    expect((await loadYourSky(solo, { now })).total).toBe(0);

    // With her flight saved, the first is kept, and says how much of it was lit, not "every star".
    await t.db.insert(schema.bookings).values({
      planId: empty,
      kind: "flight",
      status: "booked",
      title: "Flights",
      confirmationCode: "PX4T9L",
      details: { kind: "flight", tripType: "round_trip", segments: [seg("AS 23", "MSP", "2026-12-08T09:00", "SEA", "2026-12-08T11:00"), seg("AS 24", "SEA", "2026-12-10T12:00", "MSP", "2026-12-10T18:00")] },
    });
    const flown = await viewOf(empty);
    const kept = keptFrom(flown)!;
    expect(kept).not.toBeNull();
    expect(kept.lit).toBe(2);
    // The stay was never found: nothing may say that every star was lit. How many were is always true.
    const note = keptNote(flown, now)!;
    expect(note.headline).toBe("Work trip to Seattle is in your sky.");
    expect(note.detail).toBe("Two stars lit. Its constellation is kept there for good.");
    expect(note.detail).not.toMatch(/every star/i);
    // And now the count is one, in both places.
    expect((await loadKeptTrips(solo, { now, limit: 6 })).total).toBe(1);
    const sky = await loadYourSky(solo, { now });
    expect([sky.total, sky.newest?.name, sky.earlier.length]).toEqual([1, "Work trip to Seattle", 0]);
  });

  it("the kept note never claims that every star was lit: for a get-together it says who came", async () => {
    const view = await viewAt(AFTER);
    expect(keptNote(view, AFTER)?.detail).not.toMatch(/every star/i);
    const trip = { ...view, plan: { ...view.plan, template: "trip" as const } };
    expect(keptNote(trip, AFTER)?.detail).toMatch(/^(One star|[A-Z][a-z]+ stars|\d+ stars) lit\. Its constellation is kept there for good\.$/);
  });
});

describe("who was there (finding F45)", () => {
  it("after a get-together, asks about the guests who never said for sure, and nobody else", async () => {
    expect(whoWasThere(await viewAt(BEFORE))).toEqual([]);
    const unsure = whoWasThere(await viewAt(AFTER));
    expect(unsure.map((guest) => guest.name.split(" ")[0]).sort()).toEqual(["Chris", "Dana"]);
    expect(unsure.every((guest) => guest.said === "No reply")).toBe(true);
    // The picture's own data says so too, and the Heads up note asks.
    const sky = await loadYourSky(lydia, { now: AFTER });
    expect(sky.newest?.unsure.map((guest) => guest.id).sort()).toEqual(unsure.map((guest) => guest.id).sort());
    const note = keptNote(await viewAt(AFTER), AFTER)!;
    expect(note.detail).toBe("Seven of you came. Chris and Dana never said for sure: say who was there, and the picture is right.");
    expect(note.action).toEqual({ label: "Say who was there", href: `/plans/${planId}/keepsake/who`, external: false });
    // A trip of her own keeps things, not people: nothing to ask.
    const view = await viewAt(AFTER);
    expect(whoWasThere({ ...view, plan: { ...view.plan, template: "trip" } })).toEqual([]);
  });

  it("her answer puts them in the picture, or out of it, and changes nobody's own answer", async () => {
    const before = (await findPlanData(lydia, planId))!.people;
    const dana = before.find((person) => person.name.startsWith("Dana"))!;
    const chris = before.find((person) => person.name.startsWith("Chris"))!;
    const ruth = before.find((person) => person.name.startsWith("Ruth"))!;
    try {
      // The request is made the week after the trip.
      request.now = AFTER;
      // Not hers: the not-found page. A person from another plan: refused, and nothing is changed.
      currentUser.id = other.id;
      await expect(saveWhoWasThere(null, form({ planId, came: dana.id }))).rejects.toThrow("NOT_FOUND");
      currentUser.id = lydia.id;
      const elsewhere = new FormData();
      elsewhere.set("planId", planId);
      elsewhere.append("came", "nosuchperson00");
      expect(await saveWhoWasThere(null, elsewhere)).toMatchObject({ ok: false, error: "One of those people is no longer part of this plan." });
      expect((await findPlanData(lydia, planId))!.people.find((person) => person.id === dana.id)?.rsvpStatus).toBe("invited");

      // Dana was there; Chris was not. Ruth said yes herself, and is ticked by nobody: she stays a yes.
      const said = new FormData();
      said.set("planId", planId);
      said.append("came", dana.id);
      await expect(saveWhoWasThere(null, said)).rejects.toThrow("REDIRECT /you/sky");
    } finally {
      request.now = null;
    }
    try {
      const people = (await findPlanData(lydia, planId))!.people;
      expect(people.find((person) => person.id === dana.id)).toMatchObject({ rsvpStatus: "yes", rsvpVia: "organizer" });
      expect(people.find((person) => person.id === chris.id)).toMatchObject({ rsvpStatus: "no", rsvpVia: "organizer" });
      expect(people.find((person) => person.id === ruth.id)).toMatchObject({ rsvpStatus: "yes", rsvpVia: ruth.rsvpVia });
      // Eight of us now, with Dana's name in the picture, and nobody left to ask about.
      const sky = await loadYourSky(lydia, { now: AFTER });
      expect(sky.newest).toMatchObject({ came: 8, who: "Eight of us", unsure: [] });
      expect(sky.newest!.stars.map((star) => star.name).filter(Boolean)).toContain("Dana");
      expect(keptNote(await viewAt(AFTER), AFTER)).toMatchObject({ detail: "Eight of you came. You can send the family its picture from there.", action: { label: "See it in your sky", href: "/you/sky" } });
    } finally {
      await t.db.delete(schema.people).where(eq(schema.people.planId, planId));
      await t.db.delete(schema.plans).where(eq(schema.plans.id, planId));
      planId = await seedAsHerOwn();
    }
  });

  it("is not asked before the trip is over, and never for the example", async () => {
    request.now = DURING;
    try {
      expect(await saveWhoWasThere(null, form({ planId }))).toMatchObject({ ok: false, error: "This can be said once the trip is over." });
      // The example is put away from its first day: there is never anything to ask about it.
      const fresh = await addUser("fresh2@example.com", "Lydia Hartley");
      await seedExamplePlan(fresh, { now: SEEDED });
      currentUser.id = fresh.id;
      request.now = LATER;
      expect(await saveWhoWasThere(null, form({ planId: (await findExamplePlan(fresh))!.id }))).toMatchObject({ ok: false });
    } finally {
      request.now = null;
    }
  });
});

describe("the keepsake", () => {
  it("is drawn under the main night's real moon, and its line of facts says who came and one true thing from that sky", async () => {
    const keepsake = keepsakeFrom(await viewAt(AFTER), lydia.home, AFTER)!;
    // the first timed key moment in the evening: Christmas Eve dinner, Dec 24
    expect(keepsake.night.slice(0, 10)).toBe("2026-12-24");
    expect(keepsake.facts[0]).toBe("Seven of us.");
    expect(keepsake.facts[1]).toMatch(/^(A (full|nearly full|half|crescent) moon|No moon) on Christmas Eve/);
    expect(keepsake.place.name).toBe("Orlando");
    expect(keepsake.send).toEqual({ offered: true, label: "Send it to the family", note: "Everyone gets this picture, with all seven names on it." });
    expect(keepsake.line).toBe("Hartley Family Christmas. Orlando, Florida · Dec 19–27, 2026. Seven of us.");
    expect(keepsake.fileName).toBe("hartley-family-christmas.png");
  });

  it("is offered without asking only for a get-together, and its words follow the kind of plan", () => {
    expect(sendWords({ template: "family_event", workMode: null }, 9)).toMatchObject({ offered: true, label: "Send it to the family", note: "Everyone gets this picture, with all nine names on it." });
    expect(sendWords({ template: "family_event", workMode: null }, 2).note).toBe("Everyone gets this picture, with both names on it.");
    expect(sendWords({ template: "family_event", workMode: null }, 22).note).toBe("Everyone gets this picture: one star for each of the 22 of you.");
    expect(sendWords({ template: "work", workMode: "event" }, 14)).toMatchObject({ offered: false, label: "Send it to the team" });
    expect(sendWords({ template: "trip", workMode: null }, 0)).toMatchObject({ offered: false, label: "Send this picture" });
    // nothing at work says "family"
    expect(JSON.stringify(sendWords({ template: "work", workMode: "travel" }, 3))).not.toMatch(/family/i);
  });

  it("goes to its owner, and to nobody else", async () => {
    expect((await loadKeepsake(lydia, planId, { now: AFTER }))?.name).toBe("Hartley Family Christmas");
    expect(await loadKeepsake(other, planId, { now: AFTER })).toBeNull();
    expect(await loadKeepsake(lydia, "nosuchplan000", { now: AFTER })).toBeNull();
    // and the other person's sky holds nothing of hers
    const theirs = await loadYourSky(other, { now: AFTER });
    expect(theirs.newest).toBeNull();
    expect(theirs.total).toBe(0);
  });

  it("before the trip is over the picture is the picture so far", async () => {
    const soFar = await loadKeepsake(lydia, planId, { now: BEFORE });
    expect(soFar!.lit).toBe(7);
    expect(soFar!.daysSinceEnd).toBeNull();
  });

  it("never draws a star over the moon: the moon takes the corner the figure leaves clear", async () => {
    const keepsake = keepsakeFrom(await viewAt(AFTER), lydia.home, AFTER)!;
    const figure = PRESETS.keepsake;
    const top = 22 + 25.6;
    const layout = layoutConstellation({ ...figure.options, width: figure.width, height: figure.height, seed: keepsake.seed, stars: keepsake.stars });
    const x = moonCorner(layout, top) * 432;
    const y = (540 - 30) * 0.86 * 0.13;
    for (const star of layout.stars) if (star.visible) expect(Math.hypot(star.x - x, star.y + top - y) - star.r).toBeGreaterThan(20);
    // a figure with a star in each top corner keeps the drawn corner rather than jump about
    const crowded = { stars: [{ ...layout.stars[0], visible: true, x: 432 * 0.87, y: y - top }, { ...layout.stars[0], visible: true, x: 432 * 0.13, y: y - top }], names: [] };
    expect(moonCorner(crowded, top)).toBe(0.87);
    // and the picture itself is still one whole SVG
    const svg = keepsakeSvg({ place: keepsake.place, night: keepsake.night, seed: keepsake.seed, stars: keepsake.stars, name: keepsake.name, where: keepsake.where, facts: keepsake.facts });
    expect(svg).toMatch(/^<svg [^>]*width="1080" height="1350"/);
    expect(svg).toContain(">Hartley Family Christmas</text>");
    expect(svg).not.toMatch(/>(Dana|Chris)<\/text>/);
  });
});

describe("the small words", () => {
  it("gives a kept trip's dates their year, once", () => {
    expect(whereLine({ placeText: "Orlando, Florida", datesText: "Dec 19–27", startDate: "2026-12-19", endDate: "2026-12-27" })).toBe("Orlando, Florida · Dec 19–27, 2026");
    expect(whereLine({ placeText: "Lisbon, Portugal", datesText: "Dec 30, 2026 – Jan 2, 2027", startDate: "2026-12-30", endDate: "2027-01-02" })).toBe("Lisbon, Portugal · Dec 30, 2026 – Jan 2, 2027");
    expect(whereLine({ placeText: null, datesText: "Mar 3", startDate: "2026-03-03", endDate: "2026-03-03" })).toBe("Mar 3, 2026");
  });

  it("names the night", () => {
    expect(nightWords("2026-12-24", "2026-12-19")).toBe("on Christmas Eve");
    expect(nightWords("2026-07-04", "2026-07-02")).toBe("on the Fourth of July");
    expect(nightWords("2026-03-03", "2026-03-03")).toBe("on the first night");
    expect(nightWords("2026-03-05", "2026-03-03")).toBe("on Thu Mar 5");
  });

  it("says one true thing about the moon", () => {
    // Dec 24, 2026 was a full moon (Dec 23/24); Jan 18, 2026 a new moon
    expect(skyFact(new Date("2026-12-24T23:14:00Z"), "2026-12-24", "2026-12-19")).toBe("A full moon on Christmas Eve.");
    expect(skyFact(new Date("2026-01-18T23:30:00Z"), "2026-01-18", "2026-01-18")).toBe("No moon on the first night: a sky full of stars.");
  });

  it("says a trip is in her sky by its own name while that reads well", () => {
    expect(inYourSky({ title: "Christmas", template: "family_event", workMode: null })).toBe("Christmas is in your sky.");
    expect(inYourSky({ title: "Hartley Family Christmas", template: "family_event", workMode: null })).toBe("Hartley Family Christmas is in your sky.");
    expect(inYourSky({ title: "The whole extended Hartley family, three generations, Christmas in Orlando", template: "family_event", workMode: null })).toBe("The get-together is in your sky.");
    expect(inYourSky({ title: "Q1 Sales Kickoff and regional planning summit, Austin", template: "work", workMode: "event" })).toBe("The event is in your sky.");
  });
});

describe("the week after", () => {
  it("is nothing before the trip ends and nothing once the week has passed", async () => {
    expect(afterTrip(await viewAt(BEFORE), lydia)).toBeNull();
    expect(afterTrip(await viewAt(DURING), lydia)).toBeNull();
    expect(afterTrip(await viewAt(LATER), lydia)).toBeNull();
    expect(keptNote(await viewAt(LATER), LATER)).toBeNull();
    // it is still kept, for good
    expect(keptFrom(await viewAt(LATER))?.lit).toBe(7);
  });

  it("welcomes her home, says the trip is in her sky, and names what is left: the money and the page", async () => {
    const view = await viewAt(AFTER);
    const after = afterTrip(view, lydia)!;
    expect(after.daysSinceEnd).toBe(2);
    expect(after.kicker).toBe("Welcome home, Lydia.");
    expect(after.headline).toBe("Hartley Family Christmas is in your sky.");
    // the same payments the Money tool counts, with a link to Money
    expect(view.money.settleUp.settled).toBe(false);
    expect(after.money?.text).toBe(`${view.money.settleUp.payments.length} payments would settle the money.`);
    expect(after.money?.action).toEqual({ label: "Settle up", href: `/plans/${planId}/money` });
    // the page is still up, and says when it comes down by itself
    expect(view.sharePage?.isLive).toBe(true);
    expect(after.page?.text).toMatch(/^The family’s page comes down by itself on [A-Z][a-z]{2} \d{1,2}\.$/);
  });

  it("Your sky carries it for the newest kept trip", async () => {
    const sky = await loadYourSky(lydia, { now: AFTER });
    expect(sky.newest?.name).toBe("Hartley Family Christmas");
    expect(sky.after?.headline).toBe("Hartley Family Christmas is in your sky.");
    expect(sky.coming).toBeNull();
    const before = await loadYourSky(lydia, { now: BEFORE });
    expect(before.newest).toBeNull();
    expect(before.after).toBeNull();
    expect(before.coming).toMatchObject({ title: "Hartley Family Christmas", daysToGo: 23 });
    const later = await loadYourSky(lydia, { now: LATER });
    expect(later.newest?.name).toBe("Hartley Family Christmas");
    expect(later.after).toBeNull();
  });
});

describe("Heads up, the week after", () => {
  const goodToKnow = async (user: SessionUser, now: Date) => (await loadHeadsUpPage(user, { now })).sections.find((section) => section.key === "good_to_know")?.items ?? [];

  it("says the trip is in her sky, with one button to it, beside what is left to wrap up", async () => {
    const page = await loadHeadsUpPage(lydia, { now: AFTER });
    expect(page.failed).toBe(false);
    expect(page.counts.needsYou).toBe(0);
    const items = await goodToKnow(lydia, AFTER);
    const kept = items.find((item) => item.ruleId === KEPT_RULE)!;
    expect(kept).toMatchObject({
      key: keptNoteKey(planId),
      headline: "Hartley Family Christmas is in your sky.",
      detail: "Seven of you came. Chris and Dana never said for sure: say who was there, and the picture is right.",
      why: "For Hartley Family Christmas",
      action: { label: "Say who was there", href: `/plans/${planId}/keepsake/who`, external: false },
      bucket: KEPT_BUCKET,
      section: "good_to_know",
    });
    // the engine's own wrap-up note is still there, with its link to Money
    const wrapUp = items.find((item) => item.ruleId === "D16")!;
    expect(wrapUp.action).toMatchObject({ label: "Settle up", href: `/plans/${planId}/money` });
    // and the count of open notes includes it
    expect(page.counts.open).toBe(page.sections.reduce((count, section) => count + section.items.length, 0));
    // Home's list is not touched by it
    expect((await loadHeadsUp(lydia, { now: AFTER })).sections[1].items.some((item) => item.ruleId === KEPT_RULE)).toBe(false);
  });

  it("is not said before the trip ends, nor after the week", async () => {
    expect((await goodToKnow(lydia, BEFORE)).some((item) => item.ruleId === KEPT_RULE)).toBe(false);
    expect((await goodToKnow(lydia, LATER)).some((item) => item.ruleId === KEPT_RULE)).toBe(false);
  });

  it("is put away, listed with what she did, and brought back, like any other note", async () => {
    const key = keptNoteKey(planId);
    expect(await markHeadsUpDone(null, form({ key, bucket: KEPT_BUCKET }))).toEqual({ ok: true, key });
    let page = await loadHeadsUpPage(lydia, { now: AFTER });
    expect(page.sections[1].items.some((item) => item.key === key)).toBe(false);
    expect(page.putAway.find((item) => item.key === key)?.state).toBe("done");

    expect(await dismissHeadsUp(null, form({ key, bucket: KEPT_BUCKET }))).toMatchObject({ ok: true });
    page = await loadHeadsUpPage(lydia, { now: AFTER });
    expect(page.putAway.find((item) => item.key === key)?.state).toBe("dismissed");

    expect(await restoreHeadsUp(null, form({ key }))).toMatchObject({ ok: true });
    page = await loadHeadsUpPage(lydia, { now: AFTER });
    expect(page.sections[1].items.some((item) => item.key === key)).toBe(true);
    expect(page.putAway.some((item) => item.key === key)).toBe(false);
  });

  it("refuses what is not hers, and what is not a note at all", async () => {
    const key = keptNoteKey(planId);
    // somebody else cannot put her note away, and nothing is stored
    currentUser.id = other.id;
    expect(await markHeadsUpDone(null, form({ key, bucket: KEPT_BUCKET }))).toMatchObject({ ok: false, error: "That is no longer on your list." });
    expect(await muteHeadsUpKind(null, form({ planId, category: "deadline" }))).toMatchObject({ ok: false });
    expect(await t.db.select().from(schema.briefingStates)).toEqual([]);
    currentUser.id = lydia.id;
    // junk: no key, a key with no plan, a band that is not one
    expect(await markHeadsUpDone(null, form({ key: "", bucket: KEPT_BUCKET }))).toMatchObject({ ok: false });
    expect(await markHeadsUpDone(null, form({ key: "kept", bucket: KEPT_BUCKET }))).toMatchObject({ ok: false });
    expect(await markHeadsUpDone(null, form({ key, bucket: "soon" }))).toMatchObject({ ok: false });
    expect(await muteHeadsUpKind(null, form({ planId, category: "everything" }))).toMatchObject({ ok: false });
    expect(await t.db.select().from(schema.briefingStates)).toEqual([]);
    // nobody signed in
    currentUser.id = null;
    await expect(markHeadsUpDone(null, form({ key, bucket: KEPT_BUCKET }))).rejects.toThrow(/REDIRECT/);
    expect((await goodToKnow(lydia, AFTER)).some((item) => item.key === key)).toBe(true);
  });

  it("lists the kinds she stopped, plan by plan, and a stopped kind takes its notes with it", async () => {
    expect(await muteHeadsUpKind(null, form({ planId, category: "deadline" }))).toEqual({ ok: true, planId, category: "deadline" });
    let page = await loadHeadsUpPage(lydia, { now: AFTER });
    expect(page.muted).toEqual([{ planId, planTitle: "Hartley Family Christmas", category: "deadline" }]);
    expect(page.sections[1].items.some((item) => item.category === "deadline")).toBe(false);
    expect(page.places[planId]).toMatchObject({ startDate: "2026-12-19" });

    expect(await unmuteHeadsUpKind(null, form({ planId, category: "deadline" }))).toMatchObject({ ok: true });
    page = await loadHeadsUpPage(lydia, { now: AFTER });
    expect(page.muted).toEqual([]);
    expect(page.sections[1].items.some((item) => item.ruleId === KEPT_RULE)).toBe(true);
  });

  it("another person's page holds nothing of hers", async () => {
    const page = await loadHeadsUpPage(other, { now: AFTER });
    expect(page.sections.flatMap((section) => section.items)).toEqual([]);
    expect(page.putAway).toEqual([]);
    expect(page.places).toEqual({});
  });
});

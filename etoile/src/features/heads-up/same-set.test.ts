// "Needs you" is one set everywhere (DESIGN.md section 1): Home's sentence, the badge on the
// Heads up tab and the "Needs you" group of the Heads up page hold each plan's one next thing
// and nothing else. And a box sent home is followed for as long as the Send ahead rule means to.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), refresh: vi.fn() }));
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
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { loadHomeView, loadNeedsYouCount } from "@/features/home/queries";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import type { SessionUser } from "@/lib/auth";
import { emptyBookingDetails, parseBookingDetails } from "@/lib/domain";
import { HTTP_DEFAULTS } from "@/lib/intel/http";
import { stubFetch } from "@/lib/intel/providers/test-support";
import { returnPlan } from "@/lib/shipping";
import { dismissHeadsUp } from "./actions";
import { loadHeadsUp, loadPlanHeadsUp } from "./queries";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const ORLANDO = { kind: "city" as const, name: "Orlando", region: "Florida", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const LISBON = { kind: "city" as const, name: "Lisbon", countryCode: "PT", lat: 38.7223, lon: -9.1393, tz: "Europe/Lisbon" };
const original = { ...HTTP_DEFAULTS };

let t: TestDb;
const currentUser: { id: string | null } = { id: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => ({ id: currentUser.id }),
}));

async function addUser(email: string): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name: "Lydia Hartley", passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  await t.db.insert(schema.clocks).values({ userId: row.id, place: HOME, isHome: true });
  const { passwordHash: _hash, ...user } = row as User;
  void _hash;
  return user;
}

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(schema.signalCache);
  HTTP_DEFAULTS.retries = 0;
  HTTP_DEFAULTS.retryDelayMs = 0;
  // No network: every outside source is down. The plans' own facts remain.
  stubFetch(() => "network-error");
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
});

const needsYou = async (user: SessionUser, now: Date) => {
  const page = await loadHeadsUp(user, { now });
  const home = await loadHomeView(user, { now });
  return {
    badge: await loadNeedsYouCount(user, { now }),
    home: home.needsYou.items.map((item) => item.thing.sentence).sort(),
    sentence: home.needsYou.sentence,
    page: page.sections[0].items.map((item) => item.headline).sort(),
    pageCount: page.counts.needsYou,
    allClear: page.allClear,
    goodToKnow: page.sections[1].items.map((item) => item.headline),
    homeAllClear: home.headsUp.allClear,
  };
};

describe("one set that needs you", () => {
  it("the example plan alone: nothing of hers needs her, on Home, on the badge or under Needs you (decision 1)", async () => {
    const user = await addUser("one@example.com");
    await seedExamplePlan(user, { now: new Date("2026-11-26T21:30:00Z") });
    const read = await needsYou(user, new Date("2026-12-05T18:00:00Z"));
    expect(read.badge).toBe(0);
    expect(read.home).toEqual([]);
    expect(read.page).toEqual([]);
    expect(read.pageCount).toBe(0);
    // The example's notes are listed, as good to know: its next thing among them.
    expect(read.goodToKnow).toContain("Find the minivan.");
    expect(read.goodToKnow).toContain("Chris and Dana have not replied.");
  });

  it("the same trip as a plan of her own: one thing on Home, on the badge and under Needs you", async () => {
    const user = await addUser("own@example.com");
    const seeded = await seedExamplePlan(user, { now: new Date("2026-11-26T21:30:00Z") });
    await t.db.update(schema.plans).set({ isExample: false }).where(eq(schema.plans.id, seeded.planId!));
    const read = await needsYou(user, new Date("2026-12-05T18:00:00Z"));
    expect(read.badge).toBe(1);
    expect(read.home).toEqual(["Find the minivan."]);
    expect(read.page).toEqual(["Find the minivan."]);
    expect(read.pageCount).toBe(1);
    // What else is worth a look is listed, in the next group.
    expect(read.goodToKnow).toContain("Chris and Dana have not replied.");
  });

  it("a new work trip with nothing booked: the thing Home names is the thing under Needs you, and nothing says All clear", async () => {
    const user = await addUser("work@example.com");
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: user.id, template: "work", workMode: "travel", title: "Lisbon", origin: HOME, destination: LISBON, tz: LISBON.tz, startDate: "2027-02-02", endDate: "2027-02-05", expectedPeople: 1, kindsInUse: ["flight", "lodging", "ride"] })
      .returning();
    const [party] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "Lydia Hartley", origin: HOME }).returning();
    await t.db.insert(schema.people).values({ planId: plan.id, partyId: party.id, name: "Lydia Hartley", role: "organizer", rsvpStatus: "yes" });
    for (const kind of ["flight", "lodging", "ride"] as const) {
      await t.db.insert(schema.bookings).values({ planId: plan.id, kind, status: "needed", title: kind, details: emptyBookingDetails(kind) });
    }
    const read = await needsYou(user, new Date("2026-11-28T18:00:00Z"));
    expect(read.badge).toBe(1);
    expect(read.sentence).toBe("Just one thing needs you: book the flights.");
    expect(read.page).toEqual(["Book the flights."]);
    expect(read.pageCount).toBe(1);
    expect(read.allClear).toBeNull();
    expect(read.homeAllClear).toBeNull();
  });

  it("several plans, one without dates, and the example: the same two things in all three places, and never the example's", async () => {
    const user = await addUser("three@example.com");
    await seedExamplePlan(user, { now: new Date("2026-11-26T21:30:00Z") });
    await t.db.insert(schema.plans).values({ ownerId: user.id, template: "work", workMode: "event", title: "Q1 Sales Kickoff", origin: HOME, destination: ORLANDO, tz: ORLANDO.tz, startDate: "2027-01-12", endDate: "2027-01-14", expectedPeople: 14, kindsInUse: ["flight", "lodging"] });
    await t.db.insert(schema.plans).values({ ownerId: user.id, template: "trip", title: "Somewhere warm", origin: HOME, tz: HOME.tz, kindsInUse: ["flight", "lodging"] });
    const read = await needsYou(user, new Date("2026-11-26T21:30:00Z"));
    expect(read.badge).toBe(2);
    expect(read.page).toEqual(read.home);
    expect(read.pageCount).toBe(2);
    expect(read.page).not.toContain("Find the minivan.");
  });

  it("the plan's next thing stays under Needs you until it is done, even when its card was dismissed", async () => {
    const user = await addUser("dismiss@example.com");
    currentUser.id = user.id;
    const seeded = await seedExamplePlan(user, { now: new Date("2026-11-26T21:30:00Z") });
    // A plan of her own: the example's next thing never "needs her" (decision 1).
    await t.db.update(schema.plans).set({ isExample: false }).where(eq(schema.plans.id, seeded.planId!));
    const now = new Date("2026-12-05T18:00:00Z");
    const [item] = (await loadHeadsUp(user, { now })).sections[0].items;
    const form = new FormData();
    form.set("key", item.key);
    form.set("bucket", item.bucket);
    await dismissHeadsUp(null, form);
    const after = await needsYou(user, now);
    expect(after.badge).toBe(1);
    expect(after.page).toEqual(["Find the minivan."]);
  });
});

describe("a box sent home after the plan", () => {
  it("reaches the Heads up page for as long as the Send ahead rule follows it: 14 days", async () => {
    const user = await addUser("box@example.com");
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: user.id, template: "family_event", title: "Christmas in Orlando", origin: HOME, destination: ORLANDO, tz: ORLANDO.tz, startDate: "2026-12-19", endDate: "2026-12-27" })
      .returning();
    const back = returnPlan({ checkoutDate: "2026-12-27", service: "ups_ground" });
    // She leaves on a Sunday after Christmas: the last day the carrier collects before it is Wed Dec 23.
    expect([back.shipOnDate, back.arrivesByDate]).toEqual(["2026-12-23", "2027-01-06"]);
    const details = parseBookingDetails("shipment", { direction: "return", shipmentKind: "box", shipByDate: back.shipOnDate, targetDeliveryDate: back.arrivesByDate, parcels: [{ status: "shipped", trackingNumber: "1Z999AA10123456784" }] });
    if (!details.ok) throw new Error(details.error);
    await t.db.insert(schema.bookings).values({ planId: plan.id, kind: "shipment", status: "booked", title: "Box home", details: details.details });
    const data = (await findPlanData(user, plan.id))!;

    // Sat, Jan 9: 13 days after the plan ended, three days after the box was due.
    const now = new Date("2027-01-09T18:00:00Z");
    expect((await loadPlanHeadsUp(user, data, { now })).items.map((item) => item.headline)).toEqual(["Check that the box arrived."]);
    expect((await loadHeadsUp(user, { now })).sections.flatMap((section) => section.items).map((item) => item.headline)).toEqual(["Check that the box arrived."]);
    // After the two weeks it is let go.
    const later = new Date("2027-01-12T18:00:00Z");
    expect((await loadHeadsUp(user, { now: later })).sections.flatMap((section) => section.items)).toEqual([]);
    // A finished plan with nothing sent home still leaves after a week.
    await t.db.delete(schema.bookings);
    await t.db.insert(schema.sites).values({ planId: plan.id, slug: "christmas-in-orlando", status: "published", title: "Christmas in Orlando", theme: "invitation", accent: "evergreen" });
    expect((await loadHeadsUp(user, { now: new Date("2027-01-02T18:00:00Z") })).sections.flatMap((section) => section.items).map((item) => item.ruleId)).toEqual(["D16"]);
    expect((await loadHeadsUp(user, { now: new Date("2027-01-05T18:00:00Z") })).sections.flatMap((section) => section.items)).toEqual([]);
  });
});

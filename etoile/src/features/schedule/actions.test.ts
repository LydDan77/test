import { eq } from "drizzle-orm";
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
import { addScheduleItem, removeScheduleItem, updateScheduleItem } from "./actions";

let t: TestDb;
/** Lydia's plan (a family get-together in Orlando), her work event, and a stranger's plan. */
let planId: string;
let workPlanId: string;
let otherPlanId: string;
let lydiaId: string;
let strangerId: string;
/** People in Lydia's plan, and one in the stranger's. */
let ruthId: string;
let waltId: string;
let juneId: string;
let otherPersonId: string;
/** Something on the stranger's schedule. */
let otherItemId: string;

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

const itemsOf = (plan: string) => t.db.select().from(schema.itineraryItems).where(eq(schema.itineraryItems.planId, plan));
const itemById = async (id: string) => (await t.db.select().from(schema.itineraryItems).where(eq(schema.itineraryItems.id, id)))[0];

/** The form as the screen sends it for a dinner at a time, with anything changed on top. */
const dinner = (fields: Record<string, string | string[]> = {}) =>
  form({ planId, day: "2026-12-24", title: "Christmas Eve dinner", when: "time", startTime: "18:00", endTime: "", who: "everyone", onPage: "on", keyMoment: "on", ...fields });

beforeAll(async () => {
  t = await createTestDb();
  const [lydia] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia", passwordHash: "x", home }).returning();
  const [stranger] = await t.db.insert(schema.users).values({ email: "stranger@example.com", name: "Sam", passwordHash: "x", home }).returning();
  lydiaId = lydia.id;
  strangerId = stranger.id;
  currentUser.id = lydiaId;

  const [plan] = await t.db
    .insert(schema.plans)
    .values({ ownerId: lydiaId, template: "family_event", title: "Christmas", origin: home, destination: orlando, tz: orlando.tz, startDate: "2026-12-19", endDate: "2026-12-27" })
    .returning();
  planId = plan.id;
  const [work] = await t.db
    .insert(schema.plans)
    .values({ ownerId: lydiaId, template: "work", workMode: "event", title: "Kickoff", origin: home, destination: { kind: "city", name: "Austin", tz: "America/Chicago" }, tz: "America/Chicago", startDate: "2027-01-12", endDate: "2027-01-15" })
    .returning();
  workPlanId = work.id;
  const [other] = await t.db.insert(schema.plans).values({ ownerId: strangerId, template: "trip", title: "Theirs", origin: home, tz: home.tz }).returning();
  otherPlanId = other.id;

  const [party] = await t.db.insert(schema.parties).values({ planId, name: "The Hartleys" }).returning();
  const people = await t.db
    .insert(schema.people)
    .values(["Ruth Hartley", "Walt Hartley", "June Hartley"].map((name) => ({ planId, partyId: party.id, name })))
    .returning();
  [ruthId, waltId, juneId] = people.map((person) => person.id);
  const [otherParty] = await t.db.insert(schema.parties).values({ planId: otherPlanId, name: "Them" }).returning();
  const [otherPerson] = await t.db.insert(schema.people).values({ planId: otherPlanId, partyId: otherParty.id, name: "Sam" }).returning();
  otherPersonId = otherPerson.id;
  const [otherItem] = await t.db.insert(schema.itineraryItems).values({ planId: otherPlanId, type: "event", title: "Their dinner", localDate: "2026-12-24", startTz: home.tz }).returning();
  otherItemId = otherItem.id;
});
afterAll(() => t.close());

beforeEach(async () => {
  currentUser.id = lydiaId;
  await t.db.delete(schema.itineraryItems).where(eq(schema.itineraryItems.planId, planId));
  await t.db.delete(schema.itineraryItems).where(eq(schema.itineraryItems.planId, workPlanId));
});

describe("addScheduleItem", () => {
  it("adds something at a time, read on the clocks of the plan's place", async () => {
    const result = await addScheduleItem(null, dinner({ endTime: "20:00" }));
    expect(result).toMatchObject({ ok: true, day: "2026-12-24" });
    const [row] = await itemsOf(planId);
    expect(row).toMatchObject({
      type: "event",
      title: "Christmas Eve dinner",
      localDate: "2026-12-24",
      startTz: "America/New_York",
      endTz: "America/New_York",
      allDay: false,
      place: null,
      personIds: [],
      visibility: "public",
      isKeyMoment: true,
      status: "confirmed",
    });
    // 6:00 PM in Orlando in December is 23:00 UTC; 8:00 PM is 01:00 the next UTC day.
    expect(row.startsAt?.toISOString()).toBe("2026-12-24T23:00:00.000Z");
    expect(row.endsAt?.toISOString()).toBe("2026-12-25T01:00:00.000Z");
    expect(result.ok && result.itemId).toBe(row.id);
  });

  it("adds something that lasts all day, and something with no time yet", async () => {
    expect(await addScheduleItem(null, dinner({ title: "Beach day", when: "all_day", startTime: "09:00" }))).toMatchObject({ ok: true });
    expect(await addScheduleItem(null, dinner({ title: "A day at the parks", when: "none", startTime: "" }))).toMatchObject({ ok: true });
    const rows = await itemsOf(planId);
    const beach = rows.find((row) => row.title === "Beach day")!;
    const parks = rows.find((row) => row.title === "A day at the parks")!;
    // A time typed before "All day" was chosen is not kept.
    expect(beach).toMatchObject({ allDay: true, startsAt: null, endsAt: null, localDate: "2026-12-24" });
    expect(parks).toMatchObject({ allDay: false, startsAt: null, endsAt: null });
  });

  it("reads an end that is earlier on the clock as after midnight", async () => {
    await addScheduleItem(null, dinner({ title: "New Year’s party", day: "2026-12-26", startTime: "21:00", endTime: "01:00" }));
    const [row] = await itemsOf(planId);
    expect(row.startsAt?.toISOString()).toBe("2026-12-27T02:00:00.000Z");
    expect(row.endsAt?.toISOString()).toBe("2026-12-27T06:00:00.000Z");
    expect(row.localDate).toBe("2026-12-26");
  });

  it("keeps a place typed as words, and reads the time on a chosen place's own clocks", async () => {
    await addScheduleItem(null, dinner({ title: "Pier", placeText: "  The   old pier " }));
    const chicago = { kind: "venue", name: "Navy Pier", locality: "Chicago", tz: "America/Chicago", notes: "Gate code 4411", phone: "+1 312 555 0100" };
    await addScheduleItem(null, dinner({ title: "Layover lunch", place: JSON.stringify(chicago), placeText: "Navy Pier" }));
    const rows = await itemsOf(planId);
    expect(rows.find((row) => row.title === "Pier")?.place).toEqual({ kind: "venue", name: "The old pier", tz: "America/New_York" });
    const lunch = rows.find((row) => row.title === "Layover lunch")!;
    // 6:00 PM in Chicago is midnight UTC; and nothing she typed for herself rides along to a page.
    expect(lunch.startsAt?.toISOString()).toBe("2026-12-25T00:00:00.000Z");
    expect(lunch.startTz).toBe("America/Chicago");
    expect(lunch.place).toEqual({ kind: "venue", name: "Navy Pier", locality: "Chicago", tz: "America/Chicago" });
  });

  it("keeps only the people of this plan, and treats everybody ticked as everyone", async () => {
    await addScheduleItem(null, dinner({ title: "Grandparents’ walk", who: "some", personIds: [ruthId, otherPersonId, waltId, "junk"] }));
    await addScheduleItem(null, dinner({ title: "Everybody", who: "some", personIds: [ruthId, waltId, juneId] }));
    const rows = await itemsOf(planId);
    expect(rows.find((row) => row.title === "Grandparents’ walk")?.personIds).toEqual([ruthId, waltId]);
    expect(rows.find((row) => row.title === "Everybody")?.personIds).toEqual([]);
  });

  it("stores what the switches say: off the page, and not a key moment", async () => {
    const data = dinner({ title: "Wrap the presents" });
    data.delete("onPage");
    data.delete("keyMoment");
    await addScheduleItem(null, data);
    expect((await itemsOf(planId))[0]).toMatchObject({ visibility: "private", isKeyMoment: false });
  });

  it("keeps a line about it and a link, and gives a bare address its https", async () => {
    await addScheduleItem(null, dinner({ description: "Dinner at the long table,\nthen one present each.", link: "example.com/menu" }));
    expect((await itemsOf(planId))[0]).toMatchObject({ description: "Dinner at the long table,\nthen one present each.", link: "https://example.com/menu" });
  });

  it("stores a session with its room and who leads it on a work event", async () => {
    const result = await addScheduleItem(null, dinner({ planId: workPlanId, day: "2027-01-13", title: "Opening", startTime: "09:00", endTime: "09:45", room: "Ballroom B", owner: "Priya Shah" }));
    expect(result).toMatchObject({ ok: true });
    const [row] = await itemsOf(workPlanId);
    expect(row).toMatchObject({ type: "session", room: "Ballroom B", owner: "Priya Shah", startTz: "America/Chicago" });
    expect(row.startsAt?.toISOString()).toBe("2027-01-13T15:00:00.000Z");
  });

  it("says what is wrong beside the field, and writes nothing", async () => {
    const noTitle = await addScheduleItem(null, dinner({ title: "   " }));
    expect(noTitle).toMatchObject({ ok: false, fieldErrors: { title: ["Say what’s happening"] }, values: { startTime: "18:00" } });

    const noTime = await addScheduleItem(null, dinner({ startTime: "" }));
    expect(noTime.ok).toBe(false);
    expect(!noTime.ok && noTime.fieldErrors?.startTime?.[0]).toMatch(/Enter the time it starts/);

    const sameEnd = await addScheduleItem(null, dinner({ endTime: "18:00" }));
    expect(!sameEnd.ok && sameEnd.fieldErrors?.endTime?.[0]).toMatch(/It ends when it starts/);

    // F36: a breakfast from 8:00 AM to 7:00 AM is a slip, not a 23-hour breakfast that ends tomorrow.
    const backwards = await addScheduleItem(null, dinner({ title: "Goodbye breakfast", startTime: "08:00", endTime: "07:00" }));
    expect(backwards).toMatchObject({ ok: false, fieldErrors: { endTime: ["It ends before it starts. Change one of the times, or leave the end empty"] }, values: { startTime: "08:00", endTime: "07:00" } });
    // So is an afternoon that would run most of a day.
    const allButAnHour = await addScheduleItem(null, dinner({ startTime: "14:00", endTime: "13:00" }));
    expect(!allButAnHour.ok && allButAnHour.fieldErrors?.endTime?.[0]).toMatch(/It ends before it starts/);
    expect(await itemsOf(planId)).toEqual([]);

    const badTime = await addScheduleItem(null, dinner({ startTime: "6pm" }));
    expect(!badTime.ok && badTime.fieldErrors?.startTime?.[0]).toBe("Enter a time like 6:00 PM");

    const badDay = await addScheduleItem(null, dinner({ day: "2026-02-30" }));
    expect(!badDay.ok && badDay.fieldErrors?.day?.[0]).toBe("Choose the day again");

    const badLink = await addScheduleItem(null, dinner({ link: "javascript:alert(1)" }));
    expect(!badLink.ok && badLink.fieldErrors?.link?.[0]).toMatch(/Use a web address/);

    const badPlace = await addScheduleItem(null, dinner({ place: "{not json" }));
    expect(!badPlace.ok && badPlace.fieldErrors?.place?.[0]).toMatch(/Choose the place from the list again/);

    const nobody = await addScheduleItem(null, dinner({ who: "some", personIds: [otherPersonId] }));
    expect(!nobody.ok && nobody.fieldErrors?.who?.[0]).toMatch(/Tick at least one person/);

    const tooLong = await addScheduleItem(null, dinner({ title: "x".repeat(121) }));
    expect(!tooLong.ok && tooLong.fieldErrors?.title?.[0]).toBe("Use a shorter name");

    expect(await itemsOf(planId)).toHaveLength(0);
  });

  it("refuses another account's plan", async () => {
    await expect(addScheduleItem(null, dinner({ planId: otherPlanId }))).rejects.toThrow("NOT_FOUND");
    expect((await itemsOf(otherPlanId)).map((row) => row.title)).toEqual(["Their dinner"]);
    // And the stranger cannot add to Lydia's.
    currentUser.id = strangerId;
    await expect(addScheduleItem(null, dinner())).rejects.toThrow("NOT_FOUND");
    currentUser.id = lydiaId;
    expect(await itemsOf(planId)).toHaveLength(0);
  });
});

describe("updateScheduleItem", () => {
  async function added(fields: Record<string, string | string[]> = {}): Promise<string> {
    const result = await addScheduleItem(null, dinner(fields));
    if (!result.ok) throw new Error(result.error);
    return result.itemId;
  }

  it("changes the time, and marks when it moved", async () => {
    const itemId = await added();
    expect((await itemById(itemId)).changedAt).toBeNull();
    const result = await updateScheduleItem(null, dinner({ itemId, startTime: "19:30", endTime: "21:00" }));
    expect(result).toMatchObject({ ok: true, itemId, day: "2026-12-24" });
    const row = await itemById(itemId);
    expect(row.startsAt?.toISOString()).toBe("2026-12-25T00:30:00.000Z");
    expect(row.endsAt?.toISOString()).toBe("2026-12-25T02:00:00.000Z");
    expect(row.changedAt).toBeInstanceOf(Date);
  });

  it("moves it to another day, gives it a place, and takes it off the page", async () => {
    const itemId = await added();
    const data = dinner({ itemId, day: "2026-12-25", placeText: "Lakeside house" });
    data.delete("onPage");
    expect(await updateScheduleItem(null, data)).toMatchObject({ ok: true, day: "2026-12-25" });
    expect(await itemById(itemId)).toMatchObject({ localDate: "2026-12-25", place: { kind: "venue", name: "Lakeside house", tz: "America/New_York" }, visibility: "private" });
    // Saving it again with nothing changed about when or where does not mark it as moved again.
    const before = (await itemById(itemId)).changedAt;
    await updateScheduleItem(null, data);
    expect((await itemById(itemId)).changedAt?.getTime()).toBe(before?.getTime());
  });

  it("keeps a guests-only item guests-only while it stays on the page", async () => {
    const itemId = await added();
    await t.db.update(schema.itineraryItems).set({ visibility: "guests" }).where(eq(schema.itineraryItems.id, itemId));
    await updateScheduleItem(null, dinner({ itemId, title: "Christmas Eve supper" }));
    expect(await itemById(itemId)).toMatchObject({ title: "Christmas Eve supper", visibility: "guests" });
  });

  it("says what is wrong and leaves the item as it was", async () => {
    const itemId = await added();
    const result = await updateScheduleItem(null, dinner({ itemId, title: "" }));
    expect(result).toMatchObject({ ok: false, fieldErrors: { title: ["Say what’s happening"] } });
    expect((await itemById(itemId)).title).toBe("Christmas Eve dinner");
  });

  it("refuses an item that is not on this plan's schedule", async () => {
    // The stranger's item, sent with Lydia's own plan.
    const stolen = await updateScheduleItem(null, dinner({ itemId: otherItemId, title: "Mine now" }));
    expect(stolen).toMatchObject({ ok: false, error: "That’s no longer on the schedule." });
    expect((await itemById(otherItemId)).title).toBe("Their dinner");
    expect(await updateScheduleItem(null, dinner({ itemId: "'; drop table plans; --" }))).toMatchObject({ ok: false });
    // And another account's plan is not found at all.
    await expect(updateScheduleItem(null, dinner({ planId: otherPlanId, itemId: otherItemId }))).rejects.toThrow("NOT_FOUND");
    expect((await itemById(otherItemId)).title).toBe("Their dinner");
  });
});

describe("removeScheduleItem", () => {
  it("takes it off the schedule and goes back to the list", async () => {
    const result = await addScheduleItem(null, dinner());
    if (!result.ok) throw new Error(result.error);
    await expect(removeScheduleItem(null, form({ planId, itemId: result.itemId }))).rejects.toThrow(`REDIRECT /plans/${planId}/schedule`);
    expect(await itemsOf(planId)).toHaveLength(0);
  });

  it("refuses an item of another plan, and another account's plan", async () => {
    expect(await removeScheduleItem(null, form({ planId, itemId: otherItemId }))).toMatchObject({ ok: false, error: "That’s no longer on the schedule." });
    await expect(removeScheduleItem(null, form({ planId: otherPlanId, itemId: otherItemId }))).rejects.toThrow("NOT_FOUND");
    expect(await itemsOf(otherPlanId)).toHaveLength(1);
  });
});

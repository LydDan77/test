import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const currentUser = { id: "", name: "Lydia" };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => currentUser,
}));
const jar = new Map<string, string>();
const requestHeaders = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, options?: { maxAge?: number }) => void (options?.maxAge === 0 ? jar.delete(name) : jar.set(name, value)),
  }),
  headers: async () => ({ get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null }),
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
import type { Site } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { sectionIsVisibleTo } from "@/lib/domain";
import { checkSitePasscode, findGuestByToken, visitorFor } from "@/lib/guest";
import type { PlanData } from "@/lib/plan-data";
import { addDays, localDateOf } from "@/lib/time";
import {
  checkPageAddress,
  putPageUp,
  savePageAddress,
  savePageContact,
  savePagePasscode,
  savePageWords,
  saveReplySettings,
  setSectionAudience,
  setSectionShown,
  setTakeDownDay,
  setWhoShows,
  takePageDown,
} from "./actions";

const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };

let t: TestDb;
let mine: PlanData;
let theirs: PlanData;
let lydiaId: string;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function addAccount(email: string): Promise<PlanData> {
  const [user] = await t.db.insert(schema.users).values({ email, name: "Lydia Hartley", passwordHash: "x", home }).returning();
  await t.db.insert(schema.clocks).values({ userId: user.id, place: home, isHome: true });
  const seeded = await seedExamplePlan({ id: user.id, home }, { now: new Date() });
  return (await findPlanData({ id: user.id }, seeded.planId!))!;
}

const siteOf = async (data: PlanData): Promise<Site> => (await t.db.select().from(schema.sites).where(eq(schema.sites.planId, data.plan.id)))[0];
const section = (site: Site, type: string) => site.sections.find((candidate) => candidate.type === type)!;

beforeAll(async () => {
  t = await createTestDb();
  mine = await addAccount("lydia@example.com");
  theirs = await addAccount("other@example.com");
  lydiaId = mine.plan.ownerId;
});
afterAll(() => t.close());
beforeEach(() => {
  currentUser.id = lydiaId;
  jar.clear();
  requestHeaders.clear();
  vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
  requestHeaders.set("x-forwarded-for", "203.0.113.50");
});
afterEach(() => vi.unstubAllEnvs());

describe("another account’s plan", () => {
  it("is refused by every action, and nothing about its page changes", async () => {
    const before = await siteOf(theirs);
    const planId = theirs.plan.id;
    const calls = [
      () => setSectionShown(null, form({ planId, type: "who", enabled: "0" })),
      () => setSectionAudience(null, form({ planId, type: "stay", visibility: "everyone" })),
      () => setWhoShows(null, form({ planId, level: "names" })),
      () => savePageWords(null, form({ planId, welcome: "Mine now", pinned: "", bring: "" })),
      () => savePageContact(null, form({ planId, name: "Me", phone: "612-555-0100" })),
      () => saveReplySettings(null, form({ planId, replyBy: "", own: "" })),
      () => checkPageAddress(null, form({ planId, address: "stolen-page" })),
      () => savePageAddress(null, form({ planId, address: "stolen-page" })),
      () => savePagePasscode(null, form({ planId, on: "1", passcode: "letmein" })),
      () => takePageDown(null, form({ planId })),
      () => putPageUp(null, form({ planId })),
      () => setTakeDownDay(null, form({ planId, keep: "1" })),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow("NOT_FOUND");
    const after = await siteOf(theirs);
    expect({ ...after, updatedAt: null }).toEqual({ ...before, updatedAt: null });
  });
});

describe("setSectionShown", () => {
  it("switches a part off and on, and a visitor’s page follows", async () => {
    expect(await setSectionShown(null, form({ planId: mine.plan.id, type: "bring", enabled: "0" }))).toEqual({ ok: true });
    expect(section(await siteOf(mine), "bring").enabled).toBe(false);
    const visitor = await visitorFor(mine.site!.slug, mine.parties[1].guestToken);
    expect(visitor.state === "open" && visitor.site.sections.some((candidate) => candidate.type === "bring")).toBe(false);
    expect(await setSectionShown(null, form({ planId: mine.plan.id, type: "bring", enabled: "1" }))).toEqual({ ok: true });
    expect(section(await siteOf(mine), "bring").enabled).toBe(true);
  });

  it("closes and opens replies with the replies part", async () => {
    await setSectionShown(null, form({ planId: mine.plan.id, type: "rsvp", enabled: "0" }));
    expect(await siteOf(mine)).toMatchObject({ repliesOpen: false });
    await setSectionShown(null, form({ planId: mine.plan.id, type: "rsvp", enabled: "1" }));
    expect(await siteOf(mine)).toMatchObject({ repliesOpen: true });
  });

  it("refuses a part that is not one, and never switches the invitation off", async () => {
    expect(await setSectionShown(null, form({ planId: mine.plan.id, type: "passwords", enabled: "1" }))).toMatchObject({ ok: false });
    expect(await setSectionShown(null, form({ planId: mine.plan.id, type: "cover", enabled: "0" }))).toMatchObject({ ok: false, error: expect.stringContaining("always there") });
    expect(section(await siteOf(mine), "cover").enabled).toBe(true);
  });
});

describe("setSectionAudience", () => {
  it("opens a part to anyone with the address, and closes it to guests again", async () => {
    expect(await setSectionAudience(null, form({ planId: mine.plan.id, type: "stay", visibility: "everyone" }))).toEqual({ ok: true });
    expect(sectionIsVisibleTo(section(await siteOf(mine), "stay"), "everyone")).toBe(true);
    expect(await setSectionAudience(null, form({ planId: mine.plan.id, type: "stay", visibility: "guests" }))).toEqual({ ok: true });
    expect(sectionIsVisibleTo(section(await siteOf(mine), "stay"), "everyone")).toBe(false);
  });

  it("never opens who lands when to everyone", async () => {
    expect(await setSectionAudience(null, form({ planId: mine.plan.id, type: "arrivals", visibility: "everyone" }))).toMatchObject({ ok: false, error: expect.stringContaining("own link") });
    expect(section(await siteOf(mine), "arrivals").visibility).toBe("guests");
    expect(await setSectionAudience(null, form({ planId: mine.plan.id, type: "stay", visibility: "the world" }))).toMatchObject({ ok: false });
  });
});

describe("setWhoShows", () => {
  it("changes how the guest list is shown, and refuses a level that is not one", async () => {
    expect(await setWhoShows(null, form({ planId: mine.plan.id, level: "count" }))).toEqual({ ok: true });
    expect(await siteOf(mine)).toMatchObject({ whoIsComing: "count" });
    expect(await setWhoShows(null, form({ planId: mine.plan.id, level: "everything" }))).toMatchObject({ ok: false });
    await setWhoShows(null, form({ planId: mine.plan.id, level: "first_names" }));
  });
});

describe("savePageWords", () => {
  it("saves the welcome, a pinned note with the day it was written, and the line over the bring list", async () => {
    const result = await savePageWords(null, form({ planId: mine.plan.id, welcome: "Come for the whole week.", pinned: "Dinner moved to 7.", bring: "Nut-free, please." }));
    expect(result).toEqual({ ok: true });
    const site = await siteOf(mine);
    expect(section(site, "details").content).toMatchObject({ text: "Come for the whole week.", dressCode: expect.any(String) });
    expect(section(site, "bring").content).toMatchObject({ note: "Nut-free, please." });
    expect(site.announcement).toMatchObject({ text: "Dinner moved to 7." });
    const first = site.announcement!.postedAt;
    // Saving the same note again keeps its day.
    await savePageWords(null, form({ planId: mine.plan.id, welcome: "Come for the whole week.", pinned: "Dinner moved to 7.", bring: "" }));
    const again = await siteOf(mine);
    expect(again.announcement!.postedAt).toBe(first);
    expect(section(again, "bring").content).not.toHaveProperty("note");
  });

  it("takes words off the page when a field is emptied", async () => {
    await savePageWords(null, form({ planId: mine.plan.id, welcome: "", pinned: "", bring: "" }));
    const site = await siteOf(mine);
    expect(site.announcement).toBeNull();
    expect(section(site, "details").content).not.toHaveProperty("text");
  });

  it("says which field is too long, and hands back what was typed", async () => {
    const long = "x".repeat(2001);
    const result = await savePageWords(null, form({ planId: mine.plan.id, welcome: long, pinned: "", bring: "" }));
    expect(result).toMatchObject({ ok: false, fieldErrors: { welcome: [expect.any(String)] }, values: { welcome: long } });
  });
});

describe("savePageContact", () => {
  it("saves who to ask, keeping the others already listed", async () => {
    expect(await savePageContact(null, form({ planId: mine.plan.id, name: "Lydia", phone: "612-555-0199" }))).toEqual({ ok: true });
    const people = section(await siteOf(mine), "contact").content.people as { name: string; phone?: string }[];
    expect(people[0]).toEqual({ name: "Lydia", phone: "612-555-0199" });
    expect(people[1]).toMatchObject({ name: "Rob" });
  });

  it("refuses a number that is not one, and a number with no name", async () => {
    expect(await savePageContact(null, form({ planId: mine.plan.id, name: "Lydia", phone: "call me" }))).toMatchObject({ ok: false, fieldErrors: { phone: [expect.any(String)] } });
    expect(await savePageContact(null, form({ planId: mine.plan.id, name: "", phone: "612-555-0199" }))).toMatchObject({ ok: false, fieldErrors: { name: [expect.any(String)] } });
  });
});

describe("saveReplySettings", () => {
  it("keeps the questions that stay (with their ids), drops the ones switched off, and adds one of her own", async () => {
    const before = (await siteOf(mine)).rsvpQuestions;
    const diet = before.find((question) => question.builtIn === "dietary")!;
    const replyBy = addDays(mine.plan.startDate!, -10);
    const result = await saveReplySettings(null, form({ planId: mine.plan.id, replyBy, diet: "on", own: "Which nights are you staying?", maybe: "on" }));
    expect(result).toEqual({ ok: true });
    const site = await siteOf(mine);
    expect(site.replyDeadline).toBe(replyBy);
    expect(site.allowMaybe).toBe(true);
    expect(site.rsvpQuestions.map((question) => question.builtIn ?? question.label)).toEqual(["dietary", "Which nights are you staying?"]);
    expect(site.rsvpQuestions[0].id).toBe(diet.id);
    // The plan's own reply-by day moves with it, so Who's coming says the same day.
    expect((await t.db.select().from(schema.plans).where(eq(schema.plans.id, mine.plan.id)))[0].replyDeadline).toBe(replyBy);

    // Changing her question keeps its id; emptying it takes it away.
    const ownId = site.rsvpQuestions[1].id;
    await saveReplySettings(null, form({ planId: mine.plan.id, replyBy, diet: "on", arrival: "on", ride: "on", own: "Which nights?" }));
    const changed = await siteOf(mine);
    expect(changed.rsvpQuestions.find((question) => !question.builtIn)).toMatchObject({ id: ownId, label: "Which nights?" });
    expect(changed.allowMaybe).toBe(false);
    await saveReplySettings(null, form({ planId: mine.plan.id, replyBy: "", diet: "on", arrival: "on", ride: "on", own: "", maybe: "on" }));
    const cleared = await siteOf(mine);
    expect(cleared.rsvpQuestions.every((question) => question.builtIn)).toBe(true);
    expect(cleared.replyDeadline).toBeNull();
  });

  it("refuses a day that is not one, and a day after the trip", async () => {
    expect(await saveReplySettings(null, form({ planId: mine.plan.id, replyBy: "next week", own: "" }))).toMatchObject({ ok: false, fieldErrors: { replyBy: [expect.any(String)] } });
    expect(await saveReplySettings(null, form({ planId: mine.plan.id, replyBy: addDays(mine.plan.endDate!, 3), own: "" }))).toMatchObject({ ok: false, fieldErrors: { replyBy: [expect.stringContaining("before the trip ends")] } });
  });
});

describe("the page’s address", () => {
  it("says in a sentence why an address will not do: too short, reserved, taken", async () => {
    const planId = mine.plan.id;
    expect(await checkPageAddress(null, form({ planId, address: "ab" }))).toMatchObject({ ok: false, error: expect.stringContaining("too short") });
    expect(await checkPageAddress(null, form({ planId, address: "Settings" }))).toMatchObject({ ok: false, error: expect.stringContaining("keeps for itself") });
    expect(await checkPageAddress(null, form({ planId, address: "!!!" }))).toMatchObject({ ok: false });
    expect(await checkPageAddress(null, form({ planId, address: theirs.site!.slug }))).toMatchObject({ ok: false, error: expect.stringContaining("already has") });
    expect(await savePageAddress(null, form({ planId, address: theirs.site!.slug }))).toMatchObject({ ok: false, fieldErrors: { address: [expect.any(String)] } });
    expect((await siteOf(mine)).slug).toBe(mine.site!.slug);
  });

  it("turns what she typed into an address, says it is free, and saves it", async () => {
    const planId = mine.plan.id;
    expect(await checkPageAddress(null, form({ planId, address: "Hartley Xmas at the Lake!" }))).toMatchObject({ ok: true, slug: "hartley-xmas-at-the-lake", address: "etoile.app/hartley-xmas-at-the-lake", same: false });
    expect(await checkPageAddress(null, form({ planId, address: mine.site!.slug }))).toMatchObject({ ok: true, same: true });
    expect(await savePageAddress(null, form({ planId, address: "Hartley Xmas at the Lake!" }))).toMatchObject({ ok: true, slug: "hartley-xmas-at-the-lake" });
    expect((await siteOf(mine)).slug).toBe("hartley-xmas-at-the-lake");
    // The old address is not there any more; every household's link moved with the page.
    expect(await visitorFor(mine.site!.slug)).toEqual({ state: "not_found" });
    expect(await findGuestByToken("hartley-xmas-at-the-lake", mine.parties[1].guestToken)).not.toBeNull();
    await savePageAddress(null, form({ planId, address: mine.site!.slug }));
  });

  it("writes the address from where the app is really served, never from a fixed name (P22)", async () => {
    const planId = mine.plan.id;
    requestHeaders.set("host", "localhost:3000");
    expect(await checkPageAddress(null, form({ planId, address: "Hartley Xmas" }))).toMatchObject({ ok: true, address: "localhost:3000/hartley-xmas" });
    expect(await checkPageAddress(null, form({ planId, address: theirs.site!.slug }))).toMatchObject({ ok: false, error: `Someone already has localhost:3000/${theirs.site!.slug}. Try adding a year or a place.` });
    requestHeaders.set("x-forwarded-host", "plans.example.org");
    expect(await checkPageAddress(null, form({ planId, address: "Hartley Xmas" }))).toMatchObject({ ok: true, address: "plans.example.org/hartley-xmas" });
  });

  it("keeps an address she has given up out of every other account’s reach, and free for her (S17)", async () => {
    const before = mine.site!.slug;
    expect(await savePageAddress(null, form({ planId: mine.plan.id, address: "hartley-new-year" }))).toMatchObject({ ok: true, slug: "hartley-new-year" });
    // Straight away, another account asks for the address the family's links were sent with.
    currentUser.id = theirs.plan.ownerId;
    expect(await checkPageAddress(null, form({ planId: theirs.plan.id, address: before }))).toMatchObject({ ok: false, error: expect.stringContaining("already has") });
    expect(await savePageAddress(null, form({ planId: theirs.plan.id, address: before }))).toMatchObject({ ok: false, fieldErrors: { address: [expect.any(String)] } });
    expect((await siteOf(theirs)).slug).toBe(theirs.site!.slug);
    // She can go back to it herself, whenever she likes.
    currentUser.id = lydiaId;
    expect(await checkPageAddress(null, form({ planId: mine.plan.id, address: before }))).toMatchObject({ ok: true, same: false });
    expect(await savePageAddress(null, form({ planId: mine.plan.id, address: before }))).toMatchObject({ ok: true, slug: before });
    expect((await siteOf(mine)).slug).toBe(before);
  });
});

describe("savePagePasscode", () => {
  it("refuses a passcode that would fall to plain counting, and says what to do instead (S3)", async () => {
    const planId = mine.plan.id;
    expect(await savePagePasscode(null, form({ planId, on: "1", passcode: "1234" }))).toMatchObject({ ok: false, fieldErrors: { passcode: ["Use at least 6 letters or numbers. A short one is easy to guess."] } });
    expect(await savePagePasscode(null, form({ planId, on: "1", passcode: "122519" }))).toMatchObject({ ok: false, fieldErrors: { passcode: [expect.stringContaining("at least 8 numbers")] } });
    expect(await siteOf(mine)).toMatchObject({ access: "link", passcodeHash: null });
  });

  it("sets a passcode that a visitor must then enter, and takes it off again", async () => {
    const planId = mine.plan.id;
    expect(await savePagePasscode(null, form({ planId, on: "1", passcode: "abc" }))).toMatchObject({ ok: false, fieldErrors: { passcode: [expect.stringContaining("at least")] } });
    expect(await savePagePasscode(null, form({ planId, on: "1", passcode: "lake house" }))).toEqual({ ok: true });
    const site = await siteOf(mine);
    expect(site.access).toBe("passcode");
    // Never the passcode itself.
    expect(site.passcodeHash).not.toContain("lake house");
    expect(await visitorFor(site.slug)).toMatchObject({ state: "locked" });
    expect(await checkSitePasscode(site.slug, "lake house")).toEqual({ ok: true });
    // Left empty with one set: the one that is there stays.
    expect(await savePagePasscode(null, form({ planId, on: "1", passcode: "" }))).toEqual({ ok: true });
    expect((await siteOf(mine)).passcodeHash).toBe(site.passcodeHash);
    expect(await savePagePasscode(null, form({ planId, on: "0", passcode: "" }))).toEqual({ ok: true });
    expect(await siteOf(mine)).toMatchObject({ access: "link", passcodeHash: null });
    expect(await visitorFor(site.slug)).toMatchObject({ state: "open", viewer: "everyone" });
  });
});

describe("putting the page up and taking it down", () => {
  it("takes it down for every visitor and every link, and puts it up again", async () => {
    const planId = mine.plan.id;
    const slug = mine.site!.slug;
    const token = mine.parties[1].guestToken;
    expect(await takePageDown(null, form({ planId }))).toEqual({ ok: true });
    expect(await siteOf(mine)).toMatchObject({ status: "unpublished" });
    expect(await visitorFor(slug)).toEqual({ state: "not_found" });
    expect(await visitorFor(slug, token)).toEqual({ state: "not_found" });
    expect(await putPageUp(null, form({ planId }))).toEqual({ ok: true });
    expect(await visitorFor(slug)).toMatchObject({ state: "open" });
    expect((await siteOf(mine)).publishedAt).toBeInstanceOf(Date);
  });

  it("moves a take-down day that has already come, so the page really is up", async () => {
    const planId = mine.plan.id;
    await t.db.update(schema.sites).set({ status: "unpublished", unpublishOn: "2020-01-01" }).where(eq(schema.sites.planId, planId));
    expect(await putPageUp(null, form({ planId }))).toEqual({ ok: true });
    const site = await siteOf(mine);
    expect(site.unpublishOn! > localDateOf(new Date(), mine.plan.tz)).toBe(true);
    expect(await visitorFor(site.slug)).toMatchObject({ state: "open" });
    await t.db.update(schema.sites).set({ unpublishOn: mine.site!.unpublishOn }).where(eq(schema.sites.planId, planId));
  });

  it("will not put up a page that asks for a passcode nobody has chosen", async () => {
    const planId = mine.plan.id;
    await t.db.update(schema.sites).set({ status: "draft", access: "passcode", passcodeHash: null }).where(eq(schema.sites.planId, planId));
    expect(await putPageUp(null, form({ planId }))).toMatchObject({ ok: false, fieldErrors: { passcode: [expect.any(String)] } });
    expect(await siteOf(mine)).toMatchObject({ status: "draft" });
    await t.db.update(schema.sites).set({ status: "published", access: "link" }).where(eq(schema.sites.planId, planId));
  });

  it("keeps the page up for good, or takes it down 30 days after the last day", async () => {
    const planId = mine.plan.id;
    expect(await setTakeDownDay(null, form({ planId, keep: "1" }))).toEqual({ ok: true });
    expect((await siteOf(mine)).unpublishOn).toBeNull();
    expect(await setTakeDownDay(null, form({ planId, keep: "0" }))).toEqual({ ok: true });
    expect((await siteOf(mine)).unpublishOn).toBe(addDays(mine.plan.endDate!, 30));
  });
});

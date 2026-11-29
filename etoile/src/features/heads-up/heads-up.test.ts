import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const currentUser: { id: string | null } = { id: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => {
    if (!currentUser.id) throw new Error("REDIRECT /sign-in");
    return { id: currentUser.id };
  },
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

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { muteKey, type BriefingItem } from "@/lib/intel/briefing-types";
import { HTTP_DEFAULTS } from "@/lib/intel/http";
import { stubFetch } from "@/lib/intel/providers/test-support";
import type { PlanData } from "@/lib/plan-data";
import { dismissHeadsUp, markHeadsUpDone, muteHeadsUpKind, restoreHeadsUp, unmuteHeadsUpKind } from "./actions";
import { loadHeadsUp, loadHomeHeadsUp, loadPlanHeadsUp } from "./queries";
import { isBucket, mutedKinds, planIdOfKey, readHeadsUpStates } from "./state";

// A Thursday afternoon, 23 days before the example plan starts on Saturday, December 19, 2026.
const NOW = new Date("2026-11-26T21:30:00Z");
const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };
const original = { ...HTTP_DEFAULTS };

let t: TestDb;
type TestUser = { id: string; units: "imperial"; timeStyle: "12h_with_24h"; militaryStyle: "1441" };
let lydia: TestUser;
let stranger: TestUser;
let plan: PlanData;
let strangersPlanId: string;

async function addUser(email: string): Promise<TestUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name: email.split("@")[0], passwordHash: "x", home }).returning();
  return { id: row.id, units: "imperial", timeStyle: "12h_with_24h", militaryStyle: "1441" };
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com");
  stranger = await addUser("someone.else@example.com");
  const seeded = await seedExamplePlan({ id: lydia.id, home }, { now: NOW });
  const theirs = await seedExamplePlan({ id: stranger.id, home }, { now: NOW });
  strangersPlanId = theirs.planId!;
  // These tests are about a plan of her own with plenty to say, and the seeded trip is a handy
  // one. As the example it would never "need her" (decision 1: src/lib/intel/briefing.ts keeps an
  // example's notes out of "Needs you" and out of the count), so here it is hers.
  await t.db.update(schema.plans).set({ isExample: false });
  plan = (await findPlanData(lydia, seeded.planId!))!;
});
afterAll(() => t.close());
beforeEach(async () => {
  currentUser.id = lydia.id;
  await t.db.delete(schema.briefingStates);
  await t.db.delete(schema.signalCache);
  HTTP_DEFAULTS.retries = 0;
  HTTP_DEFAULTS.retryDelayMs = 0;
  // No network in these tests: every source is simply down. The plan's own items remain.
  stubFetch(() => "network-error");
  vi.mocked(refresh).mockClear();
});
afterEach(() => {
  Object.assign(HTTP_DEFAULTS, original);
  vi.unstubAllGlobals();
});

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}
const itemForm = (item: Pick<BriefingItem, "key" | "bucket">) => form({ key: item.key, bucket: item.bucket });
const rows = () => t.db.select().from(schema.briefingStates);

describe("loading Heads up", () => {
  it("Home: the top few across the person's plans", async () => {
    const headsUp = await loadHomeHeadsUp(lydia, { now: NOW });
    expect(headsUp.items.map((item) => [item.ruleId, item.severity, item.headline])).toEqual([
      ["D1", "caution", "Find the minivan."],
      ["D11", "info", "Chris and Dana have not replied."],
    ]);
    expect(headsUp.items.every((item) => item.planId === plan.plan.id && item.planTitle === "Hartley Family Christmas")).toBe(true);
    expect(headsUp).toMatchObject({ needsYouCount: 1, openCount: 6, allClear: null, mostUrgent: null, asOf: NOW.toISOString() });
    // The headlines could not be read, and the screen is told so.
    expect(headsUp.unavailable).toEqual(["News"]);
  });

  it("the Heads up page: everything, in its three groups", async () => {
    const briefing = await loadHeadsUp(lydia, { now: NOW });
    expect(briefing.sections.map((section) => [section.title, section.items.map((item) => item.ruleId)])).toEqual([
      ["Needs you", ["D1"]],
      // P6: Ruth's note to her, from the page (finding F44)
      ["Good to know", ["D11", "D18", "P6", "H6", "H2"]],
      ["In the news", []],
    ]);
    expect(briefing.putAway).toEqual([]);
  });

  it("a plan's hub: its own items, by id or from the PlanData the page already has", async () => {
    const byId = await loadPlanHeadsUp(lydia, plan.plan.id, { now: NOW });
    expect(byId).toMatchObject({ planId: plan.plan.id, planTitle: "Hartley Family Christmas", todayLine: null, allClear: null, muted: [], putAway: [], asOf: NOW.toISOString() });
    expect(byId.top.map((item) => item.ruleId)).toEqual(["D1", "D11", "D18"]);
    expect(byId.items.map((item) => item.ruleId)).toEqual(["D1", "D11", "D18", "P6", "H6", "H2"]);
    const fromData = await loadPlanHeadsUp(lydia, plan, { now: NOW });
    expect(fromData.items.map((item) => item.key)).toEqual(byId.items.map((item) => item.key));
  });

  it("never shows another person's plan", async () => {
    await expect(loadPlanHeadsUp(lydia, strangersPlanId, { now: NOW })).rejects.toThrow("NOT_FOUND");
    const theirs = (await findPlanData(stranger, strangersPlanId))!;
    await expect(loadPlanHeadsUp(lydia, theirs, { now: NOW })).rejects.toThrow("NOT_FOUND");
    await expect(loadPlanHeadsUp(lydia, "not-an-id", { now: NOW })).rejects.toThrow("NOT_FOUND");
    // And Home only ever holds the person's own.
    const mine = await loadHeadsUp(lydia, { now: NOW });
    expect(mine.plans.map((entry) => entry.planId)).toEqual([plan.plan.id]);
  });

  it("covers plans under way, coming up, not dated yet (for the one thing that needs her) and just finished; not archived ones", async () => {
    const base = { ownerId: lydia.id, template: "trip" as const, origin: home, tz: "America/Chicago" };
    const [draft] = await t.db.insert(schema.plans).values({ ...base, title: "Someday" }).returning();
    const [archived] = await t.db.insert(schema.plans).values({ ...base, title: "Put away", startDate: "2026-12-01", endDate: "2026-12-03", archivedAt: NOW }).returning();
    const [justOver] = await t.db.insert(schema.plans).values({ ...base, title: "Last weekend", startDate: "2026-11-20", endDate: "2026-11-22" }).returning();
    const [longOver] = await t.db.insert(schema.plans).values({ ...base, title: "Last month", startDate: "2026-10-20", endDate: "2026-10-22" }).returning();
    try {
      const briefing = await loadHeadsUp(lydia, { now: NOW });
      expect(briefing.plans.map((entry) => entry.planTitle).sort()).toEqual(["Hartley Family Christmas", "Last weekend", "Someday"]);
      // The plan without dates brings only its next thing: the one Home's sentence counts.
      expect(briefing.plans.find((entry) => entry.planTitle === "Someday")?.items.map((item) => item.section)).toEqual(["needs_you"]);
      // The finished one brings nothing that needs her.
      expect(briefing.plans.find((entry) => entry.planTitle === "Last weekend")?.items.filter((item) => item.section === "needs_you")).toEqual([]);
    } finally {
      for (const row of [draft, archived, justOver, longOver]) await t.db.delete(schema.plans).where(eq(schema.plans.id, row.id));
    }
  });

  it("someone whose only plan has no dates yet sees its one next thing, never 'All clear' beside it", async () => {
    const dreamer = await addUser("dreamer@example.com");
    await t.db.insert(schema.plans).values({ ownerId: dreamer.id, template: "trip", title: "Someday", origin: home, tz: "America/Chicago" });
    const headsUp = await loadHomeHeadsUp(dreamer, { now: NOW });
    // Home's sentence names this thing, so Heads up cannot say nothing needs her.
    expect(headsUp.items.map((item) => [item.section, item.headline])).toEqual([["needs_you", "Add the main moments to the schedule."]]);
    expect(headsUp.needsYouCount).toBe(1);
    expect(headsUp.allClear).toBeNull();
  });

  it("someone with no plans gets the one calm line", async () => {
    const nobody = await addUser("new.person@example.com");
    const headsUp = await loadHomeHeadsUp(nobody, { now: NOW });
    expect(headsUp.items).toEqual([]);
    expect(headsUp.allClear).toEqual({ headline: "All clear", detail: "Heads up watches weather, airports, holidays and deadlines for your plans. Make a plan to switch it on.", next: null });
    expect(headsUp.unavailable).toEqual([]);
  });
});

describe("marking an item done or dismissing it", () => {
  it("stores the mark with the band the item was in, and the item leaves the list", async () => {
    const before = await loadHeadsUp(lydia, { now: NOW });
    const replies = before.sections[1].items[0];
    expect(replies).toMatchObject({ ruleId: "D11", headline: "Chris and Dana have not replied." });
    expect(await markHeadsUpDone(null, itemForm(replies))).toEqual({ ok: true, key: replies.key });
    expect(refresh).toHaveBeenCalledTimes(1);
    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ userId: lydia.id, itemKey: replies.key, planId: plan.plan.id, state: "done", bucket: "1:the best day is within a week" });

    const after = await loadHeadsUp(lydia, { now: NOW });
    expect(after.sections[1].items.some((item) => item.key === replies.key)).toBe(false);
    expect(after.putAway.map((item) => [item.key, item.state])).toEqual([[replies.key, "done"]]);
    // The minivan still needs her, so nothing says "All clear".
    expect(after.sections[0].items.map((item) => item.headline)).toEqual(["Find the minivan."]);
    expect(after.allClear).toBeNull();
    expect((await loadHomeHeadsUp(lydia, { now: NOW })).items.map((item) => item.ruleId)).toEqual(["D1", "D18"]);
    expect((await loadPlanHeadsUp(lydia, plan.plan.id, { now: NOW })).putAway.map((item) => item.key)).toEqual([replies.key]);
  });

  it("comes back when the band gets worse: the missing replies, dismissed now, return once the deadline has passed", async () => {
    const replies = (await loadHeadsUp(lydia, { now: NOW })).sections[1].items[0];
    expect((await dismissHeadsUp(null, itemForm(replies))).ok).toBe(true);
    const nextDay = await loadHeadsUp(lydia, { now: new Date("2026-11-28T18:00:00Z") });
    expect(nextDay.sections[1].items.some((item) => item.key === replies.key)).toBe(false);
    // Replies were due Nov 28.
    const late = await loadHeadsUp(lydia, { now: new Date("2026-11-30T18:00:00Z") });
    const back = late.sections[1].items.find((item) => item.key === replies.key);
    expect(back).toMatchObject({ severity: "caution", reopened: true, bucket: "2:past the best day" });
  });

  it("the plan's next thing stays under Needs you when its card is put away: Home still counts it", async () => {
    const car = (await loadHeadsUp(lydia, { now: NOW })).sections[0].items[0];
    expect(car.headline).toBe("Find the minivan.");
    expect((await dismissHeadsUp(null, itemForm(car))).ok).toBe(true);
    const after = await loadHeadsUp(lydia, { now: NOW });
    expect(after.sections[0].items.map((item) => item.key)).toEqual([car.key]);
    expect(after.counts.needsYou).toBe(1);
    expect(after.allClear).toBeNull();
  });

  it("keeps one row per item: a second mark replaces the first", async () => {
    const car = (await loadHeadsUp(lydia, { now: NOW })).sections[0].items[0];
    await markHeadsUpDone(null, itemForm(car));
    await dismissHeadsUp(null, form({ key: car.key, bucket: "3:at or past the last day" }));
    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ state: "dismissed", bucket: "3:at or past the last day" });
  });

  it("bringing it back removes the mark", async () => {
    const car = (await loadHeadsUp(lydia, { now: NOW })).sections[0].items[0];
    await dismissHeadsUp(null, itemForm(car));
    expect(await restoreHeadsUp(null, form({ key: car.key }))).toEqual({ ok: true, key: car.key });
    expect(await rows()).toEqual([]);
    expect((await loadHeadsUp(lydia, { now: NOW })).sections[0].items.map((item) => item.key)).toEqual([car.key]);
    // Undoing something that was never put away is fine.
    expect((await restoreHeadsUp(null, form({ key: car.key }))).ok).toBe(true);
  });

  it("refuses an item of a plan that is not the person's own", async () => {
    currentUser.id = stranger.id;
    const theirs = (await loadHeadsUp(stranger, { now: NOW })).sections[0].items[0];
    currentUser.id = lydia.id;
    expect(await dismissHeadsUp(null, itemForm(theirs))).toEqual({ ok: false, error: "That is no longer on your list." });
    expect(await rows()).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refuses junk, and never stores it", async () => {
    const car = (await loadHeadsUp(lydia, { now: NOW })).sections[0].items[0];
    const bad: Record<string, string>[] = [
      {},
      { key: car.key },
      { key: car.key, bucket: "not a band" },
      { key: car.key, bucket: `2:${"x".repeat(200)}` },
      { key: "nonsense", bucket: car.bucket },
      { key: `${plan.plan.id}:`, bucket: car.bucket },
      { key: `${"x".repeat(400)}`, bucket: car.bucket },
      { key: muteKey(plan.plan.id, "weather"), bucket: car.bucket },
    ];
    for (const fields of bad) {
      const result = await dismissHeadsUp(null, form(fields));
      expect(result.ok, JSON.stringify(fields)).toBe(false);
      if (!result.ok) expect(result.error).toBe("That is no longer on your list.");
    }
    expect(await rows()).toEqual([]);
  });

  it("needs someone signed in", async () => {
    currentUser.id = null;
    await expect(markHeadsUpDone(null, form({ key: "x", bucket: "1:x" }))).rejects.toThrow("REDIRECT /sign-in");
    await expect(restoreHeadsUp(null, form({ key: "x" }))).rejects.toThrow("REDIRECT /sign-in");
    await expect(muteHeadsUpKind(null, form({ planId: plan.plan.id, category: "roads" }))).rejects.toThrow("REDIRECT /sign-in");
  });

  it("one person's marks never touch another's list", async () => {
    const car = (await loadHeadsUp(lydia, { now: NOW })).sections[0].items[0];
    await dismissHeadsUp(null, itemForm(car));
    expect((await loadHeadsUp(stranger, { now: NOW })).sections[0].items.map((item) => item.ruleId)).toEqual(["D1"]);
    // And the stranger cannot remove Lydia's mark by knowing its key.
    currentUser.id = stranger.id;
    await restoreHeadsUp(null, form({ key: car.key }));
    expect(await rows()).toHaveLength(1);
  });
});

describe("muting a kind for a plan", () => {
  it("leaves that kind out of that plan's list until it is unmuted", async () => {
    expect(await muteHeadsUpKind(null, form({ planId: plan.plan.id, category: "roads" }))).toEqual({ ok: true, planId: plan.plan.id, category: "roads" });
    const muted = await loadPlanHeadsUp(lydia, plan.plan.id, { now: NOW });
    expect(muted.muted).toEqual(["roads"]);
    expect(muted.items.map((item) => item.ruleId)).toEqual(["D1", "D11", "D18", "P6", "H6"]);
    expect(await rows()).toMatchObject([{ itemKey: `mute:${plan.plan.id}:roads`, planId: plan.plan.id, state: "dismissed" }]);

    expect((await unmuteHeadsUpKind(null, form({ planId: plan.plan.id, category: "roads" }))).ok).toBe(true);
    const back = await loadPlanHeadsUp(lydia, plan.plan.id, { now: NOW });
    expect(back.muted).toEqual([]);
    expect(back.items.map((item) => item.ruleId)).toContain("H2");
  });

  it("refuses a kind that does not exist, and a plan that is not the person's", async () => {
    expect(await muteHeadsUpKind(null, form({ planId: plan.plan.id, category: "everything" }))).toMatchObject({ ok: false, error: "Choose what to mute." });
    expect(await muteHeadsUpKind(null, form({ planId: strangersPlanId, category: "roads" }))).toEqual({ ok: false, error: "That plan is no longer there." });
    expect(await muteHeadsUpKind(null, form({ planId: "junk", category: "roads" }))).toMatchObject({ ok: false, error: "That plan is no longer there." });
    expect(await rows()).toEqual([]);
  });
});

describe("the stored marks", () => {
  it("reads a plan id out of an item key, and nothing out of junk", () => {
    expect(planIdOfKey(`${plan.plan.id}:left:car:abc`)).toBe(plan.plan.id);
    expect(planIdOfKey(muteKey(plan.plan.id, "news"))).toBe(plan.plan.id);
    expect(planIdOfKey(plan.plan.id)).toBeNull();
    expect(planIdOfKey(`${plan.plan.id}:`)).toBeNull();
    expect(planIdOfKey("left:car:abc")).toBeNull();
    expect(planIdOfKey("")).toBeNull();
  });

  it("knows a value band when it sees one", () => {
    expect(isBucket("2:past the best day")).toBe(true);
    expect(isBucket("315:delay 60 or more")).toBe(true);
    expect(isBucket("0:")).toBe(true);
    expect(isBucket("past the best day")).toBe(false);
    expect(isBucket("2:line\nbreak")).toBe(false);
    expect(isBucket("")).toBe(false);
  });

  it("removes a person's marks with their plan", async () => {
    const car = (await loadHeadsUp(stranger, { now: NOW })).sections[0].items[0];
    currentUser.id = stranger.id;
    await dismissHeadsUp(null, itemForm(car));
    expect(await readHeadsUpStates(stranger.id)).toHaveLength(1);
    expect(mutedKinds(await readHeadsUpStates(stranger.id), strangersPlanId)).toEqual([]);
    await t.db.delete(schema.plans).where(eq(schema.plans.id, strangersPlanId));
    expect(await readHeadsUpStates(stranger.id)).toEqual([]);
  });
});

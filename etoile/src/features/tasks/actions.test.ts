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
import { setTaskDone } from "@/features/plans/actions";
import { addTask, removeTask, updateTask } from "./actions";

let t: TestDb;
/** Lydia's plan, and a stranger's. */
let planId: string;
let otherPlanId: string;
let lydiaId: string;
let strangerId: string;
let robId: string;
let ruthId: string;
let otherPersonId: string;
/** Something on the stranger's list. */
let otherTaskId: string;

const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const tasksOf = (plan: string) => t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, plan));
const taskById = async (id: string) => (await t.db.select().from(schema.tasks).where(eq(schema.tasks.id, id)))[0];

async function added(fields: Record<string, string>): Promise<string> {
  const result = await addTask(null, form({ planId, ...fields }));
  if (!result.ok) throw new Error(result.error);
  return result.taskId;
}

beforeAll(async () => {
  t = await createTestDb();
  const [lydia] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia", passwordHash: "x", home }).returning();
  const [stranger] = await t.db.insert(schema.users).values({ email: "stranger@example.com", name: "Sam", passwordHash: "x", home }).returning();
  lydiaId = lydia.id;
  strangerId = stranger.id;
  currentUser.id = lydiaId;
  const [plan] = await t.db.insert(schema.plans).values({ ownerId: lydiaId, template: "family_event", title: "Christmas", origin: home, tz: home.tz }).returning();
  planId = plan.id;
  const [other] = await t.db.insert(schema.plans).values({ ownerId: strangerId, template: "trip", title: "Theirs", origin: home, tz: home.tz }).returning();
  otherPlanId = other.id;
  const [party] = await t.db.insert(schema.parties).values({ planId, name: "The Hartleys" }).returning();
  const people = await t.db
    .insert(schema.people)
    .values(["Rob Hartley", "Ruth Hartley"].map((name) => ({ planId, partyId: party.id, name })))
    .returning();
  [robId, ruthId] = people.map((person) => person.id);
  const [otherParty] = await t.db.insert(schema.parties).values({ planId: otherPlanId, name: "Them" }).returning();
  const [otherPerson] = await t.db.insert(schema.people).values({ planId: otherPlanId, partyId: otherParty.id, name: "Sam" }).returning();
  otherPersonId = otherPerson.id;
  const [otherTask] = await t.db.insert(schema.tasks).values({ planId: otherPlanId, title: "Their job" }).returning();
  otherTaskId = otherTask.id;
});
afterAll(() => t.close());

beforeEach(async () => {
  currentUser.id = lydiaId;
  await t.db.delete(schema.tasks).where(eq(schema.tasks.planId, planId));
});

describe("addTask", () => {
  it("adds a thing to do that counts among the plan's things left, with who and by when", async () => {
    const id = await added({ kind: "todo", title: "  Charge   the camera ", who: robId, dueDate: "2026-12-18" });
    expect(await taskById(id)).toMatchObject({ kind: "todo", title: "Charge the camera", essential: true, assigneePersonId: robId, dueDate: "2026-12-18", done: false, source: "user", claimedByPersonId: null, quantity: null });
  });

  it("adds each new thing after the last one", async () => {
    const first = await added({ title: "One" });
    const second = await added({ title: "Two" });
    expect((await taskById(second)).sortOrder).toBe((await taskById(first)).sortOrder + 1);
    // With no kind sent it is a thing to do.
    expect((await taskById(first)).kind).toBe("todo");
  });

  it("adds something to pack and something to bring, neither of them counted", async () => {
    const pack = await added({ kind: "packing", title: "Swimsuits", dueDate: "2026-12-18" });
    const bring = await added({ kind: "bring", title: "Board games", who: ruthId, quantity: "2", dueDate: "2026-12-18" });
    expect(await taskById(pack)).toMatchObject({ kind: "packing", essential: false, dueDate: null, assigneePersonId: null });
    // For something to bring, "who" is the person bringing it.
    expect(await taskById(bring)).toMatchObject({ kind: "bring", essential: false, claimedByPersonId: ruthId, assigneePersonId: null, quantity: 2, dueDate: null });
  });

  it("says what is wrong and writes nothing", async () => {
    expect(await addTask(null, form({ planId, title: "  " }))).toMatchObject({ ok: false, fieldErrors: { title: ["Say what it is"] } });
    expect(await addTask(null, form({ planId, title: "x", kind: "chore" }))).toMatchObject({ ok: false, error: "Choose what kind of thing it is." });
    expect(await addTask(null, form({ planId, title: "x", dueDate: "2026-13-01" }))).toMatchObject({ ok: false, fieldErrors: { dueDate: ["Choose the day again"] } });
    expect(await addTask(null, form({ planId, title: "x", kind: "bring", quantity: "0" }))).toMatchObject({ ok: false, fieldErrors: { quantity: ["Enter a number from 1 to 999"] } });
    expect(await addTask(null, form({ planId, title: "x".repeat(161) }))).toMatchObject({ ok: false, fieldErrors: { title: ["Use fewer words"] } });
    // Someone from another plan cannot be handed it.
    const stranger = await addTask(null, form({ planId, title: "x", who: otherPersonId }));
    expect(stranger.ok).toBe(false);
    expect(!stranger.ok && stranger.fieldErrors?.who?.[0]).toMatch(/no longer part of this plan/);
    expect(await tasksOf(planId)).toHaveLength(0);
  });

  it("refuses another account's plan", async () => {
    await expect(addTask(null, form({ planId: otherPlanId, title: "Sneaky" }))).rejects.toThrow("NOT_FOUND");
    currentUser.id = strangerId;
    await expect(addTask(null, form({ planId, title: "Sneaky" }))).rejects.toThrow("NOT_FOUND");
    currentUser.id = lydiaId;
    expect((await tasksOf(otherPlanId)).map((task) => task.title)).toEqual(["Their job"]);
    expect(await tasksOf(planId)).toHaveLength(0);
  });
});

describe("updateTask", () => {
  it("hands it to someone, sets a day, renames it, and takes the name off again", async () => {
    const id = await added({ title: "Hold the mail" });
    expect(await updateTask(null, form({ planId, taskId: id, title: "Hold the mail and the paper", who: ruthId, dueDate: "2026-12-16", quantity: "" }))).toMatchObject({ ok: true, taskId: id });
    expect(await taskById(id)).toMatchObject({ title: "Hold the mail and the paper", assigneePersonId: ruthId, dueDate: "2026-12-16", essential: true });
    await updateTask(null, form({ planId, taskId: id, title: "Hold the mail and the paper", who: "", dueDate: "" }));
    expect(await taskById(id)).toMatchObject({ assigneePersonId: null, dueDate: null });
  });

  it("puts a name on something to bring, and leaves a name a guest typed alone unless told", async () => {
    const id = await added({ kind: "bring", title: "Cookies", quantity: "3" });
    // A guest took it on the page by typing a name.
    await t.db.update(schema.tasks).set({ claimedByName: "Megan" }).where(eq(schema.tasks.id, id));
    await updateTask(null, form({ planId, taskId: id, title: "Christmas cookies", who: "typed", quantity: "4" }));
    expect(await taskById(id)).toMatchObject({ title: "Christmas cookies", claimedByName: "Megan", claimedByPersonId: null, quantity: 4 });
    // Naming someone on the list replaces the typed name.
    await updateTask(null, form({ planId, taskId: id, title: "Christmas cookies", who: ruthId, quantity: "" }));
    expect(await taskById(id)).toMatchObject({ claimedByName: null, claimedByPersonId: ruthId, quantity: null, assigneePersonId: null });
    // "Nobody yet" frees it again.
    await updateTask(null, form({ planId, taskId: id, title: "Christmas cookies", who: "" }));
    expect(await taskById(id)).toMatchObject({ claimedByName: null, claimedByPersonId: null });
  });

  it("says what is wrong and leaves it as it was", async () => {
    const id = await added({ title: "Hold the mail", who: robId });
    expect(await updateTask(null, form({ planId, taskId: id, title: "" }))).toMatchObject({ ok: false, fieldErrors: { title: ["Say what it is"] } });
    const stranger = await updateTask(null, form({ planId, taskId: id, title: "Hold the mail", who: otherPersonId }));
    expect(!stranger.ok && stranger.fieldErrors?.who?.[0]).toMatch(/no longer part of this plan/);
    expect(await taskById(id)).toMatchObject({ title: "Hold the mail", assigneePersonId: robId });
  });

  it("refuses a thing that is not on this plan's list", async () => {
    expect(await updateTask(null, form({ planId, taskId: otherTaskId, title: "Mine now" }))).toMatchObject({ ok: false, error: "That’s no longer on the list." });
    expect(await updateTask(null, form({ planId, taskId: "nonsense", title: "x" }))).toMatchObject({ ok: false });
    await expect(updateTask(null, form({ planId: otherPlanId, taskId: otherTaskId, title: "Mine now" }))).rejects.toThrow("NOT_FOUND");
    expect((await taskById(otherTaskId)).title).toBe("Their job");
  });
});

describe("removeTask", () => {
  it("takes it off the list", async () => {
    const id = await added({ title: "Hold the mail" });
    expect(await removeTask(null, form({ planId, taskId: id }))).toMatchObject({ ok: true, taskId: id });
    expect(await tasksOf(planId)).toHaveLength(0);
    // A second press finds nothing to remove, and says so plainly.
    expect(await removeTask(null, form({ planId, taskId: id }))).toMatchObject({ ok: false, error: "That’s no longer on the list." });
  });

  it("refuses a thing of another plan, and another account's plan", async () => {
    expect(await removeTask(null, form({ planId, taskId: otherTaskId }))).toMatchObject({ ok: false });
    await expect(removeTask(null, form({ planId: otherPlanId, taskId: otherTaskId }))).rejects.toThrow("NOT_FOUND");
    expect(await tasksOf(otherPlanId)).toHaveLength(1);
  });
});

describe("ticking one off (the trip's own action, used by this list too)", () => {
  it("marks a thing done and brings it back", async () => {
    const id = await added({ title: "Hold the mail" });
    expect(await setTaskDone(null, form({ planId, taskId: id, done: "true" }))).toMatchObject({ ok: true, done: true });
    expect(await taskById(id)).toMatchObject({ done: true });
    expect((await taskById(id)).doneAt).toBeInstanceOf(Date);
    expect(await setTaskDone(null, form({ planId, taskId: id, done: "false" }))).toMatchObject({ ok: true, done: false });
    expect(await taskById(id)).toMatchObject({ done: false, doneAt: null });
  });
});

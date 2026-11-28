import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const session: { user: Record<string, unknown> | null } = { user: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async (next?: string) => {
    if (!session.user) throw new Error(`REDIRECT /sign-in?next=${next ?? ""}`);
    return session.user;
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
// The real seeding, wrapped so one test can make it fail.
vi.mock("@/features/plans/seed", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/plans/seed")>();
  return { ...actual, seedExamplePlan: vi.fn(actual.seedExamplePlan) };
});

import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { removeExamplePlan } from "@/features/plans/actions";
import { seedExamplePlan } from "@/features/plans/seed";
import { lookAroundExample } from "./actions";
import { loadHomeBase } from "./queries";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

type TestUser = Omit<typeof schema.users.$inferSelect, "passwordHash">;
let t: TestDb;
let lydia: TestUser;
let mallory: TestUser;

async function addUser(email: string, name: string): Promise<TestUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME }).returning();
  await t.db.insert(schema.clocks).values({ userId: row.id, place: HOME, isHome: true });
  const { passwordHash: _hash, ...user } = row;
  void _hash;
  return user;
}

const plansOf = (userId: string) => t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, userId));
const fresh = async (user: TestUser): Promise<TestUser> => {
  const [row] = await t.db.select().from(schema.users).where(eq(schema.users.id, user.id));
  const { passwordHash: _hash, ...rest } = row;
  void _hash;
  return rest;
};
/** What an action that ends in redirect() does under test: it throws where it would have left. */
const leftFor = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("REDIRECT ")) return error.message.slice("REDIRECT ".length);
    throw error;
  }
  throw new Error("the action did not redirect");
};

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  mallory = await addUser("mallory@example.com", "Mallory Vale");
});
afterAll(() => t.close());
beforeEach(() => {
  session.user = lydia;
  vi.mocked(seedExamplePlan).mockClear();
});

describe("lookAroundExample", () => {
  it("brings the example back for someone who removed it, and opens it", async () => {
    // A new account's example, then removed: Home is the first run, offering it again.
    await seedExamplePlan(lydia);
    await removeExamplePlan(null);
    lydia = await fresh(lydia);
    session.user = lydia;
    expect(await plansOf(lydia.id)).toEqual([]);
    expect((await loadHomeBase(lydia, { now: new Date() })).firstRun).toEqual({ canShowExample: true });

    const went = await leftFor(() => lookAroundExample(null, new FormData()));
    const [plan] = await plansOf(lydia.id);
    expect(plan).toMatchObject({ isExample: true, title: "Hartley Family Christmas", ownerId: lydia.id });
    expect(went).toBe(`/plans/${plan.id}`);
    expect((await fresh(lydia)).exampleState).toBe("seeded");
    // It came with everything a new account's example has: the people, the page, the clock.
    expect(await t.db.select().from(schema.people).where(eq(schema.people.planId, plan.id))).toHaveLength(9);
    expect(await t.db.select().from(schema.sites).where(eq(schema.sites.planId, plan.id))).toHaveLength(1);
    // Home is no longer the first run: the example is on its plate, as her only plan.
    const home = await loadHomeBase(await fresh(lydia), { now: new Date() });
    expect(home.firstRun).toBeNull();
    expect(home.example).toEqual({ planId: plan.id, href: `/plans/${plan.id}`, onlyPlan: true });
  });

  it("opens the example that is already there rather than making a second", async () => {
    const [before] = await plansOf(lydia.id);
    expect(await leftFor(() => lookAroundExample(null))).toBe(`/plans/${before.id}`);
    expect(await leftFor(() => lookAroundExample(null))).toBe(`/plans/${before.id}`);
    expect((await plansOf(lydia.id)).filter((plan) => plan.isExample)).toHaveLength(1);
  });

  it("sends a signed-out person to sign in, and makes nothing", async () => {
    session.user = null;
    expect(await leftFor(() => lookAroundExample(null))).toBe("/sign-in?next=/");
    expect(vi.mocked(seedExamplePlan)).not.toHaveBeenCalled();
  });

  it("is only ever about the person asking: nothing sent by the browser can point it at another account", async () => {
    session.user = mallory;
    // A form that names Lydia's account and plan changes nothing: the action reads no fields.
    const [lydias] = await plansOf(lydia.id);
    const form = new FormData();
    form.set("planId", lydias.id);
    form.set("userId", lydia.id);
    form.set("ownerId", lydia.id);
    const went = await leftFor(() => lookAroundExample(null, form));
    const [mine] = await plansOf(mallory.id);
    expect(went).toBe(`/plans/${mine.id}`);
    expect(mine.id).not.toBe(lydias.id);
    expect(mine.ownerId).toBe(mallory.id);
    // Lydia still has exactly her one example, untouched.
    expect((await plansOf(lydia.id)).map((plan) => plan.id)).toEqual([lydias.id]);
  });

  it("says so, and stays on Home, when the example cannot be made", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      vi.mocked(seedExamplePlan).mockRejectedValueOnce(new Error("the database is away"));
      expect(await lookAroundExample(null)).toEqual({ ok: false, error: "We couldn’t open the example just now. Try again in a moment." });
      vi.mocked(seedExamplePlan).mockResolvedValueOnce({ planId: null, created: false });
      expect(await lookAroundExample(null)).toEqual({ ok: false, error: "We couldn’t open the example just now. Try again in a moment." });
      // The reason is logged for us, never shown to her.
      expect(errors).toHaveBeenCalledTimes(1);
    } finally {
      errors.mockRestore();
    }
  });
});

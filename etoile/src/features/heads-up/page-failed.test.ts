// When Heads up cannot be worked out at all, the page is told so: it never throws, and it
// never says "all clear" about something nobody looked at.

import { afterAll, beforeAll, expect, it, vi } from "vitest";

vi.mock("@/lib/intel/gather", () => ({
  gatherBriefing: async () => {
    throw new Error("everything is down");
  },
}));

import { schema } from "@/db";
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { seedExamplePlan } from "@/features/plans/seed";
import type { SessionUser } from "@/lib/auth";
import { loadHeadsUpPage } from "./queries";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const NOW = new Date("2026-11-26T21:30:00Z");

let t: TestDb;
let user: SessionUser;

beforeAll(async () => {
  t = await createTestDb();
  const [row] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia Hartley", passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  const { passwordHash: _hash, ...rest } = row as User;
  void _hash;
  user = rest;
  await seedExamplePlan(user, { now: NOW });
});
afterAll(() => t.close());

it("says it failed, with nothing in the list and no all-clear", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  const page = await loadHeadsUpPage(user, { now: NOW });
  expect(page.failed).toBe(true);
  expect(page.sections).toEqual([]);
  expect(page.allClear).toBeNull();
  expect(page.counts).toEqual({ open: 0, needsYou: 0 });
  expect(page.putAway).toEqual([]);
  expect(page.muted).toEqual([]);
  expect(page.unavailable).toEqual(["Heads up"]);
  expect(quiet).toHaveBeenCalled();
  quiet.mockRestore();
});

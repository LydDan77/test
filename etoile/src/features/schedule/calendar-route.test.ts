import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The calendar file's route handler: GET /api/plan-calendar/<planId>. Who is asking is stubbed;
// everything else is the real code against a private database.
let asking: unknown = null;
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getUser: async () => asking,
}));

import { GET } from "@/app/api/plan-calendar/[planId]/route";
import { schema } from "@/db";
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { seedExamplePlan } from "@/features/plans/seed";
import type { SessionUser } from "@/lib/auth";

const NOW = new Date("2026-11-26T21:30:00Z");
const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
let planId: string;

async function makeUser(email: string, name: string): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  const { passwordHash: _hash, ...user } = row as User;
  void _hash;
  return user;
}

const ask = (id: string, query = "") => GET(new Request(`http://localhost:3000/api/plan-calendar/${id}${query}`), { params: Promise.resolve({ planId: id }) });

beforeAll(async () => {
  t = await createTestDb();
  lydia = await makeUser("lydia@example.com", "Lydia Hartley");
  stranger = await makeUser("sam@example.com", "Sam Stranger");
  const seeded = await seedExamplePlan(lydia, { now: NOW });
  planId = seeded.planId!;
});
afterAll(() => t.close());

describe("GET /api/plan-calendar/<planId>", () => {
  it("gives the plan's owner the whole trip as a calendar file", async () => {
    asking = lydia;
    const response = await ask(planId);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="Hartley-Family-Christmas.ics"');
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const file = await response.text();
    expect(file.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(file).toContain("SUMMARY:Christmas Eve dinner");
    expect(file).toContain("SUMMARY:Stay: Lakeside house");
    expect(file.match(/BEGIN:VEVENT/g)!.length).toBeGreaterThan(10);
  });

  it("gives one thing by itself when asked for it", async () => {
    asking = lydia;
    const items = await t.db.select().from(schema.itineraryItems);
    const dinner = items.find((item) => item.title === "Christmas Eve dinner")!;
    const response = await ask(planId, `?item=${encodeURIComponent(`item:${dinner.id}`)}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="Christmas-Eve-dinner.ics"');
    const file = await response.text();
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(file).toContain("SUMMARY:Christmas Eve dinner");
    // Something that is not on the schedule is not found.
    expect((await ask(planId, "?item=item:nothing")).status).toBe(404);
  });

  it("refuses anyone who is not signed in, and gives another account nothing of the plan", async () => {
    asking = null;
    const signedOut = await ask(planId);
    expect(signedOut.status).toBe(401);
    expect(await signedOut.text()).not.toContain("VCALENDAR");

    asking = stranger;
    const other = await ask(planId);
    expect(other.status).toBe(404);
    expect(await other.text()).toBe("There is no such plan.");
    // A plan that does not exist, and junk, are the same answer.
    expect((await ask("0000000000zz")).status).toBe(404);
    expect((await ask("../../etc/passwd")).status).toBe(404);
  });
});

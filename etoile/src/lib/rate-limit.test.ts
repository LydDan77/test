import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import {
  describeWait,
  pruneRateLimits,
  rateLimit,
  rateLimitDisabled,
  rateLimitKey,
  rateLimitUsed,
  refundRateLimit,
  resetRateLimit,
} from "./rate-limit";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

const saved = { ...process.env };
afterEach(() => {
  process.env.RATE_LIMIT_DISABLED = saved.RATE_LIMIT_DISABLED;
  process.env.VERCEL = saved.VERCEL;
  if (saved.RATE_LIMIT_DISABLED === undefined) delete process.env.RATE_LIMIT_DISABLED;
  if (saved.VERCEL === undefined) delete process.env.VERCEL;
});

const MINUTE = 60_000;
const at = (ms: number) => new Date(Date.UTC(2026, 11, 1, 12, 0, 0) + ms);

describe("rateLimit", () => {
  it("allows up to the limit, then refuses", async () => {
    const key = rateLimitKey("test-basic", "a");
    const options = { limit: 3, windowMs: 10 * MINUTE };
    expect(await rateLimit(key, { ...options, now: at(0) })).toEqual({ ok: true, remaining: 2, retryAfterMs: 10 * MINUTE });
    expect(await rateLimit(key, { ...options, now: at(1000) })).toMatchObject({ ok: true, remaining: 1 });
    expect(await rateLimit(key, { ...options, now: at(2000) })).toMatchObject({ ok: true, remaining: 0 });
    const refused = await rateLimit(key, { ...options, now: at(3000) });
    expect(refused).toEqual({ ok: false, remaining: 0, retryAfterMs: 10 * MINUTE - 3000 });
    // Still refused later in the same window, and the wait shrinks.
    expect(await rateLimit(key, { ...options, now: at(9 * MINUTE) })).toEqual({ ok: false, remaining: 0, retryAfterMs: MINUTE });
  });

  it("starts counting again when the window ends", async () => {
    const key = rateLimitKey("test-window", "a");
    const options = { limit: 2, windowMs: MINUTE };
    await rateLimit(key, { ...options, now: at(0) });
    await rateLimit(key, { ...options, now: at(10) });
    expect((await rateLimit(key, { ...options, now: at(59_999) })).ok).toBe(false);
    // Exactly one window after the first attempt, the count starts again.
    expect(await rateLimit(key, { ...options, now: at(MINUTE) })).toEqual({ ok: true, remaining: 1, retryAfterMs: MINUTE });
    expect((await rateLimit(key, { ...options, now: at(MINUTE + 1) })).ok).toBe(true);
    expect((await rateLimit(key, { ...options, now: at(MINUTE + 2) })).ok).toBe(false);
  });

  it("keeps separate counts for separate keys", async () => {
    const options = { limit: 1, windowMs: MINUTE, now: at(0) };
    expect((await rateLimit(rateLimitKey("test-keys", "a"), options)).ok).toBe(true);
    expect((await rateLimit(rateLimitKey("test-keys", "b"), options)).ok).toBe(true);
    expect((await rateLimit(rateLimitKey("test-keys", "a"), options)).ok).toBe(false);
    expect((await rateLimit(rateLimitKey("test-other", "a"), options)).ok).toBe(true);
  });

  it("counts concurrent attempts exactly once each", async () => {
    const key = rateLimitKey("test-concurrent", "a");
    const results = await Promise.all(
      Array.from({ length: 20 }, () => rateLimit(key, { limit: 5, windowMs: MINUTE, now: at(0) })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(5);
    expect(results.filter((r) => !r.ok)).toHaveLength(15);
  });

  it("can be reset, for example after a successful sign-in", async () => {
    const key = rateLimitKey("test-reset", "a");
    const options = { limit: 1, windowMs: MINUTE, now: at(0) };
    await rateLimit(key, options);
    expect((await rateLimit(key, options)).ok).toBe(false);
    await resetRateLimit(key);
    expect((await rateLimit(key, options)).ok).toBe(true);
  });

  it("prunes counters whose window is long over", async () => {
    await rateLimit("prune:old", { limit: 1, windowMs: MINUTE, now: at(0) });
    await rateLimit("prune:new", { limit: 1, windowMs: MINUTE, now: at(48 * 60 * MINUTE) });
    await pruneRateLimits(24 * 60 * MINUTE, at(48 * 60 * MINUTE));
    const keys = (await t.db.select({ key: schema.rateLimits.key }).from(schema.rateLimits)).map((r) => r.key);
    expect(keys).toContain("prune:new");
    expect(keys).not.toContain("prune:old");
  });

  it("works against the real clock too", async () => {
    const key = rateLimitKey("test-real-clock", "a");
    expect((await rateLimit(key, { limit: 1, windowMs: MINUTE })).ok).toBe(true);
    const refused = await rateLimit(key, { limit: 1, windowMs: MINUTE });
    expect(refused.ok).toBe(false);
    expect(refused.retryAfterMs).toBeGreaterThan(MINUTE - 5000);
    expect(refused.retryAfterMs).toBeLessThanOrEqual(MINUTE);
  });
});

describe("looking without counting, and giving one back", () => {
  it("reads how much of a window is used without using any of it", async () => {
    const key = rateLimitKey("test-used", "a");
    const options = { limit: 3, windowMs: 10 * MINUTE };
    expect(await rateLimitUsed(key, { windowMs: options.windowMs, now: at(0) })).toEqual({ count: 0, retryAfterMs: 0 });
    await rateLimit(key, { ...options, now: at(0) });
    await rateLimit(key, { ...options, now: at(1000) });
    // Looking, however often, counts nothing.
    for (let i = 0; i < 5; i++) expect(await rateLimitUsed(key, { windowMs: options.windowMs, now: at(2000) })).toEqual({ count: 2, retryAfterMs: 10 * MINUTE - 2000 });
    expect(await rateLimit(key, { ...options, now: at(3000) })).toMatchObject({ ok: true, remaining: 0 });
    // A window that has ended counts as nothing.
    expect(await rateLimitUsed(key, { windowMs: options.windowMs, now: at(10 * MINUTE) })).toEqual({ count: 0, retryAfterMs: 0 });
  });

  it("gives one attempt back, never below zero, without moving the window", async () => {
    const key = rateLimitKey("test-refund", "a");
    const options = { limit: 2, windowMs: 10 * MINUTE };
    await rateLimit(key, { ...options, now: at(0) });
    await rateLimit(key, { ...options, now: at(1000) });
    expect(await rateLimit(key, { ...options, now: at(2000) })).toMatchObject({ ok: false });
    await refundRateLimit(key); // 3 -> 2
    await refundRateLimit(key); // 2 -> 1
    expect(await rateLimit(key, { ...options, now: at(3000) })).toEqual({ ok: true, remaining: 0, retryAfterMs: 10 * MINUTE - 3000 });
    for (let i = 0; i < 5; i++) await refundRateLimit(key);
    expect(await rateLimitUsed(key, { windowMs: options.windowMs, now: at(4000) })).toEqual({ count: 0, retryAfterMs: 10 * MINUTE - 4000 });
    // A key nobody has counted against is left alone.
    await expect(refundRateLimit(rateLimitKey("test-refund", "nobody"))).resolves.toBeUndefined();
  });

  it("with limits switched off, nothing is used and nothing is refunded", async () => {
    const key = rateLimitKey("test-used-off", "a");
    await rateLimit(key, { limit: 3, windowMs: 10 * MINUTE });
    process.env.RATE_LIMIT_DISABLED = "1";
    expect(await rateLimitUsed(key, { windowMs: 10 * MINUTE })).toEqual({ count: 0, retryAfterMs: 0 });
    await refundRateLimit(key);
    process.env.RATE_LIMIT_DISABLED = "0";
    expect((await rateLimitUsed(key, { windowMs: 10 * MINUTE })).count).toBe(1);
    await expect(rateLimitUsed(key, { windowMs: Number.NaN })).rejects.toThrow(RangeError);
  });
});

describe("whose clock decides", () => {
  it("is the database's, so an instance with a fast clock cannot reset a count or stretch a wait", async () => {
    const key = rateLimitKey("test-db-clock", "a");
    const options = { limit: 2, windowMs: 10 * MINUTE };
    await rateLimit(key, options);
    await rateLimit(key, options);
    expect((await rateLimit(key, options)).ok).toBe(false);

    // This server instance's own clock now runs half an hour ahead of the database's.
    // The embedded test database reads its time through Date.now(), so only what application
    // code gets from `new Date()` is moved; the database's clock is checked to have stayed put.
    const { sql } = await import("drizzle-orm");
    const databaseNow = async () => {
      const result = await t.db.execute(sql`select (extract(epoch from now()) * 1000)::double precision as ms`);
      return Number((result as unknown as { rows: { ms: number }[] }).rows[0].ms);
    };
    const RealDate = Date;
    class FastDate extends RealDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(RealDate.now() + 30 * MINUTE);
        else super(...(args as [number]));
      }
    }
    vi.stubGlobal("Date", FastDate);
    try {
      expect(new Date().getTime() - RealDate.now()).toBeGreaterThan(29 * MINUTE);
      expect(Math.abs((await databaseNow()) - RealDate.now())).toBeLessThan(MINUTE);
      // Still refused: the window is judged by the database's clock.
      const refused = await rateLimit(key, options);
      expect(refused.ok).toBe(false);
      // And the wait is what is left of the window, never more than the window.
      expect(refused.retryAfterMs).toBeGreaterThan(9 * MINUTE);
      expect(refused.retryAfterMs).toBeLessThanOrEqual(10 * MINUTE);
      // A key first counted by the fast instance starts its window at the database's time too.
      const fresh = await rateLimit(rateLimitKey("test-db-clock", "b"), options);
      expect(fresh.retryAfterMs).toBeLessThanOrEqual(10 * MINUTE);
      const [row] = await t.db.select().from(schema.rateLimits).where(eq(schema.rateLimits.key, rateLimitKey("test-db-clock", "b")));
      expect(Math.abs(row.windowStart.getTime() - RealDate.now())).toBeLessThan(MINUTE);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never reports a wait longer than the window, even for a row whose window starts in the future", async () => {
    const key = rateLimitKey("test-future-window", "a");
    await t.db.insert(schema.rateLimits).values({ key, count: 5, windowStart: new Date(Date.now() + 30 * MINUTE) });
    const refused = await rateLimit(key, { limit: 1, windowMs: 10 * MINUTE });
    expect(refused.ok).toBe(false);
    expect(refused.retryAfterMs).toBe(10 * MINUTE);
  });

  it("prunes by the database's clock when no time is given", async () => {
    await t.db.insert(schema.rateLimits).values([
      { key: "prune-db:old", count: 1, windowStart: new Date(Date.now() - 25 * 60 * MINUTE) },
      { key: "prune-db:new", count: 1, windowStart: new Date(Date.now() - 23 * 60 * MINUTE) },
    ]);
    await pruneRateLimits();
    const keys = (await t.db.select({ key: schema.rateLimits.key }).from(schema.rateLimits)).map((r) => r.key);
    expect(keys).toContain("prune-db:new");
    expect(keys).not.toContain("prune-db:old");
  });
});

describe("options that make no sense", () => {
  it("are refused with a plain message instead of failing inside the database", async () => {
    const key = rateLimitKey("test-bad-options", "a");
    for (const windowMs of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY, 400 * 24 * 60 * MINUTE]) {
      await expect(rateLimit(key, { limit: 3, windowMs }), String(windowMs)).rejects.toThrow(/windowMs must be a number of milliseconds/);
    }
    for (const limit of [Number.NaN, 0, -3, Number.POSITIVE_INFINITY]) {
      await expect(rateLimit(key, { limit, windowMs: MINUTE }), String(limit)).rejects.toThrow(/limit must be a number of at least 1/);
    }
    await expect(rateLimit(key, { limit: 3, windowMs: MINUTE, now: new Date("nope") })).rejects.toThrow(/now is not a valid date/);
    // Nothing was counted by any of them.
    expect(await t.db.select().from(schema.rateLimits).where(eq(schema.rateLimits.key, key))).toEqual([]);
    // They are refused even where limits are switched off, so a mistake shows in development.
    process.env.RATE_LIMIT_DISABLED = "1";
    await expect(rateLimit(key, { limit: 3, windowMs: Number.NaN })).rejects.toThrow(RangeError);
  });
});

describe("rateLimitKey", () => {
  it("keeps the scope readable and hashes who it is about", () => {
    const key = rateLimitKey("sign-in", "lydia@example.com", "203.0.113.9");
    expect(key).toMatch(/^sign-in:[0-9a-f]{32}$/);
    expect(key).not.toContain("lydia");
    expect(key).not.toContain("203.0.113.9");
    expect(rateLimitKey("sign-in", "lydia@example.com", "203.0.113.9")).toBe(key);
    expect(rateLimitKey("sign-in", "lydia@example.com", "203.0.113.10")).not.toBe(key);
    // Parts are separated, so ("ab", "c") and ("a", "bc") differ.
    expect(rateLimitKey("s", "ab", "c")).not.toBe(rateLimitKey("s", "a", "bc"));
    expect(rateLimitKey("s", null, undefined)).toMatch(/^s:[0-9a-f]{32}$/);
  });
});

describe("the off switch", () => {
  it("is on under tests, off with RATE_LIMIT_DISABLED=1, and cannot be turned off on Vercel", async () => {
    delete process.env.RATE_LIMIT_DISABLED;
    delete process.env.VERCEL;
    expect(rateLimitDisabled()).toBe(false);

    process.env.RATE_LIMIT_DISABLED = "1";
    expect(rateLimitDisabled()).toBe(true);
    const key = rateLimitKey("test-disabled", "a");
    for (let i = 0; i < 5; i++) {
      expect(await rateLimit(key, { limit: 1, windowMs: MINUTE })).toEqual({ ok: true, remaining: 1, retryAfterMs: 0 });
    }

    process.env.VERCEL = "1";
    expect(rateLimitDisabled()).toBe(false);
  });

  it("says so loudly, once, when it is off in a production build", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.VERCEL;
    try {
      delete process.env.RATE_LIMIT_DISABLED;
      expect(rateLimitDisabled()).toBe(false); // on by default in production
      expect(warn).not.toHaveBeenCalled();
      process.env.RATE_LIMIT_DISABLED = "1";
      expect(rateLimitDisabled()).toBe(true);
      expect(rateLimitDisabled()).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain("RATE_LIMIT_DISABLED=1 in a production build");
    } finally {
      vi.unstubAllEnvs();
      warn.mockRestore();
    }
  });
});

describe("describeWait", () => {
  it("rounds up to something a person can act on", () => {
    expect(describeWait(1)).toBe("a minute");
    expect(describeWait(60_000)).toBe("a minute");
    expect(describeWait(60_001)).toBe("2 minutes");
    expect(describeWait(15 * MINUTE)).toBe("15 minutes");
    expect(describeWait(59 * MINUTE + 1)).toBe("an hour");
    expect(describeWait(60 * MINUTE)).toBe("an hour");
    expect(describeWait(61 * MINUTE)).toBe("2 hours");
  });
});

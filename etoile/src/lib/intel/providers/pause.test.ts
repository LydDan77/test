import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { newId } from "@/lib/ids";
import { pauseSource, sourcePause } from "./pause";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(schema.signalCache);
});

const NOW = new Date("2026-11-27T12:00:00Z");
const MINUTE = 60_000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

describe("leaving a source alone", () => {
  it("has no pause until one is asked for", async () => {
    expect(await sourcePause("met-norway", NOW)).toBeNull();
    expect(await sourcePause("open-meteo:forecast", NOW)).toBeNull();
  });

  it("pauses a source for exactly as long as asked, and says why", async () => {
    await pauseSource("met-norway", "rate_limited", 30 * MINUTE, "HTTP 429", NOW);
    expect(await sourcePause("met-norway", NOW)).toEqual({ kind: "rate_limited", until: at(30), detail: "HTTP 429" });
    expect(await sourcePause("met-norway", at(29))).toMatchObject({ kind: "rate_limited" });
    expect(await sourcePause("met-norway", at(30))).toBeNull();
    expect(await sourcePause("met-norway", at(31))).toBeNull();
  });

  it("keeps each source's pause to itself", async () => {
    await pauseSource("open-meteo:forecast", "rate_limited", 60 * MINUTE, "Daily limit", NOW);
    expect(await sourcePause("open-meteo:forecast", at(1))).toMatchObject({ kind: "rate_limited" });
    expect(await sourcePause("open-meteo:archive", at(1))).toBeNull();
    expect(await sourcePause("met-norway", at(1))).toBeNull();

    await pauseSource("met-norway", "failing", 5 * MINUTE, "HTTP 502", at(1));
    expect(await sourcePause("met-norway", at(2))).toEqual({ kind: "failing", until: at(6), detail: "HTTP 502" });
    expect(await sourcePause("open-meteo:forecast", at(2))).toMatchObject({ kind: "rate_limited", until: at(60) });
  });

  it("lets the first pause stand when a second arrives while it is in force", async () => {
    await pauseSource("met-norway", "rate_limited", 30 * MINUTE, "first", NOW);
    await pauseSource("met-norway", "rate_limited", 120 * MINUTE, "second", at(1));
    await pauseSource("met-norway", "failing", 5 * MINUTE, "third", at(2));
    expect(await sourcePause("met-norway", at(3))).toEqual({ kind: "rate_limited", until: at(30), detail: "first" });
  });

  it("lets a rate limit replace a short pause after a failure, but never the other way round", async () => {
    await pauseSource("open-meteo:forecast", "failing", 5 * MINUTE, "HTTP 502", NOW);
    await pauseSource("open-meteo:forecast", "rate_limited", 60 * MINUTE, "Hourly limit", at(1));
    expect(await sourcePause("open-meteo:forecast", at(2))).toEqual({ kind: "rate_limited", until: at(61), detail: "Hourly limit" });
    await pauseSource("open-meteo:forecast", "failing", 5 * MINUTE, "HTTP 502", at(3));
    expect(await sourcePause("open-meteo:forecast", at(10))).toMatchObject({ kind: "rate_limited", until: at(61) });
  });

  it("starts a new pause once the old one has run out", async () => {
    await pauseSource("met-norway", "failing", 5 * MINUTE, "HTTP 502", NOW);
    await pauseSource("met-norway", "failing", 5 * MINUTE, "timeout", at(6));
    expect(await sourcePause("met-norway", at(7))).toEqual({ kind: "failing", until: at(11), detail: "timeout" });
    expect(await t.db.select().from(schema.signalCache)).toHaveLength(1);
  });

  it("ignores a pause noted by a clock that was ahead, and lets a real one take its place (finding P20)", async () => {
    // A development server looking at "Dec 19" was refused, and noted an hour's pause from then.
    const DAY = 24 * 60;
    await pauseSource("met-norway", "rate_limited", 60 * MINUTE, "HTTP 429 on a pretend day", at(22 * DAY));
    expect(await sourcePause("met-norway", at(22 * DAY + 1))).toMatchObject({ kind: "rate_limited" });
    // Today the source may be asked: that pause is three weeks away.
    expect(await sourcePause("met-norway", NOW)).toBeNull();
    await pauseSource("met-norway", "failing", 5 * MINUTE, "HTTP 502", NOW);
    expect(await sourcePause("met-norway", at(1))).toEqual({ kind: "failing", until: at(5), detail: "HTTP 502" });
  });

  it("reads a pause stored before kinds existed as the rate limit it was", async () => {
    await t.db.insert(schema.signalCache).values({
      id: newId(),
      key: "v1:open-meteo:archive:paused",
      ok: true,
      payload: { since: NOW.toISOString(), reason: "Daily API request limit exceeded. Please try again tomorrow." },
      fetchedAt: NOW,
      expiresAt: at(600),
    });
    expect(await sourcePause("open-meteo:archive", at(1))).toEqual({
      kind: "rate_limited",
      until: at(600),
      detail: "Daily API request limit exceeded. Please try again tomorrow.",
    });
  });
});

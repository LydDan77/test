import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import type { PlanData } from "@/lib/plan-data";
import { addDays, localDateOf } from "@/lib/time";
import type { Briefing, PlanSignals } from "./briefing-types";
import { buildBriefing } from "./briefing";
import { gatherSignals } from "./gather";
import { userAgent } from "./http";
import { airportByIata } from "@/lib/places";

// Runs Heads up ONCE against the real sources for the example plan and prints exactly what the
// list held. Skipped unless LIVE=1:
//
//   LIVE=1 NODE_USE_ENV_PROXY=1 npx vitest run src/lib/intel/gather.live.test.ts --silent=false
//
// (NODE_USE_ENV_PROXY=1 makes Node's fetch use the machine's HTTPS proxy.)
//
// Two readings, each gathered once:
//  1. the example as a new account gets it today: 23 days out. This far out only typical
//     weather and the headlines are asked for;
//  2. the same example as if the account were 22 days old, so its first flights leave tomorrow.
//     That is the moment every source is in its window: forecasts, official alerts, the FAA.
//
// It asserts little about what the sources say, because that changes by the hour. It asserts
// what must always hold: the plan's own items are there, nothing claims "no delays" without an
// answer, and a source that did not answer is named. Do not put it in a loop or on a schedule.

const LIVE = process.env.LIVE === "1";
const say = (line = "") => console.log(`LIVE ${line}`);

function print(title: string, briefing: Briefing, asked: string[], signals: PlanSignals | undefined) {
  say();
  say(`=== ${title} ===`);
  say(`worked out at ${briefing.asOf}; ${briefing.counts.open} open, ${briefing.counts.needsYou} in "Needs you"`);
  say(`questions put to providers (${asked.length}): ${asked.join(" | ") || "none"}`);
  if (signals) {
    const line = (name: string, result: { ok: boolean; reason?: string; detail?: string; stale?: boolean; fetchedAt?: Date } | null | undefined) =>
      say(`  signal ${name}: ${result === undefined || result === null ? "not asked" : result.ok ? `ok${result.stale ? " (stale)" : ""}, as of ${result.fetchedAt?.toISOString()}` : `NO ANSWER (${result.reason}): ${result.detail}`}`);
    for (const forecast of signals.forecasts ?? []) line(`forecast ${forecast.label}${forecast.result.ok ? ` [${forecast.result.data.source}, ${forecast.result.data.days.length} days]` : ""}`, forecast.result);
    if (signals.typicalWeather !== undefined) line("typical weather", signals.typicalWeather);
    for (const alerts of signals.weatherAlerts ?? []) line(`weather alerts ${alerts.label}${alerts.result.ok ? ` [${alerts.result.data.coverage}, ${alerts.result.data.alerts.length} in force]` : ""}`, alerts.result);
    if (signals.airportStatus !== undefined) {
      line("airport status", signals.airportStatus);
      if (signals.airportStatus?.ok) say(`    ${signals.airportStatus.data.airports.map((airport) => `${airport.airport} ${airport.state}${airport.state === "events" ? ` (${airport.events.map((event) => event.kind).join(", ")})` : ""}`).join("; ")}`);
    }
    for (const advisory of signals.advisories ?? []) line(`advisory ${advisory.countryCode}`, advisory.result);
    for (const holidays of signals.holidays ?? []) line(`holidays ${holidays.countryCode}`, holidays.result);
    if (signals.news !== undefined) {
      line("news", signals.news);
      if (signals.news?.ok) say(`    ${signals.news.data.items.length} headlines from ${signals.news.data.sources.map((source) => `${source.name}${source.ok ? "" : " (failed)"}`).join(", ")}`);
    }
  }
  say(`sources that did not answer: ${briefing.unavailable.join(", ") || "none"}`);
  for (const section of briefing.sections) {
    say(`-- ${section.title} (${section.items.length})`);
    for (const item of section.items) {
      say(`  [${item.severity}] ${item.ruleId} ${item.headline}`);
      if (item.detail) say(`      ${item.detail}`);
      say(`      ${item.why} | ${item.action ? `button: "${item.action.label}" -> ${item.action.href}` : "no button"} | source: ${item.source.name}, as of ${item.source.asOf}${item.source.stale ? " (stale)" : ""} | score ${item.score}`);
    }
  }
  say(`Home (${briefing.home.length}): ${briefing.home.map((item) => `${item.ruleId} "${item.headline}"`).join(" | ") || "nothing"}`);
  say(`plan hub top: ${briefing.plans[0]?.top.map((item) => item.ruleId).join(", ") || "nothing"}; today line: ${briefing.plans[0]?.todayLine?.text ?? "none"}`);
  say(`all clear: ${briefing.allClear ? `${briefing.allClear.headline}. ${briefing.allClear.detail} ${briefing.allClear.next?.text ?? ""}` : "no"}`);
  say(`credits: ${briefing.credits.map((credit) => credit.text).join(", ") || "none"}`);
}

describe.skipIf(!LIVE)("Heads up against the real sources, once", () => {
  let t: TestDb;
  const now = new Date();
  const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };
  const user = { units: "imperial" as const };

  async function exampleFor(email: string, accountMade: Date): Promise<PlanData> {
    const [row] = await t.db.insert(schema.users).values({ email, name: "Lydia Hartley", passwordHash: "x", home }).returning();
    const seeded = await seedExamplePlan({ id: row.id, home }, { now: accountMade });
    return (await findPlanData(row, seeded.planId!))!;
  }

  async function gatherOnce(data: PlanData) {
    // The same two steps gatherBriefing takes, kept apart so the signals can be printed.
    const { byPlan, asked } = await gatherSignals(user, [data], { now, timeLimitMs: 45_000, typicalYears: 3 });
    const signals = byPlan.get(data.plan.id);
    const briefing = buildBriefing({ now, plans: [{ data, signals }], viewer: user, airports: airportByIata });
    return { briefing, asked, signals };
  }

  beforeAll(async () => {
    t = await createTestDb();
    say(`now ${now.toISOString()}; user agent: ${userAgent()}; proxy for fetch: ${process.env.NODE_USE_ENV_PROXY === "1" ? "on" : "off"}`);
  });
  afterAll(() => t.close());

  it("the example plan as a new account gets it today: 23 days out", async () => {
    const data = await exampleFor("lydia@example.com", now);
    const { briefing, asked, signals } = await gatherOnce(data);
    print(`Hartley Family Christmas, 23 days out (${data.plan.startDate} to ${data.plan.endDate})`, briefing, asked, signals);

    const items = briefing.sections.flatMap((section) => section.items);
    const ruleIds = items.map((item) => item.ruleId);
    // The plan's own items are there whatever the sources did.
    expect(ruleIds).toEqual(expect.arrayContaining(["D1", "D18"]));
    // This far out only typical weather and the headlines are asked for.
    expect(asked.every((line) => line === "news" || line.startsWith("typical weather"))).toBe(true);
    expect(items.some((item) => item.category === "airport" && item.confidence === "official")).toBe(false);
    expect(items.map((item) => item.headline).join("\n")).not.toMatch(/no (FAA )?delays|no alerts/i);
    // Typical weather shows only when the source really answered.
    expect(ruleIds.includes("W1")).toBe(signals?.typicalWeather?.ok === true);
    for (const item of items) {
      expect(item.headline.length).toBeLessThanOrEqual(110);
      expect(item.headline).not.toMatch(/!/);
    }
  }, 120_000);

  it("the same example the day before its first flights: every source in its window", async () => {
    // An account made 22 days ago has an example that starts tomorrow, at its own place.
    const accountMade = new Date(now.getTime() - 22 * 86_400_000);
    const data = await exampleFor("lydia.earlier@example.com", accountMade);
    expect(data.plan.startDate).toBe(addDays(localDateOf(now, data.plan.tz), 1));
    const { briefing, asked, signals } = await gatherOnce(data);
    print(`Hartley Family Christmas, first flights tomorrow (${data.plan.startDate} to ${data.plan.endDate})`, briefing, asked, signals);

    const items = briefing.sections.flatMap((section) => section.items);
    // The FAA is asked once, for every airport of tomorrow's flights that is inside 24 hours.
    expect(asked.filter((line) => line.startsWith("airport status")).length).toBeLessThanOrEqual(1);
    // Never "no delays" unless the FAA really answered.
    const clear = items.find((item) => item.ruleId === "A6");
    if (clear) expect(signals?.airportStatus?.ok).toBe(true);
    if (signals?.airportStatus && !signals.airportStatus.ok) {
      expect(briefing.unavailable).toContain("Airport status");
      expect(items.some((item) => item.ruleId === "A7")).toBe(true);
    }
    // A forecast item only exists when a forecast answered.
    const forecastAnswered = (signals?.forecasts ?? []).some((entry) => entry.result.ok);
    if (!forecastAnswered) expect(items.some((item) => item.confidence === "forecast")).toBe(false);
    for (const item of items) {
      expect(item.headline.length).toBeLessThanOrEqual(110);
      expect(item.headline).not.toMatch(/!/);
      expect(Number.isFinite(Date.parse(item.source.asOf))).toBe(true);
    }
  }, 180_000);
});

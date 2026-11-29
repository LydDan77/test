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
import { EXAMPLE_TITLE } from "@/features/plans/example-plan";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { airportByIata } from "@/lib/places";
import type { PlanData } from "@/lib/plan-data";
import { daysUntil } from "@/lib/time";
import { buildBriefing } from "./briefing";
import type { Briefing, BriefingItem, PlanSignals } from "./briefing-types";
import { answered } from "./rules/testing";
import type { AirportStatusSignal, TypicalWeatherSignal, WeatherAlert } from "./signals";

// The seeded example plan, "Hartley Family Christmas", exactly as a new account gets it, on the
// day the account is made: 23 days before it starts. Product spec 15.1 says what Heads up should
// hold then: the holiday road day, the rental car deadline, the ship-by date, typical weather,
// and the Christmas closure note; and no storm watch and no live airport delay that far out.
//
// No live signals here unless a test supplies one by hand.

// A Thursday afternoon in Minneapolis: November 26, 2026. The plan starts Saturday, December 19.
const NOW = new Date("2026-11-26T21:30:00Z");

let t: TestDb;
let example: PlanData;

beforeAll(async () => {
  t = await createTestDb();
  const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };
  const [user] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia Hartley", passwordHash: "x", home }).returning();
  const seeded = await seedExamplePlan({ id: user.id, home }, { now: NOW });
  example = (await findPlanData(user, seeded.planId!))!;
});
afterAll(() => t.close());

const build = (signals?: PlanSignals, data: PlanData = example, now = NOW): Briefing => buildBriefing({ now, plans: [{ data, signals }], airports: airportByIata });
const all = (briefing: Briefing): BriefingItem[] => briefing.sections.flatMap((section) => section.items);
const byRule = (briefing: Briefing, ruleId: string) => all(briefing).find((item) => item.ruleId === ruleId);

describe("the example plan, 23 days out, with no live signals", () => {
  it("is the plan the product spec describes", () => {
    expect(example.plan.title).toBe(EXAMPLE_TITLE);
    expect([example.plan.startDate, example.plan.endDate]).toEqual(["2026-12-19", "2026-12-27"]);
    expect(daysUntil(example.plan.startDate!, example.plan.tz, NOW)).toBe(23);
  });

  it("holds exactly six things, and none of them needs her: the example is a demonstration (decision 1)", () => {
    const briefing = build();
    expect(example.plan.isExample).toBe(true);
    expect(briefing.sections.map((section) => [section.title, section.items.map((item) => `${item.ruleId} ${item.severity}`)])).toEqual([
      ["Needs you", []],
      // P6 is Ruth's note to her from the page (finding F44)
      ["Good to know", ["D1 caution", "D11 info", "D18 info", "P6 info", "H6 info", "H2 info"]],
      ["In the news", []],
    ]);
    // Nothing is badged, and every row can say which trip it is about and that it is the example.
    expect(briefing.counts).toEqual({ open: 6, needsYou: 0 });
    expect(all(briefing).every((item) => item.example === true && item.planTitle === EXAMPLE_TITLE)).toBe(true);
    expect(briefing.unavailable).toEqual([]);
    // There is nothing of hers to watch yet, and the line says so.
    expect(briefing.allClear).toMatchObject({ headline: "All clear", detail: "Heads up watches weather, airports, holidays and deadlines for your plans. Make a plan to switch it on.", next: null });
    expect(briefing.mostUrgent).toBeNull();
  });

  it("the same plan, were it hers, has one thing that needs her", () => {
    const hers: PlanData = { ...example, plan: { ...example.plan, isExample: false } };
    const briefing = build(undefined, hers);
    expect(briefing.sections.map((section) => [section.title, section.items.map((item) => `${item.ruleId} ${item.severity}`)])).toEqual([
      ["Needs you", ["D1 caution"]],
      ["Good to know", ["D11 info", "D18 info", "P6 info", "H6 info", "H2 info"]],
      ["In the news", []],
    ]);
    expect(briefing.counts).toEqual({ open: 6, needsYou: 1 });
    expect(briefing.allClear).toBeNull();
    expect(all(briefing).some((item) => item.example)).toBe(false);
  });

  it("once she has a plan of her own, the example's notes are in none of her lists (findings F2, D19)", () => {
    // Her own plan: the same trip under another name and id, so both have plenty to say.
    const own: PlanData = { ...example, plan: { ...example.plan, id: "plan_her_own", title: "Grandma June's 80th", isExample: false } };
    for (const plans of [[{ data: example }, { data: own }], [{ data: own }, { data: example }]]) {
      const briefing = buildBriefing({ now: NOW, plans, airports: airportByIata });
      const listed = [...all(briefing), ...briefing.home, ...briefing.putAway, ...(briefing.mostUrgent ? [briefing.mostUrgent] : [])];
      expect(listed.length).toBeGreaterThan(0);
      expect(listed.filter((item) => item.planId === example.plan.id || item.example)).toEqual([]);
      expect(briefing.counts.needsYou).toBe(1);
      expect(briefing.sections[0].items.map((item) => item.planTitle)).toEqual(["Grandma June's 80th"]);
      // The example's own screen still has its notes.
      const hub = briefing.plans.find((plan) => plan.planId === example.plan.id);
      expect(hub?.items.map((item) => item.ruleId).sort()).toEqual(["D1", "D11", "D18", "H2", "H6", "P6"]);
      expect(hub?.items.every((item) => item.example && item.section !== "needs_you")).toBe(true);
      expect(hub?.allClear).toBeNull();
    }
    // A mark she left on an example note does not come back as hers either.
    const car = byRule(build(), "D11")!;
    const marked = buildBriefing({ now: NOW, plans: [{ data: example }, { data: own }], states: [{ itemKey: car.key, state: "dismissed", bucket: car.bucket }], airports: airportByIata });
    expect(marked.putAway.filter((item) => item.planId === example.plan.id)).toEqual([]);
    // An archived plan of her own does not count as "a plan of her own".
    const archived: PlanData = { ...own, plan: { ...own.plan, archivedAt: NOW } };
    expect(buildBriefing({ now: NOW, plans: [{ data: example }, { data: archived }], airports: airportByIata }).counts).toEqual({ open: 6, needsYou: 0 });
  });

  it("the example is never 'today', even on its first day", () => {
    const firstDay = new Date("2026-12-19T15:00:00Z");
    const briefing = build(undefined, example, firstDay);
    expect(briefing.mostUrgent).toBeNull();
    expect(briefing.counts.needsYou).toBe(0);
    const hers: PlanData = { ...example, plan: { ...example.plan, isExample: false } };
    expect(build(undefined, hers, firstDay).mostUrgent).not.toBeNull();
  });

  it("the rental car deadline", () => {
    const car = byRule(build(), "D1");
    expect(car).toMatchObject({
      severity: "caution",
      section: "good_to_know",
      category: "deadline",
      headline: "Find the minivan.",
      detail: "Book by Dec 5. Holiday rentals sell out.",
      why: "For Hartley Family Christmas",
      planTitle: "Hartley Family Christmas",
      action: { label: "Find a minivan", href: `/plans/${example.plan.id}/car`, external: false },
      source: { name: "Your plan", asOf: NOW.toISOString() },
      confidence: "plan",
    });
    expect(car?.explain).toContain("Your dates include Christmas");
    // Its moment is the last day to book: the end of December 5 in Orlando.
    expect(car?.when).toBe("2026-12-06T04:59:00.000Z");
  });

  it("the holiday road day", () => {
    const road = byRule(build(), "H2");
    expect(road).toMatchObject({
      severity: "info",
      section: "good_to_know",
      category: "roads",
      headline: "Wed Dec 23 is typically the hardest day on the roads around Christmas.",
      detail: "Roads are typically slowest noon–7 PM. If you are driving that day, go before 10 AM.",
      why: "For your time in Orlando on Wed Dec 23",
      source: { name: "Holiday travel patterns" },
      confidence: "rule",
      action: null,
    });
    // The rule behind it is the researcher's inference for a Friday Christmas, and the item says so.
    expect(road?.explain).toContain("worked out from similar years");
  });

  it("the send-ahead: already on its way, so the date that matters is when it arrives", () => {
    const box = byRule(build(), "D18");
    expect(box).toMatchObject({
      severity: "info",
      category: "shipping",
      headline: "Your box is on its way and should arrive Mon Dec 21.",
      why: "For Gift box to the lake house",
      action: { label: "Track it", href: `/plans/${example.plan.id}/send-ahead` },
    });
  });

  it("the ship-by date itself, had the box not gone yet", () => {
    // The seeded box shipped yesterday. Put it back in the hallway: its ship-by day, Thu Dec 10, is 14 days off.
    const notSent: PlanData = {
      ...example,
      bookings: example.bookings.map((booking) =>
        booking.details.kind === "shipment" ? { ...booking, status: "planned" as const, details: { ...booking.details, parcels: booking.details.parcels.map((parcel) => ({ ...parcel, status: "planned" as const, trackingNumber: undefined })) } } : booking,
      ),
    };
    const box = all(build(undefined, notSent)).find((item) => item.category === "shipping");
    expect(box).toMatchObject({ ruleId: "D17", severity: "info", headline: "Send the box by Thu Dec 10.", action: { href: `/plans/${example.plan.id}/send-ahead` } });
    expect(box?.detail).toContain("That gets it there by Mon Dec 21.");
    // A day earlier it is still outside its two-week window.
    expect(all(build(undefined, notSent, new Date("2026-11-25T21:30:00Z"))).some((item) => item.category === "shipping")).toBe(false);
  });

  it("the Christmas closure note, from the built-in calendar", () => {
    expect(byRule(build(), "H6")).toMatchObject({
      severity: "info",
      category: "holiday",
      headline: "Fri Dec 25 is Christmas Day, a public holiday.",
      detail: "Many shops and restaurants close. Check the hours of anything you are counting on.",
      source: { name: "US federal holiday calendar" },
    });
  });

  it("typical weather only when that signal is supplied", () => {
    expect(all(build()).some((item) => item.category === "weather")).toBe(false);
    const typical: TypicalWeatherSignal = { startDate: "2026-12-19", endDate: "2026-12-27", days: 9, units: "imperial", high: 72.4, low: 52.1, warmestHigh: 84, coldestLow: 35, wetDayShare: 0.21, typicalWetDays: 2, years: [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016] };
    const briefing = build({ typicalWeather: answered(typical, NOW) });
    expect(byRule(briefing, "W1")).toMatchObject({
      severity: "info",
      section: "good_to_know",
      headline: "Orlando is usually about 72° by day in mid-December.",
      source: { name: "Open-Meteo", credit: "Weather data by Open-Meteo.com" },
    });
    expect(all(briefing)).toHaveLength(7);
    expect(briefing.credits).toEqual([{ text: "Weather data by Open-Meteo.com", url: "https://open-meteo.com/" }]);
  });

  it("no storm watch and no live airport delay this far out, even when the signals are handed in", () => {
    const watch: WeatherAlert = { id: "w", event: "Winter Storm Watch", severity: "severe", urgency: "future", certainty: "possible", headline: null, area: "Orange", startsAt: "2026-11-26T12:00:00.000Z", endsAt: "2026-11-28T12:00:00.000Z", description: null, instruction: null, sender: null, isUpdate: false };
    const delays: AirportStatusSignal = {
      feedUpdatedAt: NOW.toISOString(),
      airports: ["MCO", "MSP", "SEA", "PDX", "DEN"].map((airport) => ({
        state: "events" as const,
        airport,
        name: null,
        events: [{ kind: "ground_stop" as const, description: "Flights heading here are being held.", reason: "weather", startsAt: null, endsAt: null, endsAtLocalText: null, delay: null, extensionLikelihood: "high" as const, updatedAt: null }],
      })),
    };
    const signals: PlanSignals = {
      weatherAlerts: [{ key: "orlando", label: "Orlando", role: "destination", airport: null, tz: "America/New_York", dates: { from: "2026-12-19", to: "2026-12-27" }, result: answered({ coverage: "covered", alerts: [watch] }, NOW) }],
      airportStatus: answered(delays, NOW),
    };
    const briefing = build(signals);
    expect(all(briefing).map((item) => item.ruleId).sort()).toEqual(["D1", "D11", "D18", "H2", "H6", "P6"]);
    expect(all(briefing).some((item) => item.category === "airport" || item.category === "weather")).toBe(false);
    const text = all(briefing).map((item) => item.headline).join("\n");
    expect(text).not.toMatch(/watch|warning|delay|held|FAA/i);
  });

  it("Home shows the car and one note; the plan's hub shows its top three", () => {
    const briefing = build();
    expect(briefing.home.map((item) => item.headline)).toEqual(["Find the minivan.", "Chris and Dana have not replied."]);
    expect(briefing.plans[0].top.map((item) => item.ruleId)).toEqual(["D1", "D11", "D18"]);
    expect(briefing.mostUrgent).toBeNull();
  });

  it("every sentence is calm, plain and short", () => {
    for (const item of all(build())) {
      for (const text of [item.headline, item.detail, item.why, item.explain, item.action?.label]) {
        if (!text) continue;
        expect(text, text).not.toMatch(/!/);
        expect(text, text).not.toMatch(/\d-\d/);
        expect(text, text).not.toMatch(/briefing|readiness|lodging|shipment|hand-?off|itinerary|\balert\b|caution/i);
      }
      expect(item.headline.length, item.headline).toBeLessThanOrEqual(110);
      expect(item.headline[0], item.headline).toBe(item.headline[0].toUpperCase());
    }
  });

  it("the keys are stable: the same list an hour later, item for item", () => {
    const first = all(build()).map((item) => [item.key, item.bucket]);
    const later = all(build(undefined, example, new Date(NOW.getTime() + 3_600_000))).map((item) => [item.key, item.bucket]);
    expect(later).toEqual(first);
  });
});

describe("the same plan as its day comes", () => {
  it("fills in the way the horizon matrix says", () => {
    const rulesAt = (now: string) => all(build(undefined, example, new Date(now))).map((item) => item.ruleId).sort();
    // Twelve days out: the car is past its last day; the groceries can be ordered.
    const twelveOut = rulesAt("2026-12-13T15:00:00Z");
    expect(twelveOut).toEqual(expect.arrayContaining(["A10", "D1", "D5", "H2", "H6"]));
    // The example opens with most of its stars lit (finding D2): its rides are settled and
    // its starting to-dos are ticked, so nothing chases a driver or a late chore.
    expect(twelveOut).not.toContain("D3");
    expect(twelveOut).not.toContain("D14");
    // The evening before: check-in and when to leave, for the organizer's own flight only.
    const eve = all(build(undefined, example, new Date("2026-12-18T20:00:00Z")));
    expect(eve.filter((item) => item.ruleId === "A8").map((item) => item.headline)).toEqual(["Check-in is open for DL 1482."]);
    expect(eve.find((item) => item.ruleId === "A9")?.headline).toBe("Leave by about 8:40 AM for your 11:45 AM flight.");
    // No airport status item at all without the signal: nothing is claimed either way.
    expect(eve.some((item) => ["A1", "A2", "A3", "A4", "A5", "A6", "A7"].includes(item.ruleId))).toBe(false);
    // During the stay: the way home on a busy day, and the box that was due.
    const during = all(build(undefined, example, new Date("2026-12-22T15:00:00Z")));
    expect(during.find((item) => item.ruleId === "A10")).toMatchObject({ severity: "caution", headline: "Sun Dec 27 is expected to be a busy day to fly around Christmas." });
    expect(during.find((item) => item.category === "shipping")).toMatchObject({ severity: "caution", headline: "Check that the box arrived." });
    // A ride and a grocery order whose time has passed are not chased.
    expect(during.some((item) => item.ruleId === "D3" || item.ruleId === "D6")).toBe(false);
    // Two days after: nothing but the wrap-up.
    expect(rulesAt("2026-12-29T15:00:00Z")).toEqual(["D16"]);
  });
});

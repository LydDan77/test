import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import type { Conflict } from "@/lib/itinerary";
import { makeBooking, makeParty, makePerson, makePlan, makePlanData, seg } from "@/lib/people/testing";
import { conflictsRule } from "./conflicts";
import { planFacts } from "./context";
import { testAirports } from "./testing";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };

function conflict(over: Partial<Conflict> = {}): Conflict {
  return { key: "no_bed:2026-12-22", kind: "no_bed", rule: "C1", level: "caution", sentence: "Nowhere to stay on the night of Dec 22.", action: "Add a stay for that night, or check the dates on the one you have.", date: "2026-12-22", itemKeys: [], bookingIds: ["stay_1"], personIds: ["person_1"], ...over };
}
const plan = makePlan({ title: "Christmas at the lake", destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
const input = (conflicts: Conflict[], today = "2026-12-01", phase: "upcoming" | "during" | "after" | "draft" | "archived" = "upcoming") => ({ plan, now: new Date(`${today}T17:00:00Z`), today, phase, conflicts });

describe("gaps and conflicts", () => {
  it("turns each one into an item with the sentence, what to do, and a button to where it is fixed", () => {
    const [item] = conflictsRule(input([conflict()]));
    expect(item).toMatchObject({
      ruleId: "C1",
      subject: "conflict:no_bed:2026-12-22",
      category: "conflict",
      severity: "caution",
      headline: "Nowhere to stay on the night of Dec 22.",
      detail: "Add a stay for that night, or check the dates on the one you have.",
      action: { label: "Open Stay", href: `/plans/${plan.id}/stay`, external: false },
      affects: { date: "2026-12-22", bookingId: "stay_1", personIds: ["person_1"] },
      directness: "booking",
      confidence: "plan",
      bucket: { rank: 2 },
    });
    expect(item.when).toEqual(new Date("2026-12-22T17:00:00.000Z"));
  });

  it("keeps the level the schedule gave it, and a worse level is a worse band", () => {
    const [alert] = conflictsRule(input([conflict({ level: "alert" })]));
    const [info] = conflictsRule(input([conflict({ key: "lands:1", kind: "lands_another_day", rule: "C7", level: "info" })]));
    expect([alert.severity, alert.bucket.rank, info.severity, info.bucket.rank, info.ruleId]).toEqual(["alert", 3, "info", 1, "C7"]);
  });

  it("sends each kind to the screen where it is fixed", () => {
    const kinds: [Conflict["kind"], string][] = [
      ["tight_connection", "/flights"],
      ["car_return", "/car"],
      ["seats", "/rides"],
      ["overlap", "/schedule"],
      ["ride_before_landing", "/rides"],
      ["arrives_after_check_in", "/stay"],
    ];
    for (const [kind, path] of kinds) {
      const [item] = conflictsRule(input([conflict({ kind, key: `${kind}:1`, rule: null })]));
      expect(item.action?.href, kind).toBe(`/plans/${plan.id}${path}`);
      expect(item.ruleId, kind).toBe("C9");
    }
  });

  it("drops one whose day has passed, and says nothing for a plan that is over, a draft or archived", () => {
    expect(conflictsRule(input([conflict()], "2026-12-23", "during"))).toEqual([]);
    expect(conflictsRule(input([conflict()], "2026-12-22", "during"))).toHaveLength(1);
    expect(conflictsRule(input([conflict({ date: null })], "2026-12-23", "during"))).toHaveLength(1);
    for (const phase of ["after", "draft", "archived"] as const) expect(conflictsRule(input([conflict()], "2026-12-01", phase))).toEqual([]);
  });

  it("finds a real one through planFacts: a connection that is too tight", () => {
    const party = makeParty(plan.id, "Us");
    const lydia = makePerson(party, "Lydia", { role: "organizer" });
    const flights = makeBooking(plan.id, "flight", { segments: [seg("UA 1", "PDX", "2026-12-19T08:05", "DEN", "2026-12-19T11:40"), seg("UA 2", "DEN", "2026-12-19T12:05", "MCO", "2026-12-19T17:40")] }, { personIds: [lydia.id] });
    const facts = planFacts(makePlanData({ plan, parties: [party], people: [lydia], bookings: [flights] }), { now: new Date("2026-12-01T17:00:00Z"), airports: testAirports });
    const items = conflictsRule(facts);
    const tight = items.find((item) => item.ruleId === "C3");
    expect(tight).toMatchObject({ severity: "caution", category: "conflict", action: { label: "Open your flights" } });
    expect(tight?.headline).toMatch(/25 minutes/);
    expect(tight?.headline.length).toBeLessThanOrEqual(110);
  });
});

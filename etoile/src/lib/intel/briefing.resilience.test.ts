import { afterEach, describe, expect, it, vi } from "vitest";

// One rule is made to throw, as a bug would. Everything else must still come through.
vi.mock("./rules/conflicts", () => ({
  conflictsRule: () => {
    throw new Error("a bug in the conflicts rule");
  },
}));

import type { PlaceRef } from "@/lib/domain";
import { makeBooking, makePlan, makePlanData } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { buildBriefing } from "./briefing";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const NOW = new Date("2027-02-26T17:00:00Z");

afterEach(() => vi.restoreAllMocks());

function tripWithNoCar(): PlanData {
  const plan = makePlan({ title: "Spring in Orlando", destination: ORLANDO, startDate: "2027-03-02", endDate: "2027-03-06" });
  return makePlanData({ plan, bookings: [makeBooking(plan.id, "car", {}, { status: "needed" })] });
}

describe("when something inside goes wrong", () => {
  it("a rule that throws is logged and the other rules still speak", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const briefing = buildBriefing({ now: NOW, plans: [{ data: tripWithNoCar() }] });
    expect(briefing.sections[0].items.map((item) => item.headline)).toEqual(["Find the car."]);
    expect(logged).toHaveBeenCalledWith("[heads-up] the conflicts rule failed:", "a bug in the conflicts rule");
  });

  it("a plan that cannot be read is left out, and the other plans are still there", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const good = tripWithNoCar();
    // A date that is not a date: the kind of row the database would never accept, but a bug might hand over.
    const broken = makePlanData({ plan: makePlan({ title: "Broken", destination: ORLANDO, startDate: "not-a-date", endDate: "2027-03-06" }) });
    const briefing = buildBriefing({ now: NOW, plans: [{ data: broken }, { data: good }] });
    expect(briefing.plans.map((plan) => plan.planTitle)).toEqual(["Spring in Orlando"]);
    expect(briefing.sections[0].items.map((item) => item.headline)).toEqual(["Find the car."]);
    expect(logged).toHaveBeenCalled();
  });
});

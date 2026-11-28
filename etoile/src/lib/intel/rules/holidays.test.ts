import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { makeBooking, makePlan, makePlanData } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import type { HolidaysSignal, PublicHoliday, SourceResult } from "../signals";
import { planFacts } from "./context";
import { holidaysRule, usHolidaysBetween } from "./holidays";
import { answered, unanswered } from "./testing";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const LISBON: PlaceRef = { kind: "city", name: "Lisbon", countryCode: "PT", lat: 38.72, lon: -9.14, tz: "Europe/Lisbon" };
const christmas = (over: Partial<PlanData["plan"]> = {}) => makePlanData({ plan: makePlan({ title: "Christmas at the lake", destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27", ...over }) });
const run = (data: PlanData, now: string, signal?: Parameters<typeof holidaysRule>[1]) => holidaysRule(planFacts(data, { now: new Date(now) }), signal);

const holiday = (date: string, name: string, over: Partial<PublicHoliday> = {}): PublicHoliday => ({ date, observedOn: date, name, nationwide: true, regions: [], kinds: ["public"], ...over });
const covered = (countryCode: string, holidays: PublicHoliday[], fetchedAt = "2026-11-26T12:00:00Z"): { countryCode: string; result: SourceResult<HolidaysSignal> } => ({ countryCode, result: answered({ coverage: "covered", countryCode, holidays, longWeekends: [] }, new Date(fetchedAt)) });

describe("the built-in US calendar", () => {
  it("lists the federal holidays between two dates", () => {
    expect(usHolidaysBetween("2026-12-19", "2027-01-02")).toEqual([
      { date: "2026-12-25", name: "Christmas Day" },
      { date: "2027-01-01", name: "New Year's Day" },
    ]);
    expect(usHolidaysBetween("2027-11-22", "2027-11-28")).toEqual([{ date: "2027-11-25", name: "Thanksgiving Day" }]);
    expect(usHolidaysBetween("2027-03-02", "2027-03-06")).toEqual([]);
  });
});

describe("a public holiday during the stay", () => {
  it("is noted from 30 days out with no signal at all, for a US destination", () => {
    const [item] = run(christmas(), "2026-11-26T18:00:00Z");
    expect(item).toMatchObject({
      ruleId: "H6",
      subject: "holiday:closures",
      category: "holiday",
      severity: "info",
      headline: "Fri, Dec 25 is Christmas Day, a public holiday.",
      detail: "Many shops and restaurants close. Check the hours of anything you are counting on.",
      confidence: "official",
      directness: "place",
      bucket: { rank: 1 },
      affects: { date: "2026-12-25", place: "Orlando" },
      source: { name: "US federal holiday calendar" },
    });
    expect(run(christmas(), "2026-11-18T18:00:00Z")).toEqual([]);
  });

  it("comes back three days before the holiday, and on the day reads 'Today is'", () => {
    expect(run(christmas(), "2026-12-21T18:00:00Z")[0].bucket.rank).toBe(1);
    expect(run(christmas(), "2026-12-22T18:00:00Z")[0].bucket.rank).toBe(2);
    expect(run(christmas(), "2026-12-25T15:00:00Z")[0].headline).toBe("Today is Christmas Day, a public holiday here.");
    // The day after, it is over.
    expect(run(christmas(), "2026-12-26T15:00:00Z")).toEqual([]);
  });

  it("names several holidays in one item", () => {
    const [item] = run(christmas({ endDate: "2027-01-02" }), "2026-12-01T18:00:00Z");
    expect(item.headline).toBe("Your dates include 2 public holidays: Christmas Day (Fri, Dec 25) and New Year's Day (Fri, Jan 1).");
    expect(item.headline.length).toBeLessThanOrEqual(110);
  });

  it("is honest about the smaller holidays: banks and post offices, not shops", () => {
    const mlk = makePlanData({ plan: makePlan({ destination: ORLANDO, startDate: "2027-01-15", endDate: "2027-01-19" }) });
    const [item] = run(mlk, "2027-01-05T18:00:00Z");
    expect(item).toMatchObject({ headline: "Mon, Jan 18 is Martin Luther King Jr. Day, a public holiday.", detail: "Banks, post offices and government offices close. Most shops stay open." });
  });

  it("uses the holiday signal when there is one, including a day that is observed on another date", () => {
    const signal = covered("US", [holiday("2027-07-04", "Independence Day", { observedOn: "2027-07-05" })], "2027-06-20T12:00:00Z");
    const data = makePlanData({ plan: makePlan({ destination: ORLANDO, startDate: "2027-07-05", endDate: "2027-07-09" }) });
    const [item] = run(data, "2027-06-20T18:00:00Z", [signal]);
    expect(item).toMatchObject({ headline: "Mon, Jul 5 is Independence Day (observed), a public holiday.", source: { name: "Nager.Date", asOf: "2027-06-20T12:00:00.000Z" } });
  });

  it("abroad, speaks only from a real answer and promises less about what closes", () => {
    const lisbon = makePlanData({ plan: makePlan({ destination: LISBON, tz: "Europe/Lisbon", startDate: "2026-12-05", endDate: "2026-12-10" }) });
    const signal = covered("PT", [holiday("2026-12-08", "Immaculate Conception"), holiday("2026-12-25", "Christmas Day")]);
    const [item] = run(lisbon, "2026-11-26T18:00:00Z", [signal]);
    expect(item).toMatchObject({ headline: "Tue, Dec 8 is Immaculate Conception, a public holiday.", detail: "Expect some shops, banks and offices to be closed." });
    // No answer for another country is "we do not know": nothing is said, not even about Christmas.
    const overChristmas = makePlanData({ plan: makePlan({ destination: LISBON, tz: "Europe/Lisbon", startDate: "2026-12-20", endDate: "2026-12-27" }) });
    expect(run(overChristmas, "2026-12-01T18:00:00Z")).toEqual([]);
    expect(run(overChristmas, "2026-12-01T18:00:00Z", [{ countryCode: "PT", result: unanswered() }])).toEqual([]);
    expect(run(overChristmas, "2026-12-01T18:00:00Z", [{ countryCode: "PT", result: answered({ coverage: "unknown", countryCode: "PT" }, new Date("2026-12-01T12:00:00Z")) }])).toEqual([]);
  });

  it("is quiet when the stay has no holiday in it, and for plans that are over or have no dates", () => {
    const spring = makePlanData({ plan: makePlan({ destination: ORLANDO, startDate: "2027-03-02", endDate: "2027-03-06" }) });
    expect(run(spring, "2027-02-20T18:00:00Z")).toEqual([]);
    expect(run(christmas(), "2026-12-29T18:00:00Z")).toEqual([]);
    expect(run(makePlanData({ plan: makePlan({ destination: ORLANDO }) }), "2026-12-20T18:00:00Z")).toEqual([]);
  });
});

describe("dates that touch a holiday period", () => {
  it("is said once, just after the plan is made, while there is still something to book", () => {
    const data = christmas({ kindsInUse: ["flight", "lodging"], createdAt: new Date("2026-09-01T12:00:00Z") });
    const item = run(data, "2026-09-02T18:00:00Z").find((entry) => entry.ruleId === "H1");
    expect(item).toMatchObject({
      subject: "holiday-dates",
      severity: "info",
      headline: "Your dates include Christmas, when flights, cars and places to stay go early.",
      detail: "The book-by dates on this plan are earlier because of it.",
    });
    // A week later it has been said.
    expect(run(data, "2026-09-10T18:00:00Z").some((entry) => entry.ruleId === "H1")).toBe(false);
  });

  it("is not said when everything is booked, or the dates touch no holiday", () => {
    const plan = makePlan({ destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27", createdAt: new Date("2026-09-01T12:00:00Z") });
    const stay = makeBooking(plan.id, "lodging", { checkInDate: "2026-12-19", checkOutDate: "2026-12-27" }, { status: "booked" });
    expect(run(makePlanData({ plan, bookings: [stay] }), "2026-09-02T18:00:00Z").some((entry) => entry.ruleId === "H1")).toBe(false);
    const spring = makePlanData({ plan: makePlan({ destination: ORLANDO, startDate: "2027-03-02", endDate: "2027-03-06", kindsInUse: ["flight"], createdAt: new Date("2027-01-01T12:00:00Z") }) });
    expect(run(spring, "2027-01-02T18:00:00Z")).toEqual([]);
  });
});

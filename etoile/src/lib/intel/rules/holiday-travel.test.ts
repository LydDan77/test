import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { makeBooking, makeParty, makePerson, makePlan, makePlanData, seg } from "@/lib/people/testing";
import { planFacts } from "./context";
import { betterFlightDayRule, holidayTravelRule } from "./holiday-travel";
import { testAirports } from "./testing";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };
const PARIS: PlaceRef = { kind: "city", name: "Paris", countryCode: "FR", lat: 48.857, lon: 2.352, tz: "Europe/Paris" };

/** A week in Orlando over Christmas 2026, flying both ways, with a car there. */
function christmasWeek() {
  const plan = makePlan({ title: "Christmas at the lake", destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "lodging", "car"] });
  const party = makeParty(plan.id, "The Hartleys", { origin: SEATTLE });
  const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const flights = makeBooking(
    plan.id,
    "flight",
    { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2026-12-19T10:25", "MCO", "2026-12-19T18:50"), seg("AS 1055", "MCO", "2026-12-27T08:15", "SEA", "2026-12-27T11:30")] },
    { personIds: [lydia.id] },
  );
  return makePlanData({ plan, parties: [party], people: [lydia], bookings: [flights] });
}

/** Driving to Orlando for Thanksgiving, Wednesday to Sunday. */
function thanksgivingDrive(year: 2026 | 2027) {
  const [start, end] = year === 2026 ? ["2026-11-25", "2026-11-29"] : ["2027-11-24", "2027-11-28"];
  return makePlanData({ plan: makePlan({ title: "Thanksgiving at Mom's", destination: ORLANDO, origin: SEATTLE, startDate: start, endDate: end, kindsInUse: ["lodging"] }) });
}

const rule = (data: ReturnType<typeof christmasWeek>, now: string) => holidayTravelRule(planFacts(data, { now: new Date(now), airports: testAirports }));
const brief = (items: ReturnType<typeof rule>) => items.map((item) => [item.ruleId, item.subject, item.severity]);

describe("holiday roads and airports", () => {
  it("23 days out, mentions only the one severe road day of the stay, as a note", () => {
    const items = rule(christmasWeek(), "2026-11-26T18:00:00Z");
    expect(brief(items)).toEqual([["H2", "holiday-travel:2026-12-23", "info"]]);
    expect(items[0]).toMatchObject({
      category: "roads",
      headline: "Wed Dec 23 is typically the hardest day on the roads around Christmas.",
      detail: "Roads are typically slowest noon–7 PM. If you are driving that day, go before 10 AM.",
      why: "For your time in Orlando on Wed Dec 23",
      confidence: "rule",
      confidenceFactor: 0.7,
      directness: "place",
      source: { name: "Holiday travel patterns", asOf: "2026-11-26T12:00:00.000Z", revised: true },
    });
    expect(items[0].action ?? null).toBeNull();
  });

  it("says nothing more than 30 days before even a severe day", () => {
    expect(rule(christmasWeek(), "2026-11-22T18:00:00Z")).toEqual([]);
    expect(brief(rule(christmasWeek(), "2026-11-23T18:00:00Z"))).toEqual([["H2", "holiday-travel:2026-12-23", "info"]]);
  });

  it("brings in the heavy travel days from 7 days out", () => {
    // Dec 12: the arrival day (Dec 19) is 7 days away.
    expect(brief(rule(christmasWeek(), "2026-12-11T18:00:00Z"))).toEqual([["H2", "holiday-travel:2026-12-23", "info"]]);
    const items = rule(christmasWeek(), "2026-12-12T18:00:00Z");
    expect(brief(items)).toEqual([
      ["A10", "holiday-travel:2026-12-19", "info"],
      ["H2", "holiday-travel:2026-12-23", "info"],
    ]);
    // Flying that Saturday is the researcher's inference: a note, and "typically".
    expect(items[0]).toMatchObject({
      category: "airport",
      headline: "Sat Dec 19 is typically a busy day to fly around Christmas.",
      detail: "Be at SEA 2 hours 30 minutes before your flight. Roads are typically slowest 11 AM–8 PM.",
      why: "For your flight to Orlando on Sat Dec 19",
      directness: "booking",
      affects: { date: "2026-12-19", airport: "SEA" },
    });
  });

  it("makes a heavy day 'worth a look' only when the evidence allows it", () => {
    // Dec 27 in the air rests on one year's forecast: caution from 7 days. Dec 23 on the road is inferred: never above a note.
    const items = rule(christmasWeek(), "2026-12-21T18:00:00Z");
    expect(brief(items)).toEqual([
      ["H2", "holiday-travel:2026-12-23", "info"],
      ["A10", "holiday-travel:2026-12-27", "caution"],
    ]);
    expect(items[1]).toMatchObject({
      headline: "Sun Dec 27 is expected to be a busy day to fly around Christmas.",
      detail: "Expect airports to be busy all day. Be at MCO 2 hours 30 minutes before your flight. Roads are usually slowest 11 AM–8 PM.",
      confidenceFactor: 0.8,
      bucket: { rank: 2 },
    });
    // The value band rose when it became "worth a look": a dismissed note would come back.
    expect(rule(christmasWeek(), "2026-12-12T18:00:00Z").find((item) => item.subject === "holiday-travel:2026-12-19")?.bucket.rank).toBe(1);
  });

  it("drops a day once it has passed, and keeps it on the day itself", () => {
    expect(brief(rule(christmasWeek(), "2026-12-23T15:00:00Z")).map((row) => row[1])).toEqual(["holiday-travel:2026-12-23", "holiday-travel:2026-12-27"]);
    expect(brief(rule(christmasWeek(), "2026-12-24T15:00:00Z")).map((row) => row[1])).toEqual(["holiday-travel:2026-12-27"]);
    expect(rule(christmasWeek(), "2026-12-28T15:00:00Z")).toEqual([]);
  });

  it("for a drive on a multi-year severe day: a note from 30 days, 'worth a look' from 14, stated plainly", () => {
    const data = thanksgivingDrive(2027);
    const far = rule(data, "2027-10-30T18:00:00Z");
    // Wednesday out and Sunday back are both severe and both inside 30 days. Nothing else is said this early.
    expect(brief(far)).toEqual([
      ["H2", "holiday-travel:2027-11-24", "info"],
      ["H2", "holiday-travel:2027-11-28", "info"],
    ]);
    expect(rule(data, "2027-10-24T18:00:00Z")).toEqual([]);
    const near = rule(data, "2027-11-12T18:00:00Z");
    expect(brief(near)).toEqual([
      ["H2", "holiday-travel:2027-11-24", "caution"],
      ["H2", "holiday-travel:2027-11-28", "info"],
    ]);
    expect(near[0]).toMatchObject({
      headline: "Wed Nov 24 is usually one of the hardest days on the roads around Thanksgiving.",
      detail: "Roads are usually slowest 11 AM–8 PM. Leave before 10 AM or after 8 PM if you can.",
      why: "For the drive to Orlando on Wed Nov 24",
      confidenceFactor: 0.9,
    });
  });

  it("shows the calm and the middling days only close in, as notes", () => {
    const data = thanksgivingDrive(2027);
    // Three days before the Wednesday: Thanksgiving Day itself is calm and worth knowing; Friday is moderate but nobody travels then.
    const items = rule(data, "2027-11-22T18:00:00Z");
    expect(brief(items)).toEqual([
      ["H2", "holiday-travel:2027-11-24", "caution"],
      ["H2", "holiday-travel:2027-11-28", "caution"],
    ]);
    // A plan whose travel day IS the calm day.
    const onTheDay = makePlanData({ plan: makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-11-25", endDate: "2027-11-26", kindsInUse: ["lodging"] }) });
    const calm = rule(onTheDay, "2027-11-20T18:00:00Z");
    expect(brief(calm)).toEqual([["H7", "holiday-travel:2027-11-25", "info"]]);
    expect(calm[0].headline).toBe("Thu Nov 25 is usually an easy day on the roads around Thanksgiving.");
    expect(calm[0].detail).toBe("Any time of day works. It is clearest before 10 AM.");
    // The Friday after is moderate: three days and closer.
    expect(brief(rule(onTheDay, "2027-11-23T18:00:00Z"))).toEqual([
      ["H7", "holiday-travel:2027-11-25", "info"],
      ["H3", "holiday-travel:2027-11-26", "info"],
    ]);
  });

  it("uses the published hours for Thanksgiving 2026 and says whose forecast it is", () => {
    const items = rule(thanksgivingDrive(2026), "2026-11-20T18:00:00Z");
    expect(items[0]).toMatchObject({
      subject: "holiday-travel:2026-11-25",
      severity: "caution",
      headline: "Wed Nov 25 is forecast to be one of the hardest days on the roads around Thanksgiving.",
      detail: "AAA and INRIX forecast for 2026: slowest noon–7 PM. Leave before noon if you can.",
      source: { name: "AAA and INRIX forecast for 2026" },
    });
  });

  it("on a day with flights where only the roads are busy, is about the drive to the airport", () => {
    // New Year's Day 2027: light in the air, and nothing on the road worth a line. Jan 3 is heavy both ways.
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-29", endDate: "2026-12-31", kindsInUse: ["flight"] });
    const out = makeBooking(plan.id, "flight", { segments: [seg("AS 20", "SEA", "2026-12-29T09:00", "MCO", "2026-12-29T17:30"), seg("AS 21", "MCO", "2026-12-31T09:00", "SEA", "2026-12-31T12:00")] });
    const data = makePlanData({ plan, bookings: [out] });
    // Dec 29 is heavy in the air (A10). Dec 31 is light in the air and middling on the road.
    // Four days out the road is not worth a line yet, so the calm flying day is what is said.
    expect(brief(rule(data, "2026-12-27T18:00:00Z"))).toEqual([
      ["A10", "holiday-travel:2026-12-29", "caution"],
      ["H7", "holiday-travel:2026-12-31", "info"],
    ]);
    // Three days out, the item is about the drive to the airport.
    const items = rule(data, "2026-12-28T18:00:00Z");
    expect(brief(items)).toEqual([
      ["A10", "holiday-travel:2026-12-29", "caution"],
      ["H3", "holiday-travel:2026-12-31", "info"],
    ]);
    expect(items[1]).toMatchObject({
      category: "roads",
      headline: "Thu Dec 31 is typically busier than usual on the roads around New Year.",
      why: "For the drive to the airport on Thu Dec 31",
    });
  });

  it("says nothing for an ordinary week, however busy a Friday is", () => {
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-10-23", endDate: "2026-10-25", kindsInUse: ["lodging"] });
    expect(rule(makePlanData({ plan }), "2026-10-21T18:00:00Z")).toEqual([]);
    // Nor in the summer peak, which is a season and not a holiday.
    const summer = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-07-18", endDate: "2027-07-25", kindsInUse: ["lodging"] });
    expect(rule(makePlanData({ plan: summer }), "2027-07-16T18:00:00Z")).toEqual([]);
  });

  it("says nothing for a place outside the United States", () => {
    const plan = makePlan({ destination: PARIS, origin: PARIS, tz: "Europe/Paris", startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["lodging", "car"] });
    expect(rule(makePlanData({ plan }), "2026-12-15T18:00:00Z")).toEqual([]);
  });

  it("gives one item per day and stable subjects", () => {
    const items = rule(christmasWeek(), "2026-12-18T18:00:00Z");
    const subjects = items.map((item) => item.subject);
    expect(new Set(subjects).size).toBe(subjects.length);
    expect(subjects).toEqual(rule(christmasWeek(), "2026-12-18T23:00:00Z").map((item) => item.subject));
    for (const item of items) {
      expect(item.headline.length).toBeLessThanOrEqual(110);
      expect(`${item.headline} ${item.detail}`).not.toMatch(/!/);
    }
  });
});

describe("a calmer day to fly, while flights are not booked", () => {
  const unbooked = (start: string, end: string) => {
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: start, endDate: end, kindsInUse: ["flight", "lodging"] });
    const search = makeBooking(plan.id, "flight", {}, { status: "needed", title: "Flights" });
    return makePlanData({ plan, bookings: [search] });
  };
  const better = (data: ReturnType<typeof unbooked>, now: string) => betterFlightDayRule(planFacts(data, { now: new Date(now) }));

  it("points to the day next door when it is two levels calmer", () => {
    // Home on the Sunday after Thanksgiving 2027 (severe): Saturday and Monday are only one level calmer, so nothing is said
    // about the way back. Out on the Wednesday before (heavy): Thanksgiving Day itself is two levels calmer.
    expect(better(unbooked("2027-11-24", "2027-11-28"), "2027-09-01T18:00:00Z").map((item) => item.subject)).toEqual(["better-flight-day:out"]);
    // Flying home on the Wednesday before Thanksgiving.
    const items = better(unbooked("2027-11-20", "2027-11-24"), "2027-09-01T18:00:00Z");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      ruleId: "H5",
      subject: "better-flight-day:back",
      severity: "info",
      // Thanksgiving Day in the air rests on one year's figures, so the claim is only "expected".
      headline: "Flying Thu Nov 25 instead of Wed Nov 24 is expected to avoid the busiest day.",
      detail: "Flights are not booked yet, so there is still time to choose.",
      action: { label: "Look at flights", external: false },
    });
    expect(items[0].action?.href).toMatch(/^\/plans\/.+\/flights$/);
  });

  it("goes by the dates being searched for when they differ from the plan's", () => {
    const data = unbooked("2027-11-20", "2027-11-27");
    data.bookings[0] = makeBooking(data.plan.id, "flight", { search: { departDate: "2027-11-20", returnDate: "2027-11-24", adults: 2, children: 0, infants: 0 } }, { status: "looking", title: "Flights" });
    expect(better(data, "2027-09-01T18:00:00Z").map((item) => item.subject)).toEqual(["better-flight-day:back"]);
  });

  it("stops once flights are booked, or when the plan needs none", () => {
    const data = unbooked("2027-11-20", "2027-11-24");
    const booked = makeBooking(data.plan.id, "flight", { segments: [seg("AS 1", "SEA", "2027-11-20T09:00", "MCO", "2027-11-20T17:00"), seg("AS 2", "MCO", "2027-11-24T09:00", "SEA", "2027-11-24T12:00")] });
    expect(better({ ...data, bookings: [booked] }, "2027-09-01T18:00:00Z")).toEqual([]);
    expect(better({ ...data, plan: { ...data.plan, kindsNotNeeded: ["flight"] } }, "2027-09-01T18:00:00Z")).toEqual([]);
    expect(better({ ...data, plan: { ...data.plan, kindsInUse: ["lodging"] }, bookings: [] }, "2027-09-01T18:00:00Z")).toEqual([]);
  });

  it("speaks when flights are in use and nothing is on record yet", () => {
    const data = unbooked("2027-11-20", "2027-11-24");
    expect(better({ ...data, bookings: [] }, "2027-09-01T18:00:00Z").map((item) => item.ruleId)).toEqual(["H5"]);
  });
});

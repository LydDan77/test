import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { makeBooking, makeParty, makePerson, makePlan, makePlanData, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { planFacts } from "./context";
import { signalNeeds } from "./needs";
import { nextLook } from "./next-look";
import { testAirports } from "./testing";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };
const LISBON: PlaceRef = { kind: "city", name: "Lisbon", countryCode: "PT", lat: 38.72, lon: -9.14, tz: "Europe/Lisbon" };

function orlando(): PlanData {
  const plan = makePlan({ title: "Christmas at the lake", destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight"] });
  const party = makeParty(plan.id, "Us", { origin: SEATTLE });
  const lydia = makePerson(party, "Lydia", { role: "organizer" });
  const flights = makeBooking(
    plan.id,
    "flight",
    { tripType: "round_trip", segments: [seg("UA 1722", "PDX", "2026-12-19T08:05", "DEN", "2026-12-19T11:40"), seg("UA 2041", "DEN", "2026-12-19T12:45", "MCO", "2026-12-19T18:20"), seg("UA 1138", "MCO", "2026-12-27T12:10", "PDX", "2026-12-27T15:25")] },
    { personIds: [lydia.id] },
  );
  return makePlanData({ plan, parties: [party], people: [lydia], bookings: [flights] });
}
const needs = (data: PlanData, now: string) => signalNeeds(planFacts(data, { now: new Date(now), airports: testAirports }));
const summary = (data: PlanData, now: string) => {
  const n = needs(data, now);
  return { forecasts: n.forecasts.map((place) => place.label), typical: n.typicalWeather !== null, alerts: n.weatherAlerts.map((place) => place.label), airports: n.airports.map((airport) => airport.iata), advisories: n.advisoryCountries, holidays: n.holidays.map((entry) => entry.countryCode), news: n.news };
};

describe("which signals a plan needs, and when", () => {
  it("23 days out: only the typical weather for the dates", () => {
    expect(summary(orlando(), "2026-11-26T18:00:00Z")).toEqual({ forecasts: [], typical: true, alerts: [], airports: [], advisories: [], holidays: [], news: true });
    const n = needs(orlando(), "2026-11-26T18:00:00Z");
    expect(n.typicalWeather).toMatchObject({ startDate: "2026-12-19", endDate: "2026-12-27", place: { label: "Orlando", role: "destination", tz: "America/New_York" } });
  });

  it("more than 30 days out: not even the news", () => {
    expect(summary(orlando(), "2026-11-01T18:00:00Z")).toMatchObject({ forecasts: [], typical: true, alerts: [], airports: [], news: false });
  });

  it("15 days out: the forecast for the destination takes over from typical weather", () => {
    expect(summary(orlando(), "2026-12-04T18:00:00Z")).toMatchObject({ forecasts: ["Orlando"], typical: false, alerts: [], airports: [] });
    expect(needs(orlando(), "2026-12-04T18:00:00Z").forecasts[0].dates).toEqual({ from: "2026-12-19", to: "2026-12-27" });
  });

  it("a week out: the airports on the way there, and official alerts for the destination", () => {
    const s = summary(orlando(), "2026-12-12T18:00:00Z");
    // MCO is within a few kilometres of Orlando: it shares the destination's forecast.
    expect(s.forecasts).toEqual(["Orlando", "PDX", "DEN"]);
    expect(s.alerts).toEqual(["Orlando"]);
    expect(s.airports).toEqual([]);
    const den = needs(orlando(), "2026-12-12T18:00:00Z").forecasts.find((place) => place.label === "DEN");
    expect(den).toMatchObject({ role: "connection_airport", airport: "DEN", tz: "America/Denver", dates: { from: "2026-12-19", to: "2026-12-19" }, countryCode: "US" });
  });

  it("two days out: alerts at the airports too; the day before: the FAA", () => {
    expect(summary(orlando(), "2026-12-17T18:00:00Z")).toMatchObject({ alerts: ["Orlando", "PDX", "DEN"], airports: [] });
    expect(summary(orlando(), "2026-12-18T20:00:00Z")).toMatchObject({ airports: ["PDX", "DEN", "MCO"] });
    expect(needs(orlando(), "2026-12-18T20:00:00Z").airports[0]).toEqual({ iata: "PDX", countryCode: "US" });
  });

  it("during the plan: the destination from today on, and the way home as it nears", () => {
    const n = needs(orlando(), "2026-12-22T15:00:00Z");
    expect(n.forecasts.map((place) => [place.label, place.dates.from, place.dates.to])).toEqual([
      ["Orlando", "2026-12-22", "2026-12-27"],
      ["PDX", "2026-12-27", "2026-12-27"],
    ]);
    expect(n.airports).toEqual([]);
    expect(n.news).toBe(true);
  });

  it("asks for nothing once the plan is over, when it has no dates, or when it is archived", () => {
    const nothing = { forecasts: [], typical: false, alerts: [], airports: [], advisories: [], holidays: [], news: false };
    expect(summary(orlando(), "2026-12-29T15:00:00Z")).toEqual(nothing);
    const data = orlando();
    expect(summary({ ...data, plan: { ...data.plan, startDate: null, endDate: null } }, "2026-12-01T15:00:00Z")).toEqual(nothing);
    expect(summary({ ...data, plan: { ...data.plan, archivedAt: new Date("2026-11-01T00:00:00Z") } }, "2026-12-01T15:00:00Z")).toEqual(nothing);
  });

  it("abroad: an advisory at any distance, holidays from 30 days out, and no US alerts", () => {
    const plan = makePlan({ destination: LISBON, origin: SEATTLE, tz: "Europe/Lisbon", startDate: "2027-03-10", endDate: "2027-03-17", stops: [{ place: { kind: "city", name: "Seville", countryCode: "ES", lat: 37.39, lon: -5.98, tz: "Europe/Madrid" }, arriveOn: "2027-03-14", leaveOn: "2027-03-16" }] });
    const data = makePlanData({ plan });
    expect(summary(data, "2026-12-01T15:00:00Z")).toEqual({ forecasts: [], typical: true, alerts: [], airports: [], advisories: ["PT", "ES"], holidays: [], news: false });
    expect(summary(data, "2027-02-15T15:00:00Z")).toMatchObject({ advisories: ["PT", "ES"], holidays: ["PT"], news: true });
    const near = summary(data, "2027-03-05T15:00:00Z");
    expect(near.forecasts).toEqual(["Lisbon", "Seville"]);
    expect(near.alerts).toEqual([]);
  });

  it("a place with no coordinates gets no weather, and that is not an error", () => {
    const plan = makePlan({ destination: { kind: "venue", name: "Grandma's lake house", tz: "America/Chicago" }, startDate: "2026-12-19", endDate: "2026-12-22" });
    expect(summary(makePlanData({ plan }), "2026-12-15T15:00:00Z")).toMatchObject({ forecasts: [], typical: false, alerts: [] });
  });

  it("without an airport lookup, asks the FAA by code alone and skips airport weather", () => {
    const n = signalNeeds(planFacts(orlando(), { now: new Date("2026-12-18T20:00:00Z") }));
    expect(n.airports).toEqual([{ iata: "PDX" }, { iata: "DEN" }, { iata: "MCO" }]);
    expect(n.forecasts.map((place) => place.label)).toEqual(["Orlando"]);
  });
});

describe("the next look", () => {
  const look = (data: PlanData, now: string) => nextLook(planFacts(data, { now: new Date(now), airports: testAirports }));

  it("is the next date something new will be looked at", () => {
    // 23 days out: the holiday road day comes into view at 30 days (already past), the forecast at 15 days.
    expect(look(orlando(), "2026-11-26T18:00:00Z")).toMatchObject({ on: "2026-12-04", text: "Next look: the forecast for your dates, on Fri, Dec 4." });
    expect(look(orlando(), "2026-12-05T18:00:00Z")).toMatchObject({ on: "2026-12-12" });
    expect(look(orlando(), "2026-12-13T18:00:00Z")?.text).toBe("Next look: check-in and airport status for UA 1722, on Fri, Dec 18.");
  });

  it("includes the plan's own dates: an order window, a reply deadline", () => {
    const plan = makePlan({ destination: ORLANDO, startDate: "2027-03-20", endDate: "2027-03-24", replyDeadline: "2027-02-27" });
    const party = makeParty(plan.id, "Guests");
    const guest = makePerson(party, "Dana", { rsvpStatus: "invited" });
    expect(look(makePlanData({ plan, parties: [party], people: [guest] }), "2027-01-10T18:00:00Z")).toMatchObject({ on: "2027-02-18", text: "Next look: holidays and closures where you are going, on Thu, Feb 18." });
    expect(look(makePlanData({ plan, parties: [party], people: [guest] }), "2027-02-19T18:00:00Z")).toMatchObject({ on: "2027-02-24", text: "Next look: who has replied, on Wed, Feb 24." });
  });

  it("is null when nothing dated is ahead", () => {
    expect(look(orlando(), "2026-12-29T18:00:00Z")).toBeNull();
    expect(look(makePlanData({ plan: makePlan({ destination: ORLANDO }) }), "2026-12-01T18:00:00Z")).toBeNull();
  });
});

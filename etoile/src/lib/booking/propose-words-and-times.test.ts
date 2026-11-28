// Proposals: the times they work out agree with their own reasons, the last night agrees with
// the sleeping plan, the home airport is honoured, and the sentences read right whatever the
// households are called.

import { describe, expect, it } from "vitest";
import type { FlightSegment, PlaceRef } from "@/lib/domain";
import { sleepingPlan } from "@/lib/people/sleeping";
import { airport, makeBooking, makeParty, makePerson, makePlan, makePlanData, ORLANDO, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { zonedToUtc } from "@/lib/time";
import { suggestNextSteps } from "./next-steps";
import { proposeSearch } from "./propose";
import type { BookingContext, Proposal } from "./types";

const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", region: "WA", countryCode: "US", lat: 47.6062, lon: -122.3321, tz: "America/Los_Angeles" };
const because = (proposal: Proposal, key: string) => proposal.fields.find((field) => field.key === key)?.because;
const display = (proposal: Proposal, key: string) => proposal.fields.find((field) => field.key === key)?.display;
const ctxFor = (data: PlanData, now: Date, over: Partial<BookingContext> = {}): BookingContext => ({ data, home: SEATTLE, now, airport: (iata) => (iata in { SEA: 1, MCO: 1, ORD: 1, PDX: 1 } ? airport(iata) : undefined), ...over });

describe("a flight home in the small hours", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "lodging"] });
  const party = makeParty(plan.id, "The Hartleys");
  const me = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const flight = makeBooking(
    plan.id,
    "flight",
    { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2026-12-19T08:10", "MCO", "2026-12-19T16:41"), seg("AS 1055", "MCO", "2026-12-28T00:30", "SEA", "2026-12-28T03:40")] },
    { personIds: [me.id] },
  );
  const stay = makeBooking(plan.id, "lodging", { lodgingType: "hotel", propertyName: "Lakeside Inn", checkInDate: "2026-12-19", checkOutDate: "2026-12-27" }, { personIds: [me.id] });
  const now = new Date("2026-12-01T12:00:00Z");

  it("does not ask for the night she is in the air: the stay search, next steps and the sleeping plan agree", () => {
    const booked = makePlanData({ plan, parties: [party], people: [me], bookings: [flight, stay] });
    expect(sleepingPlan(booked, now).gaps).toEqual([]);
    expect(suggestNextSteps(booked, now, { home: SEATTLE }).filter((step) => step.bookingKind === "lodging").map((step) => step.sentence)).toEqual([]);

    const noStay = makePlanData({ plan, parties: [party], people: [me], bookings: [flight] });
    const [search] = proposeSearch("lodging", ctxFor(noStay, now));
    expect(search.query).toMatchObject({ checkInDate: "2026-12-19", checkOutDate: "2026-12-27" });
    expect(because(search, "checkOut")).toBe("your flight home leaves at 12:30 AM, so the last night is the one before");
  });

  it("still warns when the stay really ends on the wrong day", () => {
    const short = makeBooking(plan.id, "lodging", { lodgingType: "hotel", propertyName: "Lakeside Inn", checkInDate: "2026-12-19", checkOutDate: "2026-12-26" }, { personIds: [me.id] });
    const data = makePlanData({ plan, parties: [party], people: [me], bookings: [flight, short] });
    expect(suggestNextSteps(data, now, { home: SEATTLE }).filter((step) => step.bookingKind === "lodging").map((step) => step.sentence)).toEqual([
      "Your flight home leaves on Mon, Dec 28 at 12:30 AM, but check-out at Lakeside Inn is Sat, Dec 26. Check the stay dates.",
    ]);
  });
});

describe("times are rounded on the clocks of the place", () => {
  // Kathmandu keeps UTC+5:45. Rounding the instant itself would give 11:15.
  const KTM: PlaceRef = { kind: "airport", name: "Tribhuvan International Airport", iata: "KTM", countryCode: "NP", lat: 27.6966, lon: 85.3591, tz: "Asia/Kathmandu" };
  const DEL: PlaceRef = { kind: "airport", name: "Indira Gandhi International Airport", iata: "DEL", countryCode: "IN", lat: 28.5562, lon: 77.1, tz: "Asia/Kolkata" };
  const KATHMANDU: PlaceRef = { kind: "city", name: "Kathmandu", countryCode: "NP", lat: 27.7172, lon: 85.324, tz: "Asia/Kathmandu" };
  const DELHI: PlaceRef = { kind: "home", name: "Delhi", countryCode: "IN", lat: 28.6139, lon: 77.209, tz: "Asia/Kolkata" };
  const leg = (flight: string, from: PlaceRef, departs: string, to: PlaceRef, arrives: string): FlightSegment => ({
    airlineIata: flight.split(" ")[0],
    flightNumber: flight.split(" ")[1],
    originIata: from.iata as string,
    destinationIata: to.iata as string,
    departsAt: zonedToUtc(departs, from.tz).toISOString(),
    originTz: from.tz,
    arrivesAt: zonedToUtc(arrives, to.tz).toISOString(),
    destinationTz: to.tz,
  });
  const plan = makePlan({ template: "trip", destination: KATHMANDU, origin: DELHI, tz: KATHMANDU.tz, startDate: "2027-03-01", endDate: "2027-03-08", kindsInUse: ["flight", "car", "meal"] });
  const party = makeParty(plan.id, "Asha Rao");
  const me = makePerson(party, "Asha Rao", { role: "organizer" });
  const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [leg("AI 213", DEL, "2027-03-01T08:00", KTM, "2027-03-01T10:10"), leg("AI 214", KTM, "2027-03-08T14:00", DEL, "2027-03-08T15:40")] }, { personIds: [me.id] });
  const data = makePlanData({ plan, parties: [party], people: [me], bookings: [flight] });
  const ctx: BookingContext = { data, home: DELHI, now: new Date("2027-02-01T12:00:00Z"), airport: (iata) => ({ KTM, DEL })[iata] };

  it("gives a car pick-up and return that match their reasons", () => {
    const [car] = proposeSearch("car", ctx);
    expect(because(car, "pickup")).toBe("about 45 minutes after you land at 10:10 AM");
    expect(because(car, "return")).toBe("2 hours 30 minutes before your 2:00 PM flight");
    expect([car.query.pickupTime, car.query.returnTime]).toEqual(["11:00", "11:30"]);
  });

  it("plans dinner for the usual time", () => {
    const dinner = proposeSearch("meal", ctx).find((p) => p.query.mealType === "restaurant_delivery");
    expect([dinner?.query.date, dinner?.query.windowStart, dinner?.query.windowEnd]).toEqual(["2027-03-01", "18:30", "19:30"]);
  });

  it("rounds a ride to the airport down to the five minutes on local clocks", () => {
    const ride = proposeSearch("ride", ctx).find((p) => p.query.direction === "to_airport");
    // 2:00 PM, less 3 hours at the airport (another country), less a 20 minute drive: 10:40 AM.
    expect(ride?.query.pickupTime).toBe("10:40");
  });
});

describe("the organizer's own household and the home airport from settings", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight"] });
  // What the new-plan flow stores: the organizer's household sets out from the plan's origin.
  const hartleys = makeParty(plan.id, "Hartley household", { sortOrder: 0, origin: SEATTLE });
  const okafors = makeParty(plan.id, "Okafor household", { sortOrder: 1 });
  const lindqvists = makeParty(plan.id, "Lindqvist household", { sortOrder: 2 });
  const people = [
    makePerson(hartleys, "Lydia Hartley", { role: "organizer" }),
    makePerson(hartleys, "Mark Hartley"),
    makePerson(okafors, "Carol Okafor"),
    makePerson(okafors, "Dana Okafor"),
    makePerson(lindqvists, "Ruth Lindqvist"),
  ];
  const data = makePlanData({ plan, parties: [hartleys, okafors, lindqvists], people });
  const now = new Date("2026-12-09T18:00:00Z");

  it("flies everyone who sets out from home from the airport she chose, as one search", () => {
    const ctx = ctxFor(data, now, { homeAirportIata: "SEA", nearestAirport: (place) => (place.name === "Seattle" ? "BFI" : place.name === "Orlando" ? "MCO" : null) });
    const proposals = proposeSearch("flight", ctx);
    expect(proposals.map((p) => [p.key, p.title, p.query.originIata, because(p, "from")])).toEqual([["flight:from:SEA", "Flights", "SEA", "your home airport"]]);
    expect(proposals[0].summary).toBe("SEA to MCO · Sat, Dec 19 – Sun, Dec 27 · 5 adults · Economy");
  });

  it("falls back to the nearest airport only when she has not chosen one", () => {
    const ctx = ctxFor(data, now, { homeAirportIata: null, nearestAirport: (place) => (place.name === "Seattle" ? "SEA" : place.name === "Orlando" ? "MCO" : null) });
    expect(proposeSearch("flight", ctx).map((p) => [p.query.originIata, because(p, "from")])).toEqual([["SEA", "the nearest airport to Seattle"]]);
  });
});

describe("sentences with the household names the app itself creates", () => {
  const now = new Date("2026-12-09T18:00:00Z");
  const nearest = (place: PlaceRef) => ({ Seattle: "SEA", Chicago: "ORD", Portland: "PDX", Orlando: "MCO" })[place.name] ?? null;
  const CHICAGO: PlaceRef = { kind: "city", name: "Chicago", countryCode: "US", tz: "America/Chicago" };
  const PORTLAND: PlaceRef = { kind: "city", name: "Portland", countryCode: "US", tz: "America/Los_Angeles" };

  it("names a household, a person and the organizer's own group in flight searches", () => {
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight"] });
    const hartleys = makeParty(plan.id, "Hartley household", { sortOrder: 0, origin: SEATTLE });
    const okafors = makeParty(plan.id, "Okafor household", { sortOrder: 1, origin: CHICAGO });
    const ruth = makeParty(plan.id, "Ruth Lindqvist", { sortOrder: 2, origin: PORTLAND });
    const people = [
      makePerson(hartleys, "Lydia Hartley", { role: "organizer" }),
      makePerson(hartleys, "Mark Hartley"),
      makePerson(okafors, "Carol Okafor"),
      makePerson(okafors, "Dana Okafor"),
      makePerson(ruth, "Ruth Lindqvist"),
    ];
    const data = makePlanData({ plan, parties: [hartleys, okafors, ruth], people });
    const proposals = proposeSearch("flight", ctxFor(data, now, { homeAirportIata: "SEA", nearestAirport: nearest }));
    expect(proposals.map((p) => [p.title, display(p, "travelers"), because(p, "travelers")])).toEqual([
      ["Your flights", "2 adults", "everyone in your household"],
      ["Flights for the Okafor household", "2 adults", "everyone in the Okafor household"],
      ["Flights for Ruth Lindqvist", "1 adult", "Ruth"],
    ]);
  });

  it("names a trip of friends, each on their own, by their first names", () => {
    const plan = makePlan({ template: "trip", destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-20", endDate: "2027-03-27", kindsInUse: ["flight", "car"] });
    const names = ["Lydia Hartley", "Mark Hartley", "Carol Okafor", "Ruth Lindqvist"];
    const parties = names.map((name, index) => makeParty(plan.id, name, { sortOrder: index, origin: index === 0 ? SEATTLE : null }));
    const people = names.map((name, index) => makePerson(parties[index], name, index === 0 ? { role: "organizer" } : {}));
    const data = makePlanData({ plan, parties, people });
    const ctx = ctxFor(data, new Date("2027-02-18T18:00:00Z"), { homeAirportIata: "SEA", nearestAirport: nearest });
    // Nobody else has said where they set out from, so they are searched with her, from home.
    expect(proposeSearch("flight", ctx).map((p) => [p.title, display(p, "travelers"), because(p, "travelers")])).toEqual([["Flights", "4 adults", "everyone who's coming"]]);
    // With the others setting out from elsewhere, each group is named by its people.
    const apart = { ...data, parties: parties.map((party, index) => (index === 0 ? party : { ...party, origin: CHICAGO })) };
    expect(proposeSearch("flight", { ...ctx, data: apart }).map((p) => [p.title, display(p, "travelers"), because(p, "travelers")])).toEqual([
      ["Your flights", "1 adult", "just you"],
      ["Flights for Mark Hartley, Carol Okafor and Ruth Lindqvist", "3 adults", "Mark, Carol and Ruth"],
    ]);
    // The car is for the friends together, not for a household of one.
    const [car] = proposeSearch("car", ctx);
    expect([car.query.seats, because(car, "seats")]).toEqual([4, "everyone who's coming"]);
  });

  it("picks the verb from how many are flying", () => {
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "ride"] });
    const mine = makeParty(plan.id, "Lydia Hartley", { sortOrder: 0 });
    const hers = makeParty(plan.id, "Carol Okafor", { sortOrder: 1 });
    const theirs = makeParty(plan.id, "The Seattle Hartleys", { sortOrder: 2 });
    const lydia = makePerson(mine, "Lydia Hartley", { role: "organizer" });
    const carol = makePerson(hers, "Carol Okafor");
    const two = [makePerson(theirs, "Mark Hartley"), makePerson(theirs, "Theo Hartley")];
    const trip = (ids: string[], out: string, back: string) =>
      makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg(`UA ${out}`, "ORD", "2026-12-19T09:05", "MCO", "2026-12-19T12:48"), seg(`UA ${back}`, "MCO", "2026-12-27T14:00", "ORD", "2026-12-27T15:50")] }, { personIds: ids });
    const data = makePlanData({ plan, parties: [mine, hers, theirs], people: [lydia, carol, ...two], bookings: [trip([carol.id], "437", "1187"), trip(two.map((p) => p.id), "439", "1189")] });
    const sentences = suggestNextSteps(data, now, { home: SEATTLE }).filter((step) => step.bookingKind === "ride").map((step) => step.sentence);
    expect(sentences).toEqual([
      "Carol Okafor lands at MCO on Sat, Dec 19 at 12:48 PM. Plan a ride for 1:20 PM.",
      "The Seattle Hartleys land at MCO on Sat, Dec 19 at 12:48 PM. Plan a ride for 1:20 PM.",
      "Carol Okafor flies home from MCO on Sun, Dec 27 at 2:00 PM. Plan a ride to the airport for 11:15 AM.",
      "The Seattle Hartleys fly home from MCO on Sun, Dec 27 at 2:00 PM. Plan a ride to the airport for 11:15 AM.",
    ]);
  });
});

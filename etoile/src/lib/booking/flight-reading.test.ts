// The booking tools read a flight booking the same way the arrivals board does: which flight is
// the way there, which is the way home, who is on it, and when it is now due.

import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { resolveArrivals } from "@/lib/people/arrivals";
import { airport, at, makeArrival, makeBooking, makeParty, makePerson, makePlan, makePlanData, ORLANDO, seg, SEATTLE } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { computeReadiness } from "@/lib/readiness";
import { templateConfig } from "@/lib/templates";
import { airportRuns } from "./context";
import { handoffLinks } from "./links";
import { suggestNextSteps } from "./next-steps";
import { proposeSearch } from "./propose";
import type { BookingContext, Proposal } from "./types";

const PORTLAND: PlaceRef = { kind: "city", name: "Portland", region: "OR", countryCode: "US", lat: 45.5152, lon: -122.6784, tz: "America/Los_Angeles" };
const CHICAGO: PlaceRef = { kind: "city", name: "Chicago", region: "IL", countryCode: "US", lat: 41.8781, lon: -87.6298, tz: "America/Chicago" };
const MINNEAPOLIS: PlaceRef = { kind: "home", name: "Minneapolis", region: "MN", countryCode: "US", lat: 44.9778, lon: -93.265, tz: "America/Chicago" };

const ctxFor = (data: PlanData, now: Date, home: PlaceRef = SEATTLE): BookingContext => ({ data, home, now, airport: (iata) => airport(iata) });
const because = (proposal: Proposal, key: string) => proposal.fields.find((field) => field.key === key)?.because;
const rideLines = (ctx: BookingContext) =>
  proposeSearch("ride", ctx).map((p) => `${p.query.direction} ${(p.query.direction === "from_airport" ? p.query.fromPlace : p.query.toPlace)?.iata} ${p.query.pickupDate}`);

describe("a one-way ticket for a guest who joins late", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "ride"] });
  const party = makeParty(plan.id, "The Okafors");
  const dana = makePerson(party, "Dana Okafor", { role: "organizer" });
  const inbound = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("UA 1722", "PDX", "2026-12-24T08:05", "MCO", "2026-12-24T16:20")] }, { personIds: [dana.id] });
  const data = makePlanData({ plan, parties: [party], people: [dana], bookings: [inbound] });
  const now = new Date("2026-12-01T12:00:00Z");

  it("is a landing to meet, not a flight home to catch", () => {
    const ctx = ctxFor(data, now);
    expect(airportRuns(ctx).map((run) => `${run.direction} ${run.flight} at ${run.airportIata}`)).toEqual(["arrival UA 1722 at MCO"]);
    const [ride] = proposeSearch("ride", ctx);
    expect([ride.title, ride.query.fromPlace?.iata, ride.query.toPlace?.name, ride.query.pickupDate, ride.query.pickupTime]).toEqual(["Ride from the airport", "MCO", "Orlando", "2026-12-24", "16:50"]);
    expect(suggestNextSteps(data, now, { home: SEATTLE }).find((step) => step.bookingKind === "ride")?.sentence).toBe("You land at MCO on Thu, Dec 24 at 4:20 PM. Plan a ride for 4:50 PM.");
  });
});

describe("a round trip whose flight home leaves within a day of landing", () => {
  const overnight = (startDate: string, endDate: string, out: ReturnType<typeof seg>, back: ReturnType<typeof seg>, destination: PlaceRef, origin: PlaceRef) => {
    const plan = makePlan({ template: "work", workMode: "travel", destination, origin, tz: destination.tz, startDate, endDate, kindsInUse: ["flight", "lodging", "car", "ride"] });
    const party = makeParty(plan.id, "Lydia Hartley");
    const me = makePerson(party, "Lydia Hartley", { role: "organizer" });
    const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [out, back] }, { personIds: [me.id] });
    return { plan, me, flight, data: makePlanData({ plan, parties: [party], people: [me], bookings: [flight] }) };
  };

  it("plans the stay, the car and the rides around the far airport (23 hours apart)", () => {
    const { data } = overnight("2027-03-01", "2027-03-02", seg("AS 100", "SEA", "2027-03-01T17:00", "PDX", "2027-03-01T18:00"), seg("AS 101", "PDX", "2027-03-02T17:00", "SEA", "2027-03-02T18:00"), PORTLAND, SEATTLE);
    const ctx = ctxFor(data, new Date("2027-02-01T12:00:00Z"));
    expect(airportRuns(ctx).map((run) => `${run.direction} ${run.flight} at ${run.airportIata}`)).toEqual(["arrival AS 100 at PDX", "departure AS 101 at PDX"]);
    expect(proposeSearch("lodging", ctx)[0].query).toMatchObject({ checkInDate: "2027-03-01", checkOutDate: "2027-03-02" });
    const car = proposeSearch("car", ctx)[0];
    expect([car.query.pickupPlace?.iata, car.query.pickupDate, car.query.pickupTime]).toEqual(["PDX", "2027-03-01", "19:00"]);
    expect(handoffLinks(car, ctx).find((link) => link.provider === "kayak")?.url).toContain("/cars/PDX/2027-03-01/");
    expect(rideLines(ctx)).toEqual(["from_airport PDX 2027-03-01", "to_airport PDX 2027-03-02"]);
    // The board always read it this way.
    expect(resolveArrivals(data, ctx.now).arrivals.rows.map((row) => `${row.place.label} ${row.localDate}`)).toEqual(["PDX 2027-03-01"]);
  });

  it("offers a check-in reminder for each of the two flights, and no false stay warning", () => {
    const { plan, me, flight, data } = overnight("2027-03-02", "2027-03-03", seg("UA 100", "MSP", "2027-03-02T07:00", "ORD", "2027-03-02T08:20"), seg("UA 101", "ORD", "2027-03-03T06:30", "MSP", "2027-03-03T07:55"), CHICAGO, MINNEAPOLIS);
    const stay = makeBooking(plan.id, "lodging", { lodgingType: "hotel", propertyName: "Hotel Lucia", checkInDate: "2027-03-02", checkOutDate: "2027-03-03" }, { personIds: [me.id] });
    const withStay = { ...data, bookings: [flight, stay] };
    const now = new Date("2027-02-01T12:00:00Z");
    const steps = suggestNextSteps(withStay, now, { home: MINNEAPOLIS });
    expect(steps.filter((step) => step.bookingKind === "lodging").map((step) => step.sentence)).toEqual([]);
    expect(steps.filter((step) => step.ruleKey.startsWith("flight:check-in")).map((step) => step.sentence)).toEqual([
      "Check in for UA 100 from Mon, Mar 1 at 7:00 AM, 24 hours before it leaves.",
      "Check in for UA 101 from Tue, Mar 2 at 6:30 AM, 24 hours before it leaves.",
    ]);
    const ctx = ctxFor(data, now, MINNEAPOLIS);
    expect(proposeSearch("lodging", ctx)[0].query).toMatchObject({ checkInDate: "2027-03-02", checkOutDate: "2027-03-03" });
    expect(proposeSearch("car", ctx)[0].query.pickupPlace?.iata).toBe("ORD");
  });

  it("reads a same-day round trip as there and back", () => {
    const { data } = overnight("2027-03-01", "2027-03-01", seg("AS 100", "SEA", "2027-03-01T07:00", "PDX", "2027-03-01T08:00"), seg("AS 101", "PDX", "2027-03-01T18:00", "SEA", "2027-03-01T19:00"), PORTLAND, SEATTLE);
    const ctx = ctxFor(data, new Date("2027-02-01T12:00:00Z"));
    const car = proposeSearch("car", ctx)[0];
    expect([car.query.pickupPlace?.iata, car.query.pickupDate, car.query.pickupTime, car.query.returnTime]).toEqual(["PDX", "2027-03-01", "09:00", "15:30"]);
    expect(rideLines(ctx)).toEqual(["from_airport PDX 2027-03-01", "to_airport PDX 2027-03-01"]);
  });
});

describe("who is on a flight with nobody ticked", () => {
  const plan = makePlan({ destination: ORLANDO, origin: MINNEAPOLIS, startDate: "2027-03-10", endDate: "2027-03-14", kindsInUse: ["flight", "ride"] });
  const mine = makeParty(plan.id, "The Minneapolis Hartleys", { sortOrder: 0 });
  const theirs = makeParty(plan.id, "The Seattle Hartleys", { sortOrder: 1, origin: SEATTLE });
  const lydia = makePerson(mine, "Lydia Hartley", { role: "organizer" });
  const rob = makePerson(mine, "Rob Hartley");
  const ruth = makePerson(theirs, "Ruth Hartley");
  const roundTrip = { tripType: "round_trip" as const, segments: [seg("DL 1482", "MSP", "2027-03-10T12:00", "MCO", "2027-03-10T16:00"), seg("DL 1483", "MCO", "2027-03-14T11:05", "MSP", "2027-03-14T13:40")] };
  const now = new Date("2027-02-01T12:00:00Z");

  it("is answered the same by the Flights tool, things left and the board: nobody, with several households", () => {
    const flight = makeBooking(plan.id, "flight", roundTrip, { title: "DL 1482 MSP to MCO", personIds: [] });
    const data = makePlanData({ plan, parties: [mine, theirs], people: [lydia, rob, ruth], bookings: [flight] });
    const tool = proposeSearch("flight", ctxFor(data, now, MINNEAPOLIS));
    expect(tool.map((p) => p.status)).toEqual(["open", "open"]);
    expect(resolveArrivals(data, now).arrivals.missingLine).toBe("No arrival yet: Lydia and Rob, Ruth (Seattle)");
    const things = computeReadiness(data, templateConfig(plan), now).thingsLeft.filter((thing) => thing.kind === "flights");
    expect(things.map((thing) => thing.sentence)).toEqual(["Lydia, Rob and Ruth have no travel on record yet."]);
    // And nobody is counted as landing on it.
    expect(airportRuns(ctxFor(data, now, MINNEAPOLIS)).map((run) => run.personIds)).toEqual([[], []]);
  });

  it("covers everyone when the plan has one household", () => {
    const flight = makeBooking(plan.id, "flight", roundTrip, { title: "DL 1482 MSP to MCO", personIds: [] });
    const data = makePlanData({ plan, parties: [mine], people: [lydia, rob], bookings: [flight] });
    const ctx = ctxFor(data, now, MINNEAPOLIS);
    expect(proposeSearch("flight", ctx).map((p) => [p.status, p.coveredBy])).toEqual([["covered", "Booked: DL 1482 MSP to MCO"]]);
    expect(airportRuns(ctx).map((run) => run.personIds)).toEqual([
      [lydia.id, rob.id],
      [lydia.id, rob.id],
    ]);
    expect(proposeSearch("ride", ctx)[0].query.passengers).toBe(2);
  });

  it("keeps the ride answer of an arrival row that points at the booking without naming the segment", () => {
    const flight = makeBooking(plan.id, "flight", roundTrip, { personIds: [lydia.id, rob.id] });
    const arrival = makeArrival(mine, "arrival", { personIds: [lydia.id, rob.id], bookingId: flight.id, segmentIndex: null, rideNeed: "own_car", toPlace: airport("MCO"), source: "booking", status: "scheduled" });
    const data = makePlanData({ plan, parties: [mine], people: [lydia, rob], bookings: [flight], arrivals: [arrival] });
    const ctx = ctxFor(data, now, MINNEAPOLIS);
    expect(resolveArrivals(data, now).arrivals.text).toBe("Arriving Wed, Mar 10 at MCO\n4:00 PM  The Minneapolis Hartleys (2), DL 1482 from MSP, own car");
    expect(airportRuns(ctx).map((run) => `${run.direction} ${run.rideNeed} ${run.arrivalId ? "row" : "flight"}`)).toEqual(["arrival own_car row", "departure unknown flight"]);
    const ride = proposeSearch("ride", ctx).find((p) => p.title === "Ride from the airport");
    expect([ride?.status, ride?.coveredBy]).toEqual(["covered", "They have their own car"]);
    expect(suggestNextSteps(data, now, { home: MINNEAPOLIS }).some((step) => step.sentence.startsWith("You land at MCO"))).toBe(false);
  });
});

describe("a delay entered by hand", () => {
  const plan = makePlan({ destination: ORLANDO, origin: MINNEAPOLIS, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "car", "ride"] });
  const mine = makeParty(plan.id, "The Minneapolis Hartleys", { sortOrder: 0 });
  const theirs = makeParty(plan.id, "The Seattle Hartleys", { sortOrder: 1, origin: SEATTLE });
  const lydia = makePerson(mine, "Lydia Hartley", { role: "organizer" });
  const ruth = makePerson(theirs, "Ruth Hartley");
  const out = seg("DL 1482", "MSP", "2026-12-19T12:05", "MCO", "2026-12-19T16:00");
  const home = seg("DL 1483", "MCO", "2026-12-27T11:05", "MSP", "2026-12-27T13:40");
  const now = new Date("2026-12-19T15:00:00Z");
  const build = (delayed: boolean) => {
    const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [delayed ? { ...out, expectedArrivalAt: at("2026-12-19T19:30", "America/New_York").at } : out, home] }, { personIds: [lydia.id] });
    const seattle = makeArrival(theirs, "arrival", {
      personIds: [ruth.id],
      carrier: "AS",
      number: "1054",
      fromLabel: "Seattle",
      toPlace: airport("MCO"),
      scheduledAt: new Date(at("2026-12-19T18:50", "America/New_York").at),
      expectedAt: delayed ? new Date(at("2026-12-19T21:05", "America/New_York").at) : null,
      tz: "America/New_York",
      rideNeed: "needs_ride",
      source: "guest",
    });
    return makePlanData({ plan, parties: [mine, theirs], people: [lydia, ruth], bookings: [flight], arrivals: [seattle] });
  };

  it("moves the car, the ride and the reasons given, as it moves the board", () => {
    const onTime = ctxFor(build(false), now, MINNEAPOLIS);
    expect(because(proposeSearch("car", onTime)[0], "pickup")).toBe("about 45 minutes after you land at 4:00 PM");

    const data = build(true);
    const ctx = ctxFor(data, now, MINNEAPOLIS);
    expect(resolveArrivals(data, now).arrivals.rows.map((row) => row.timeText)).toEqual(["7:30 PM", "9:05 PM"]);
    const car = proposeSearch("car", ctx)[0];
    expect([car.query.pickupDate, car.query.pickupTime]).toEqual(["2026-12-19", "20:30"]);
    expect(because(car, "pickup")).toBe("about 45 minutes after you land, now due 7:30 PM");
    const seattle = proposeSearch("ride", ctx).find((p) => p.title === "Ride from the airport for the Seattle Hartleys");
    expect([seattle?.query.pickupTime, seattle && because(seattle, "pickup")]).toEqual(["21:35", "30 minutes after they land, now due 9:05 PM"]);
    const runs = airportRuns(ctx).filter((run) => run.direction === "arrival");
    expect(runs.map((run) => [run.at.at, run.scheduled.at, run.changed])).toEqual([
      [at("2026-12-19T19:30", "America/New_York").at, at("2026-12-19T16:00", "America/New_York").at, true],
      [at("2026-12-19T21:05", "America/New_York").at, at("2026-12-19T18:50", "America/New_York").at, true],
    ]);
  });
});

describe("a rental car booked at the airport", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-20", endDate: "2027-03-27", kindsInUse: ["flight", "car", "ride"] });
  const party = makeParty(plan.id, "The Hartleys");
  const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2027-03-20T07:35", "MCO", "2027-03-20T16:10"), seg("AS 1055", "MCO", "2027-03-27T10:30", "SEA", "2027-03-27T13:45")] }, { personIds: [lydia.id] });
  const car = makeBooking(plan.id, "car", { company: "Hertz", pickupPlace: airport("MCO"), pickupAt: at("2027-03-20T17:00", "America/New_York"), returnPlace: airport("MCO"), returnAt: at("2027-03-27T08:00", "America/New_York") });
  const now = new Date("2027-03-15T18:00:00Z");

  it("is the ride: the Rides tool, next steps and things left stop asking", () => {
    const data = makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight, car] });
    expect(proposeSearch("ride", ctxFor(data, now)).map((p) => [p.title, p.status, p.coveredBy])).toEqual([
      ["Ride from the airport", "covered", "Covered by the rental car"],
      ["Ride to the airport", "covered", "Covered by the rental car"],
    ]);
    expect(suggestNextSteps(data, now, { home: SEATTLE }).filter((step) => step.bookingKind === "ride")).toEqual([]);
    expect(computeReadiness(data, templateConfig(plan), now).thingsLeft.filter((thing) => thing.kind === "rides")).toEqual([]);
  });

  it("without the car, the question is still asked", () => {
    const data = makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight] });
    expect(proposeSearch("ride", ctxFor(data, now)).map((p) => p.status)).toEqual(["open", "open"]);
    expect(computeReadiness(data, templateConfig(plan), now).thingsLeft.filter((thing) => thing.kind === "rides").map((thing) => thing.sentence)).toEqual(["Decide how you are getting from the airport."]);
  });
});

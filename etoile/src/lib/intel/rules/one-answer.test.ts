// Heads up says what the plan's own tools say: the same "today" for a box, the same place to
// leave from and the same time at the airport as the Rides tool, the same payments as Money,
// and it sees a connection airport both ways and a landing after midnight.

import { describe, expect, it } from "vitest";
import { proposeSearch, type BookingContext } from "@/lib/booking";
import type { PlaceRef } from "@/lib/domain";
import { settleUpPlan } from "@/lib/money";
import { at, makeArrival, makeBooking, makeExpense, makeParty, makePerson, makePlan, makePlanData, makeSite, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { computeReadiness } from "@/lib/readiness";
import { zonedToUtc } from "@/lib/time";
import type { AirportEvent, AirportStatus, AirportStatusSignal, SourceResult } from "../signals";
import { airportStatusRule } from "./airports";
import { planFacts, readinessConfigFor } from "./context";
import { deadlinesRule } from "./deadlines";
import { airportLeadMinutes, leaveByRule } from "./leave-by";
import { shippingRule } from "./shipping";
import { answered, testAirports } from "./testing";
import { sunsetRule } from "./weather";

const ET = "America/New_York";
const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", region: "Florida", countryCode: "US", lat: 28.538, lon: -81.379, tz: ET };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };

describe("a box's ship-by day is read where it ships from", () => {
  const bagTo = (destination: PlaceRef, origin: PlaceRef, shipBy: string, target: string, arrival: string) => {
    const plan = makePlan({ template: "trip", destination, origin, tz: destination.tz, startDate: arrival, endDate: arrival.replace(/\d\d$/, "27"), kindsInUse: ["shipment"] });
    const bag = makeBooking(plan.id, "shipment", { direction: "outbound", shipmentKind: "luggage", destinationType: "hotel", arrivalDate: arrival, international: true, shipByDate: shipBy, targetDeliveryDate: target, propertyAnswers: { confirmed: true }, parcels: [{ status: "planned" }] }, { status: "planned", title: "Ski bag" });
    return makePlanData({ plan, bookings: [bag] });
  };
  const said = (data: PlanData, now: Date) => {
    const facts = planFacts(data, { now });
    const [item] = shippingRule(facts);
    const thing = computeReadiness(data, readinessConfigFor(data, now), now).thingsLeft.find((entry) => entry.kind === "send-ahead");
    return { headsUp: item?.headline, nudge: facts.shipments[0].status.nudge, thingsLeft: thing?.sentence };
  };

  it("home in Chicago, trip to Tokyo: at 10 AM at home on the ship-by day, every part says today", () => {
    const TOKYO: PlaceRef = { kind: "city", name: "Tokyo", countryCode: "JP", lat: 35.68, lon: 139.69, tz: "Asia/Tokyo" };
    const CHICAGO: PlaceRef = { kind: "home", name: "Chicago", countryCode: "US", lat: 41.88, lon: -87.63, tz: "America/Chicago" };
    const data = bagTo(TOKYO, CHICAGO, "2027-03-11", "2027-03-18", "2027-03-20");
    expect(said(data, zonedToUtc("2027-03-11T10:00", "America/Chicago"))).toEqual({
      headsUp: "Send the bag today.",
      nudge: "Pack and label it, and ship today before about 3 pm.",
      thingsLeft: "Send the bag today.",
    });
  });

  it("home in Sydney, trip to Los Angeles: the morning after the ship-by day at home, every part says it has passed", () => {
    const LA: PlaceRef = { kind: "city", name: "Los Angeles", countryCode: "US", lat: 34.05, lon: -118.24, tz: "America/Los_Angeles" };
    const SYDNEY: PlaceRef = { kind: "home", name: "Sydney", countryCode: "AU", lat: -33.87, lon: 151.21, tz: "Australia/Sydney" };
    const data = bagTo(LA, SYDNEY, "2027-01-14", "2027-01-20", "2027-01-22");
    expect(said(data, zonedToUtc("2027-01-15T09:00", "Australia/Sydney"))).toEqual({
      headsUp: "The safe day to send the bag was Thu Jan 14.",
      nudge: "The safe day to ship was Thu Jan 14. Send it today, or pick a faster service.",
      thingsLeft: "Send the bag as soon as you can.",
    });
  });

  it("names the shipment as she named it", () => {
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
    const why = (title: string) => {
      const box = makeBooking(plan.id, "shipment", { direction: "outbound", shipmentKind: "box", destinationType: "hotel", arrivalDate: "2026-12-19", shipByDate: "2026-12-08", targetDeliveryDate: "2026-12-16", parcels: [{ status: "planned" }] }, { status: "planned", title });
      return shippingRule(planFacts(makePlanData({ plan, bookings: [box] }), { now: new Date("2026-12-01T17:00:00Z") }))[0]?.why;
    };
    expect([why("Theo's skis"), why("UPS box of gifts"), why("Christmas presents")]).toEqual(["For Theo's skis", "For UPS box of gifts", "For Christmas presents"]);
  });
});

describe("leave by, for the flight home", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "lodging", "ride"] });
  const party = makeParty(plan.id, "The Hartleys", { origin: SEATTLE });
  const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("DL 1482", "MSP", "2026-12-19T12:05", "MCO", "2026-12-19T16:00"), seg("DL 1483", "MCO", "2026-12-27T11:05", "MSP", "2026-12-27T13:40")] }, { personIds: [lydia.id] });
  const house = (lat: number, lon: number) =>
    makeBooking(plan.id, "lodging", { lodgingType: "rental", propertyName: "Lakeside house", checkInDate: "2026-12-19", checkOutDate: "2026-12-27", place: { kind: "lodging", name: "Lakeside house", addressLines: ["418 Lakeshore Loop"], locality: "Windermere", region: "Florida", countryCode: "US", lat, lon, tz: ET } });
  const now = new Date("2026-12-26T18:00:00Z");
  const a9 = (data: PlanData) => leaveByRule(planFacts(data, { now, airports: testAirports }))[0];
  const ride = (data: PlanData) => {
    const ctx: BookingContext = {
      data,
      home: SEATTLE,
      now,
      airport: (iata) => {
        const found = testAirports(iata);
        return found ? { kind: "airport", name: found.name, iata: found.iata, countryCode: found.country, lat: found.lat, lon: found.lon, tz: found.timeZone } : null;
      },
      airportLeadMinutes,
    };
    return proposeSearch("ride", ctx).find((p) => p.query.direction === "to_airport");
  };

  it("starts from where they are staying, as the Rides tool does, and gives the same time at the airport", () => {
    const near = makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight, house(28.4955, -81.5348)] });
    const item = a9(near);
    const proposal = ride(near);
    // A Sunday after Christmas is a heavy flying day: two and a half hours at the airport, in both.
    expect(item.detail).toBe("Leave by about 7:40 AM: 11:05 AM flight, 2 hours 30 minutes at the airport, 50 minutes' drive, 5 minutes to spare. The drive is an estimate from the distance.");
    expect(proposal?.fields.find((field) => field.key === "pickup")?.because).toBe("to be at the airport 2 hours 30 minutes before the 11:05 AM flight, with about 50 minutes for the drive and 5 minutes to spare");
    // The ride is asked for at the very time "Leave by" says, five minutes to spare included.
    expect(proposal?.query.pickupTime).toBe("07:40");
    expect(item.action?.href).toContain("origin=418+Lakeshore+Loop");
  });

  it("moves with the stay: a house 80 km out leaves earlier in both", () => {
    const far = makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight, house(28.75, -82.05)] });
    const item = a9(far);
    const proposal = ride(far);
    expect(item.headline).toBe("Leave by about 6:10 AM for your 11:05 AM flight.");
    expect(item.detail).toContain("2 hours 20 minutes' drive");
    expect(proposal?.fields.find((field) => field.key === "pickup")?.because).toBe("to be at the airport 2 hours 30 minutes before the 11:05 AM flight, with about 2 hours 20 minutes for the drive and 5 minutes to spare");
    expect(proposal?.query.pickupTime).toBe("06:10");
  });

  it("falls back to the destination when no stay has a place on record", () => {
    const none = makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight] });
    expect(a9(none).action?.href).toContain("origin=Orlando");
  });

  it("gives one airport lead time for a flight, wherever it is asked", () => {
    const mco = { kind: "airport" as const, name: "MCO", iata: "MCO", countryCode: "US", tz: ET };
    expect(airportLeadMinutes({ departs: at("2026-12-27T11:05", ET), airport: mco, international: false })).toBe(150);
    expect(airportLeadMinutes({ departs: at("2027-03-10T11:05", ET), airport: mco, international: false })).toBe(120);
    expect(airportLeadMinutes({ departs: at("2027-03-10T11:05", ET), airport: mco, international: true })).toBe(180);
  });
});

describe("a connecting airport is a landing and a departure", () => {
  const plan = makePlan({ title: "Spring in Orlando", destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-10", endDate: "2027-03-14" });
  const party = makeParty(plan.id, "The Hartleys", { origin: SEATTLE });
  const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const mine = makeBooking(
    plan.id,
    "flight",
    { tripType: "round_trip", segments: [seg("AS 300", "SEA", "2027-03-10T06:10", "DEN", "2027-03-10T09:50"), seg("AS 302", "DEN", "2027-03-10T11:00", "MCO", "2027-03-10T16:40"), seg("AS 1055", "MCO", "2027-03-14T08:15", "SEA", "2027-03-14T11:30")] },
    { personIds: [lydia.id] },
  );
  const data = makePlanData({ plan, parties: [party], people: [lydia], bookings: [mine] });
  const event = (kind: AirportEvent["kind"], over: Partial<AirportEvent> = {}): AirportEvent => ({ kind, description: "Something is happening.", reason: null, startsAt: null, endsAt: null, endsAtLocalText: null, delay: null, extensionLikelihood: null, updatedAt: null, ...over });
  const status = (airports: AirportStatus[], fetchedAt: string): SourceResult<AirportStatusSignal> => answered({ airports, feedUpdatedAt: fetchedAt }, new Date(fetchedAt));
  const clear = (code: string): AirportStatus => ({ state: "no_delays", airport: code });
  const late = (kind: "departure_delay" | "arrival_delay"): AirportStatus => ({ state: "events", airport: "DEN", name: null, events: [event(kind, { delay: { minMinutes: 60, maxMinutes: 90, averageMinutes: null, trend: "increasing" } })] });
  const run = (now: string, den: AirportStatus) =>
    airportStatusRule(planFacts(data, { now: new Date(now), airports: testAirports }), status([clear("SEA"), den, clear("MCO")], new Date(Date.parse(now) - 60_000).toISOString())).map((item) => `${item.ruleId} [${item.severity}] ${item.headline} | ${item.why}`);

  it("tells her about departures running late at her connection before she leaves home, and in the air", () => {
    const expected = "A4 [alert] DEN departures are running 1 hour – 1 hour 30 minutes late, and getting longer (FAA). | For AS 302, leaving DEN at 11:00 AM (your connection)";
    // 4 AM in Seattle, two hours before the first flight.
    expect(run("2027-03-10T12:00:00Z", late("departure_delay"))).toEqual([expected, "A6 [info] No FAA delays at SEA as of 3:59 AM. | For AS 300, leaving SEA at 6:10 AM"]);
    // In the air to Denver.
    expect(run("2027-03-10T15:00:00Z", late("departure_delay"))).toEqual([expected]);
    // On the ground in Denver.
    expect(run("2027-03-10T17:10:00Z", late("departure_delay"))).toEqual([expected]);
  });

  it("still tells her about arrivals running late there, for the flight that lands", () => {
    expect(run("2027-03-10T12:00:00Z", late("arrival_delay"))[0]).toBe("A4 [alert] DEN arrivals are running 1 hour – 1 hour 30 minutes late, and getting longer (FAA). | For AS 300, landing at DEN at 9:50 AM");
    // Once she has landed there, arrivals at Denver no longer matter to her.
    expect(run("2027-03-10T17:10:00Z", late("arrival_delay"))).toEqual([]);
  });
});

describe("the wrap-up after a family plan", () => {
  it("counts the payments the Money tool counts: between households", () => {
    const plan = makePlan({ title: "Hartley Family Christmas", destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
    const a = makeParty(plan.id, "The Minneapolis Hartleys", { sortOrder: 0 });
    const b = makeParty(plan.id, "The Seattle Hartleys", { sortOrder: 1 });
    const c = makeParty(plan.id, "Dana and Chris", { sortOrder: 2 });
    const people = [makePerson(a, "Lydia Hartley", { role: "organizer" }), makePerson(a, "Rob Hartley"), makePerson(a, "Theo Hartley"), makePerson(b, "Ruth Hartley"), makePerson(b, "Walt Hartley"), makePerson(c, "Dana Hartley"), makePerson(c, "Chris Hartley")];
    const house = makeExpense(plan.id, "Lakeside house", 420_000, { paidByPersonId: people[0].id, split: { method: "by_party", parts: people.map((person) => ({ personId: person.id })) } });
    const data = makePlanData({ plan, parties: [a, b, c], people, expenses: [house], site: makeSite(plan.id, { status: "draft" }) });
    const now = new Date("2026-12-28T18:00:00Z");
    const money = settleUpPlan(data);
    expect([money.by, money.line]).toEqual(["party", "2 payments settle everything."]);
    const d16 = deadlinesRule(planFacts(data, { now })).find((item) => item.ruleId === "D16");
    expect(d16?.headline).toBe("Hartley Family Christmas is over. 2 payments would settle the money.");
  });

  it("says the page is still up only while it is: not from its take-down day on", () => {
    const plan = makePlan({ title: "Hartley Family Christmas", destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
    const party = makeParty(plan.id, "The Hartleys");
    const page = (unpublishOn: string | null) => makePlanData({ plan, parties: [party], people: [makePerson(party, "Lydia Hartley", { role: "organizer" })], site: makeSite(plan.id, { status: "published", unpublishOn }) });
    // Dec 30 in Orlando.
    const wrapUp = (data: PlanData) => deadlinesRule(planFacts(data, { now: new Date("2026-12-30T18:00:00Z") })).find((item) => item.ruleId === "D16");
    expect(wrapUp(page("2027-01-26"))).toMatchObject({ headline: "Hartley Family Christmas is over. The page is still up.", detail: "The page comes down by itself on Jan 26." });
    // She chose to take it down on Dec 30: from that day there is nothing to wrap up.
    expect(wrapUp(page("2026-12-30"))).toBeUndefined();
    expect(wrapUp(page("2026-12-29"))).toBeUndefined();
    expect(wrapUp(page("2026-12-31"))?.detail).toBe("The page comes down by itself on Dec 31.");
  });

  it("settles a trip between people, as before", () => {
    const plan = makePlan({ template: "trip", destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
    const a = makeParty(plan.id, "Lydia", { sortOrder: 0 });
    const people = [makePerson(a, "Lydia Hartley", { role: "organizer" }), makePerson(a, "Rob Hartley"), makePerson(a, "Ruth Hartley")];
    const dinner = makeExpense(plan.id, "Dinner", 9_000, { paidByPersonId: people[0].id, split: { method: "equal", parts: people.map((person) => ({ personId: person.id })) } });
    expect(settleUpPlan(makePlanData({ plan, parties: [a], people, expenses: [dinner] }))).toMatchObject({ by: "person", line: "2 payments settle everything." });
  });
});

describe("a search she opened at home", () => {
  it("is dated by the day at home, not at the destination", () => {
    const TOKYO: PlaceRef = { kind: "city", name: "Tokyo", countryCode: "JP", lat: 35.68, lon: 139.69, tz: "Asia/Tokyo" };
    const plan = makePlan({ template: "trip", destination: TOKYO, origin: SEATTLE, tz: TOKYO.tz, startDate: "2027-03-20", endDate: "2027-03-27", kindsInUse: ["car"] });
    const car = makeBooking(plan.id, "car", {}, { status: "looking", title: "Car" });
    // 6:00 PM on Fri Nov 20 in Seattle is already Sat Nov 21 in Tokyo.
    const openedAt = zonedToUtc("2026-11-20T18:00", "America/Los_Angeles");
    const handoff = { id: "h1", planId: plan.id, bookingId: car.id, provider: "kayak", url: "https://www.kayak.com/cars", linkGrade: "observed" as const, unfilled: [], openedAt, outcome: null, resolvedAt: null, createdAt: openedAt, updatedAt: openedAt };
    const data = makePlanData({ plan, bookings: [car], handoffs: [handoff] });
    const d2 = deadlinesRule(planFacts(data, { now: new Date("2026-11-29T02:00:00Z") })).find((item) => item.ruleId === "D2");
    expect(d2?.headline).toBe("Did you book the car you looked at on Nov 20?");
  });
});

describe("landing after dark, either side of midnight", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
  const party = makeParty(plan.id, "The Hartleys");
  const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const said = (lands: string) => {
    const flight = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("AS 100", "SEA", "2026-12-19T14:00", "MCO", lands)] }, { personIds: [lydia.id] });
    const arrival = makeArrival(party, "arrival", { personIds: [lydia.id], bookingId: flight.id, segmentIndex: 0, source: "booking", status: "scheduled", rideNeed: "rental_car" });
    const data = makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight], arrivals: [arrival] });
    return sunsetRule(planFacts(data, { now: new Date("2026-12-19T12:00:00Z"), airports: testAirports })).map((item) => `${item.headline} ${item.detail}`);
  };

  it("notes a landing at 12:10 AM as it notes one at 11:50 PM", () => {
    expect(said("2026-12-19T23:50")).toEqual(["You land at 11:50 PM and sunset is 5:32 PM. It will be dark for the drive from the airport."]);
    expect(said("2026-12-20T00:10")).toEqual(["You land at 12:10 AM, and the sun set at 5:32 PM the evening before. It will be dark for the drive from the airport."]);
  });

  it("is quiet for a landing as the sun comes up", () => {
    // Sunrise in Orlando on Dec 20 is about 7:14 AM.
    expect(said("2026-12-20T06:45")).toEqual([]);
    expect(said("2026-12-20T09:00")).toEqual([]);
  });
});

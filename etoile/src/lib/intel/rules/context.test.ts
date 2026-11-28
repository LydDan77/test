import { describe, expect, it } from "vitest";
import { at, makeArrival, makeBooking, makeParty, makePerson, makePlan, makePlanData, seg } from "@/lib/people/testing";
import type { PlaceRef } from "@/lib/domain";
import { isOrganizersFlight, isUnitedStates, namesOf, planFacts, planPlace } from "./context";
import { testAirports } from "./testing";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };
const NOW = new Date("2026-11-26T18:00:00Z");

function christmas() {
  const plan = makePlan({ title: "Christmas at the lake", destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "lodging", "car"] });
  const home = makeParty(plan.id, "The Seattle Hartleys", { origin: SEATTLE });
  const lydia = makePerson(home, "Lydia Hartley", { role: "organizer" });
  const rob = makePerson(home, "Rob Hartley");
  const flights = makeBooking(
    plan.id,
    "flight",
    {
      tripType: "round_trip",
      segments: [
        seg("AS 300", "SEA", "2026-12-19T06:10", "DEN", "2026-12-19T09:50"),
        seg("AS 302", "DEN", "2026-12-19T11:00", "MCO", "2026-12-19T16:40"),
        seg("AS 1055", "MCO", "2026-12-27T08:15", "SEA", "2026-12-27T11:30"),
      ],
    },
    { personIds: [lydia.id, rob.id], title: "AS 300 SEA to MCO" },
  );
  return { plan, home, lydia, rob, flights };
}

describe("planFacts", () => {
  it("reads where the plan is in time", () => {
    const { plan } = christmas();
    const data = makePlanData({ plan });
    expect(planFacts(data, { now: NOW })).toMatchObject({ today: "2026-11-26", phase: "upcoming", daysToStart: 23, daysAfterEnd: -31, units: "imperial" });
    expect(planFacts(data, { now: new Date("2026-12-22T18:00:00Z") })).toMatchObject({ phase: "during", daysToStart: -3 });
    expect(planFacts(data, { now: new Date("2026-12-29T18:00:00Z") })).toMatchObject({ phase: "after", daysAfterEnd: 2 });
    expect(planFacts(makePlanData({ plan: { ...plan, archivedAt: NOW } }), { now: NOW }).phase).toBe("archived");
    expect(planFacts(makePlanData({ plan: makePlan() }), { now: NOW })).toMatchObject({ phase: "draft", daysToStart: null, daysAfterEnd: null, travelDays: [], flights: [] });
  });

  it("counts today at the plan's place, not at the server's", () => {
    const { plan } = christmas();
    // 03:30 UTC on Dec 19 is still Dec 18 in Orlando.
    expect(planFacts(makePlanData({ plan }), { now: new Date("2026-12-19T03:30:00Z") })).toMatchObject({ today: "2026-12-18", daysToStart: 1, phase: "upcoming" });
  });

  it("reads each flight segment, with its way and whether it is a change of planes", () => {
    const { plan, home, lydia, rob, flights } = christmas();
    const facts = planFacts(makePlanData({ plan, parties: [home], people: [lydia, rob], bookings: [flights] }), { now: NOW, airports: testAirports });
    expect(facts.flights.map((leg) => [leg.designator, leg.originIata, leg.destinationIata, leg.departDate, leg.way, leg.isConnection, leg.international, leg.booked])).toEqual([
      ["AS 300", "SEA", "DEN", "2026-12-19", "there", false, false, true],
      ["AS 302", "DEN", "MCO", "2026-12-19", "there", true, false, true],
      ["AS 1055", "MCO", "SEA", "2026-12-27", "home", false, false, true],
    ]);
    expect(facts.flights[0]).toMatchObject({ timelineKey: `booking:${flights.id}:segment:0`, personIds: [lydia.id, rob.id], departs: { tz: "America/Los_Angeles" } });
    // The timeline item it points at exists.
    expect(facts.timeline.some((item) => item.key === facts.flights[0].timelineKey)).toBe(true);
  });

  it("does not guess whether a flight is international when it cannot look the airports up", () => {
    const { plan, flights } = christmas();
    const facts = planFacts(makePlanData({ plan, bookings: [flights] }), { now: NOW });
    expect(facts.flights.every((leg) => leg.international === null)).toBe(true);
  });

  it("lists the days people fly, and the days in between when there is a car", () => {
    const { plan, home, lydia, rob, flights } = christmas();
    const facts = planFacts(makePlanData({ plan, parties: [home], people: [lydia, rob], bookings: [flights] }), { now: NOW, airports: testAirports });
    const days = facts.travelDays.map((day) => [day.date, day.mode, day.leg, day.airport, day.what]);
    expect(days[0]).toEqual(["2026-12-19", "fly", "there", "SEA", "your flights to Orlando"]);
    expect(days[days.length - 1]).toEqual(["2026-12-27", "fly", "home", "MCO", "your flight home"]);
    // Dec 20 to 26 are days at the place: the plan uses a car.
    expect(days.slice(1, -1).map((day) => day[0])).toEqual(["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
    expect(days.slice(1, -1).every((day) => day[1] === "drive" && day[2] === "stay")).toBe(true);
    expect(facts.travelDays.every((day) => day.inUnitedStates)).toBe(true);
    expect(facts.travelDays[0].flights.map((leg) => leg.designator)).toEqual(["AS 300", "AS 302"]);
  });

  it("leaves the days in between out when nobody has a car there", () => {
    const { plan, flights } = christmas();
    const facts = planFacts(makePlanData({ plan: { ...plan, kindsInUse: ["flight", "lodging"] }, bookings: [flights] }), { now: NOW, airports: testAirports });
    expect(facts.travelDays.map((day) => day.date)).toEqual(["2026-12-19", "2026-12-27"]);
  });

  it("takes the first and last day as days on the road when nobody flies", () => {
    const plan = makePlan({ destination: ORLANDO, startDate: "2026-11-25", endDate: "2026-11-29", kindsInUse: ["lodging"] });
    const facts = planFacts(makePlanData({ plan }), { now: new Date("2026-11-10T18:00:00Z") });
    expect(facts.travelDays.filter((day) => day.leg !== "stay").map((day) => [day.date, day.mode, day.leg, day.what])).toEqual([
      ["2026-11-25", "drive", "there", "the drive to Orlando"],
      ["2026-11-29", "drive", "home", "the drive home"],
    ]);
    // Someone drove there, so the days between count too.
    expect(facts.travelDays.filter((day) => day.leg === "stay").map((day) => day.date)).toEqual(["2026-11-26", "2026-11-27", "2026-11-28"]);
  });

  it("reads a household that comes by road from the arrivals", () => {
    const { plan, home, lydia, rob } = christmas();
    const drivers = makeParty(plan.id, "Dana and Chris");
    const dana = makePerson(drivers, "Dana Hartley");
    const arrival = makeArrival(drivers, "arrival", { mode: "drive", personIds: [dana.id], scheduledAt: new Date(at("2026-12-20T15:00", "America/New_York").at), tz: "America/New_York" });
    const facts = planFacts(makePlanData({ plan: { ...plan, kindsInUse: ["lodging"] }, parties: [home, drivers], people: [lydia, rob, dana], arrivals: [arrival] }), { now: NOW });
    expect(facts.travelDays.filter((day) => day.leg === "there").map((day) => [day.date, day.mode, day.what])).toEqual([["2026-12-20", "drive", "the drive there for Dana"]]);
  });

  it("works out act-by dates, things left and the holiday the dates touch", () => {
    const { plan } = christmas();
    const car = makeBooking(plan.id, "car", { vehicleClass: "minivan" }, { status: "needed", title: "A minivan" });
    const facts = planFacts(makePlanData({ plan, bookings: [car] }), { now: NOW });
    expect(facts.holiday?.name).toBe("Christmas");
    expect(facts.actBy.get(car.id)).toMatchObject({ recommended: "2026-11-04", hard: "2026-12-05", level: "caution" });
    const thing = facts.readiness.thingsLeft.find((entry) => entry.key === `car:${car.id}`);
    expect(thing).toMatchObject({ sentence: "Find the minivan.", detail: "Book by Dec 5. Holiday rentals sell out.", urgency: 2 });
    // Kinds in use with nothing on record still get dates, so "things left" can pace them.
    expect(facts.readiness.thingsLeft.find((entry) => entry.key === "flights:none")?.urgency).toBe(2);
  });

  it("reads where a send-ahead stands, and its ship-by arithmetic while it has not gone", () => {
    const { plan } = christmas();
    const box = makeBooking(plan.id, "shipment", {
      shipmentKind: "box",
      destinationType: "hotel",
      arrivalDate: "2026-12-19",
      serviceKey: "ups_ground",
      targetDeliveryDate: "2026-12-16",
      shipByDate: "2026-12-07",
      parcels: [{ status: "planned" }],
    });
    const gone = makeBooking(plan.id, "shipment", { shipmentKind: "luggage", targetDeliveryDate: "2026-12-18", shipByDate: "2026-12-09", parcels: [{ status: "shipped", trackingNumber: "1Z999AA10123456784" }] });
    const cancelled = makeBooking(plan.id, "shipment", {}, { status: "cancelled" });
    const facts = planFacts(makePlanData({ plan, bookings: [box, gone, cancelled] }), { now: NOW });
    expect(facts.shipments.map((shipment) => [shipment.booking.id, shipment.status.stage, shipment.shipBy !== null])).toEqual([
      [box.id, "planned", true],
      [gone.id, "shipped", false],
    ]);
  });

  it("never throws on ids that name nobody", () => {
    const { plan, flights } = christmas();
    const data = makePlanData({ plan, bookings: [{ ...flights, personIds: ["gone_1", "gone_2"] }] });
    const facts = planFacts(data, { now: NOW, airports: testAirports });
    expect(facts.flights[0].personIds).toEqual([]);
    expect(namesOf(facts, ["gone_1"])).toBe("");
  });
});

describe("small readers", () => {
  it("knows the United States by country code, and by time zone when there is none", () => {
    expect(isUnitedStates({ countryCode: "US", tz: "Europe/Paris" })).toBe(true);
    expect(isUnitedStates({ countryCode: "pr" })).toBe(true);
    expect(isUnitedStates({ countryCode: "CA", tz: "America/New_York" })).toBe(false);
    expect(isUnitedStates({ tz: "America/Chicago" })).toBe(true);
    expect(isUnitedStates({ tz: "America/Indiana/Knox" })).toBe(true);
    expect(isUnitedStates({ tz: "America/Toronto" })).toBe(false);
    expect(isUnitedStates(null)).toBe(false);
  });

  it("finds a place with coordinates for the plan: the destination, else the stay", () => {
    const plan = makePlan({ destination: { kind: "venue", name: "Grandma's lake house", tz: "America/Chicago" }, startDate: "2026-12-19" });
    const house: PlaceRef = { kind: "lodging", name: "Lake house", lat: 46.1, lon: -93.5, tz: "America/Chicago" };
    const stay = makeBooking(plan.id, "lodging", { place: house, checkInDate: "2026-12-19", checkOutDate: "2026-12-22" });
    expect(planPlace(makePlanData({ plan, bookings: [stay] }))).toMatchObject({ name: "Lake house", lat: 46.1 });
    expect(planPlace(makePlanData({ plan }))).toMatchObject({ name: "Grandma's lake house" });
    expect(planPlace(makePlanData({ plan: makePlan({ destination: null }) }))).toBeNull();
  });

  it("knows which flights are the organizer's own", () => {
    const { plan, home, lydia, rob } = christmas();
    const people = [lydia, rob];
    expect(isOrganizersFlight({ personIds: [lydia.id] }, { people })).toBe(true);
    expect(isOrganizersFlight({ personIds: [rob.id] }, { people })).toBe(false);
    expect(isOrganizersFlight({ personIds: [] }, { people })).toBe(false);
    // A trip for one, with nobody marked as the organizer.
    expect(isOrganizersFlight({ personIds: [] }, { people: [] })).toBe(true);
    expect(isOrganizersFlight({ personIds: [] }, { people: [makePerson(home, "Solo", { planId: plan.id })] })).toBe(true);
  });
});

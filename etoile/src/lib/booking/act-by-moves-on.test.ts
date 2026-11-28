// Book-by lines keep up with the calendar: a send-ahead that is only arranged still counts down,
// a ride or an order moves from its recommended day to its last day, and nothing is asked for
// once the day it was for has gone by.

import { describe, expect, it } from "vitest";
import { airport, at, makeBooking, makeParty, makePerson, makePlan, makePlanData, ORLANDO, SEATTLE } from "@/lib/people/testing";
import { actByFor } from "./act-by";

const NY = "America/New_York";
const noon = (date: string) => new Date(`${date}T17:00:00Z`);

describe("a send-ahead that is booked but not yet sent", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
  const box = (parcelStatus: "packed" | "shipped" | "problem", status: "booked" | "planned" = "booked") =>
    makeBooking(plan.id, "shipment", { direction: "outbound", shipmentKind: "gift", destinationType: "vacation_rental", arrivalDate: "2026-12-19", shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-17", parcels: [{ status: parcelStatus }] }, { status, title: "Gift box" });
  const dates = (booking: ReturnType<typeof box>, date: string) => actByFor("shipment", makePlanData({ plan, bookings: [booking] }), booking, noon(date));

  it("keeps its level until the box has gone: a label arranged is not a box sent", () => {
    expect(dates(box("packed"), "2026-12-01")).toMatchObject({ line: "Ship by Dec 10", level: "info", passed: false });
    expect(dates(box("packed"), "2026-12-07")).toMatchObject({ line: "Ship by Dec 10", level: "caution" });
    expect(dates(box("packed"), "2026-12-10")).toMatchObject({ line: "Ship by Dec 10", level: "alert" });
    expect(dates(box("packed"), "2026-12-12")).toMatchObject({ line: "Ship by Dec 10", level: "alert" });
  });

  it("shows no ship-by line once it is on its way, a parcel with a problem included", () => {
    expect(dates(box("shipped"), "2026-12-12")).toMatchObject({ line: null, level: "none", hard: "2026-12-10" });
    expect(dates(box("problem"), "2026-12-12")).toMatchObject({ line: null, level: "none" });
  });

  it("stops asking once the day it had to be there has gone by", () => {
    expect(dates(box("packed"), "2026-12-19")).toMatchObject({ line: "Ship by Dec 10", level: "alert", passed: false });
    expect(dates(box("packed"), "2026-12-22")).toMatchObject({ line: null, level: "none", passed: true, reason: "The day this was for has passed." });
  });

  it("reads today where the box ships from", () => {
    // 9:30 PM on Dec 9 in Seattle is already Dec 10 in Orlando. The box is in Seattle.
    const late = new Date("2026-12-10T05:30:00Z");
    expect(actByFor("shipment", makePlanData({ plan, bookings: [box("packed")] }), box("packed"), late).level).toBe("caution");
    // A box sent home goes by today at the plan's place.
    const home = makeBooking(plan.id, "shipment", { direction: "return", shipmentKind: "box", shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-20", parcels: [{ status: "packed" }] }, { status: "planned", title: "Box home" });
    expect(actByFor("shipment", makePlanData({ plan, bookings: [home] }), home, late).level).toBe("alert");
  });
});

describe("a ride and a food order move on with the days", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-04-12", endDate: "2027-04-16" });
  const party = makeParty(plan.id, "The Hartleys");
  const me = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const data = (booking: ReturnType<typeof makeBooking>) => makePlanData({ plan, parties: [party], people: [me], bookings: [booking] });

  it("a pickup someone is driving: the recommended day, then the last day, then nothing once it is over", () => {
    const pickup = makeBooking(plan.id, "ride", { rideType: "personal_pickup", pickupAt: at("2027-04-12T19:15", NY), fromPlace: airport("MCO") }, { status: "planned" });
    const line = (date: string) => actByFor("ride", data(pickup), pickup, noon(date));
    expect(line("2027-04-08")).toMatchObject({ line: "Confirm by Apr 10", level: "info" });
    expect(line("2027-04-11")).toMatchObject({ line: "Confirm by Apr 12", level: "caution" });
    expect(line("2027-04-12")).toMatchObject({ line: "Confirm today", level: "alert" });
    expect(line("2027-04-13")).toMatchObject({ line: null, level: "none", passed: true });
  });

  it("a ride in the small hours: the last day is the evening before, and it is over once the time has gone", () => {
    const ride = makeBooking(plan.id, "ride", { rideType: "rideshare", pickupAt: at("2027-04-13T01:30", NY), fromPlace: airport("MCO") }, { status: "planned", personIds: [me.id] });
    expect(actByFor("ride", data(ride), ride, noon("2027-04-12"))).toMatchObject({ hard: "2027-04-12", line: "Reserve today", level: "alert" });
    // 10 AM on Apr 13, hours after the ride's time.
    expect(actByFor("ride", data(ride), ride, new Date("2027-04-13T14:00:00Z"))).toMatchObject({ line: null, level: "none", passed: true });
  });

  it("a delivery: order by the day before, then as soon as you can, then nothing", () => {
    const dinner = makeBooking(plan.id, "meal", { mealType: "restaurant_delivery", windowStart: at("2027-04-12T18:30", NY) }, { status: "planned", provider: "doordash" });
    const line = (date: string) => actByFor("meal", data(dinner), dinner, noon(date));
    expect(line("2027-04-07")).toMatchObject({ line: "Order window opens Apr 8" });
    expect(line("2027-04-09")).toMatchObject({ line: "Order by Apr 11" });
    expect(line("2027-04-11")).toMatchObject({ line: "Order today", level: "alert" });
    expect(line("2027-04-12")).toMatchObject({ line: "Order as soon as you can", level: "alert" });
    expect(line("2027-04-13")).toMatchObject({ line: null, level: "none", passed: true });
  });

  it("catering: the comfortable day, then the caterer's cut-off", () => {
    const lunch = makeBooking(plan.id, "meal", { mealType: "catering", vendorName: "Luigi's", windowStart: at("2027-04-15T11:30", NY), headcount: 14 }, { status: "planned", provider: "ezcater" });
    const line = (date: string) => actByFor("meal", data(lunch), lunch, noon(date));
    expect(line("2027-04-06")).toMatchObject({ line: "Order by Apr 8", hard: "2027-04-13" });
    expect(line("2027-04-10")).toMatchObject({ line: "Order by Apr 13" });
    expect(line("2027-04-13")).toMatchObject({ line: "Order today", level: "alert" });
    expect(line("2027-04-14")).toMatchObject({ line: "Order as soon as you can", level: "alert" });
  });
});

describe("after the day has gone by", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["flight", "lodging", "car"] });
  const data = makePlanData({ plan });

  it("a car, a stay or flights never booked are not asked for by a date any more", () => {
    for (const kind of ["flight", "lodging", "car"] as const) {
      expect(actByFor(kind, data, null, noon("2026-12-19")), kind).toMatchObject({ line: "Book as soon as you can (holiday week)", level: "alert", passed: false });
      expect(actByFor(kind, data, null, noon("2026-12-20")), kind).toMatchObject({ line: null, level: "none", passed: true });
      expect(actByFor(kind, data, null, noon("2027-01-05")), kind).toMatchObject({ line: null, level: "none", passed: true });
    }
  });

  it("a booked one says nothing either way", () => {
    const car = makeBooking(plan.id, "car", { company: "Hertz", pickupAt: at("2026-12-19T17:00", NY) }, { status: "booked" });
    expect(actByFor("car", makePlanData({ plan, bookings: [car] }), car, noon("2027-01-05"))).toMatchObject({ level: "none", passed: false });
  });
});

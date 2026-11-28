// "Things left" stays true as the days go by: it gives the same last day as the tool's own
// book-by date, says each thing once, asks only people who were invited, reads a parcel with a
// problem as sent, and stops asking once the moment a thing was about has passed.

import { describe, expect, it } from "vitest";
import { actByFor } from "@/lib/booking/act-by";
import { readinessConfigFor } from "@/lib/intel/rules";
import { airport, at, makeBooking, makeParty, makePerson, makePlan, makePlanData, makeSite, makeTask, ORLANDO, seg, SEATTLE } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { computeReadiness, toolStates } from "./readiness";

const NY = "America/New_York";
const noon = (date: string) => new Date(`${date}T17:00:00Z`);
/** Things left and tiles as the app works them out: with the shared book-by dates wired in. */
const read = (data: PlanData, now: Date) => {
  const config = readinessConfigFor(data, now);
  return { readiness: computeReadiness(data, config, now), tiles: toolStates(data, config, now) };
};
const things = (data: PlanData, now: Date, kind?: string) =>
  read(data, now)
    .readiness.thingsLeft.filter((thing) => !kind || thing.kind === kind)
    .map((thing) => `${thing.sentence} | ${thing.detail ?? ""}`);
const tile = (data: PlanData, now: Date, tool: string) => {
  const found = read(data, now).tiles.find((entry) => entry.tool === tool);
  return found ? `${found.state} [${found.tone}]` : null;
};

describe("the last day in things left is the tool's own last day", () => {
  const plan = makePlan({ template: "work", workMode: "event", destination: ORLANDO, origin: SEATTLE, startDate: "2027-04-12", endDate: "2027-04-16", kindsInUse: ["meal", "ride"] });
  const party = makeParty(plan.id, "Lydia Hartley");
  const me = makePerson(party, "Lydia Hartley", { role: "organizer" });

  it("catering: the caterer's cut-off, not the day before delivery", () => {
    const lunch = makeBooking(plan.id, "meal", { mealType: "catering", vendorName: "Luigi's", windowStart: at("2027-04-15T11:30", NY), headcount: 14 }, { status: "planned", title: "Lunch", provider: "ezcater" });
    const data = makePlanData({ plan, parties: [party], people: [me], bookings: [lunch] });
    for (const date of ["2027-04-10", "2027-04-13", "2027-04-14"]) {
      const now = noon(date);
      const thing = read(data, now).readiness.thingsLeft.find((entry) => entry.kind === "food");
      expect(thing?.dueBy, date).toBe(actByFor("meal", data, lunch, now).hard);
    }
    expect(things(data, noon("2027-04-10"), "food")).toEqual(["Order the catering for Thu, Apr 15. | Order by Apr 13."]);
    expect(things(data, noon("2027-04-13"), "food")).toEqual(["Order the catering for Thu, Apr 15. | Order today."]);
    expect(things(data, noon("2027-04-14"), "food")).toEqual(["Order the catering for Thu, Apr 15. | This was due Apr 13."]);
  });

  it("a ride at 1:30 AM: the evening before is the last day, and nothing is asked once it has gone", () => {
    const ride = makeBooking(plan.id, "ride", { rideType: "rideshare", pickupAt: at("2027-04-13T01:30", NY), fromPlace: airport("MCO") }, { status: "planned", personIds: [me.id] });
    const data = makePlanData({ plan, parties: [party], people: [me], bookings: [ride] });
    const before = read(data, noon("2027-04-12")).readiness.thingsLeft.find((entry) => entry.kind === "rides");
    expect([before?.dueBy, before?.detail, before?.urgency]).toEqual(["2027-04-12", "Planned for Tue, Apr 13 at 1:30 AM. Reserve today.", 3]);
    expect(before?.dueBy).toBe(actByFor("ride", data, ride, noon("2027-04-12")).hard);
    // 10 AM on Apr 13, hours after the ride's time.
    expect(things(data, new Date("2027-04-13T14:00:00Z"), "rides")).toEqual([]);
  });

  it("a pickup someone drives, in a holiday week: the same day as the tile", () => {
    const christmas = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["ride"] });
    const pickup = makeBooking(christmas.id, "ride", { rideType: "personal_pickup", pickupAt: at("2026-12-19T19:15", NY), fromPlace: airport("MCO") }, { status: "planned" });
    const data = makePlanData({ plan: christmas, bookings: [pickup] });
    const now = noon("2026-11-26");
    expect(actByFor("ride", data, pickup, now).line).toBe("Confirm by Dec 12");
    expect(things(data, now, "rides")).toEqual(["Find a driver for the airport pickup. | Planned for Sat, Dec 19 at 7:15 PM. Settle it by Dec 12."]);
    expect(things(data, noon("2026-12-19"), "rides")).toEqual(["Find a driver for the airport pickup. | Planned for Sat, Dec 19 at 7:15 PM. Settle it today."]);
    expect(actByFor("ride", data, pickup, noon("2026-12-19")).line).toBe("Confirm today");
  });

  it("a stay with its own dates: the booking's day, not the plan's first day", () => {
    const late = makeBooking(plan.id, "lodging", { lodgingType: "hotel", propertyName: "Hotel Lucia", checkInDate: "2027-04-14", checkOutDate: "2027-04-16" }, { status: "planned" });
    const data = makePlanData({ plan: { ...plan, kindsInUse: ["lodging"] }, parties: [party], people: [me], bookings: [late] });
    const now = noon("2027-02-01");
    const thing = read(data, now).readiness.thingsLeft.find((entry) => entry.key === `stay:${late.id}`);
    expect(thing?.dueBy).toBe(actByFor("lodging", data, late, now).recommended);
    expect(thing?.dueBy).toBe("2027-02-28");
  });
});

describe("a brand-new plan says each thing once", () => {
  const family = () => {
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", expectedPeople: 5, kindsInUse: ["flight", "lodging", "car", "ride", "meal", "shipment"] });
    const hartleys = makeParty(plan.id, "Hartley household", { sortOrder: 0, origin: SEATTLE });
    const okafors = makeParty(plan.id, "Okafor household", { sortOrder: 1 });
    const people = [
      makePerson(hartleys, "Lydia Hartley", { role: "organizer", rsvpStatus: "yes" }),
      makePerson(hartleys, "Mark Hartley", { rsvpStatus: "not_invited" }),
      makePerson(okafors, "Carol Okafor", { rsvpStatus: "not_invited" }),
      makePerson(okafors, "Dana Okafor", { rsvpStatus: "not_invited" }),
    ];
    // What the new-plan flow inserts: a "Needs you" booking for each tool, with no details.
    const needed = (["flight", "lodging", "car", "ride", "meal", "shipment"] as const).map((kind) => makeBooking(plan.id, kind, {}, { status: "needed" }));
    return { plan, people, data: makePlanData({ plan, parties: [hartleys, okafors], people, bookings: needed, site: makeSite(plan.id, { replyDeadline: "2026-11-28" }) }) };
  };

  it("one line for the flights and one for the stay", () => {
    const { data } = family();
    const now = noon("2026-10-01");
    expect(things(data, now, "flights")).toEqual(["Book the flights. | Book by Oct 20. Holiday flights fill early."]);
    expect(things(data, now, "stay")).toEqual(["Find a place to stay. | Book by Oct 20. Holiday stays go early."]);
  });

  it("names the people still without travel once some flights are on record", () => {
    const { plan, people, data } = family();
    const booked = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2026-12-19T07:35", "MCO", "2026-12-19T16:10"), seg("AS 1055", "MCO", "2026-12-27T10:30", "SEA", "2026-12-27T13:45")] }, { personIds: [people[0].id, people[1].id] });
    const withFlights = { ...data, bookings: [...data.bookings.filter((booking) => booking.kind !== "flight"), booked] };
    expect(things(withFlights, noon("2026-10-01"), "flights")).toEqual(["Carol and Dana have no travel on record yet. | Add their flight, or say they are driving. Book by Oct 20."]);
  });

  it("lists night gaps once a stay has dates, and only then", () => {
    const { plan, data } = family();
    const half = makeBooking(plan.id, "lodging", { propertyName: "Lakeside house", checkInDate: "2026-12-19", checkOutDate: "2026-12-23" }, { status: "booked" });
    const withStay = { ...data, bookings: [...data.bookings.filter((booking) => booking.kind !== "lodging"), half] };
    expect(things(withStay, noon("2026-10-01"), "stay").map((line) => line.split(" | ")[0])).toEqual(["Nowhere to stay on the nights of Dec 23–26 yet."]);
  });

  it("asks her to invite people who were never asked, and never says they have not replied", () => {
    const { data, people } = family();
    const now = noon("2026-12-09");
    const thing = read(data, now).readiness.thingsLeft.find((entry) => entry.kind === "people");
    expect([thing?.key, thing?.sentence, thing?.detail, thing?.actionLabel]).toEqual(["people:invite", "Invite your guests.", "3 guests on the list, and nobody has been asked yet.", "Copy the invite"]);
    // One has been asked and has not answered; two have still not been asked.
    const some = { ...data, people: people.map((person) => (person.name === "Mark Hartley" ? { ...person, rsvpStatus: "invited" as const } : person)) };
    expect(read(some, noon("2026-11-20")).readiness.thingsLeft.filter((entry) => entry.kind === "people").map((entry) => [entry.key, entry.sentence, entry.detail, entry.actionLabel])).toEqual([
      ["people:invite", "Invite Carol and Dana.", "On the list, and not asked yet.", "Copy the invite"],
      ["people:replies", "Mark has not replied.", "Replies are due Nov 28.", "Send a nudge"],
    ]);
    expect(tile(some, noon("2026-11-20"), "people")).toBe("1 of 4 [underway]");
  });

  it("takes the schedule hint from the kind of plan", () => {
    const { data } = family();
    expect(things(data, noon("2026-10-01"), "schedule")).toEqual(["Add the main moments to the schedule. | The big dinner, the day itself, the goodbye. Give each a time and a place."]);
    const work = makePlan({ template: "work", workMode: "travel", destination: ORLANDO, origin: SEATTLE, startDate: "2027-02-02", endDate: "2027-02-05", kindsInUse: ["flight", "lodging", "ride"] });
    expect(things(makePlanData({ plan: work }), noon("2026-11-28"), "schedule")).toEqual(["Add the main moments to the schedule. | Your meetings, a dinner, the things you cannot miss. Give each a time and a place."]);
    const trip = makePlan({ template: "trip", destination: ORLANDO, origin: SEATTLE, startDate: "2027-02-02", endDate: "2027-02-05" });
    expect(things(makePlanData({ plan: trip }), noon("2026-11-28"), "schedule")[0]).toContain("A tour, a dinner you booked, the things you want to do.");
    const event = makePlan({ template: "work", workMode: "event", destination: ORLANDO, origin: SEATTLE, startDate: "2027-02-02", endDate: "2027-02-05" });
    expect(things(makePlanData({ plan: event }), noon("2026-11-28"), "schedule")).toEqual(["Add the main moments to the agenda. | The opening, the sessions, the dinner. Give each a time and a place."]);
  });
});

describe("words", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-10", endDate: "2027-03-14", kindsInUse: ["flight", "ride"] });
  const party = makeParty(plan.id, "Lydia Hartley");
  const me = makePerson(party, "Lydia Hartley", { role: "organizer" });

  it("names a provider, never its stored id", () => {
    const flight = makeBooking(plan.id, "flight", {}, { status: "looking", provider: "google_flights", title: "Flights" });
    expect(things(makePlanData({ plan, parties: [party], people: [me], bookings: [flight] }), noon("2027-01-10"), "flights")).toEqual(["Did you book the flights? | You were looking on Google Flights. Book by Jan 24."]);
    const stay = makeBooking(plan.id, "lodging", {}, { status: "looking", provider: "booking" });
    expect(things(makePlanData({ plan, parties: [party], people: [me], bookings: [stay] }), noon("2027-01-10"), "stay")[0]).toContain("You were looking on Booking.com.");
  });

  it("says 'Decide your ride' on the tile when the open question is her own", () => {
    const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2027-03-10T07:35", "MCO", "2027-03-10T16:10"), seg("AS 1055", "MCO", "2027-03-14T10:30", "SEA", "2027-03-14T13:45")] }, { personIds: [me.id] });
    const data = makePlanData({ plan, parties: [party], people: [me], bookings: [flight] });
    expect(things(data, noon("2027-02-01"), "rides")).toEqual(["Decide how you are getting from the airport. | A ride, a car you rent, or someone picking you up."]);
    expect(tile(data, noon("2027-02-01"), "rides")).toBe("Decide your ride [needs_you]");
  });
});

describe("a parcel marked as a problem after it was sent", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["shipment"] });
  const box = (status: "problem" | "packed") =>
    makeBooking(plan.id, "shipment", { direction: "outbound", shipmentKind: "gift", destinationType: "vacation_rental", arrivalDate: "2026-12-19", shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-17", parcels: [{ status, trackingNumber: "1Z999AA10123456784" }] }, { status: "booked", title: "Gift box" });

  it("is something to check on, never something to send again", () => {
    const data = makePlanData({ plan, bookings: [box("problem")] });
    const now = noon("2026-12-12");
    const thing = read(data, now).readiness.thingsLeft.find((entry) => entry.kind === "send-ahead");
    expect([thing?.sentence, thing?.detail, thing?.actionLabel, thing?.waiting]).toEqual(["Check on the box.", "It has a problem. Open the tracking page to see what happened, then call the carrier.", "Track it", false]);
    expect(tile(data, now, "send-ahead")).toBe("1 box has a problem [needs_you]");
    // The same box still at home is the one to send.
    expect(things(makePlanData({ plan, bookings: [box("packed")] }), now, "send-ahead")).toEqual(["Send the box as soon as you can. | The last safe day was Dec 10. A faster service may still get it there."]);
  });
});

describe("moments that have passed", () => {
  const plan = makePlan({ template: "trip", destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-20", endDate: "2027-03-27", expectedPeople: 4, kindsInUse: ["flight", "lodging", "car", "ride", "meal"] });
  const party = makeParty(plan.id, "The Hartleys");
  const people = [makePerson(party, "Lydia Hartley", { role: "organizer" }), makePerson(party, "Mark Hartley"), makePerson(party, "Theo Hartley", { ageGroup: "child", childAge: 9 }), makePerson(party, "Mae Hartley", { ageGroup: "child", childAge: 5 })];
  const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2027-03-20T07:35", "MCO", "2027-03-20T16:10"), seg("AS 1055", "MCO", "2027-03-27T10:30", "SEA", "2027-03-27T13:45")] }, { personIds: people.map((person) => person.id) });
  const stay = makeBooking(plan.id, "lodging", { lodgingType: "rental", propertyName: "Lakeside house", checkInDate: "2027-03-20", checkOutDate: "2027-03-27" });
  const task = makeTask(plan.id, "Tell the bank you are traveling", { essential: true, dueDate: "2027-03-13" });
  const data = makePlanData({ plan, parties: [party], people, bookings: [flight, stay], tasks: [task], site: makeSite(plan.id, { status: "published" }) });

  it("before the trip, the ride from the airport, the car and the food are all asked about", () => {
    const now = noon("2027-03-15");
    expect(things(data, now).map((line) => line.split(" | ")[0])).toEqual([
      "Find the car.",
      "Tell the bank you are traveling.",
      "Decide how you are getting from the airport.",
      "Plan the food.",
      "Add the main moments to the schedule.",
    ]);
    expect(read(data, now).readiness.pace).toBe("at_risk");
  });

  it("three days in, nothing chases the landing, the first evening or the car that was never rented", () => {
    const now = noon("2027-03-23");
    expect(things(data, now).map((line) => line.split(" | ")[0])).toEqual(["Tell the bank you are traveling.", "Add the main moments to the schedule."]);
    expect([tile(data, now, "rides"), tile(data, now, "food"), tile(data, now, "car")]).toEqual(["Not arranged [off]", "Not ordered [off]", "Not booked [off]"]);
    expect(tile(data, now, "flights")).toBe("All 4 booked [done]");
  });

  it("a finished plan has nothing left, no pace, and quiet tiles", () => {
    const now = noon("2027-04-02");
    const { readiness, tiles } = read(data, now);
    expect(readiness.thingsLeft).toEqual([]);
    expect([readiness.pace, readiness.paceLabel, readiness.paceReason, readiness.nextAction, readiness.headline]).toEqual(["finished", "Finished", null, null, "All set"]);
    expect(tiles.filter((entry) => entry.tone === "needs_you" || entry.tone === "underway" || entry.tone === "waiting")).toEqual([]);
    expect(tiles.map((entry) => `${entry.tool}: ${entry.state}`)).toEqual([
      "flights: All 4 booked",
      "stay: Booked: Lakeside house",
      "car: Not booked",
      "rides: Not arranged",
      "food: Not ordered",
      "send-ahead: Not planned",
      "people: 4 of 4",
      "schedule: Nothing yet",
      "money: Nothing yet",
      "page: Live",
    ]);
  });

  it("someone with no way home is still asked about during the trip, and no way there is not", () => {
    const oneWay = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("AS 1054", "SEA", "2027-03-20T07:35", "MCO", "2027-03-20T16:10")] }, { personIds: people.map((person) => person.id) });
    const stranded = { ...data, bookings: [oneWay, stay] };
    expect(things(stranded, noon("2027-03-23"), "flights")).toEqual(["4 travelers have no way home yet. | Add their flight, or say they are driving. This was due Feb 27."]);
    const nobody = { ...data, bookings: [stay] };
    expect(things(nobody, noon("2027-03-15"), "flights").map((line) => line.split(" | ")[0])).toEqual(["4 travelers have no travel on record yet."]);
    expect(things(nobody, noon("2027-03-23"), "flights").map((line) => line.split(" | ")[0])).toEqual(["4 travelers have no way home yet."]);
  });

  it("a box never sent is dropped once the day it had to be there has gone; one sent home is not", () => {
    const christmas = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["shipment"] });
    const out = makeBooking(christmas.id, "shipment", { direction: "outbound", shipmentKind: "box", destinationType: "hotel", arrivalDate: "2026-12-19", shipByDate: "2026-12-08", targetDeliveryDate: "2026-12-17", parcels: [{ status: "planned" }] }, { status: "planned", title: "Box" });
    const sent = makePlanData({ plan: christmas, bookings: [out] });
    expect(things(sent, noon("2026-12-12"), "send-ahead").map((line) => line.split(" | ")[0])).toEqual(["Send the box as soon as you can."]);
    expect(things(sent, noon("2026-12-22"), "send-ahead")).toEqual([]);
    expect(tile(sent, noon("2026-12-22"), "send-ahead")).toBe("Not sent [off]");

    const home = makeBooking(christmas.id, "shipment", { direction: "return", shipmentKind: "box", shipByDate: "2026-12-28", targetDeliveryDate: "2027-01-08", parcels: [{ status: "shipped" }] }, { status: "booked", title: "Box home" });
    const after = makePlanData({ plan: christmas, bookings: [home] });
    expect(things(after, noon("2027-01-09"), "send-ahead")).toEqual(["Check that the box arrived. | It was due Jan 8."]);
    expect(read(after, noon("2027-01-09")).readiness.pace).toBe("finished");
  });
});

describe("a page past its take-down day", () => {
  it("reads as taken down on the Page tile, not as live", () => {
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-04-12", endDate: "2027-04-16", kindsInUse: [] });
    const party = makeParty(plan.id, "The Hartleys");
    const data = makePlanData({ plan, parties: [party], people: [makePerson(party, "Lydia Hartley", { role: "organizer" })], site: makeSite(plan.id, { status: "published", unpublishOn: "2027-04-01" }) });
    expect(tile(data, noon("2027-03-31"), "page")).toBe("Live [done]");
    expect(things(data, noon("2027-03-31"), "page")).toEqual([]);
    // From the day itself the page is down, and putting it back up is the thing left.
    expect(tile(data, noon("2027-04-01"), "page")).toBe("Taken down [needs_you]");
    expect(things(data, noon("2027-04-01"), "page")).toEqual(["Put your page back up. | The draft is ready. One link gives everyone the details."]);
    // 11 PM on Mar 31 in Orlando is already Apr 1 in UTC: the day is read at the plan's place.
    expect(tile(data, new Date("2027-04-01T03:00:00Z"), "page")).toBe("Live [done]");
  });
});

describe("today for a box is today where it ships from", () => {
  it("says 'today' on the ship-by day at home, whatever the day is at the destination", () => {
    const TOKYO = { kind: "city" as const, name: "Tokyo", countryCode: "JP", tz: "Asia/Tokyo" };
    const CHICAGO = { kind: "home" as const, name: "Chicago", countryCode: "US", tz: "America/Chicago" };
    const plan = makePlan({ template: "trip", destination: TOKYO, origin: CHICAGO, tz: TOKYO.tz, startDate: "2027-03-20", endDate: "2027-03-27", kindsInUse: ["shipment"] });
    const bag = makeBooking(plan.id, "shipment", { direction: "outbound", shipmentKind: "luggage", destinationType: "hotel", arrivalDate: "2027-03-20", international: true, shipByDate: "2027-03-11", targetDeliveryDate: "2027-03-18", parcels: [{ status: "planned" }] }, { status: "planned", title: "Ski bag" });
    const data = makePlanData({ plan, bookings: [bag] });
    // 10:00 AM on Mar 11 in Chicago is already Mar 12 in Tokyo.
    const now = new Date("2027-03-11T15:00:00Z");
    expect(things(data, now, "send-ahead")).toEqual(["Send the bag today. | That gets it there by Mar 18."]);
  });
});

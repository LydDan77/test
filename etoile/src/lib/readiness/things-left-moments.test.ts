// "Things left" stays true as the days go by: it gives the same last day as the tool's own
// book-by date, says each thing once, asks only people who were invited, reads a parcel with a
// problem as sent, and stops asking once the moment a thing was about has passed.

import { describe, expect, it } from "vitest";
import { actByFor } from "@/lib/booking/act-by";
import { readinessConfigFor } from "@/lib/intel/rules";
import { airport, at, makeBooking, makeParty, makePerson, makePlan, makePlanData, makeSite, makeTask, ORLANDO, seg, SEATTLE } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { zonedToUtc } from "@/lib/time";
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
    expect(things(data, noon("2027-04-10"), "food")).toEqual(["Order the catering for Thu Apr 15. | Order by Apr 13."]);
    expect(things(data, noon("2027-04-13"), "food")).toEqual(["Order the catering for Thu Apr 15. | Order today."]);
    // Past the cut-off it is still worth a call, and is said that way: never "This was due Apr 13."
    expect(things(data, noon("2027-04-14"), "food")).toEqual(["Order the catering for Thu Apr 15. | Order as soon as you can."]);
  });

  it("a ride at 1:30 AM: the evening before is the last day, and nothing is asked once it has gone", () => {
    const ride = makeBooking(plan.id, "ride", { rideType: "rideshare", pickupAt: at("2027-04-13T01:30", NY), fromPlace: airport("MCO") }, { status: "planned", personIds: [me.id] });
    const data = makePlanData({ plan, parties: [party], people: [me], bookings: [ride] });
    const before = read(data, noon("2027-04-12")).readiness.thingsLeft.find((entry) => entry.kind === "rides");
    expect([before?.dueBy, before?.detail, before?.urgency]).toEqual(["2027-04-12", "Planned for Tue Apr 13 at 1:30 AM. Reserve today.", 3]);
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
    expect(things(data, now, "rides")).toEqual(["Find a driver for the airport pickup. | Planned for Sat Dec 19 at 7:15 PM. Settle it by Dec 12."]);
    expect(things(data, noon("2026-12-19"), "rides")).toEqual(["Find a driver for the airport pickup. | Planned for Sat Dec 19 at 7:15 PM. Settle it today."]);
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
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", expectedPeople: 4, kindsInUse: ["flight", "lodging", "car", "ride", "meal", "shipment"] });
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
    expect(things(withFlights, noon("2026-10-01"), "flights")).toEqual(["We don't know how Carol and Dana are getting there yet. | Add their flight, or say they are driving. Book by Oct 20."]);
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
    // The page is up: the invite can go out.
    const live = { ...data, site: { ...data.site!, status: "published" as const } };
    const thing = read(live, now).readiness.thingsLeft.find((entry) => entry.kind === "people");
    expect([thing?.key, thing?.sentence, thing?.detail, thing?.actionLabel]).toEqual(["people:invite", "Invite your guests.", "3 guests on the list, and nobody has been asked yet.", "Copy the invite"]);
    // One has been asked and has not answered; two have still not been asked.
    const some = { ...live, people: people.map((person) => (person.name === "Mark Hartley" ? { ...person, rsvpStatus: "invited" as const } : person)) };
    expect(read(some, noon("2026-11-20")).readiness.thingsLeft.filter((entry) => entry.kind === "people").map((entry) => [entry.key, entry.sentence, entry.detail, entry.actionLabel])).toEqual([
      ["people:invite", "Invite Carol and Dana.", "On the list, and not asked yet.", "Copy the invite"],
      ["people:replies", "Mark has not replied.", "Replies are due Nov 28.", "Send a nudge"],
    ]);
    expect(tile(some, noon("2026-11-20"), "people")).toBe("1 of 4 [underway]");
  });

  it("says to publish the page first while it is not up: an invite is a link to it (finding D28)", () => {
    const { data, people } = family();
    const now = noon("2026-11-20");
    const invite = (input: PlanData) => {
      const thing = read(input, now).readiness.thingsLeft.find((entry) => entry.key === "people:invite");
      return [thing?.sentence, thing?.detail, thing?.actionLabel, thing?.target.href];
    };
    const pageHref = `/plans/${data.plan.id}/page`;
    // A draft, as every new plan has; no page at all; a page she took down.
    expect(invite(data)).toEqual(["Publish the page, then invite your guests.", "3 guests on the list, and nobody has been asked yet.", "Review and publish", pageHref]);
    expect(invite({ ...data, site: null })).toEqual(["Publish the page, then invite your guests.", "3 guests on the list, and nobody has been asked yet.", "Review and publish", pageHref]);
    expect(invite({ ...data, site: { ...data.site!, status: "unpublished" } })[0]).toBe("Put the page back up, then invite your guests.");
    const some = { ...data, people: people.map((person) => (person.name === "Mark Hartley" ? { ...person, rsvpStatus: "invited" as const } : person)) };
    expect(invite(some)).toEqual(["Publish the page, then invite Carol and Dana.", "On the list, and not asked yet.", "Review and publish", pageHref]);
    // Once it is up, the card is the invite itself, in Who's coming.
    expect(invite({ ...data, site: { ...data.site!, status: "published" } })).toEqual(["Invite your guests.", "3 guests on the list, and nobody has been asked yet.", "Copy the invite", `/plans/${data.plan.id}/people`]);
    // It is still one thing: the count does not change with the words.
    expect(read(data, now).readiness.thingsLeftCount).toBe(read({ ...data, site: { ...data.site!, status: "published" } }, now).readiness.thingsLeftCount + 1);
  });

  it("is under way, never done, while the plan expects more people than are on the list (finding D18)", () => {
    const { data, people } = family();
    // She said six were coming and has typed four names.
    const six = { ...data, plan: { ...data.plan, expectedPeople: 6 } };
    const now = noon("2026-11-20");
    expect(tile(six, now, "people")).toBe("1 of 6 [underway]");
    expect(read(six, now).tiles.find((entry) => entry.tool === "people")?.note).toBe("2 to add");
    // With names on the list the next thing is to invite them: the open places are on the tile, not a second chore.
    expect(read(six, now).readiness.thingsLeft.filter((entry) => entry.kind === "people").map((entry) => entry.key)).toEqual(["people:invite"]);
    // Only the organizer on the list of a plan for several: "1 of 6", never a tick reading "1 of 1".
    const alone = { ...six, people: people.filter((person) => person.role === "organizer") };
    expect(tile(alone, now, "people")).toBe("1 of 6 [underway]");
    expect(read(alone, now).tiles.find((entry) => entry.tool === "people")?.note).toBe("5 to add");
    expect(read(alone, now).readiness.thingsLeft.filter((entry) => entry.kind === "people").map((entry) => [entry.sentence, entry.detail, entry.actionLabel, entry.target.tool])).toEqual([
      ["Add who's coming with you.", "You said 6, and only you are on the list so far. Names are enough. Each household gets its own link to reply.", "Add people", "people"],
    ]);
    // Once the list holds as many as she said, it is about replies again.
    const all = { ...data, plan: { ...data.plan, expectedPeople: 4 } };
    expect(read(all, now).readiness.thingsLeft.some((entry) => entry.key === "people:add")).toBe(false);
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
    // Nor the chore that was about getting ready: "Tell the bank you are traveling" (due a week
    // before) stops counting once the trip has begun (decision 4, finding D7).
    expect(things(data, now).map((line) => line.split(" | ")[0])).toEqual(["Add the main moments to the schedule."]);
    expect([tile(data, now, "rides"), tile(data, now, "food"), tile(data, now, "car")]).toEqual(["Not planned [off]", "Not planned [off]", "Not planned [off]"]);
    expect(tile(data, now, "flights")).toBe("All 4 booked [done]");
  });

  it("a to-do whose moment has passed stops counting instead of becoming a late chore (finding D7)", () => {
    const said = (extra: Parameters<typeof makeTask>[2], date: string) =>
      read({ ...data, tasks: [makeTask(plan.id, "Arrange airport pickups", { essential: true, ...extra })] }, noon(date)).readiness.thingsLeft.filter((entry) => entry.kind === "task").map((entry) => entry.detail);
    // Due a week before the first day (Mar 20): late before the trip, still there on travel day, gone on day two.
    expect(said({ dueDate: "2027-03-13" }, "2027-03-10")).toEqual(["Due Mar 13."]);
    expect(said({ dueDate: "2027-03-13" }, "2027-03-16")).toEqual(["Do this soon."]);
    expect(said({ dueDate: "2027-03-13" }, "2027-03-20")).toEqual(["Do this soon."]);
    expect(said({ dueDate: "2027-03-13" }, "2027-03-21")).toEqual([]);
    // Dated during the trip: it stays until the trip ends, and is never "This was due".
    expect(said({ dueDate: "2027-03-22" }, "2027-03-24")).toEqual(["Do this soon."]);
    expect(said({ dueDate: "2027-03-22" }, "2027-03-28")).toEqual([]);
    // No date at all: until the trip ends.
    expect(said({}, "2027-03-24")).toEqual([null]);
    // Dated after the trip ("Submit expenses"): it outlives the trip by two weeks.
    expect(said({ dueDate: "2027-04-03" }, "2027-04-10")).toEqual(["Do this soon."]);
    expect(said({ dueDate: "2027-04-03" }, "2027-04-18")).toEqual([]);

    // Tied to a booking: it goes when the booking's own moment has gone, or the booking is dropped.
    // A booking that is settled does not settle its to-dos ("Check in for AS 1054" comes after booking).
    const ride = makeBooking(plan.id, "ride", { rideType: "rideshare", fromPlace: airport("MCO"), pickupAt: at("2027-03-20T16:40", NY) }, { status: "planned", startsAt: zonedToUtc("2027-03-20T16:40", NY), startTz: NY });
    const tied = (booking: typeof ride, date: string) =>
      read({ ...data, bookings: [...data.bookings, booking], tasks: [makeTask(plan.id, "Reserve the ride", { essential: true, dueDate: "2027-03-25", bookingId: booking.id })] }, noon(date)).readiness.thingsLeft.filter((entry) => entry.kind === "task").length;
    expect(tied(ride, "2027-03-18")).toBe(1);
    expect(tied(ride, "2027-03-21")).toBe(0);
    expect(tied({ ...ride, status: "booked" }, "2027-03-18")).toBe(1);
    expect(tied({ ...ride, status: "booked" }, "2027-03-21")).toBe(0);
    expect(tied({ ...ride, status: "cancelled" }, "2027-03-18")).toBe(0);
    expect(tied({ ...ride, status: "not_needed" }, "2027-03-18")).toBe(0);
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
      "car: Not planned",
      "rides: Not planned",
      "food: Not planned",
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
    expect(things(stranded, noon("2027-03-23"), "flights")).toEqual(["We don't know how anyone is getting home yet. | Add their flight, or say they are driving. Book as soon as you can."]);
    const nobody = { ...data, bookings: [stay] };
    expect(things(nobody, noon("2027-03-15"), "flights").map((line) => line.split(" | ")[0])).toEqual(["We don't know how anyone is getting there yet."]);
    expect(things(nobody, noon("2027-03-23"), "flights").map((line) => line.split(" | ")[0])).toEqual(["We don't know how anyone is getting home yet."]);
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
    expect(things(after, noon("2027-01-09"), "send-ahead")).toEqual(["Check that the box arrived. | It should have arrived Jan 8."]);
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

describe("a plain trip for two (finding D18)", () => {
  const lisbon = { kind: "city" as const, name: "Lisbon", tz: "Europe/Lisbon", countryCode: "PT" };
  const fresh = (over: Partial<PlanData["plan"]> = {}, names: string[] = []) => {
    const plan = makePlan({ template: "trip", destination: lisbon, tz: lisbon.tz, origin: SEATTLE, startDate: "2027-03-20", endDate: "2027-03-28", expectedPeople: 2, kindsInUse: ["flight", "lodging", "car", "ride"], ...over });
    const party = makeParty(plan.id, "Lydia Hartley");
    const people = [makePerson(party, "Lydia Hartley", { role: "organizer", rsvpStatus: "yes" }), ...names.map((name) => makePerson(party, name, { rsvpStatus: "not_invited" }))];
    // What the new-plan flow inserts: a bare booking for each tool, and a draft page.
    const needed = (["flight", "lodging", "car", "ride"] as const).map((kind) => makeBooking(plan.id, kind, {}, { status: "needed" }));
    return makePlanData({ plan, parties: [party], people, bookings: needed, site: makeSite(plan.id, { status: "draft" }) });
  };
  const now = noon("2026-12-01");

  it("starts with Flights, Stay, Car, Rides, Schedule and who is coming with her: no page to publish", () => {
    const data = fresh();
    const { readiness } = read(data, now);
    expect(readiness.thingsLeft.map((thing) => [thing.kind, thing.sentence])).toEqual([
      ["flights", "Book the flights."],
      ["stay", "Find a place to stay."],
      ["car", "Find the car."],
      ["schedule", "Add the main moments to the schedule."],
      ["people", "Add who's coming with you."],
      ["rides", "Rides come after flights."],
    ]);
    expect(readiness.thingsLeft.some((thing) => thing.kind === "page")).toBe(false);
    expect(readiness.leftOut).toContain("site");
    expect(tile(data, now, "page")).toBe("Not needed [off]");
  });

  it("Who's coming is '1 of 2' with '1 to add' until the second name is on the list, then done", () => {
    const one = fresh();
    expect(tile(one, now, "people")).toBe("1 of 2 [underway]");
    expect(read(one, now).tiles.find((entry) => entry.tool === "people")?.note).toBe("1 to add");
    expect(read(one, now).readiness.thingsLeft.find((thing) => thing.kind === "people")).toMatchObject({ detail: "You said 2, and only you are on the list so far. A name is enough.", actionLabel: "Add people", waiting: false });
    // With Tom on the list nobody is "invited" and nothing is asked: it is the two of them.
    const two = fresh({}, ["Tom Hartley"]);
    expect(tile(two, now, "people")).toBe("You and Tom [done]");
    expect(read(two, now).readiness.thingsLeft.filter((thing) => thing.kind === "people")).toEqual([]);
    expect(read(two, now).readiness.breakdown.find((row) => row.component === "people")).toMatchObject({ credit: 1, state: "Everyone is on the list" });
  });

  it("three or more is a group: the page counts, and people are invited", () => {
    const group = fresh({ expectedPeople: 3 }, ["Tom Hartley", "Ana Reyes"]);
    const kinds = read(group, now).readiness.thingsLeft.map((thing) => thing.key);
    expect(kinds).toContain("page:publish");
    expect(kinds).toContain("people:invite");
    expect(tile(group, now, "page")).toBe("Draft [needs_you]");
  });

  it("a trip for one has no page to publish, on any day, and no note asking her to (finding T20)", () => {
    const solo = fresh({ expectedPeople: 1 });
    for (const date of ["2026-12-01", "2027-03-19", "2027-03-20", "2027-03-28"]) {
      const { readiness } = read(solo, noon(date));
      expect(readiness.thingsLeft.some((thing) => thing.kind === "page"), date).toBe(false);
      expect(readiness.leftOut, date).toContain("site");
      expect(tile(solo, noon(date), "page"), date).toBe("Not needed [off]");
    }
    expect(tile(solo, now, "people")).toBe("Just you [done]");
  });

  it("a page she put up anyway shows as live, and work travel for one follows the same rule", () => {
    const live = { ...fresh(), site: makeSite("x", { status: "published" }) };
    expect(tile(live, now, "page")).toBe("Live [done]");
    const work = fresh({ template: "work", workMode: "travel", expectedPeople: 1, kindsInUse: ["flight", "lodging", "ride"] });
    expect(tile(work, now, "page")).toBe("Not needed [off]");
    expect(tile(work, now, "people")).toBe("Just you [done]");
    // A work event for two still has its page: people are invited to an event.
    const event = fresh({ template: "work", workMode: "event" });
    expect(tile(event, now, "page")).toBe("Draft [needs_you]");
  });
});

describe("a brand-new plan made close to its dates (finding D6)", () => {
  it("says what to do next, never that she is late", () => {
    // The reviewer's plan: work travel to Chicago made on Sat Nov 28 for Dec 10 to 12.
    const chicago = { kind: "city" as const, name: "Chicago", tz: "America/Chicago", countryCode: "US" };
    const plan = makePlan({ template: "work", workMode: "travel", title: "Work trip to Chicago", destination: chicago, tz: chicago.tz, origin: SEATTLE, startDate: "2026-12-10", endDate: "2026-12-12", expectedPeople: 1, kindsInUse: ["flight", "lodging", "ride"] });
    const party = makeParty(plan.id, "Megan Hartley");
    const me = makePerson(party, "Megan Hartley", { role: "organizer", rsvpStatus: "yes" });
    const needed = (["flight", "lodging", "ride"] as const).map((kind) => makeBooking(plan.id, kind, {}, { status: "needed" }));
    // The to-dos as the new-plan flow dates them now: two days' grace.
    const tasks = [makeTask(plan.id, "Confirm approval", { essential: true, dueDate: "2026-11-30" }), makeTask(plan.id, "Note the project code", { essential: true, dueDate: "2026-12-03" })];
    const data = makePlanData({ plan, parties: [party], people: [me], bookings: needed, tasks, site: makeSite(plan.id, { status: "draft" }) });
    const now = new Date("2026-11-28T18:00:00Z");
    const { readiness } = read(data, now);
    expect(readiness.nextAction).toMatchObject({ sentence: "Book the flights.", detail: "Book as soon as you can. Flights fill up closer in.", actionLabel: "Find flights" });
    expect(readiness.thingsLeft.map((thing) => [thing.sentence, thing.detail])).toEqual([
      ["Book the flights.", "Book as soon as you can. Flights fill up closer in."],
      ["Find a place to stay.", "Book as soon as you can. The good places go first."],
      ["Confirm approval.", "Due Nov 30."],
      ["Note the project code.", "Due Dec 3."],
      ["Add the main moments to the schedule.", "Your meetings, a dinner, the things you cannot miss. Give each a time and a place."],
      ["Your ride from the airport comes after your flights.", "Once your flight is in, we'll work out when you need it."],
    ]);
    for (const thing of readiness.thingsLeft) expect(`${thing.sentence} ${thing.detail ?? ""}`).not.toMatch(/was due|due today|overdue/i);
  });
});

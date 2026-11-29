// Decision 9, finding F4: a guest who says "Can't make it" must not stay the driver, the cook,
// a sleeper and a to-do owner without anyone being told. What depended on them is open again.

import { describe, expect, it } from "vitest";
import { readinessConfigFor } from "@/lib/intel/rules";
import { resolveArrivals } from "@/lib/people/arrivals";
import { airport, at, makeArrival, makeBooking, makeParty, makePerson, makePlan, makePlanData, makeSite, makeTask, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { zonedToUtc } from "@/lib/time";
import { declinedBringerOf, declinedDriverOf, whatDependedOnDeclined } from "./declined";
import { computeReadiness, toolStates } from "./readiness";

const CHI = "America/Chicago";
const DULUTH = { kind: "city" as const, name: "Duluth", tz: CHI, countryCode: "US" };
const noon = (date: string) => zonedToUtc(`${date}T12:00`, CHI);

/** Grandma June's 80th, as the family review played it: Dan drives, cooks, sleeps and owns a to-do. */
function birthday(dan: "yes" | "no") {
  const plan = makePlan({ title: "Grandma June's 80th", destination: DULUTH, tz: CHI, startDate: "2026-12-19", endDate: "2026-12-24", expectedPeople: 5, kindsInUse: ["flight", "lodging", "ride", "meal"] });
  const hers = makeParty(plan.id, "The Hartleys", { sortOrder: 0 });
  const kowalskis = makeParty(plan.id, "The Kowalskis", { sortOrder: 1 });
  const carols = makeParty(plan.id, "Carol", { sortOrder: 2 });
  const lydia = makePerson(hers, "Lydia Hartley", { role: "organizer", rsvpStatus: "yes" });
  const june = makePerson(hers, "June Hartley", { rsvpStatus: "yes" });
  const danPerson = makePerson(kowalskis, "Dan Kowalski", { rsvpStatus: dan, rsvpAt: zonedToUtc("2026-12-10T09:00", CHI) });
  const renee = makePerson(kowalskis, "Renée Kowalski", { rsvpStatus: "yes" });
  const carol = makePerson(carols, "Carol Okafor", { rsvpStatus: "yes" });
  const people = [lydia, june, danPerson, renee, carol];

  const house = makeBooking(plan.id, "lodging", { lodgingType: "family_home", propertyName: "Grandma June's house", checkInDate: "2026-12-19", checkOutDate: "2026-12-24" }, { title: "Grandma June's house", personIds: [danPerson.id, renee.id] });
  const hotel = makeBooking(plan.id, "lodging", { lodgingType: "hotel", propertyName: "Lakeview Retreat", checkInDate: "2026-12-19", checkOutDate: "2026-12-24" }, { title: "Lakeview Retreat", personIds: [lydia.id, june.id, carol.id] });
  // Dan drives everyone to the birthday dinner.
  const toDinner = makeBooking(
    plan.id,
    "ride",
    { rideType: "personal_pickup", driverPersonId: danPerson.id, pickupAt: at("2026-12-21T17:15", CHI), passengerIds: [lydia.id, june.id, carol.id] },
    { title: "Ride to the birthday dinner", startsAt: zonedToUtc("2026-12-21T17:15", CHI), startTz: CHI },
  );
  // Dan is bringing Tuesday dinner.
  const tuesday = makeBooking(
    plan.id,
    "meal",
    { vendorName: "Dan Kowalski", windowStart: at("2026-12-22T18:00", CHI), list: [{ name: "Lasagna" }] },
    { title: "Dan is bringing lasagna", guestProvided: true, startsAt: zonedToUtc("2026-12-22T18:00", CHI), startTz: CHI },
  );
  // Carol flies in, and Dan was down to collect her.
  const carolFlight = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("DL 4821", "DEN", "2026-12-19T08:20", "MSP", "2026-12-19T11:18")] }, { personIds: [carol.id] });
  const carolLands = makeArrival(carols, "arrival", { personIds: [carol.id], bookingId: carolFlight.id, segmentIndex: 0, scheduledAt: zonedToUtc("2026-12-19T11:18", CHI), tz: CHI, toPlace: airport("MSP"), rideNeed: "driver_assigned", driverPersonId: danPerson.id });
  const chairs = makeTask(plan.id, "Bring the folding chairs", { essential: true, dueDate: "2026-12-19", assigneePersonId: danPerson.id });
  const pie = makeTask(plan.id, "Pecan pie", { kind: "bring", claimedByPersonId: danPerson.id });

  const data = makePlanData({ plan, parties: [hers, kowalskis, carols], people, bookings: [house, hotel, toDinner, tuesday, carolFlight], arrivals: [carolLands], tasks: [chairs, pie], site: makeSite(plan.id, { status: "published" }) });
  return { data, plan, dan: danPerson, renee, carol, toDinner, tuesday, house, chairs, pie, carolLands };
}

const read = (data: PlanData, now: Date) => {
  const config = readinessConfigFor(data, now);
  return { readiness: computeReadiness(data, config, now), tiles: toolStates(data, config, now) };
};
const tile = (data: PlanData, now: Date, tool: string) => {
  const found = read(data, now).tiles.find((entry) => entry.tool === tool);
  return found ? [found.state, found.note, found.tone] : null;
};

describe("when a guest says they can't make it", () => {
  const now = noon("2026-12-12");

  it("while Dan is coming, everything he does is settled and nothing is said", () => {
    const { data } = birthday("yes");
    expect(whatDependedOnDeclined(data, now)).toEqual([]);
    expect(read(data, now).readiness.thingsLeft.filter((thing) => thing.kind === "rides" || thing.kind === "food")).toEqual([]);
    expect(resolveArrivals(data, now).arrivals.rows.map((row) => [row.who, row.ride.label, row.ride.resolved])).toEqual([["Carol", "Dan is driving", true]]);
  });

  it("lists what was counting on him, soonest first", () => {
    const { data, toDinner, tuesday, house, chairs, pie, carolLands } = birthday("no");
    const [party, ...rest] = whatDependedOnDeclined(data, now);
    expect(rest).toEqual([]);
    expect(party).toMatchObject({ names: "Dan", since: zonedToUtc("2026-12-10T09:00", CHI) });
    expect(party.depends).toEqual([
      { kind: "pickup", arrivalId: carolLands.id, rideBookingId: null, who: "Carol", direction: "arrival", date: "2026-12-19", at: at("2026-12-19T11:18", CHI) },
      { kind: "ride", bookingId: toDinner.id, title: "Ride to the birthday dinner", date: "2026-12-21", at: at("2026-12-21T17:15", CHI) },
      { kind: "meal", bookingId: tuesday.id, title: "Dan is bringing lasagna", date: "2026-12-22", at: at("2026-12-22T18:00", CHI) },
      { kind: "bed", bookingId: house.id, placeName: "Grandma June's house" },
      { kind: "todo", taskId: chairs.id, title: "Bring the folding chairs" },
      { kind: "bring", taskId: pie.id, title: "Pecan pie" },
    ]);
  });

  it("reopens the ride he was driving and the dinner he was bringing in things left", () => {
    const { data, toDinner, tuesday } = birthday("no");
    const { readiness } = read(data, now);
    expect(readiness.thingsLeft.filter((thing) => thing.kind === "rides" || thing.kind === "food").map((thing) => [thing.key, thing.sentence, thing.detail, thing.actionLabel, thing.target.tool, thing.waiting])).toEqual([
      [`food:${tuesday.id}`, "Plan the food for Tue Dec 22.", "Dan was bringing it and can't make it.", "Plan it", "food", false],
      ["rides:needs:arrival:2026-12-19", "Carol lands Sat Dec 19 with no ride.", "Dan was driving and can't make it. Pick someone to drive, or plan a ride.", "Sort out the ride", "rides", false],
      [`rides:${toDinner.id}`, "Find a new driver for the ride.", "Dan was driving and can't make it. Planned for Mon Dec 21 at 5:15 PM. Settle it by Dec 19.", "Pick a driver", "rides", false],
    ]);
    // The tiles stop saying it is sorted.
    expect(tile(data, now, "food")).toEqual(["1 meal to plan again", null, "needs_you"]);
    expect(tile(data, now, "rides")?.[2]).toBe("needs_you");
    // And before he said no, both tiles were ticks.
    const before = birthday("yes").data;
    expect(tile(before, now, "food")?.[2]).toBe("done");
    expect(tile(before, now, "rides")?.[2]).toBe("done");
  });

  it("the arrivals board no longer says he is driving", () => {
    const { data } = birthday("no");
    expect(resolveArrivals(data, now).arrivals.rows.map((row) => [row.who, row.ride.label, row.ride.resolved, row.ride.driver])).toEqual([["Carol", "Needs a driver", false, null]]);
  });

  it("names the driver and the cook only when they have said no", () => {
    const { data, toDinner, tuesday, dan } = birthday("no");
    const byId = new Map(data.people.map((person) => [person.id, person]));
    expect(declinedDriverOf(toDinner, byId)?.id).toBe(dan.id);
    expect(declinedBringerOf(tuesday, data.people)?.id).toBe(dan.id);
    const coming = birthday("yes");
    expect(declinedDriverOf(coming.toDinner, new Map(coming.data.people.map((person) => [person.id, person])))).toBeNull();
    expect(declinedBringerOf(coming.tuesday, coming.data.people)).toBeNull();
    // A name typed by hand that is on nobody's row names nobody: the meal stays as it is.
    expect(declinedBringerOf({ ...tuesday, details: { ...tuesday.details, kind: "meal", vendorName: "Aunt Dot" } as typeof tuesday.details }, data.people)).toBeNull();
    // A cancelled ride depends on nobody.
    expect(declinedDriverOf({ ...toDinner, status: "cancelled" }, byId)).toBeNull();
  });

  it("drops each gap once its moment has passed, and a household that has all said no needs no pickup", () => {
    const { data } = birthday("no");
    const kinds = (date: string) => whatDependedOnDeclined(data, noon(date))[0]?.depends.map((entry) => entry.kind);
    expect(kinds("2026-12-20")).toEqual(["ride", "meal", "bed", "todo", "bring"]);
    expect(kinds("2026-12-23")).toEqual(["bed", "todo", "bring"]);
    expect(kinds("2026-12-26")).toEqual(["todo", "bring"]);
    // Carol says no as well: nobody is landing, so nobody needs collecting.
    const both = { ...data, people: data.people.map((person) => (person.name === "Carol Okafor" ? { ...person, rsvpStatus: "no" as const } : person)) };
    expect(whatDependedOnDeclined(both, now).flatMap((party) => party.depends.map((entry) => entry.kind))).not.toContain("pickup");
    expect(whatDependedOnDeclined(both, now).map((party) => party.names)).toEqual(["Dan", "Carol"]);
  });

  it("never throws on ids that name nobody", () => {
    const { data, toDinner } = birthday("no");
    const broken = {
      ...data,
      bookings: [...data.bookings, { ...toDinner, id: "ride_ghost", details: { ...toDinner.details, kind: "ride" as const, driverPersonId: "person_gone" } as typeof toDinner.details }],
      arrivals: [...data.arrivals, makeArrival({ id: "party_gone", planId: data.plan.id }, "arrival", { driverPersonId: "person_gone", personIds: ["person_gone"] })],
      tasks: [...data.tasks, makeTask(data.plan.id, "Ghost", { assigneePersonId: "person_gone" })],
    };
    expect(() => whatDependedOnDeclined(broken, now)).not.toThrow();
    expect(() => read(broken, now)).not.toThrow();
  });
});

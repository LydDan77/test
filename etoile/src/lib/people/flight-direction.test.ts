// Which way a flight goes is read from where it flies, not from when: a guest who joins late
// is arriving, a guest who leaves early is leaving. One reading, shared with the booking tools.

import { describe, expect, it } from "vitest";
import { resolveArrivals } from "./arrivals";
import { flightEnds, flightJourneys, journeyDirection } from "./shared";
import { sleepingPlan } from "./sleeping";
import { makeArrival, makeBooking, makeParty, makePerson, makePlan, makePlanData, ORLANDO, seg, SEATTLE } from "./testing";

const NOW = new Date("2026-12-01T12:00:00Z");

describe("a one-way ticket is filed by where it flies", () => {
  // Orlando is a city with no airport code of its own, as place search returns it.
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
  const okafors = makeParty(plan.id, "The Okafors", { sortOrder: 0 });
  const hartleys = makeParty(plan.id, "The Hartleys", { sortOrder: 1 });
  const dana = makePerson(okafors, "Dana Okafor");
  const lydia = makePerson(hartleys, "Lydia Hartley", { role: "organizer" });
  // Dana joins late, after the midpoint of the plan's dates. Lydia flies home early, before it.
  const inbound = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("UA 1722", "PDX", "2026-12-24T08:05", "MCO", "2026-12-24T16:20")] }, { personIds: [dana.id] });
  const early = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("DL 1483", "MCO", "2026-12-21T11:05", "MSP", "2026-12-21T13:40")] }, { personIds: [lydia.id] });
  const data = makePlanData({ plan, parties: [okafors, hartleys], people: [dana, lydia], bookings: [inbound, early] });

  it("shows the late arriver as arriving and the early leaver as leaving", () => {
    const board = resolveArrivals(data, NOW);
    expect(board.arrivals.text).toBe("Arriving Thu, Dec 24 at MCO\n4:20 PM  Dana, UA 1722 from PDX, ride not known yet\nNo arrival yet: Lydia");
    expect(board.departures.text).toBe("Leaving Mon, Dec 21 from MCO\n11:05 AM  Lydia, DL 1483 to MSP, ride not known yet\nNo trip home yet: Dana");
  });

  it("gives the late arriver a bed from the night she lands", () => {
    const nights = sleepingPlan(data, NOW).people.find((p) => p.personId === dana.id)?.nights.map((n) => n.date);
    expect(nights).toEqual(["2026-12-24", "2026-12-25", "2026-12-26"]);
  });

  it("keeps the flight on an arrival row that points at the booking without naming the segment", () => {
    const row = makeArrival(okafors, "arrival", { personIds: [dana.id], bookingId: inbound.id, segmentIndex: null, source: "booking" });
    const board = resolveArrivals({ ...data, arrivals: [row] }, NOW);
    expect(board.arrivals.rows.map((r) => [r.timeText, r.status.label, r.flight?.designator])).toEqual([["4:20 PM", "Scheduled", "UA 1722"]]);
  });

  it("reads each of two one-way tickets for the same guest the right way round", () => {
    const carol = makePerson(okafors, "Carol Okafor");
    const carolIn = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("UA 437", "ORD", "2026-12-24T09:05", "MCO", "2026-12-24T12:48")] }, { personIds: [carol.id] });
    const carolOut = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("UA 1187", "MCO", "2026-12-27T14:00", "ORD", "2026-12-27T15:50")] }, { personIds: [carol.id] });
    const board = resolveArrivals(makePlanData({ plan, parties: [okafors], people: [carol], bookings: [carolIn, carolOut] }), NOW);
    expect(board.arrivals.text).toBe("Arriving Thu, Dec 24 at MCO\n12:48 PM  Carol, UA 437 from ORD, ride not known yet");
    expect(board.departures.text).toBe("Leaving Sun, Dec 27 from MCO\n2:00 PM  Carol, UA 1187 to ORD, ride not known yet");
  });
});

describe("journeyDirection", () => {
  const plan = { destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", tz: ORLANDO.tz };
  const late = seg("UA 1722", "PDX", "2026-12-24T08:05", "MCO", "2026-12-24T16:20");
  const early = seg("DL 1483", "MCO", "2026-12-21T11:05", "MSP", "2026-12-21T13:40");

  it("goes by the zone the journey lands in or leaves from", () => {
    expect(journeyDirection(late, late, plan)).toBe("arrival");
    expect(journeyDirection(early, early, plan)).toBe("departure");
  });

  it("goes by an airport the plan is known to use when both ends share the plan's zone", () => {
    // New York to Orlando: both ends are on Eastern time, so the zone says nothing.
    const fromNewYork = seg("B6 483", "JFK", "2026-12-24T09:00", "MCO", "2026-12-24T12:05");
    const toNewYork = seg("B6 484", "MCO", "2026-12-21T13:00", "JFK", "2026-12-21T15:40");
    const clues = { there: ["MCO"], home: [] };
    expect(journeyDirection(fromNewYork, fromNewYork, plan, clues)).toBe("arrival");
    expect(journeyDirection(toNewYork, toNewYork, plan, clues)).toBe("departure");
    // And by the airport people set out from.
    expect(journeyDirection(fromNewYork, fromNewYork, plan, { there: [], home: ["JFK"] })).toBe("arrival");
    expect(journeyDirection(toNewYork, toNewYork, plan, { there: [], home: ["JFK"] })).toBe("departure");
  });

  it("falls back to the plan's dates only when neither end can be placed", () => {
    const fromNewYork = seg("B6 483", "JFK", "2026-12-24T09:00", "MCO", "2026-12-24T12:05");
    const toNewYork = seg("B6 484", "MCO", "2026-12-21T13:00", "JFK", "2026-12-21T15:40");
    expect(journeyDirection(fromNewYork, fromNewYork, plan)).toBe("departure"); // lands in the second half
    expect(journeyDirection(toNewYork, toNewYork, plan)).toBe("arrival"); // lands in the first half
    expect(journeyDirection(fromNewYork, fromNewYork, { ...plan, startDate: null, endDate: null })).toBe("arrival");
  });
});

describe("one reading of a flight booking", () => {
  const out = seg("AS 100", "SEA", "2027-03-01T17:00", "PDX", "2027-03-01T18:00");
  const back = seg("AS 101", "PDX", "2027-03-02T17:00", "SEA", "2027-03-02T18:00");

  it("does not join a flight straight back into one connecting journey", () => {
    expect(flightJourneys([out, back])).toEqual([
      { first: 0, last: 0 },
      { first: 1, last: 1 },
    ]);
    const plan = { destination: { kind: "city" as const, name: "Portland", tz: "America/Los_Angeles" }, startDate: "2027-03-01", endDate: "2027-03-02", tz: "America/Los_Angeles" };
    expect(flightEnds({ segments: [out, back], tripType: undefined }, plan)).toEqual({ arrival: 0, departure: 1 });
  });

  it("keeps a change of planes as one journey", () => {
    const a = seg("UA 410", "SEA", "2026-12-19T06:00", "DEN", "2026-12-19T09:40");
    const b = seg("UA 1722", "DEN", "2026-12-19T10:45", "MCO", "2026-12-19T16:20");
    const home = seg("UA 1723", "MCO", "2026-12-27T10:00", "SEA", "2026-12-27T13:30");
    expect(flightJourneys([a, b, home])).toEqual([
      { first: 0, last: 1 },
      { first: 2, last: 2 },
    ]);
    expect(flightJourneys([])).toEqual([]);
  });
});

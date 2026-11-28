// The arrivals board's rides: one trip can meet landings either side of midnight, a rental car
// at the airport is the ride, "have rides" means settled, and a provider is called by its name.

import { describe, expect, it } from "vitest";
import { resolveArrivals } from "./arrivals";
import { whosComing } from "./summary";
import { airport, at, makeArrival, makeBooking, makeParty, makePerson, makePlan, makePlanData, ORLANDO, seg, SEATTLE } from "./testing";

const NY = "America/New_York";
const NOW = new Date("2026-12-01T12:00:00Z");

describe("pickup runs across midnight", () => {
  const plan = makePlan({ destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
  const a = makeParty(plan.id, "The Okafors", { sortOrder: 0 });
  const b = makeParty(plan.id, "The Lindqvists", { sortOrder: 1 });
  const people = [makePerson(a, "Carol Okafor"), makePerson(b, "Ruth Lindqvist")];
  const landing = (party: typeof a, local: string) =>
    makeArrival(party, "arrival", { scheduledAt: new Date(at(local, NY).at), tz: NY, toPlace: airport("MCO"), rideNeed: "needs_ride" });
  const board = (first: string, second: string) => resolveArrivals(makePlanData({ plan, parties: [a, b], people, arrivals: [landing(a, first), landing(b, second)] }), NOW);

  it("offers one trip for landings 20 minutes apart on either side of 12:00 AM", () => {
    const same = board("2026-12-19T23:30", "2026-12-19T23:50");
    expect(same.arrivals.runs.map((run) => run.sentence)).toEqual(["One trip can meet both: 2 people, first lands 11:30 PM, last 11:50 PM."]);

    const across = board("2026-12-19T23:50", "2026-12-20T00:10");
    expect(across.arrivals.runs.map((run) => [run.date, run.sentence])).toEqual([["2026-12-19", "One trip can meet both: 2 people, first lands 11:50 PM, last 12:10 AM."]]);
    // Both rows belong to the run, and it is shown with the day of its first landing.
    expect(across.arrivals.rows.map((row) => row.runId)).toEqual([across.arrivals.runs[0].id, across.arrivals.runs[0].id]);
    expect(across.arrivals.days.map((day) => [day.date, day.groups[0].runs.length])).toEqual([
      ["2026-12-19", 1],
      ["2026-12-20", 0],
    ]);
  });

  it("still keeps landings an hour apart, or at different airports, as separate trips", () => {
    expect(board("2026-12-19T23:50", "2026-12-20T00:50").arrivals.runs).toEqual([]);
    const elsewhere = makeArrival(b, "arrival", { scheduledAt: new Date(at("2026-12-20T00:10", NY).at), tz: NY, toPlace: airport("TPA"), rideNeed: "needs_ride" });
    const data = makePlanData({ plan, parties: [a, b], people, arrivals: [landing(a, "2026-12-19T23:50"), elsewhere] });
    expect(resolveArrivals(data, NOW).arrivals.runs).toEqual([]);
  });
});

describe("a rental car booked at the airport", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-20", endDate: "2027-03-27", kindsInUse: ["flight", "car", "ride"] });
  const mine = makeParty(plan.id, "The Hartleys", { sortOrder: 0 });
  const lydia = makePerson(mine, "Lydia Hartley", { role: "organizer" });
  const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2027-03-20T07:35", "MCO", "2027-03-20T16:10"), seg("AS 1055", "MCO", "2027-03-27T10:30", "SEA", "2027-03-27T13:45")] }, { personIds: [lydia.id] });
  const carAt = (iata: string, pickup: string, over: Parameters<typeof makeBooking>[3] = {}) =>
    makeBooking(plan.id, "car", { company: "Hertz", pickupPlace: airport(iata), pickupAt: at(pickup, NY), returnPlace: airport(iata), returnAt: at("2027-03-27T08:00", NY) }, { personIds: [lydia.id], ...over });
  const rides = (bookings: ReturnType<typeof makeBooking>[], parties = [mine], people = [lydia]) => {
    const board = resolveArrivals(makePlanData({ plan, parties, people, bookings }), NOW);
    return [...board.arrivals.rows, ...board.departures.rows].map((row) => `${row.direction} ${row.who}: ${row.ride.label} (${row.ride.state}, ${row.ride.credit})`);
  };

  it("is how she gets from the airport, and back to it", () => {
    expect(rides([flight, carAt("MCO", "2027-03-20T17:00")])).toEqual(["arrival Lydia: Renting a car (rental_car, null)", "departure Lydia: Renting a car (rental_car, null)"]);
    expect(resolveArrivals(makePlanData({ plan, parties: [mine], people: [lydia], bookings: [flight, carAt("MCO", "2027-03-20T17:00")] }), NOW).arrivals.summary).toBe(
      "1 arriving Saturday · 1 has a ride · 0 need a ride",
    );
  });

  it("counts with nobody ticked on the car in a plan with one household", () => {
    expect(rides([flight, carAt("MCO", "2027-03-20T17:00", { personIds: [] })])[0]).toBe("arrival Lydia: Renting a car (rental_car, null)");
  });

  it("does not count a car somewhere else, days later, called off, or another household's", () => {
    expect(rides([flight, carAt("TPA", "2027-03-20T17:00")])[0]).toBe("arrival Lydia: Ride not known yet (unknown, 0)");
    expect(rides([flight, carAt("MCO", "2027-03-22T09:00")])[0]).toBe("arrival Lydia: Ride not known yet (unknown, 0)");
    expect(rides([flight, carAt("MCO", "2027-03-20T17:00", { status: "cancelled" })])[0]).toBe("arrival Lydia: Ride not known yet (unknown, 0)");
    expect(rides([flight, carAt("MCO", "2027-03-20T17:00", { status: "needed" })])[0]).toBe("arrival Lydia: Ride not known yet (unknown, 0)");

    const theirs = makeParty(plan.id, "The Okafors", { sortOrder: 1 });
    const dana = makePerson(theirs, "Dana Okafor");
    const danaFlight = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("DL 2210", "PDX", "2027-03-20T08:30", "MCO", "2027-03-20T16:30")] }, { personIds: [dana.id] });
    const both = rides([flight, danaFlight, carAt("MCO", "2027-03-20T17:00")], [mine, theirs], [lydia, dana]);
    expect(both.filter((line) => line.startsWith("arrival"))).toEqual(["arrival Lydia: Renting a car (rental_car, null)", "arrival Dana: Ride not known yet (unknown, 0)"]);
    // A car that names nobody is the organizer's household's when there are several.
    const unnamed = rides([flight, danaFlight, carAt("MCO", "2027-03-20T17:00", { personIds: [] })], [mine, theirs], [lydia, dana]);
    expect(unnamed.filter((line) => line.startsWith("arrival"))).toEqual(["arrival Lydia: Renting a car (rental_car, null)", "arrival Dana: Ride not known yet (unknown, 0)"]);
  });

  it("gives way to what the household said about its own ride", () => {
    const row = makeArrival(mine, "arrival", { personIds: [lydia.id], bookingId: flight.id, segmentIndex: 0, rideNeed: "needs_ride", source: "booking" });
    const board = resolveArrivals(makePlanData({ plan, parties: [mine], people: [lydia], bookings: [flight, carAt("MCO", "2027-03-20T17:00")], arrivals: [row] }), NOW);
    expect(board.arrivals.rows[0].ride.label).toBe("Needs a ride");
  });
});

describe("the board's top line counts a ride as had only once it is settled", () => {
  const plan = makePlan({ destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
  const hosts = makeParty(plan.id, "The Minneapolis Hartleys", { sortOrder: 0 });
  const seattle = makeParty(plan.id, "The Seattle Hartleys", { sortOrder: 1 });
  const portland = makeParty(plan.id, "Dana and Chris", { sortOrder: 2 });
  const lydia = makePerson(hosts, "Lydia Hartley", { role: "organizer" });
  const rob = makePerson(hosts, "Rob Hartley", { canDrive: true, vehicleSeats: 6 });
  const ruth = makePerson(seattle, "Ruth Hartley");
  const walt = makePerson(seattle, "Walt Hartley");
  const dana = makePerson(portland, "Dana Hartley");
  const chris = makePerson(portland, "Chris Hartley");
  const people = [lydia, rob, ruth, walt, dana, chris];
  const landing = (party: typeof hosts, ids: string[], local: string, over: Parameters<typeof makeArrival>[2] = {}) =>
    makeArrival(party, "arrival", { personIds: ids, scheduledAt: new Date(at(local, NY).at), tz: NY, toPlace: airport("MCO"), ...over });
  const arrivals = [
    landing(hosts, [lydia.id, rob.id], "2026-12-19T16:00", { rideNeed: "rental_car" }),
    landing(seattle, [ruth.id, walt.id], "2026-12-19T18:50", { id: "arr-sea", rideNeed: "needs_ride" }),
    landing(portland, [dana.id, chris.id], "2026-12-19T18:20", { id: "arr-pdx", rideNeed: "needs_ride" }),
  ];
  const pickup = (over: Parameters<typeof makeBooking>[3] = {}, driverPersonId?: string) =>
    makeBooking(plan.id, "ride", { rideType: "personal_pickup", pickupAt: at("2026-12-19T19:15", NY), fromPlace: airport("MCO"), arrivalIds: ["arr-sea", "arr-pdx"], ...(driverPersonId ? { driverPersonId } : {}) }, { status: "planned", title: "Airport pickup", ...over });

  it("says a planned pickup with no driver is not settled, on the board and in who's coming", () => {
    const data = makePlanData({ plan, parties: [hosts, seattle, portland], people, arrivals, bookings: [pickup()] });
    const board = resolveArrivals(data, NOW);
    expect(board.arrivals.rows.map((row) => `${row.who}: ${row.ride.label}`)).toEqual(["The Minneapolis Hartleys (2): Renting a car", "Dana and Chris (2): Pickup planned", "The Seattle Hartleys (2): Pickup planned"]);
    expect(board.arrivals.summary).toBe("6 arriving Saturday · 2 have rides · 4 planned, not settled · 0 need a ride");
    expect(board.arrivals.counts).toEqual({ people: 6, haveRides: 2, planned: 4, needRide: 0, notKnown: 0 });
    expect(board.arrivals.days[0].summary).toBe("6 arriving Saturday · 2 have rides · 4 planned, not settled · 0 need a ride");
    const who = whosComing(data, NOW);
    expect([who.needRide, who.rideNotSettled]).toEqual([0, 4]);
    expect(who.line).toBe("6 people · 6 coming · 4 with a ride to settle");
  });

  it("counts them as having rides once someone is driving, or the ride is booked", () => {
    const driven = makePlanData({ plan, parties: [hosts, seattle, portland], people, arrivals, bookings: [pickup({}, rob.id)] });
    expect(resolveArrivals(driven, NOW).arrivals.summary).toBe("6 arriving Saturday · 6 have rides · 0 need a ride");
    const booked = makePlanData({ plan, parties: [hosts, seattle, portland], people, arrivals, bookings: [pickup({ status: "booked" })] });
    expect(resolveArrivals(booked, NOW).arrivals.summary).toBe("6 arriving Saturday · 6 have rides · 0 need a ride");
    expect(whosComing(booked, NOW).line).toBe("6 people · 6 coming");
  });
});

describe("a provider is called by its name", () => {
  it("writes Google Maps and Uber, never the stored id", () => {
    const plan = makePlan({ destination: ORLANDO, startDate: "2027-03-10", endDate: "2027-03-14" });
    const party = makeParty(plan.id, "Lydia Hartley");
    const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
    const arrival = makeArrival(party, "arrival", { personIds: [lydia.id], scheduledAt: new Date(at("2027-03-10T16:00", NY).at), tz: NY, toPlace: airport("MCO"), fromLabel: "Minneapolis" });
    const ride = (provider: string | null, vendorName: string | null = null) =>
      makeBooking(plan.id, "ride", { rideType: "rideshare", pickupAt: at("2027-03-10T16:30", NY), fromPlace: airport("MCO") }, { status: "planned", provider, vendorName, title: "Ride" });
    const text = (booking: ReturnType<typeof ride>) => resolveArrivals(makePlanData({ plan, parties: [party], people: [lydia], arrivals: [arrival], bookings: [booking] }), NOW).arrivals.text;
    expect(text(ride("google_maps"))).toBe("Arriving Wed, Mar 10 at MCO\n4:00 PM  Lydia, from Minneapolis, Google Maps planned");
    expect(text(ride("uber"))).toBe("Arriving Wed, Mar 10 at MCO\n4:00 PM  Lydia, from Minneapolis, Uber planned");
    // A name the registry does not know is shown as it was typed.
    expect(text(ride(null, "Mears Shuttle"))).toBe("Arriving Wed, Mar 10 at MCO\n4:00 PM  Lydia, from Minneapolis, Mears Shuttle planned");
  });
});

// Days and dates in the schedule: a step sits on its own local day, a date-line crossing is
// said in words, a clock change on the first morning is found, and a car is only compared with
// the flights of the people who will be in it.

import { describe, expect, it } from "vitest";
import { airport, at, makeBooking, makeParty, makePerson, makePlan, makePlanData, ORLANDO, seg, SEATTLE } from "@/lib/people/testing";
import { localDateOf } from "@/lib/time";
import { detectConflicts } from "./conflicts";
import { groupByDay } from "./days";
import { deriveItinerary } from "./derive";
import { travelDay } from "./travel-day";

describe("the travel day of a flight just after midnight", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
  const party = makeParty(plan.id, "The Hartleys");
  const me = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const flight = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("AS 100", "SEA", "2026-12-19T00:30", "MCO", "2026-12-19T08:45")] }, { personIds: [me.id] });
  const data = makePlanData({ plan, parties: [party], people: [me], bookings: [flight] });
  const lines = (date: string) => travelDay(data, { personId: me.id }, date, { driveMinutes: 25 });

  it("puts 'Leave home' on the evening before, and says which flight it is for", () => {
    const friday = lines("2026-12-18");
    expect(friday.steps.map((s) => `${s.timeText} ${s.title}`)).toEqual(["10:00 PM Leave home"]);
    expect(friday.steps[0].detail).toBe("Leave by about 10:00 PM: 12:30 AM flight, 2 hours at the airport, 25 minutes' drive, 5 minutes to spare. AS 100 leaves Sat Dec 19.");
    expect(friday.leaveBy?.timeText).toBe("10:00 PM");
  });

  it("shows only that day's own steps on the day of the flight, with the evening before in words", () => {
    const saturday = lines("2026-12-19");
    expect(saturday.steps.map((s) => `${s.timeText} ${s.title}`)).toEqual(["12:30 AM AS 100 leaves SEA", "8:45 AM Land at MCO"]);
    expect(saturday.steps.map((s) => (s.at ? localDateOf(s.at.at, s.at.tz) : null))).toEqual(["2026-12-19", "2026-12-19"]);
    expect(saturday.steps[0].detail).toBe("Leave home on Fri Dec 18 by about 10:00 PM.");
    expect(saturday.leaveBy).toBeNull();
  });

  it("leaves an ordinary morning flight as it was", () => {
    const morning = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("AS 1054", "SEA", "2026-12-19T06:10", "MCO", "2026-12-19T14:41")] }, { personIds: [me.id] });
    const day = travelDay({ ...data, bookings: [morning] }, { personId: me.id }, "2026-12-19", { driveMinutes: 25 });
    expect(day.steps.map((s) => `${s.timeText} ${s.title}`)).toEqual(["3:40 AM Leave home", "6:10 AM AS 1054 leaves SEA", "2:41 PM Land at MCO"]);
    expect(day.steps[0].detail).toBe("Leave by about 3:40 AM: 6:10 AM flight, 2 hours at the airport, 25 minutes' drive, 5 minutes to spare.");
    expect(day.steps[1].detail).toBeNull();
    expect(day.leaveBy?.timeText).toBe("3:40 AM");
    expect(travelDay({ ...data, bookings: [morning] }, { personId: me.id }, "2026-12-18", { driveMinutes: 25 }).steps).toEqual([]);
  });
});

describe("a flight east over the date line that lands earlier the same day", () => {
  const HONOLULU = { kind: "city" as const, name: "Honolulu", tz: "Pacific/Honolulu", countryCode: "US" };
  const SYDNEY = { kind: "home" as const, name: "Sydney", tz: "Australia/Sydney", countryCode: "AU" };
  const plan = makePlan({ template: "trip", destination: HONOLULU, origin: SYDNEY, tz: HONOLULU.tz, startDate: "2027-02-20", endDate: "2027-02-27" });
  const party = makeParty(plan.id, "Asha Rao");
  const me = makePerson(party, "Asha Rao", { role: "organizer" });
  const flight = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("HA 452", "SYD", "2027-02-20T21:40", "HNL", "2027-02-20T10:35")] }, { personIds: [me.id] });
  const data = makePlanData({ plan, parties: [party], people: [me], bookings: [flight] });
  const timeline = deriveItinerary(data);

  it("says so beside the times", () => {
    const entry = groupByDay(timeline, plan).flatMap((day) => day.entries).find((e) => e.item.type === "flight");
    expect([entry?.timeText, entry?.endNote]).toEqual(["9:40 PM – 10:35 AM", "Honolulu time, the same day"]);
    expect(entry?.item.detail).toBe("9 hours 55 minutes in the air. Lands the same day, earlier on the clock.");
  });

  it("and as a note (C7)", () => {
    const c7 = detectConflicts(timeline, data).filter((c) => c.rule === "C7");
    expect(c7.map((c) => [c.sentence, c.action])).toEqual([["HA 452 lands on Sat Feb 20, the same day you leave, after crossing the date line.", "Check that your ride and your stay start on Feb 20."]]);
  });

  it("stays quiet for an ordinary same-day flight", () => {
    const plain = makeBooking(plan.id, "flight", { tripType: "one_way", segments: [seg("AS 1054", "SEA", "2027-02-20T07:35", "MCO", "2027-02-20T16:10")] }, { personIds: [me.id] });
    const plainData = { ...data, bookings: [plain] };
    const items = deriveItinerary(plainData);
    expect(groupByDay(items, plan).flatMap((day) => day.entries)[0].endNote).toBe("New York time");
    expect(items[0].detail).toBe("5 hours 35 minutes in the air.");
    expect(detectConflicts(items, plainData).filter((c) => c.rule === "C7")).toEqual([]);
  });
});

describe("clocks changing during the plan (C8)", () => {
  const sentences = (startDate: string, endDate = "2027-03-16") => {
    const data = makePlanData({ plan: makePlan({ startDate, endDate }) });
    return detectConflicts(deriveItinerary(data), data)
      .filter((c) => c.rule === "C8")
      .map((c) => c.sentence);
  };

  it("is found on the plan's first morning, on its last day, and on a one-day plan", () => {
    // US clocks go forward at 2 AM on Sun Mar 14, 2027.
    expect(sentences("2027-03-13")).toEqual(["Clocks in Orlando go forward 1 hour on Sun Mar 14."]);
    expect(sentences("2027-03-14")).toEqual(["Clocks in Orlando go forward 1 hour on Sun Mar 14."]);
    expect(sentences("2027-03-10", "2027-03-14")).toEqual(["Clocks in Orlando go forward 1 hour on Sun Mar 14."]);
    expect(sentences("2027-03-14", "2027-03-14")).toEqual(["Clocks in Orlando go forward 1 hour on Sun Mar 14."]);
  });

  it("is not mentioned for a change the day before or the day after the plan", () => {
    expect(sentences("2027-03-15")).toEqual([]);
    expect(sentences("2027-03-10", "2027-03-13")).toEqual([]);
  });
});

describe("a car with nobody ticked, and another household's flights", () => {
  const tz = ORLANDO.tz;
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27" });
  const mine = makeParty(plan.id, "The Hartleys", { sortOrder: 0 });
  const theirs = makeParty(plan.id, "The Okafors", { sortOrder: 1 });
  const lydia = makePerson(mine, "Lydia Hartley", { role: "organizer" });
  const dana = makePerson(theirs, "Dana Okafor");
  const f1 = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2026-12-19T07:35", "MCO", "2026-12-19T16:10"), seg("AS 1055", "MCO", "2026-12-27T10:30", "SEA", "2026-12-27T13:45")] }, { personIds: [lydia.id] });
  const f2 = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("DL 2210", "PDX", "2026-12-19T08:30", "MCO", "2026-12-19T17:30"), seg("DL 1876", "MCO", "2026-12-26T11:05", "PDX", "2026-12-26T14:20")] }, { personIds: [dana.id] });
  const stay = makeBooking(plan.id, "lodging", { propertyName: "Lakeside house", checkInDate: "2026-12-19", checkOutDate: "2026-12-27" });
  const carFor = (personIds: string[], pickup = "2026-12-19T17:00", back = "2026-12-27T08:00") =>
    makeBooking(plan.id, "car", { company: "Hertz", pickupPlace: airport("MCO", "Orlando International Airport"), pickupAt: at(pickup, tz), returnPlace: airport("MCO", "Orlando International Airport"), returnAt: at(back, tz) }, { personIds });
  const found = (car: ReturnType<typeof carFor>) => {
    const data = makePlanData({ plan, parties: [mine, theirs], people: [lydia, dana], bookings: [f1, f2, stay, car] });
    return detectConflicts(deriveItinerary(data), data, { now: new Date("2026-12-01T12:00:00Z") })
      .filter((c) => c.kind === "car_return" || c.kind === "car_before_landing")
      .map((c) => c.sentence);
  };

  it("is compared with the organizer's own flights: the car the app itself proposes raises nothing", () => {
    expect(found(carFor([]))).toEqual([]);
    expect(found(carFor([lydia.id]))).toEqual([]);
  });

  it("still speaks when it clashes with her own flights, and names the flight's day when it is another day", () => {
    expect(found(carFor([], "2026-12-19T15:30", "2026-12-28T09:00"))).toEqual([
      "The car pickup is set for 3:30 PM, but AS 1054 lands at 4:10 PM.",
      "The car is due back at 9:00 AM on Mon Dec 28, after AS 1055 leaves on Sun Dec 27 at 10:30 AM.",
    ]);
  });

  it("is compared with the other household's flights when it is theirs", () => {
    expect(found(carFor([dana.id]))).toEqual([
      "The car pickup is set for 5:00 PM, but DL 2210 lands at 5:30 PM.",
      "The car is due back at 8:00 AM on Sun Dec 27, after DL 1876 leaves on Sat Dec 26 at 11:05 AM.",
    ]);
  });
});

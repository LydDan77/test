import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { makeBooking, makeParty, makePerson, makePlan, makePlanData, seg } from "@/lib/people/testing";
import type { AirportEvent, AirportStatus, AirportStatusSignal, SourceResult } from "../signals";
import { airportStatusRule, checkInRule, flightsInAirportWindow } from "./airports";
import { planFacts } from "./context";
import { leaveByRule } from "./leave-by";
import { answered, testAirports, unanswered } from "./testing";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };

/** Lydia flies SEA to DEN to MCO on Mar 10, 2027 (an ordinary Wednesday), and home on the 14th. */
function trip() {
  const plan = makePlan({ title: "Spring in Orlando", destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-10", endDate: "2027-03-14" });
  const party = makeParty(plan.id, "The Hartleys", { origin: SEATTLE });
  const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const ruth = makePerson(party, "Ruth Hartley");
  const mine = makeBooking(
    plan.id,
    "flight",
    { tripType: "round_trip", segments: [seg("AS 300", "SEA", "2027-03-10T06:10", "DEN", "2027-03-10T09:50"), seg("AS 302", "DEN", "2027-03-10T11:00", "MCO", "2027-03-10T16:40"), seg("AS 1055", "MCO", "2027-03-14T08:15", "SEA", "2027-03-14T11:30")] },
    { personIds: [lydia.id] },
  );
  const hers = makeBooking(plan.id, "flight", { segments: [seg("DL 88", "MSP", "2027-03-10T09:00", "MCO", "2027-03-10T13:30")] }, { personIds: [ruth.id] });
  return { plan, lydia, ruth, mine, hers, data: makePlanData({ plan, parties: [party], people: [lydia, ruth], bookings: [mine, hers] }) };
}

function event(kind: AirportEvent["kind"], over: Partial<AirportEvent> = {}): AirportEvent {
  return { kind, description: "Something is happening.", reason: null, startsAt: null, endsAt: null, endsAtLocalText: null, delay: null, extensionLikelihood: null, updatedAt: null, ...over };
}
const delay = (minMinutes: number, maxMinutes: number, trend: "increasing" | "decreasing" | null = null) => ({ minMinutes, maxMinutes, averageMinutes: null, trend });
function status(airports: AirportStatus[], fetchedAt: string, stale = false): SourceResult<AirportStatusSignal> {
  return answered({ airports, feedUpdatedAt: fetchedAt }, new Date(fetchedAt), stale);
}
const clear = (code: string): AirportStatus => ({ state: "no_delays", airport: code });
const events = (code: string, list: AirportEvent[]): AirportStatus => ({ state: "events", airport: code, name: null, events: list });

/** 8 PM in Seattle the evening before: the first flight leaves in about ten hours. */
const EVENING = "2027-03-10T04:00:00Z";
/** 4 AM in Seattle on the day: two hours and ten minutes before the first flight. */
const MORNING = "2027-03-10T12:00:00Z";

const run = (now: string, result: SourceResult<AirportStatusSignal> | null | undefined, data = trip().data) => airportStatusRule(planFacts(data, { now: new Date(now), airports: testAirports }), result);

describe("which flights are close enough for airport status", () => {
  it("is the booked ones leaving within 24 hours or in the air", () => {
    const { data } = trip();
    const facts = (now: string) => planFacts(data, { now: new Date(now), airports: testAirports });
    expect(flightsInAirportWindow(facts("2027-03-08T12:00:00Z").flights, new Date("2027-03-08T12:00:00Z"))).toEqual([]);
    expect(flightsInAirportWindow(facts(EVENING).flights, new Date(EVENING)).map((leg) => leg.designator)).toEqual(["AS 300", "DL 88", "AS 302"]);
    // Mid-afternoon in Orlando: only the last leg is still in the air.
    expect(flightsInAirportWindow(facts("2027-03-10T19:00:00Z").flights, new Date("2027-03-10T19:00:00Z")).map((leg) => leg.designator)).toEqual(["AS 302"]);
  });

  it("says nothing three weeks before a flight, whatever the airport is doing", () => {
    const busy = status([events("SEA", [event("closure")])], "2027-02-17T12:00:00Z");
    expect(run("2027-02-17T12:01:00Z", busy)).toEqual([]);
  });
});

describe("airport status", () => {
  it("a closure is important, with the flight it touches and a tracker", () => {
    const [item] = run(MORNING, status([events("SEA", [event("closure", { endsAt: "2027-03-10T16:00:00.000Z", reason: "an equipment problem" })]), clear("DEN"), clear("MCO"), clear("MSP")], "2027-03-10T11:59:00Z"));
    expect(item).toMatchObject({
      ruleId: "A1",
      subject: "airport:SEA",
      category: "airport",
      severity: "alert",
      headline: "SEA is closed until about 8:00 AM (FAA).",
      detail: "Because of an equipment problem.",
      why: "For AS 300, leaving SEA at 6:10 AM",
      confidence: "official",
      directness: "booking",
      action: { label: "Track AS 300 on FlightAware", external: true },
      source: { name: "FAA", asOf: "2027-03-10T11:59:00.000Z", stale: false },
    });
    expect(item.action?.href).toMatch(/^https:\/\/www\.flightaware\.com\/live\/flight\//);
  });

  it("flights being held is important inside six hours and worth a look before", () => {
    const held = status([clear("SEA"), events("DEN", [event("ground_stop", { endsAt: "2027-03-10T18:45:00.000Z", extensionLikelihood: "high", reason: "snow and ice" })])], "2027-03-10T03:59:00Z");
    const [evening] = run(EVENING, held).filter((item) => item.subject === "airport:DEN");
    expect(evening).toMatchObject({ ruleId: "A2", severity: "caution", headline: "Flights into DEN are being held until about 11:45 AM, and that may be extended (FAA).", detail: "Because of snow and ice.", why: "For AS 300, landing at DEN at 9:50 AM" });
    const [morning] = run(MORNING, { ...held, fetchedAt: new Date("2027-03-10T11:59:00Z") } as typeof held).filter((item) => item.subject === "airport:DEN");
    expect(morning.severity).toBe("alert");
    expect(morning.bucket.rank).toBeGreaterThan(evening.bucket.rank);
  });

  it("metered arrivals: important from 45 minutes on average, worth a look from 15, nothing under", () => {
    const program = (average: number) => status([events("DEN", [event("ground_delay", { delay: { minMinutes: null, maxMinutes: null, averageMinutes: average, trend: null } })])], "2027-03-10T11:59:00Z");
    const at = (average: number) => run(MORNING, program(average)).find((item) => item.subject === "airport:DEN");
    expect(at(50)).toMatchObject({ ruleId: "A3", severity: "alert", headline: "Flights into DEN are being held about 50 minutes before take-off (FAA)." });
    expect(at(20)?.severity).toBe("caution");
    expect(at(10)).toBeUndefined();
  });

  it("departure delays: nothing under 15 minutes, worth a look from 30, important at 60 inside six hours", () => {
    const late = (min: number, max: number, trend: "increasing" | null = null, updatedAt: string | null = null) => status([events("SEA", [event("departure_delay", { delay: delay(min, max, trend), updatedAt })])], "2027-03-10T11:59:00Z");
    const sea = (result: SourceResult<AirportStatusSignal>, now = MORNING) => run(now, result).find((item) => item.subject === "airport:SEA");
    expect(sea(late(5, 12))).toBeUndefined();
    expect(sea(late(30, 45))).toMatchObject({ ruleId: "A4", severity: "caution", headline: "SEA departures are running 30–45 minutes late (FAA).", bucket: { label: "delay 30 to 59" } });
    expect(sea(late(60, 75))).toMatchObject({ severity: "alert", bucket: { label: "delay 60 or more" } });
    // A rising delay counts one band higher inside six hours.
    expect(sea(late(30, 45, "increasing"))).toMatchObject({ severity: "alert", headline: "SEA departures are running 30–45 minutes late, and getting longer (FAA)." });
    // The evening before, more than six hours out, even an hour's delay is only worth a look.
    expect(sea({ ...late(60, 75), fetchedAt: new Date("2027-03-10T03:59:00Z") } as SourceResult<AirportStatusSignal>, EVENING)?.severity).toBe("caution");
  });

  it("a short delay is only mentioned once the FAA's entry has stood for a couple of refreshes", () => {
    const short = (updatedAt: string | null) => status([events("SEA", [event("departure_delay", { delay: delay(16, 25), updatedAt })])], "2027-03-10T11:59:00Z");
    expect(run(MORNING, short("2027-03-10T11:58:30.000Z")).find((item) => item.subject === "airport:SEA")).toBeUndefined();
    expect(run(MORNING, short(null)).find((item) => item.subject === "airport:SEA")).toBeUndefined();
    expect(run(MORNING, short("2027-03-10T11:50:00.000Z")).find((item) => item.subject === "airport:SEA")).toMatchObject({ severity: "caution", bucket: { label: "delay 15 to 29" } });
  });

  it("only counts the delay that runs the flight's way: departures where it leaves, arrivals where it lands", () => {
    const wrongWay = status([events("SEA", [event("arrival_delay", { delay: delay(60, 90) })]), events("MCO", [event("departure_delay", { delay: delay(60, 90) })]), events("DEN", [event("arrival_delay", { delay: delay(45, 60) })])], "2027-03-10T11:59:00Z");
    const items = run(MORNING, wrongWay);
    expect(items.map((item) => item.subject)).toEqual(["airport:DEN"]);
    expect(items[0].headline).toBe("DEN arrivals are running 45 minutes – 1 hour late (FAA).");
  });

  it("makes one item of everything at one airport, the most serious first", () => {
    const both = status([events("SEA", [event("deicing"), event("departure_delay", { delay: delay(45, 60), description: "Departures are running 45 minutes – 1 hour late because of snow and ice.", reason: "snow and ice" })])], "2027-03-10T11:59:00Z");
    const items = run(MORNING, both).filter((item) => item.subject === "airport:SEA");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ ruleId: "A4", severity: "alert", detail: "Because of snow and ice. Something is happening." });
    // De-icing alone is a note.
    const [deicing] = run(MORNING, status([events("SEA", [event("deicing")])], "2027-03-10T11:59:00Z")).filter((item) => item.subject === "airport:SEA");
    expect(deicing).toMatchObject({ ruleId: "A5", severity: "info", headline: "Planes at SEA are being de-iced. Expect a longer wait at the gate (FAA)." });
  });

  it("says 'no delays' once, on the flight's own day, only for a real healthy answer", () => {
    const allClear = status([clear("SEA"), clear("DEN"), clear("MCO"), clear("MSP")], "2027-03-10T11:59:00Z");
    const items = run(MORNING, allClear);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ ruleId: "A6", subject: "airport:clear", severity: "info", headline: "No FAA delays at SEA or MSP as of 3:59 AM.", detail: "The FAA sees airports, not single flights. Your airline has the last word on yours." });
    // The evening before is not the flight's day in Seattle: no reassurance yet.
    expect(run(EVENING, { ...allClear, fetchedAt: new Date("2027-03-10T03:59:00Z") } as typeof allClear)).toEqual([]);
  });

  it("when the feed cannot be read, says so and never says 'no delays'", () => {
    const items = run(MORNING, unanswered("unavailable", new Date("2027-03-10T10:05:00Z")));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      ruleId: "A7",
      subject: "airport:unavailable",
      severity: "info",
      headline: "Airport status is unavailable right now (last checked 2:05 AM).",
      detail: "This says nothing either way about delays. The FAA's own page may still load.",
      action: { label: "Open the FAA's page", href: "https://nasstatus.faa.gov/", external: true },
      source: { stale: true },
    });
    expect(items.some((item) => /no .*delays/i.test(item.headline))).toBe(false);
    expect(run(MORNING, unanswered()).at(0)?.headline).toBe("Airport status is unavailable right now.");
  });

  it("says nothing at all when the signal was not asked for, or the airport is outside the FAA's reach", () => {
    expect(run(MORNING, undefined)).toEqual([]);
    expect(run(MORNING, null)).toEqual([]);
    const abroad = status([{ state: "unavailable", airport: "SEA", why: "not_covered" }, { state: "unavailable", airport: "DEN", why: "not_covered" }, { state: "unavailable", airport: "MCO", why: "not_covered" }, { state: "unavailable", airport: "MSP", why: "not_covered" }], "2027-03-10T11:59:00Z");
    expect(run(MORNING, abroad)).toEqual([]);
  });

  it("is one level less sure on a copy that could not be refreshed for three minutes", () => {
    const stale = status([events("SEA", [event("closure")])], "2027-03-10T11:50:00Z", true);
    expect(run(MORNING, stale).find((item) => item.subject === "airport:SEA")).toMatchObject({ severity: "caution", source: { stale: true } });
  });

  it("uses the back-up feed's own clock text when that is all there is", () => {
    const xml = status([events("DEN", [event("ground_stop", { endsAtLocalText: "7:45 pm MST" })])], "2027-03-10T11:59:00Z");
    expect(run(MORNING, xml).find((item) => item.subject === "airport:DEN")?.headline).toBe("Flights into DEN are being held until about 7:45 PM MST (FAA).");
  });

  it("never says a flight is late or on time, and keeps to a headline's length", () => {
    const messy = status([events("SEA", [event("departure_delay", { delay: delay(61, 240, "increasing"), reason: "thunderstorms" })]), events("DEN", [event("ground_stop", { endsAt: "2027-03-10T18:45:00.000Z", extensionLikelihood: "medium" })])], "2027-03-10T11:59:00Z");
    for (const item of run(MORNING, messy)) {
      expect(item.headline.length).toBeLessThanOrEqual(110);
      expect(item.headline).not.toMatch(/your flight is|on time|!/i);
      expect(item.headline).toMatch(/\(FAA\)\.$/);
    }
  });
});

describe("check-in", () => {
  const checkIn = (now: string, data = trip().data) => checkInRule(planFacts(data, { now: new Date(now), airports: testAirports }));

  it("opens 24 hours before the organizer's own first flight, and not for a connection or anyone else's flight", () => {
    expect(checkIn("2027-03-09T13:00:00Z")).toEqual([]);
    const items = checkIn("2027-03-09T15:00:00Z");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      ruleId: "A8",
      severity: "info",
      headline: "Check-in is open for AS 300.",
      detail: "It leaves SEA at 6:10 AM tomorrow.",
      why: "For AS 300, leaving SEA at 6:10 AM",
      action: { label: "Open your flights", external: false },
    });
    expect(checkIn(MORNING)[0].detail).toBe("It leaves SEA at 6:10 AM today.");
    // Inside the last hour, and once it has gone, the note is dropped.
    expect(checkIn("2027-03-10T13:30:00Z")).toEqual([]);
  });

  it("is not offered for a flight that is only planned", () => {
    const { data, mine } = trip();
    expect(checkIn(MORNING, { ...data, bookings: [{ ...mine, status: "planned" }] })).toEqual([]);
  });
});

describe("when to leave for the airport", () => {
  const leave = (now: string, data = trip().data) => leaveByRule(planFacts(data, { now: new Date(now), airports: testAirports }));

  it("works back from the flight: two hours at the airport, the drive, five minutes to spare", () => {
    const [item] = leave(EVENING);
    // Seattle to SEA is about 18 km in a straight line: the estimate is 40 minutes.
    expect(item).toMatchObject({
      ruleId: "A9",
      severity: "info",
      headline: "Leave by about 3:25 AM for your 6:10 AM flight.",
      detail: "Leave by about 3:25 AM: 6:10 AM flight, 2 hours at the airport, 40 minutes' drive, 5 minutes to spare. The drive is an estimate from the distance.",
      why: "For AS 300, leaving SEA at 6:10 AM",
      action: { label: "Directions in Google Maps", external: true },
      bucket: { rank: 1 },
    });
    expect(item.when).toBe("2027-03-10T11:25:00.000Z");
  });

  it("is worth a look once leaving is under 90 minutes away, and gone once the flight has left", () => {
    const [soon] = leave("2027-03-10T10:30:00Z");
    expect(soon).toMatchObject({ severity: "caution", bucket: { rank: 2 } });
    expect(leave("2027-03-10T14:30:00Z")).toEqual([]);
    expect(leave("2027-03-08T12:00:00Z")).toEqual([]);
  });

  it("adds time at the airport on a busy flying day, and for a flight abroad", () => {
    // The Sunday after Thanksgiving 2027: a severe flying day, three hours at the airport.
    const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2027-11-24", endDate: "2027-11-28" });
    const party = makeParty(plan.id, "Us", { origin: SEATTLE });
    const lydia = makePerson(party, "Lydia", { role: "organizer" });
    const out = makeBooking(plan.id, "flight", { segments: [seg("AS 9", "SEA", "2027-11-28T15:00", "MCO", "2027-11-28T23:30")] }, { personIds: [lydia.id] });
    const [item] = leave("2027-11-28T08:00:00Z", makePlanData({ plan: { ...plan, startDate: "2027-11-28", endDate: "2027-12-02" }, parties: [party], people: [lydia], bookings: [out] }));
    expect(item.detail).toContain("3 hours at the airport");
    // The drive falls inside the hours the roads are worst (11 AM to 8 PM), so it is stretched.
    expect(item.detail).toMatch(/drive \(40 minutes on a normal day\)/);

    const abroad = makeBooking(plan.id, "flight", { segments: [seg("BA 48", "SEA", "2027-03-10T18:00", "LHR", "2027-03-11T11:30")] }, { personIds: [lydia.id] });
    const [far] = leave("2027-03-10T12:00:00Z", makePlanData({ plan: { ...plan, startDate: "2027-03-11", endDate: "2027-03-15" }, parties: [party], people: [lydia], bookings: [abroad] }));
    expect(far.detail).toContain("3 hours at the airport");
  });

  it("says nothing when it cannot place the start or the airport, or the start is nowhere near", () => {
    const { data, plan, mine } = trip();
    // No airport lookup: no coordinates, no estimate.
    expect(leaveByRule(planFacts(data, { now: new Date(EVENING) }))).toEqual([]);
    // The household's home is on the other side of the country from the airport they leave from.
    const farParty = makeParty(plan.id, "Far", { origin: ORLANDO });
    const person = makePerson(farParty, "Lydia", { role: "organizer" });
    expect(leave(EVENING, makePlanData({ plan, parties: [farParty], people: [person], bookings: [{ ...mine, personIds: [person.id] }] }))).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { AIRPORTS, hartley, makeArrival, makeBooking, makeParty, makePerson, makePlan, NOW, planData } from "./fixtures/plan";
import { suggestNextSteps, type NextStepOptions } from "./next-steps";
import { proposeSearch } from "./propose";

// Finding F8: an arrival she typed in for another household under Who's coming was called
// hers ("You land at DLH…", "Your flight home leaves…"). It names the household, and a step
// says whether it is about her own travel so a tool's screen can keep to those.

const opts: NextStepOptions = { airport: (iata) => AIRPORTS[iata], homeAirportIata: "ORD" };
const DULUTH = { kind: "city" as const, name: "Duluth", region: "MN", countryCode: "US", lat: 46.78, lon: -92.1, tz: "America/Chicago" };
const DLH = { kind: "airport" as const, name: "Duluth International Airport", iata: "DLH", locality: "Duluth", region: "MN", countryCode: "US", lat: 46.84, lon: -92.19, tz: "America/Chicago" };

function duluth() {
  const mine = makeParty({ id: "obrien", name: "O'Brien household", sortOrder: 0 });
  const theirs = makeParty({ id: "alvarez", name: "Álvarez household", sortOrder: 1 });
  const zoe = makePerson({ id: "zoe", name: "Zoë O'Brien", partyId: "obrien", role: "organizer" });
  const paul = makePerson({ id: "paul", name: "Paul Álvarez", partyId: "alvarez" });
  const renee = makePerson({ id: "renee", name: "Renée Álvarez", partyId: "alvarez" });
  // Her own flights: lands 11:18 AM on the 19th, leaves 12:05 PM on the 24th.
  const flights = makeBooking("flight", {
    id: "f-own",
    status: "booked",
    title: "UA 5342 ORD to DLH",
    personIds: ["zoe"],
    details: {
      tripType: "round_trip",
      segments: [
        { airlineIata: "UA", flightNumber: "5342", originIata: "ORD", destinationIata: "DLH", departsAt: "2026-12-19T15:42:00Z", originTz: "America/Chicago", arrivesAt: "2026-12-19T17:18:00Z", destinationTz: "America/Chicago" },
        { airlineIata: "UA", flightNumber: "5347", originIata: "DLH", destinationIata: "ORD", departsAt: "2026-12-24T18:05:00Z", originTz: "America/Chicago", arrivesAt: "2026-12-24T19:44:00Z", destinationTz: "America/Chicago" },
      ],
    },
  });
  // The Álvarez household's arrival and trip home, typed in under Who's coming: nobody ticked.
  const theirIn = makeArrival({ id: "a-in", partyId: "alvarez", direction: "arrival", mode: "flight", carrier: "DL", number: "4821", toPlace: DLH, scheduledAt: new Date("2026-12-19T21:40:00Z"), tz: "America/Chicago" });
  const theirOut = makeArrival({ id: "a-out", partyId: "alvarez", direction: "departure", mode: "flight", carrier: "DL", number: "4822", toPlace: DLH, scheduledAt: new Date("2026-12-24T13:15:00Z"), tz: "America/Chicago" });
  return planData({
    plan: makePlan({ title: "Grandma June's 80th", destination: DULUTH, origin: { kind: "home", name: "Chicago", tz: "America/Chicago", iata: "ORD" }, startDate: "2026-12-19", endDate: "2026-12-24", tz: "America/Chicago", expectedPeople: 3 }),
    parties: [mine, theirs],
    people: [zoe, paul, renee],
    bookings: [flights],
    arrivals: [theirIn, theirOut],
  });
}

describe("another household's flights are never called hers", () => {
  const data = duluth();
  const steps = suggestNextSteps(data, NOW, opts);
  const rides = steps.filter((step) => step.bookingKind === "ride");

  it("names the household for an arrival she typed in for them", () => {
    const theirs = rides.filter((step) => step.own === false).map((step) => step.sentence);
    expect(theirs).toEqual([
      "The Álvarez household lands at DLH on Sat Dec 19 at 3:40 PM. Plan a ride for 4:10 PM.",
      expect.stringMatching(/^The Álvarez household flies home from DLH on Thu Dec 24 at 7:15 AM\. Plan a ride to the airport for /),
    ]);
    for (const sentence of theirs) expect(sentence).not.toMatch(/\bYou\b|\bYour\b/);
  });

  it("keeps 'you' for her own landing and her own flight home, and marks them as hers", () => {
    const hers = rides.filter((step) => step.own === true).map((step) => step.sentence);
    expect(hers[0]).toBe("You land at DLH on Sat Dec 19 at 11:18 AM. Plan a ride for 11:50 AM.");
    expect(hers[1]).toMatch(/^Your flight home leaves DLH on Thu Dec 24 at 12:05 PM\./);
  });

  it("says 'they land' in the ride's own reason for them", () => {
    const proposals = proposeSearch("ride", { data, now: NOW, home: data.plan.origin, airport: (iata) => AIRPORTS[iata] });
    const their = proposals.find((proposal) => proposal.key === "ride:arrival:a-in");
    const own = proposals.find((proposal) => proposal.key.startsWith("ride:arrival:f-own"));
    expect(their?.fields.find((field) => field.key === "pickup")?.because).toBe("30 minutes after they land");
    expect(own?.fields.find((field) => field.key === "pickup")?.because).toBe("30 minutes after you land");
  });

  it("marks check-in as hers only for a flight she is on", () => {
    const withTheirs = { ...data, bookings: [...data.bookings, makeBooking("flight", { id: "f-theirs", status: "booked", title: "DL 4821", personIds: ["paul", "renee"], details: { tripType: "one_way", segments: [{ airlineIata: "DL", flightNumber: "4821", originIata: "ORD", destinationIata: "DLH", departsAt: "2026-12-19T20:00:00Z", originTz: "America/Chicago", arrivesAt: "2026-12-19T21:40:00Z", destinationTz: "America/Chicago" }] } })] };
    const checkIns = suggestNextSteps(withTheirs, NOW, opts).filter((step) => step.ruleKey.startsWith("flight:check-in"));
    expect(checkIns.map((step) => [step.bookingId, step.own])).toEqual(expect.arrayContaining([["f-own", true], ["f-theirs", false]]));
  });

  it("the example's own household is still 'you'", () => {
    const example = suggestNextSteps(hartley(), NOW, { airport: (iata) => AIRPORTS[iata], homeAirportIata: "SEA" });
    expect(example.find((step) => step.ruleKey === "ride:arrival:a-sea-in")).toMatchObject({ own: true, sentence: expect.stringMatching(/^You land at MCO/) });
    expect(example.find((step) => step.ruleKey === "ride:arrival:a-pdx-in")).toMatchObject({ own: false, sentence: expect.stringMatching(/^The Portland Hartleys land at MCO/) });
  });
});

describe("the car's reasons say the gap that was really used (finding F32)", () => {
  it("12:30 PM after an 11:18 AM landing is about 1 hour 10 minutes, not 45", () => {
    const data = duluth();
    const [car] = proposeSearch("car", { data, now: NOW, home: data.plan.origin, airport: (iata) => (iata === "DLH" ? DLH : AIRPORTS[iata]) });
    expect(car.query.pickupTime).toBe("12:30");
    expect(car.fields.find((field) => field.key === "pickup")?.because).toBe("about 1 hour 10 minutes after you land at 11:18 AM");
    // 12:05 PM flight home, less two and a half hours, is 9:35: on the half hour that is 9:30.
    expect(car.query.returnTime).toBe("09:30");
    expect(car.fields.find((field) => field.key === "return")?.because).toBe("about 2 hours 35 minutes before your 12:05 PM flight");
  });
});

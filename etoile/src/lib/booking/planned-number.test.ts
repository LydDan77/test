import { describe, expect, it } from "vitest";
import { headCount, unnamedPeople } from "./context";
import { AIRPORTS, contextFor, makeBooking, makeParty, makePerson, makePlan, planData } from "./fixtures/plan";
import { handoffLinks, proposalForBooking } from "./links";
import { proposeSearch } from "./propose";
import type { Proposal } from "./types";

// Finding P1: a plan made for six with only her own name on the list was searched for one.
// The people she planned for and has not named yet count for seats, beds and dinner.

const SEATTLE_CITY = { kind: "city" as const, name: "Seattle", region: "WA", countryCode: "US", lat: 47.6062, lon: -122.3321, tz: "America/Los_Angeles" };
const CHICAGO = { kind: "home" as const, name: "Chicago", region: "IL", countryCode: "US", lat: 41.88, lon: -87.63, tz: "America/Chicago", iata: "ORD" };

function sixWithOneName() {
  return planData({
    plan: makePlan({ template: "trip", title: "Trip to Seattle", destination: SEATTLE_CITY, origin: CHICAGO, startDate: "2027-01-14", endDate: "2027-01-18", tz: "America/Los_Angeles", expectedPeople: 6 }),
    parties: [makeParty({ id: "mine", name: "Dana" })],
    people: [makePerson({ id: "dana", name: "Dana Reyes", partyId: "mine", role: "organizer" })],
    arrivals: [],
    bookings: [],
    tasks: [],
    handoffs: [],
  });
}

const ctxOf = (data: ReturnType<typeof planData>) => ({ ...contextFor(data), nearestAirport: (place: { name: string }) => (place.name === "Seattle" ? "SEA" : place.name === "Chicago" ? "ORD" : null), airport: (iata: string) => AIRPORTS[iata] ?? null });
const fieldOf = (proposal: Proposal, key: string) => proposal.fields.find((field) => field.key === key);

describe("the number she planned for", () => {
  it("counts the people who are not named yet, each as an adult", () => {
    const data = sixWithOneName();
    expect(unnamedPeople(data)).toBe(5);
    expect(headCount(data.people, 5)).toMatchObject({ total: 6, adults: 6, children: 0, infants: 0, agesKnown: true });
    // Only these: a household on its own flight is not padded out.
    expect(headCount(data.people)).toMatchObject({ total: 1, adults: 1 });
    // Somebody who said no is still a name on the list: nobody is "unnamed" because of them.
    const full = planData({ plan: makePlan({ expectedPeople: 2 }), parties: [makeParty({ id: "p", name: "P" })], people: [makePerson({ id: "a", name: "A", partyId: "p", role: "organizer" }), makePerson({ id: "b", name: "B", partyId: "p", rsvpStatus: "no" })] });
    expect(unnamedPeople(full)).toBe(0);
  });

  it("searches flights, a stay, a car and dinner for six", () => {
    const ctx = ctxOf(sixWithOneName());
    const [flight] = proposeSearch("flight", ctx);
    expect(flight.query).toMatchObject({ adults: 6, children: 0, infants: 0 });
    expect(flight.personIds).toEqual(["dana"]);
    expect(fieldOf(flight, "travelers")).toMatchObject({ display: "6 adults", because: "you planned for 6: 5 not named yet" });

    const [stay] = proposeSearch("lodging", ctx);
    expect(stay.query).toMatchObject({ adults: 6, lodgingType: "rental", rooms: 1 });
    expect(fieldOf(stay, "guests")).toMatchObject({ display: "6 adults", because: "you planned for 6: 5 not named yet" });

    const [car] = proposeSearch("car", ctx);
    expect(car.query.seats).toBe(6);
    expect(fieldOf(car, "seats")).toMatchObject({ display: "6 seats", because: "you planned for 6: 5 not named yet" });

    const [dinner] = proposeSearch("meal", ctx);
    expect(dinner.query.headcount).toBe(6);
  });

  it("gives hotel rooms to the unnamed too: two adults to a room", () => {
    const data = sixWithOneName();
    data.plan.expectedPeople = 4;
    const [stay] = proposeSearch("lodging", ctxOf(data));
    expect(stay.query).toMatchObject({ adults: 4, lodgingType: "hotel", rooms: 2 });
  });

  it("carries six in every seller's link", () => {
    const ctx = ctxOf(sixWithOneName());
    const [flight] = proposeSearch("flight", ctx);
    const flightLinks = handoffLinks(flight, ctx).map((link) => link.url);
    expect(flightLinks.some((url) => /NumAdult=6/.test(url))).toBe(true);
    expect(flightLinks.every((url) => !/NumAdult=1\b|adultsv2=1\b/.test(url))).toBe(true);
    const [stay] = proposeSearch("lodging", ctx);
    const stayLinks = handoffLinks(stay, ctx).map((link) => link.url);
    expect(stayLinks.some((url) => /adults=6/.test(url))).toBe(true);
    expect(stayLinks.every((url) => !/adults=1\b/.test(url))).toBe(true);
  });

  it("keeps the six once the search is a booking row with her name on it", () => {
    const data = sixWithOneName();
    data.bookings = [makeBooking("flight", { id: "f1", status: "planned", personIds: ["dana"] }), makeBooking("lodging", { id: "s1", status: "planned", personIds: ["dana"] })];
    const ctx = ctxOf(data);
    expect(proposalForBooking(data.bookings[0], ctx)?.query).toMatchObject({ adults: 6 });
    expect(proposalForBooking(data.bookings[1], ctx)?.query).toMatchObject({ adults: 6 });
  });

  it("does not pad out a plan whose list is as long as its number", () => {
    const data = sixWithOneName();
    data.plan.expectedPeople = 1;
    const ctx = ctxOf(data);
    expect(proposeSearch("flight", ctx)[0].query.adults).toBe(1);
    expect(proposeSearch("car", ctx)[0].query.seats).toBe(1);
  });

  it("writes an airport she chose by name, with its code", () => {
    const data = sixWithOneName();
    data.plan.origin = { kind: "home", name: "Nowhere", tz: "America/Chicago" };
    data.bookings = [makeBooking("flight", { id: "f1", status: "planned", personIds: ["dana"], details: { search: { originIata: "ORD", adults: 1, children: 0, infants: 0 } } })];
    const proposal = proposalForBooking(data.bookings[0], ctxOf(data));
    expect(proposal?.fields.find((field) => field.key === "from")?.display).toBe("O'Hare International Airport (ORD)");
    expect(proposal?.missing.some((line) => /don't know which airport/.test(line))).toBe(false);
  });
});

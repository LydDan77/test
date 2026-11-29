import { describe, expect, it } from "vitest";
import type { Booking } from "@/db/schema";
import { emptyBookingDetails, type PlaceRef } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import { bookingsOutOfStep } from "./out-of-step";

// What no longer fits after a plan's dates or place were moved (findings F13, T6, P18).

const MT = "America/Denver";
const denver: PlaceRef = { kind: "city", name: "Denver", region: "Colorado", countryCode: "US", lat: 39.73915, lon: -104.9847, tz: MT };
const honolulu: PlaceRef = { kind: "city", name: "Honolulu", region: "Hawaii", countryCode: "US", lat: 21.30694, lon: -157.85833, tz: "Pacific/Honolulu" };
const curtis: PlaceRef = { kind: "lodging", name: "The Curtis Denver", locality: "Denver", region: "Colorado", countryCode: "US", lat: 39.7453, lon: -104.9963, tz: MT };

let made = 0;
function booking(kind: Booking["kind"], more: Omit<Partial<Booking>, "details"> & { details?: Record<string, unknown> } = {}): Booking {
  made += 1;
  const { details, ...rest } = more;
  return {
    id: `booking${made}`,
    planId: "plan",
    kind,
    status: "booked",
    title: kind,
    startsAt: null,
    endsAt: null,
    startTz: MT,
    endTz: MT,
    ...rest,
    details: { ...emptyBookingDetails(kind), ...details },
  } as unknown as Booking;
}

const flights = (out: string, back: string) =>
  booking("flight", {
    startsAt: new Date(`${out}T15:00:00Z`),
    endsAt: new Date(`${back}T23:00:00Z`),
    details: {
      segments: [
        { airlineIata: "UA", flightNumber: "1", originIata: "ORD", originTz: "America/Chicago", departsAt: `${out}T15:00:00Z`, destinationIata: "DEN", destinationTz: MT, arrivesAt: `${out}T17:30:00Z` },
        { airlineIata: "UA", flightNumber: "2", originIata: "DEN", originTz: MT, departsAt: `${back}T20:00:00Z`, destinationIata: "ORD", destinationTz: "America/Chicago", arrivesAt: `${back}T23:00:00Z` },
      ],
    },
  });
const hotel = (checkInDate: string, checkOutDate: string, place: PlaceRef = curtis) => booking("lodging", { details: { propertyName: place.name, place, checkInDate, checkOutDate } });
const car = (from: string, to: string) => booking("car", { startsAt: new Date(`${from}T18:00:00Z`), endsAt: new Date(`${to}T18:00:00Z`) });

function plan(startDate: string | null, endDate: string | null, bookings: Booking[], destination: PlaceRef | null = denver): Pick<PlanData, "plan" | "bookings"> {
  return { plan: { id: "plan", startDate, endDate, tz: destination?.tz ?? MT, destination } as PlanData["plan"], bookings };
}

describe("bookings out of step with the plan", () => {
  it("finds nothing while everything booked sits inside the plan, give or take a day", () => {
    expect(bookingsOutOfStep(plan("2027-03-10", "2027-03-14", [flights("2027-03-10", "2027-03-14"), hotel("2027-03-10", "2027-03-14"), car("2027-03-10", "2027-03-14")]))).toEqual([]);
    // Flying in the night before and home the morning after is still this trip.
    expect(bookingsOutOfStep(plan("2027-03-10", "2027-03-14", [flights("2027-03-09", "2027-03-15"), hotel("2027-03-09", "2027-03-15")]))).toEqual([]);
    // Two stays, one after the other, each inside the plan.
    expect(bookingsOutOfStep(plan("2027-03-10", "2027-03-14", [hotel("2027-03-10", "2027-03-12"), hotel("2027-03-12", "2027-03-14")]))).toEqual([]);
    // A plan with no dates, or with nothing booked, has nothing to disagree with.
    expect(bookingsOutOfStep(plan(null, null, [flights("2027-03-10", "2027-03-14")]))).toEqual([]);
    expect(bookingsOutOfStep(plan("2027-03-10", "2027-03-14", []))).toEqual([]);
  });

  it("the trip and work review's case: Denver, Mar 10 to 14, moved to Mar 13 to 17 (finding T6)", () => {
    const moved = bookingsOutOfStep(plan("2027-03-13", "2027-03-17", [flights("2027-03-10", "2027-03-13"), hotel("2027-03-10", "2027-03-14")]));
    expect(moved.map((entry) => [entry.tool, entry.why, entry.sentence, entry.detail, entry.actionLabel])).toEqual([
      ["flights", "dates", "Your flights are for Mar 10–13, outside the trip’s dates.", "The trip is Mar 13–17 now. Change the flights, or put the trip’s dates back.", "Look at the flights"],
      ["stay", "dates", "Your stay is for Mar 10–14, outside the trip’s dates.", "The trip is Mar 13–17 now. Change the stay, or put the trip’s dates back.", "Look at the stay"],
    ]);
    expect(moved.every((entry) => entry.bookingIds.length === 1)).toBe(true);
  });

  it("the family review's case: everything booked for Dec 19 to 24, the trip moved to Dec 26 to 31 (finding F13)", () => {
    const moved = bookingsOutOfStep(plan("2026-12-26", "2026-12-31", [flights("2026-12-19", "2026-12-24"), hotel("2026-12-19", "2026-12-24"), car("2026-12-19", "2026-12-24")]));
    expect(moved.map((entry) => entry.tool)).toEqual(["flights", "stay", "car"]);
    expect(moved[2].sentence).toBe("Your car is for Dec 19–24, outside the trip’s dates.");
  });

  it("counts several bookings of one tool as one thing, and only the ones with a confirmation", () => {
    const several = bookingsOutOfStep(plan("2027-03-13", "2027-03-17", [flights("2027-03-10", "2027-03-13"), flights("2027-03-09", "2027-03-12"), flights("2027-03-13", "2027-03-17")]));
    expect(several).toHaveLength(1);
    expect(several[0]).toMatchObject({ tool: "flights", sentence: "2 flight bookings are outside the trip’s dates." });
    expect(several[0].bookingIds).toHaveLength(2);
    // A search she has not finished, or a booking she cancelled, is not looked at.
    const loose = [booking("lodging", { status: "planned", details: { checkInDate: "2027-01-01", checkOutDate: "2027-01-05" } }), booking("lodging", { status: "cancelled", details: { checkInDate: "2027-01-01", checkOutDate: "2027-01-05" } })];
    expect(bookingsOutOfStep(plan("2027-03-13", "2027-03-17", loose))).toEqual([]);
  });

  it("the place: a stay in the old town, and flights that no longer go there (finding T6)", () => {
    const moved = bookingsOutOfStep(plan("2027-03-10", "2027-03-14", [flights("2027-03-10", "2027-03-14"), hotel("2027-03-10", "2027-03-14")], honolulu));
    expect(moved.map((entry) => [entry.tool, entry.why, entry.sentence, entry.detail])).toEqual([
      ["flights", "place", "Your flights don’t go to Honolulu, Hawaii.", "They were booked before the trip’s place changed. Change the flights, or put the place back."],
      ["stay", "place", "Your stay is in Denver, Colorado, not Honolulu, Hawaii.", "It was booked before the trip’s place changed. Change the stay, or put the place back."],
    ]);
    // A place typed by hand has nothing to measure from: nothing is claimed about it.
    expect(bookingsOutOfStep(plan("2027-03-10", "2027-03-14", [hotel("2027-03-10", "2027-03-14")], { kind: "venue", name: "Grandma’s lake house", tz: MT }))).toEqual([]);
    // A stay an hour out of town is still this trip.
    const boulder: PlaceRef = { ...curtis, name: "Boulder inn", locality: "Boulder", lat: 40.01499, lon: -105.27055 };
    expect(bookingsOutOfStep(plan("2027-03-10", "2027-03-14", [hotel("2027-03-10", "2027-03-14", boulder)]))).toEqual([]);
  });
});

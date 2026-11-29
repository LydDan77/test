// What no longer fits after a plan's dates or its place were moved (findings F13, T6 and P18).
//
// Changing a trip's dates moves what the app worked out (book-by dates, to-do dates), and her
// own schedule if she asks. It never moves a booking: a flight is on the day it was booked for.
// So after a move, a flight, a stay or a car can be left booked for days the trip no longer
// has, or for a place it is no longer in. Those must not go on reading as settled:
//
//   const off = bookingsOutOfStep(data);
//   off[0]   // { tool: "flights", sentence: "Your flights are for Mar 10–13, outside the trip’s dates.",
//            //   detail: "The trip is Mar 13–17 now. Change the flights, or put the trip’s dates back.",
//            //   actionLabel: "Look at the flights", bookingIds: […] }
//
// The plan view turns each into a thing left (its tile stops showing a tick, its star goes
// hollow) until the booking and the trip agree again: she changes the booking, or the dates.
//
// A day either side is not a mismatch: people fly in the night before and leave the morning
// after. Only bookings with a confirmation on record are looked at; a search she has not
// finished is worked out from the plan's own dates anyway.
//
// Pure: plan rows in, words out. No database, no clock.

import type { Booking } from "@/db/schema";
import { isSettled } from "@/lib/people/shared";
import { airportByIata, distanceKm } from "@/lib/places";
import { placeShortLabel } from "@/lib/places/labels";
import type { PlanData } from "@/lib/plan-data";
import { addDays, formatDateRange, localDateOf, type LocalDate } from "@/lib/time";

export type OutOfStepTool = "flights" | "stay" | "car";

export type OutOfStep = {
  tool: OutOfStepTool;
  /** Which of the two no longer fits: the days, or the place. */
  why: "dates" | "place";
  /** "Your flights are for Mar 10–13, outside the trip’s dates." */
  sentence: string;
  /** "The trip is Mar 13–17 now. Change the flights, or put the trip’s dates back." */
  detail: string;
  /** "Look at the flights" */
  actionLabel: string;
  /** The bookings it is about, the earliest first. */
  bookingIds: string[];
};

/** Days of grace either side of the plan: the night before, the morning after. */
const GRACE_DAYS = 1;
/** A stay this far from the plan's place is in another town. */
const STAY_FAR_KM = 250;
/** No flight of the booking comes this near the plan's place: it goes somewhere else. */
const FLIGHT_FAR_KM = 400;

const KIND_OF_TOOL = { flights: "flight", stay: "lodging", car: "car" } as const;
const WORDS: Record<OutOfStepTool, { one: string; many: (count: number) => string; it: string; button: string }> = {
  flights: { one: "Your flights are", many: (count) => `${count} flight bookings are`, it: "the flights", button: "Look at the flights" },
  stay: { one: "Your stay is", many: (count) => `${count} stays are`, it: "the stay", button: "Look at the stay" },
  car: { one: "Your car is", many: (count) => `${count} cars are`, it: "the car", button: "Look at the car" },
};

type Span = { start: LocalDate; end: LocalDate };

/** The days a booking covers, at its own places. Null when it has no dates on record. */
function spanOf(booking: Booking, planTz: string): Span | null {
  const details = booking.details;
  if (details.kind === "lodging" && details.checkInDate) return { start: details.checkInDate, end: details.checkOutDate ?? details.checkInDate };
  if (!booking.startsAt) return null;
  const start = localDateOf(booking.startsAt, booking.startTz ?? planTz);
  const end = booking.endsAt ? localDateOf(booking.endsAt, booking.endTz ?? booking.startTz ?? planTz) : start;
  return { start, end: end < start ? start : end };
}

/** How far a booking is from the plan's place, in km. Null when either has no place to measure from. */
function distanceFromPlan(booking: Booking, destination: { lat?: number; lon?: number } | null): number | null {
  if (!destination || destination.lat === undefined || destination.lon === undefined) return null;
  const { lat, lon } = destination;
  const details = booking.details;
  if (details.kind === "lodging") {
    const place = details.place;
    return place && place.lat !== undefined && place.lon !== undefined ? distanceKm(lat, lon, place.lat, place.lon) : null;
  }
  if (details.kind === "flight") {
    // The nearest any of its flights comes: a round trip touches the place twice, a one-way once.
    const near: number[] = [];
    for (const segment of details.segments) {
      for (const code of [segment.originIata, segment.destinationIata]) {
        const airport = airportByIata(code);
        if (airport) near.push(distanceKm(lat, lon, airport.lat, airport.lon));
      }
    }
    return near.length > 0 ? Math.min(...near) : null;
  }
  return null;
}

/**
 * The booked flights, stays and cars that no longer fit the plan's dates or its place, one
 * entry per tool, in the tools' order. Empty for a plan without dates, and whenever
 * everything booked sits inside the plan (give or take a day).
 */
export function bookingsOutOfStep(data: Pick<PlanData, "plan" | "bookings">): OutOfStep[] {
  const { plan } = data;
  const found: OutOfStep[] = [];
  const first = plan.startDate;
  const last = plan.endDate ?? plan.startDate;
  const there = plan.destination ? placeShortLabel(plan.destination) : null;

  for (const tool of ["flights", "stay", "car"] as const) {
    const bookings = data.bookings.filter((booking) => booking.kind === KIND_OF_TOOL[tool] && isSettled(booking));
    const words = WORDS[tool];

    // The days.
    if (first && last) {
      const earliest = addDays(first, -GRACE_DAYS);
      const latest = addDays(last, GRACE_DAYS);
      const off = bookings
        .map((booking) => ({ booking, span: spanOf(booking, plan.tz) }))
        .filter((entry): entry is { booking: Booking; span: Span } => entry.span !== null && (entry.span.start < earliest || entry.span.end > latest))
        .sort((a, b) => a.span.start.localeCompare(b.span.start));
      if (off.length > 0) {
        const range = formatDateRange(off[0].span.start, off[0].span.end);
        found.push({
          tool,
          why: "dates",
          sentence: off.length === 1 ? `${words.one} for ${range}, outside the trip’s dates.` : `${words.many(off.length)} outside the trip’s dates.`,
          detail: `The trip is ${formatDateRange(first, last)} now. Change ${words.it}, or put the trip’s dates back.`,
          actionLabel: words.button,
          bookingIds: off.map((entry) => entry.booking.id),
        });
        continue;
      }
    }

    // The place.
    if (tool === "car" || !there) continue;
    const limit = tool === "stay" ? STAY_FAR_KM : FLIGHT_FAR_KM;
    const far = bookings.filter((booking) => {
      const km = distanceFromPlan(booking, plan.destination);
      return km !== null && km > limit;
    });
    if (far.length === 0) continue;
    const details = far[0].details;
    // The town a stay is in, not the name over its door: "Denver, Colorado".
    const where = details.kind === "lodging" && details.place ? [details.place.locality ?? details.place.name, details.place.region].filter(Boolean).join(", ") : null;
    found.push({
      tool,
      why: "place",
      sentence: tool === "stay" ? (where ? `Your stay is in ${where}, not ${there}.` : `Your stay is not in ${there}.`) : `Your flights don’t go to ${there}.`,
      detail: `It was booked before the trip’s place changed. Change ${words.it}, or put the place back.`.replace(/^It was/, tool === "flights" ? "They were" : "It was"),
      actionLabel: words.button,
      bookingIds: far.map((booking) => booking.id),
    });
  }
  return found;
}

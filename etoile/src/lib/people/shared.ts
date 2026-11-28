// Small readers over plan rows that several pieces of the plan logic need: who is expected,
// which bookings still count, and how to read a flight booking's two ends. Pure.
//
// Only `import type` from the database schema here, so these modules stay free of the
// database driver and can run anywhere (server, browser, tests).

import type { Arrival, Booking, Party, Person, Plan } from "@/db/schema";
import type { BookingDetailsOf, BookingKind, BookingStatus, FlightDetails, FlightSegment, ZonedInstant } from "@/lib/domain";
import { addDays, offsetMinutes, utcToZoned, zonedToUtc, type LocalDate } from "@/lib/time";

// --- people -----------------------------------------------------------------------------------

/**
 * True for everyone the plan still expects: anyone who has not said no. People who have not
 * replied yet (or have not been asked) are planned for until they decline.
 */
export function isExpected(person: Pick<Person, "rsvpStatus">): boolean {
  return person.rsvpStatus !== "no";
}

/** True once a person has answered: yes, no or maybe. */
export function hasReplied(person: Pick<Person, "rsvpStatus">): boolean {
  return person.rsvpStatus === "yes" || person.rsvpStatus === "no" || person.rsvpStatus === "maybe";
}

// --- bookings ---------------------------------------------------------------------------------

/** A booking that is part of the plan: anything except cancelled and "not needed". */
export function counts(booking: Pick<Booking, "status">): boolean {
  return booking.status !== "cancelled" && booking.status !== "not_needed";
}

/** A booking with a confirmation on record: "Booked", or its time has passed. */
export function isSettled(booking: Pick<Booking, "status">): boolean {
  return booking.status === "booked" || booking.status === "done";
}

/**
 * A booking far enough along to have a place on the schedule: planned, still looking, booked or
 * done. "Needs you" bookings have no details yet.
 */
export function isUnderway(booking: Pick<Booking, "status">): boolean {
  return booking.status === "planned" || booking.status === "looking" || isSettled(booking);
}

/**
 * Partial credit for a booking's state (product spec 11.2): needed 0, planned 0.25, looking 0.5,
 * booked or done 1. Null for a booking that no longer counts (cancelled, not needed).
 */
export function statusCredit(status: BookingStatus): number | null {
  switch (status) {
    case "needed":
      return 0;
    case "planned":
      return 0.25;
    case "looking":
      return 0.5;
    case "booked":
    case "done":
      return 1;
    case "cancelled":
    case "not_needed":
      return null;
  }
}

/** The booking's details when it is of `kind`, otherwise null. */
export function detailsOf<K extends BookingKind>(booking: Pick<Booking, "details">, kind: K): BookingDetailsOf<K> | null {
  return booking.details.kind === kind ? (booking.details as BookingDetailsOf<K>) : null;
}

/** What to call a place to stay: the property's name, else the place, the vendor or the booking's title. */
export function stayName(booking: Pick<Booking, "details" | "vendorName" | "title">): string {
  const details = detailsOf(booking, "lodging");
  return details?.propertyName ?? details?.place?.name ?? booking.vendorName ?? booking.title;
}

// --- the rental car as the ride ----------------------------------------------------------------

const RENTAL_PICKUP_BEFORE_MS = 1 * 3_600_000;
const RENTAL_PICKUP_AFTER_MS = 6 * 3_600_000;
const RENTAL_RETURN_BEFORE_MS = 8 * 3_600_000;

/**
 * Whose car a rental is: the people named on it (riders and drivers). A car that names nobody
 * is everyone's in a plan with one household, and the organizer's household's otherwise (the
 * choice the Car tool makes when it proposes one). Null means anyone: no organizer to go by.
 */
export function carPeopleIds(
  booking: Pick<Booking, "personIds" | "details">,
  data: { people: readonly Pick<Person, "id" | "partyId" | "role">[]; parties: readonly unknown[] },
): string[] | null {
  const drivers = booking.details.kind === "car" ? booking.details.driverPersonIds : [];
  const named = [...new Set([...drivers, ...booking.personIds])];
  if (named.length > 0) return named;
  if (data.parties.length <= 1) return null;
  const organizer = data.people.find((person) => person.role === "organizer");
  return organizer ? data.people.filter((person) => person.partyId === organizer.partyId).map((person) => person.id) : null;
}

/**
 * The rental car that is these people's ride at an airport: a car that is planned or booked,
 * picked up at the airport they land at (from an hour before landing to six hours after), or
 * returned at the airport they fly home from in the eight hours before the flight. Null when
 * there is none.
 *
 * The arrivals board, "things left" and the Rides tool all ask here, so a household with a car
 * waiting at the airport is never asked how it is getting from the airport.
 */
export function rentalCarFor(
  data: { bookings: readonly Booking[]; people: readonly Pick<Person, "id" | "partyId" | "role">[]; parties: readonly unknown[] },
  query: { direction: "arrival" | "departure"; iata: string | null | undefined; at: ZonedInstant | null | undefined; personIds: readonly string[] },
): Booking | null {
  if (!query.iata || !query.at) return null;
  const atMs = Date.parse(query.at.at);
  for (const booking of data.bookings) {
    if (booking.details.kind !== "car" || !(booking.status === "planned" || isSettled(booking))) continue;
    const car = booking.details;
    const people = carPeopleIds(booking, data);
    if (people !== null && !query.personIds.some((id) => people.includes(id))) continue;
    if (query.direction === "arrival") {
      if (!car.pickupAt || car.pickupPlace?.iata !== query.iata) continue;
      const gap = Date.parse(car.pickupAt.at) - atMs;
      if (gap >= -RENTAL_PICKUP_BEFORE_MS && gap <= RENTAL_PICKUP_AFTER_MS) return booking;
    } else {
      const where = car.returnPlace ?? car.pickupPlace;
      if (!car.returnAt || where?.iata !== query.iata) continue;
      const gap = atMs - Date.parse(car.returnAt.at);
      if (gap >= 0 && gap <= RENTAL_RETURN_BEFORE_MS) return booking;
    }
  }
  return null;
}

// --- nights ------------------------------------------------------------------------------------

/**
 * Before this hour of the morning a traveler is still in "last night": landing before it needs
 * the room from the night before, and leaving before it does not need the night that just ended.
 */
export const SMALL_HOURS_END = 5;

/** True when the instant falls before 5 AM on the clocks of its own place. */
export function inSmallHours(at: ZonedInstant): boolean {
  return utcToZoned(at.at, at.tz).hour < SMALL_HOURS_END;
}

/**
 * The first night someone who arrives at `at` needs a bed, named by the date it starts on: the
 * day they arrive, or the night before when they land before 5 AM. Also the check-in date to
 * search a stay for.
 */
export function firstNightFor(at: ZonedInstant): LocalDate {
  const local = utcToZoned(at.at, at.tz);
  return local.hour < SMALL_HOURS_END ? addDays(local.date, -1) : local.date;
}

/**
 * The morning after the last night someone who leaves at `at` needs a bed: the day they leave,
 * or the day before when they leave before 5 AM. Also the check-out date to search a stay for.
 * The sleeping plan, the stay search and the next steps all use this one rule.
 */
export function checkOutDayFor(at: ZonedInstant): LocalDate {
  const local = utcToZoned(at.at, at.tz);
  return local.hour < SMALL_HOURS_END ? addDays(local.date, -1) : local.date;
}

// --- flights ----------------------------------------------------------------------------------

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * True when landing on `a` and taking off on `b` is a change of planes: same airport, less than
 * a day apart, and not simply flying straight back to where `a` started (an out-and-back day
 * trip is two journeys, not a connection).
 */
export function isConnection(a: FlightSegment, b: FlightSegment): boolean {
  if (a.destinationIata !== b.originIata) return false;
  if (b.destinationIata === a.originIata) return false;
  const gap = Date.parse(b.departsAt) - Date.parse(a.arrivesAt);
  return gap > -DAY_MS && gap < DAY_MS;
}

/** The index where the journey containing segment `index` begins (walking back through connections). */
export function journeyStart(segments: readonly FlightSegment[], index: number): number {
  let i = index;
  while (i > 0 && isConnection(segments[i - 1], segments[i])) i--;
  return i;
}

/** The index where the journey containing segment `index` ends (walking on through connections). */
export function journeyEnd(segments: readonly FlightSegment[], index: number): number {
  let i = index;
  while (i < segments.length - 1 && isConnection(segments[i], segments[i + 1])) i++;
  return i;
}

/**
 * A flight booking's segments grouped into journeys: a run of flights joined by changes of
 * planes (see isConnection). A flight straight back to where the one before it set out from
 * starts a new journey, so an out-and-back overnight trip is two journeys, not one.
 *
 *   flightJourneys([seaToDen, denToMco, mcoToSea])   // [{ first: 0, last: 1 }, { first: 2, last: 2 }]
 */
export function flightJourneys(segments: readonly FlightSegment[]): Array<{ first: number; last: number }> {
  const journeys: Array<{ first: number; last: number }> = [];
  segments.forEach((segment, index) => {
    if (index > 0 && isConnection(segments[index - 1], segment)) journeys[journeys.length - 1].last = index;
    else journeys.push({ first: index, last: index });
  });
  return journeys;
}

/** Which segment of a flight booking lands at the plan's place, and which one leaves it. */
export type FlightEnds = {
  /** Index of the segment that lands at the plan's place, or null when the booking only goes home. */
  arrival: number | null;
  /** Index of the first segment of the trip home, or null when the booking only goes out. */
  departure: number | null;
};

/**
 * What else a plan knows about where its flights go: the airports at the plan's place and the
 * airports people set out from. Build it with flightClues(data).
 */
export type FlightClues = {
  /** Airport codes at the plan's place: where the plan's other flights land. */
  there?: Iterable<string>;
  /** Airport codes people set out from. */
  home?: Iterable<string>;
};

/** The parts of a plan flightClues() reads. A whole PlanData works. */
export type FlightCluesInput = {
  plan: Pick<Plan, "destination" | "origin">;
  bookings: readonly Pick<Booking, "status" | "details">[];
  parties?: readonly Pick<Party, "origin">[];
  arrivals?: readonly Pick<Arrival, "direction" | "mode" | "status" | "toPlace">[];
};

/**
 * The airports a plan is known to use, read from everything on record: the destination's and
 * the origin's own codes, each household's home airport, the airport an arrival row names, what
 * each flight search was for, and where every out-and-back booking turns round.
 *
 * Pass the result to flightEnds() or journeyDirection(), so a one-way ticket between two
 * airports in the same time zone can still be told apart.
 */
export function flightClues(data: FlightCluesInput): { there: Set<string>; home: Set<string> } {
  const there = new Set<string>();
  const home = new Set<string>();
  const add = (set: Set<string>, code: string | null | undefined) => {
    if (code) set.add(code);
  };
  add(there, data.plan.destination?.iata);
  add(home, data.plan.origin?.iata);
  for (const party of data.parties ?? []) add(home, party.origin?.iata);
  for (const arrival of data.arrivals ?? []) {
    if (arrival.mode === "flight" && arrival.status !== "cancelled") add(there, arrival.toPlace?.iata);
  }
  for (const booking of data.bookings) {
    if (booking.details.kind !== "flight" || !counts(booking)) continue;
    const { segments, search, tripType } = booking.details;
    add(there, search?.destinationIata);
    add(home, search?.originIata);
    if (tripType === "one_way") continue;
    const journeys = flightJourneys(segments);
    if (journeys.length < 2) continue;
    add(there, segments[journeys[0].last].destinationIata);
    add(there, segments[journeys[journeys.length - 1].first].originIata);
    add(home, segments[0].originIata);
    add(home, segments[segments.length - 1].destinationIata);
  }
  return { there, home };
}

/** "arrival" when only the first sign holds, "departure" when only the second, null when they do not tell the two apart. */
function oneOf(arrivalSign: boolean, departureSign: boolean): "arrival" | "departure" | null {
  if (arrivalSign === departureSign) return null;
  return arrivalSign ? "arrival" : "departure";
}

/**
 * Which way a single journey goes: "arrival" (the way there) or "departure" (the way home).
 * `first` and `last` are the journey's first and last flights (the same one for a direct flight).
 *
 * Decided by where it flies, in this order:
 *  1. an airport known to be at the plan's place, or one people set out from (`clues`, and the
 *     destination's and origin's own codes);
 *  2. the time zone: it lands in the plan's zone, or leaves from it; then the same for the zone
 *     people set out from; then the same by clock offset, for a neighbouring zone name;
 *  3. only when neither end can be placed, the plan's dates: a journey that lands in the first
 *     half of them is the way there. With no dates it is taken as the way there.
 *
 * A guest who joins late is therefore arriving, and one who leaves early is leaving.
 */
export function journeyDirection(
  first: FlightSegment,
  last: FlightSegment,
  plan: Pick<Plan, "destination" | "startDate" | "endDate" | "tz"> & { origin?: Plan["origin"] | null },
  clues: FlightClues = {},
): "arrival" | "departure" {
  const from = first.originIata;
  const to = last.destinationIata;

  const there = new Set(clues.there ?? []);
  const home = new Set(clues.home ?? []);
  if (plan.destination?.iata) there.add(plan.destination.iata);
  if (plan.origin?.iata) home.add(plan.origin.iata);
  const byAirport = oneOf(there.has(to), there.has(from)) ?? oneOf(home.has(from), home.has(to));
  if (byAirport) return byAirport;

  const thereTz = plan.destination?.tz ?? plan.tz;
  const homeTz = plan.origin?.tz;
  const byZone =
    oneOf(last.destinationTz === thereTz, first.originTz === thereTz) ??
    (homeTz && homeTz !== thereTz ? oneOf(first.originTz === homeTz, last.destinationTz === homeTz) : null);
  if (byZone) return byZone;

  // Two names for the same clocks ("America/Detroit" for a plan in "America/Toronto").
  const byOffset = oneOf(
    offsetMinutes(last.arrivesAt, last.destinationTz) === offsetMinutes(last.arrivesAt, thereTz),
    offsetMinutes(first.departsAt, first.originTz) === offsetMinutes(first.departsAt, thereTz),
  );
  if (byOffset) return byOffset;

  return landsOnTheWayThere(Date.parse(last.arrivesAt), plan) ? "arrival" : "departure";
}

/**
 * Reads a recorded flight booking and says which segment is the arrival and which the departure.
 *
 *  - When the plan's destination names an airport, the first segment into it and the first one
 *    out of it afterwards.
 *  - Otherwise the booking is cut into journeys (runs of connecting segments). With two or more
 *    journeys the first one ends at the plan's place and the last one leaves it.
 *  - A single journey (a one-way ticket, or each direction booked separately) is read by where
 *    it flies: see journeyDirection. Pass `clues` (flightClues(data)) so the rest of the plan
 *    can help; the plan's dates decide only when neither end can be placed.
 *
 * The arrivals board, "things left", the booking tools and Heads up all read a flight booking
 * through this one function. With a whole PlanData in hand, call planFlightEnds(details, data).
 */
export function flightEnds(
  details: Pick<FlightDetails, "segments" | "tripType">,
  plan: Pick<Plan, "destination" | "startDate" | "endDate" | "tz"> & { origin?: Plan["origin"] | null },
  clues: FlightClues = {},
): FlightEnds {
  const segments = details.segments;
  const n = segments.length;
  if (n === 0) return { arrival: null, departure: null };

  const destination = plan.destination?.iata;
  if (destination) {
    const arrival = segments.findIndex((segment) => segment.destinationIata === destination);
    const departure = segments.findIndex((segment, i) => i > arrival && segment.originIata === destination);
    if (arrival !== -1 || departure !== -1) {
      return { arrival: arrival === -1 ? null : arrival, departure: departure === -1 ? null : departure };
    }
  }

  if (details.tripType !== "one_way") {
    const firstJourneyEnd = journeyEnd(segments, 0);
    const lastJourneyStart = journeyStart(segments, n - 1);
    if (firstJourneyEnd < lastJourneyStart) return { arrival: firstJourneyEnd, departure: lastJourneyStart };
  }

  return journeyDirection(segments[0], segments[n - 1], plan, clues) === "arrival" ? { arrival: n - 1, departure: null } : { arrival: null, departure: 0 };
}

/**
 * flightEnds() for a booking of a plan you hold whole: the plan's other flights, households and
 * arrival rows are used as clues.
 *
 *   const { arrival, departure } = planFlightEnds(booking.details, planData);
 */
export function planFlightEnds(details: Pick<FlightDetails, "segments" | "tripType">, data: FlightCluesInput & { plan: Plan }): FlightEnds {
  return flightEnds(details, data.plan, flightClues(data));
}

function landsOnTheWayThere(landsMs: number, plan: Pick<Plan, "startDate" | "endDate" | "tz">): boolean {
  if (!plan.startDate || !plan.endDate) return true;
  const start = zonedToUtc(`${plan.startDate}T00:00`, plan.tz).getTime();
  const end = zonedToUtc(`${addDays(plan.endDate, 1)}T00:00`, plan.tz).getTime();
  return landsMs <= (start + end) / 2;
}

/**
 * Who is on a flight booking. The people ticked on it; when nobody is ticked and the plan has a
 * single household (or none), everyone. With several households and nobody ticked the answer is
 * unknown, and the list is empty.
 */
export function flightPassengerIds(
  booking: Pick<Booking, "personIds">,
  data: { people: readonly Pick<Person, "id">[]; parties: readonly unknown[] },
): string[] {
  const known = new Set(data.people.map((person) => person.id));
  const listed = booking.personIds.filter((id) => known.has(id));
  if (listed.length > 0) return listed;
  return data.parties.length <= 1 ? data.people.map((person) => person.id) : [];
}

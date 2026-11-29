// Rides as its screens see them: every landing and every flight home as one "ride to settle",
// read off the plan view. Pure: it only lines up what the view already holds (the arrivals
// board, the ride proposals with their times and places, the ride bookings on record) and asks
// two small questions the view does not answer (how long the drive is, who could drive).
//
//   const model = ridesModel(view);
//   model.arrivals          one per landing, earliest first; landings that share a ride are one
//   model.arrivals[0].how   "undecided" | "pickup" | "car" | "own" | "rental"
//   model.nextOpen          the first landing nobody has chosen a ride for
//   model.departures        the same for the way back, each with its leave-by time
//   model.others            rides for any other moment (dinner out)
//
// A subject's `key` names it in an address and to an action. It is made of row keys of the
// arrivals board, which the server looks up again: nothing a browser sends is trusted beyond
// "these rows of this plan's board".

import type { Booking, Person } from "@/db/schema";
import type { PlanBooking, PlanHub, PlanPeople, ProposalWithLinks } from "@/features/plans/view-types";
import { TIMINGS, estimateDriveMinutes, stayOf, type RideQuery } from "@/lib/booking";
import type { PlaceRef, RideDetails, ZonedInstant } from "@/lib/domain";
import type { ArrivalRow, MissingTravel } from "@/lib/people";
import { carPeopleIds, isExpected, isSettled } from "@/lib/people/shared";
import { firstNameOf, listOf } from "@/lib/people/text";
import { airportByIata } from "@/lib/places";
import { declinedDriverOf } from "@/lib/readiness";
import { zonedToUtc } from "@/lib/time";

/** The view Rides works from: any plan view that was asked for "people" and "booking". */
export type RidesView = PlanHub & { people: PlanPeople; booking: PlanBooking };

export type RideDirection = "arrival" | "departure" | "other";

/**
 * How a ride stands.
 *   undecided  nobody has chosen (or a pickup is planned and nobody is named to drive)
 *   pickup     someone in the plan drives
 *   car        a car is being booked, or is booked (Uber, Lyft, a taxi, a shuttle)
 *   own        they've got it
 *   rental     they ride in the rental car
 */
export type RideHow = "undecided" | "pickup" | "car" | "own" | "rental";

export type RideMoment = {
  /** The landing, or the take-off. */
  at: ZonedInstant;
  /** "UA 2041" */
  flight: string | null;
  /** "Portland": where they come from (or fly home to). */
  otherEnd: string | null;
  /** First names of who is on it. */
  names: string[];
};

export type RideSubject = {
  key: string;
  direction: RideDirection;
  /** The rows of the arrivals board it meets, in time order. Empty for a ride that meets no flight. */
  rows: ArrivalRow[];
  /** Everyone riding. */
  personIds: string[];
  /** First names, in the plan's order. */
  firstNames: string[];
  /** True when the organizer is one of them: the words turn to "you". */
  yours: boolean;
  /** True when the organizer is the only one. */
  alone: boolean;
  how: RideHow;
  /** True when nothing more is asked: chosen, and booked if it is a car. */
  settled: boolean;
  /** True when it is waiting for her to choose. */
  open: boolean;
  /** True when its time has passed. */
  over: boolean;
  /** The ride booking on record for it. */
  ride: Booking | null;
  /** What the plan proposes for it: the times, the two places and the sellers' links. */
  proposal: ProposalWithLinks<"ride"> | null;
  /** The airport (or station) it starts or ends at. */
  airport: PlaceRef | null;
  from: PlaceRef | null;
  to: PlaceRef | null;
  /** The landings it meets, or the flights it catches, in order. */
  moments: RideMoment[];
  /** When the car or the driver is there: what is on record, else what the plan proposes. */
  pickupAt: ZonedInstant | null;
  /** Why that time, when the plan worked it out: "30 minutes after they land". */
  pickupBecause: string | null;
  /** About how long the drive between the stay and the airport is. Null when it cannot be estimated. */
  driveMinutes: number | null;
  /** A family pickup at the airport: when the driver leaves to be there on time. */
  leaveAt: ZonedInstant | null;
  driver: { personId: string; name: string } | null;
  /** "Door 4": where at the airport, as she typed it. */
  door: string | null;
  bags: number | null;
  /** Said when the driver's car is too small: "Rob's car seats 4 passengers. This run is 5 people and 6 bags." */
  seatNote: string | null;
  /** A rental car that is booked and that these people share: offered as their ride. */
  rental: { bookingId: string; title: string } | null;
  /** False when a row has no arrival of its own on record to hold "they've got it" (a household split across flights). */
  canHoldAnswer: boolean;
  /** For a ride that meets no flight: what it is called ("Dinner out"). */
  title: string | null;
  /**
   * For a ride that was arranged to meet a landing which no longer counts on it (the guests
   * said they have their own ride, or their flight is gone): what happened, said plainly, so
   * she can take the pickup off or keep it (finding F5). Null for every other ride.
   */
  orphan: { why: string } | null;
  /**
   * The driver on record, by first name, when they have since said they can't make it
   * (decision 9). Nothing is rewritten: the ride is open again, and the screen says why.
   */
  driverGone: string | null;
  /**
   * True when the time on record no longer fits the flight it meets: a pickup before they land
   * (or long after), a drive to the airport after the flight has gone. The flight was changed
   * after the ride was arranged.
   */
  timeOff: boolean;
};

export type DriverChoice = {
  personId: string;
  name: string;
  firstName: string;
  canDrive: boolean;
  /** Seats for passengers, when the plan knows. */
  seats: number | null;
  /** False when the car is known to be too small for this ride. */
  fits: boolean | null;
};

export type RidesModel = {
  arrivals: RideSubject[];
  departures: RideSubject[];
  others: RideSubject[];
  /** Households with nothing on record for the way there: "flight not known yet". */
  missing: MissingTravel[];
  /** First names of people who come by road or live there: no ride to arrange. */
  byRoad: string[];
  /** The first arrival waiting for a choice. */
  nextOpen: RideSubject | null;
  /** How many arrivals are waiting for a choice. */
  openCount: number;
  /** Rides arranged for people who no longer count on them, soonest first: each asks "take it off, or keep it?". */
  orphans: RideSubject[];
  /** Flights home (not yet gone) that nobody has chosen a ride for. */
  backToChoose: RideSubject[];
  /** A car that was chosen and is not booked yet, soonest first. */
  toReserve: RideSubject[];
  /**
   * The ride a new plan starts out waiting for ("Needs you", nothing said about it yet). It is
   * not a ride of its own: the first ride she arranges takes its place, and when everyone turns
   * out to be covered it is taken away.
   */
  placeholders: Booking[];
  /** True when at least one landing is on the board. */
  hasArrivals: boolean;
  /** True when every landing has its ride chosen (and at least one is on the board). */
  arrivalsChosen: boolean;
  /** True when nothing on this screen is waiting for her. */
  allSettled: boolean;
};

const MINUTE = 60_000;
const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];
const byTime = (a: ArrivalRow, b: ArrivalRow) => (a.at && b.at ? Date.parse(a.at.at) - Date.parse(b.at.at) : a.at ? -1 : b.at ? 1 : a.key.localeCompare(b.key));

/** What names a subject: its rows' keys, or the ride booking's id. */
export const subjectKeyOfRows = (rows: readonly ArrivalRow[]): string => rows.map((row) => row.key).join("~");
export const subjectKeyOfRide = (bookingId: string): string => `ride:${bookingId}`;

function rideDetailsOf(booking: Booking | null | undefined): RideDetails | null {
  return booking?.details.kind === "ride" ? booking.details : null;
}

/** A local day and time at a place, as an instant. Null when either is missing or does not exist there. */
function instantOf(date: string | undefined, time: string | undefined, tz: string | undefined): ZonedInstant | null {
  if (!date || !time || !tz) return null;
  try {
    return { at: zonedToUtc(`${date}T${time}`, tz).toISOString(), tz };
  } catch {
    return null;
  }
}

function queryPickup(query: RideQuery | null | undefined, planTz: string): ZonedInstant | null {
  if (!query) return null;
  return instantOf(query.pickupDate, query.pickupTime, query.fromPlace?.tz ?? query.toPlace?.tz ?? planTz);
}

/** Rows that could need a ride at all: not people who live there, drive themselves, or were called off. */
function meetable(row: ArrivalRow): boolean {
  return row.mode !== "local" && row.mode !== "drive" && row.status.value !== "cancelled";
}

/** The proposal the plan makes for one row of the board: its key is built the way the booking logic builds it. */
function proposalOf(view: RidesView, row: ArrivalRow | undefined): ProposalWithLinks<"ride"> | null {
  if (!row) return null;
  const run = row.arrivalId ?? (row.flight?.bookingId && row.flight.segmentIndex !== null ? `${row.flight.bookingId}:${row.flight.segmentIndex}` : null);
  if (!run) return null;
  return view.booking.ride.proposals.find((proposal) => proposal.key === `ride:${row.direction}:${run}`) ?? null;
}

function howOf(row: ArrivalRow, ride: Booking | null): RideHow {
  switch (row.ride.state) {
    case "driver":
      return "pickup";
    case "rideshare":
      // A pickup that is planned with nobody named to drive is still hers to settle.
      if (ride) return rideDetailsOf(ride)?.rideType === "personal_pickup" ? "undecided" : "car";
      return "own";
    case "rental_car":
      return "rental";
    case "own_car":
    case "not_needed":
    case "driving":
    case "already_here":
      return "own";
    default:
      return "undecided";
  }
}

/** Where people are staying: the stay's own place, else the plan's destination. */
export function stayPlaceOf(view: Pick<RidesView, "data" | "plan">): PlaceRef | null {
  return stayOf(view.data)?.details.place ?? view.plan.destination ?? null;
}

/** First names in the order given: the order people stand on the board, a household at a time. */
function namesOf(view: Pick<RidesView, "data">, personIds: readonly string[]): string[] {
  const byId = new Map(view.data.people.map((person) => [person.id, person]));
  return personIds.map((id) => byId.get(id)).filter((person): person is Person => person !== undefined).map((person) => firstNameOf(person.name));
}

/** "Portland" for "PDX": the board names the far end of a recorded flight by its airport's code. */
function cityOf(otherEnd: string | null): string | null {
  if (!otherEnd || !/^[A-Z]{3}$/.test(otherEnd)) return otherEnd;
  return airportByIata(otherEnd)?.city || otherEnd;
}

/** A rental car on record (booked) that these people share. */
function sharedRental(view: RidesView, personIds: readonly string[]): { bookingId: string; title: string } | null {
  for (const booking of view.data.bookings) {
    if (booking.kind !== "car" || !isSettled(booking)) continue;
    const people = carPeopleIds(booking, view.data);
    if (people === null || personIds.some((id) => people.includes(id))) return { bookingId: booking.id, title: booking.title };
  }
  return null;
}

/** One ride to settle, from the rows of the board it meets. */
function subjectOfRows(view: RidesView, direction: "arrival" | "departure", unsorted: readonly ArrivalRow[]): RideSubject {
  const { data } = view;
  const rows = [...unsorted].sort(byTime);
  const landing = direction === "arrival";
  const planTz = view.plan.destination?.tz ?? view.plan.tz;

  const rideIds = unique(rows.map((row) => row.ride.rideBookingId).filter((id): id is string => id !== null));
  const ride = rideIds.length === 1 ? (data.bookings.find((booking) => booking.id === rideIds[0] && booking.kind === "ride") ?? null) : null;
  const details = rideDetailsOf(ride);

  // The row the ride is timed to: the last to land, the first to leave.
  const dated = rows.filter((row) => row.at !== null);
  const anchor = landing ? (dated[dated.length - 1] ?? rows[0]) : (dated[0] ?? rows[0]);
  const proposal = proposalOf(view, anchor);
  const search = ride ? (view.booking.ride.bookings.find((entry) => entry.bookingId === ride.id)?.search ?? null) : null;
  const query: RideQuery | null = (search?.kind === "ride" ? search.query : null) ?? proposal?.query ?? null;

  const stay = stayPlaceOf(view);
  const stored = anchor?.arrivalId ? data.arrivals.find((arrival) => arrival.id === anchor.arrivalId) : undefined;
  const airport = (landing ? proposal?.query.fromPlace : proposal?.query.toPlace) ?? stored?.toPlace ?? null;
  const from = details?.fromPlace ?? query?.fromPlace ?? (landing ? airport : stay);
  const to = details?.toPlace ?? query?.toPlace ?? (landing ? stay : airport);

  const personIds = unique(rows.flatMap((row) => row.personIds));
  const organizer = data.people.find((person) => person.role === "organizer");
  const yours = organizer ? personIds.includes(organizer.id) : data.people.length <= 1;

  const hows = unique(rows.map((row) => howOf(row, ride)));
  const how: RideHow = hows.length === 1 ? hows[0] : "undecided";
  const over = rows.length > 0 && rows.every((row) => row.past || row.here);
  const settled = how === "pickup" || how === "own" || how === "rental" || (how === "car" && ride !== null && isSettled(ride));
  // The way home is only asked about once someone wants a ride for it, or one was started.
  const asked = landing || ride !== null || rows.some((row) => row.ride.state === "needs_ride");

  const drive = estimateDriveMinutes(stay ?? undefined, airport ?? undefined) ?? null;
  const suggested = queryPickup(proposal?.query, planTz) ?? fallbackPickup(anchor, landing, drive);
  const onRecord = details?.pickupAt ?? (ride ? queryPickup(query, planTz) : null);
  const pickupAt = onRecord ?? suggested;
  const because = proposal?.fields.find((field) => field.key === "pickup")?.because ?? null;
  // The reason belongs to the plan's own time: once another time is on record it no longer explains it.
  const pickupBecause = pickupAt && suggested && pickupAt.at === suggested.at ? because : null;

  const driverRow = rows.find((row) => row.ride.driver)?.ride.driver ?? null;
  // The time on record against the flight as it stands now (it may have been changed since).
  const firstAt = dated[0]?.at ? Date.parse(dated[0].at.at) : null;
  const lastAt = dated.length > 0 && dated[dated.length - 1].at ? Date.parse((dated[dated.length - 1].at as ZonedInstant).at) : null;
  const recordedAt = details?.pickupAt ? Date.parse(details.pickupAt.at) : null;
  const timeOff = recordedAt !== null && !over && (landing ? lastAt !== null && (recordedAt < lastAt || recordedAt - lastAt > 2 * 60 * MINUTE) : firstAt !== null && recordedAt >= firstAt);
  const leaveAt = landing && pickupAt && stay ? { at: new Date(floorTo(Date.parse(pickupAt.at) - (drive ?? TIMINGS.defaultDriveMinutes) * MINUTE, 5)).toISOString(), tz: stay.tz } : null;
  const tight = rows.map((row) => row.ride.seatCheck).find((check) => check && check.ok === false);

  return {
    key: subjectKeyOfRows(rows),
    direction,
    rows,
    personIds,
    firstNames: namesOf(view, personIds),
    yours,
    alone: yours && personIds.length <= 1,
    how,
    settled,
    open: how === "undecided" && asked && !over,
    over,
    ride,
    proposal,
    airport,
    from: from ?? null,
    to: to ?? null,
    moments: dated.map((row) => ({ at: row.at as ZonedInstant, flight: row.flight?.designator ?? null, otherEnd: cityOf(row.otherEnd), names: row.firstNames })),
    pickupAt,
    pickupBecause,
    driveMinutes: drive,
    leaveAt: how === "pickup" || how === "undecided" ? leaveAt : null,
    driver: driverRow,
    door: details?.fromPlace?.notes?.trim() || null,
    bags: details?.bags ?? sumBags(rows),
    seatNote: tight ? tight.sentence : null,
    rental: sharedRental(view, personIds),
    canHoldAnswer: rows.every((row) => row.arrivalId !== null),
    title: null,
    orphan: null,
    driverGone: ride ? goneDriver(view, ride) : null,
    timeOff,
  };
}

const floorTo = (ms: number, minutes: number) => Math.floor(ms / (minutes * MINUTE)) * minutes * MINUTE;
const ceilTo = (ms: number, minutes: number) => Math.ceil(ms / (minutes * MINUTE)) * minutes * MINUTE;

function sumBags(rows: readonly ArrivalRow[]): number | null {
  const counts = rows.map((row) => row.bags).filter((bags): bags is number => bags !== null);
  return counts.length > 0 ? counts.reduce((a, b) => a + b, 0) : null;
}

/** A pick-up time for a row the plan proposes nothing for (someone arriving by train): the same rule of thumb. */
function fallbackPickup(row: ArrivalRow | undefined, landing: boolean, drive: number | null): ZonedInstant | null {
  if (!row?.at) return null;
  const at = Date.parse(row.at.at);
  const ms = landing ? ceilTo(at + TIMINGS.rideAfterLandingMinutes * MINUTE, 5) : floorTo(at - (TIMINGS.airportMinutesDomestic + (drive ?? TIMINGS.defaultDriveMinutes)) * MINUTE, 5);
  return { at: new Date(ms).toISOString(), tz: row.at.tz };
}

/** True for the ride a plan starts with: needed, and nothing about it said yet. */
function isPlaceholder(booking: Booking): boolean {
  const details = rideDetailsOf(booking);
  if (!details || booking.status !== "needed") return false;
  return !details.pickupAt && !details.fromPlace && !details.toPlace && !details.rideType && !details.driverPersonId && details.passengerIds.length === 0 && details.arrivalIds.length === 0;
}

/** The first name of a ride's driver, when they have said they can't make it. Otherwise null. */
function goneDriver(view: Pick<RidesView, "data">, ride: Booking): string | null {
  const gone = declinedDriverOf(ride, new Map(view.data.people.map((person) => [person.id, person])));
  return gone ? firstNameOf(gone.name) : null;
}

/** A ride that meets no flight on the board: dinner out, a day trip. */
function subjectOfRide(view: RidesView, ride: Booking, now: Date): RideSubject {
  const details = rideDetailsOf(ride);
  const personIds = unique([...(details?.passengerIds ?? []), ...ride.personIds]).filter((id) => view.data.people.some((person) => person.id === id));
  const organizer = view.data.people.find((person) => person.role === "organizer");
  const yours = organizer ? personIds.includes(organizer.id) || personIds.length === 0 : true;
  // A driver who has since said no is not driving: the ride is open again.
  const driverGone = goneDriver(view, ride);
  const driver = !driverGone && details?.driverPersonId ? view.data.people.find((person) => person.id === details.driverPersonId) : undefined;
  const pickupAt = details?.pickupAt ?? null;
  const personal = details?.rideType === "personal_pickup";
  const how: RideHow = driver ? "pickup" : personal || !details?.rideType || driverGone ? "undecided" : "car";
  const over = pickupAt !== null && Date.parse(pickupAt.at) < now.getTime();
  // Arranged to meet a landing, and no landing on the board is met by it any more.
  const arrivalIds = details?.arrivalIds ?? [];
  let orphan: RideSubject["orphan"] = null;
  if (arrivalIds.length > 0) {
    const rows = [...view.people.board.arrivals.rows, ...view.people.board.departures.rows].filter((row) => row.arrivalId !== null && arrivalIds.includes(row.arrivalId));
    const states = rows.map((row) => row.ride.state);
    const gone = rows.length === 0 || rows.every((row) => row.status.value === "cancelled" || row.mode !== "flight");
    orphan = {
      why: gone
        ? "Their flight is no longer on the plan."
        : states.every((state) => state === "own_car" || state === "not_needed" || state === "driving" || state === "already_here")
          ? "They said they’ve got their own ride."
          : states.every((state) => state === "rental_car")
            ? "They’re riding in the rental car now."
            : "Another ride was chosen for them since.",
    };
  }
  return {
    key: subjectKeyOfRide(ride.id),
    direction: "other",
    rows: [],
    personIds,
    firstNames: namesOf(view, personIds),
    yours,
    alone: yours && personIds.length <= 1,
    how,
    settled: how === "pickup" || (how === "car" && isSettled(ride)),
    open: how === "undecided" && !over,
    over,
    ride,
    proposal: null,
    airport: null,
    from: details?.fromPlace ?? null,
    to: details?.toPlace ?? null,
    moments: [],
    pickupAt,
    pickupBecause: null,
    driveMinutes: estimateDriveMinutes(details?.fromPlace, details?.toPlace) ?? null,
    leaveAt: null,
    driver: driver ? { personId: driver.id, name: firstNameOf(driver.name) } : null,
    door: null,
    bags: details?.bags ?? null,
    seatNote: null,
    rental: null,
    canHoldAnswer: true,
    title: ride.title,
    orphan,
    driverGone,
    timeOff: false,
  };
}

/** The rows of one side of the board as rides to settle: rows that share a ride (or a pickup run) are one. */
function subjectsOf(view: RidesView, direction: "arrival" | "departure"): RideSubject[] {
  const side = direction === "arrival" ? view.people.board.arrivals : view.people.board.departures;
  const groups = new Map<string, ArrivalRow[]>();
  for (const row of side.rows) {
    if (!meetable(row)) continue;
    const undecided = row.ride.state === "needs_ride" || row.ride.state === "unknown";
    // One booking is one ride. Landings close together that nobody has chosen for are offered as one.
    const group = row.ride.rideBookingId ? `ride:${row.ride.rideBookingId}` : undecided && row.runId ? `run:${row.runId}` : `row:${row.key}`;
    groups.set(group, [...(groups.get(group) ?? []), row]);
  }
  return [...groups.values()]
    .map((rows) => subjectOfRows(view, direction, rows))
    .sort((a, b) => (a.rows[0] && b.rows[0] ? byTime(a.rows[0], b.rows[0]) : 0));
}

/**
 * Rides, as its screens show them. Everything here is read from the plan view, so the list,
 * the trip's tile and Who's coming can never disagree about who has a ride.
 */
export function ridesModel(view: RidesView): RidesModel {
  const arrivals = subjectsOf(view, "arrival");
  const departures = subjectsOf(view, "departure");
  const board = view.people.board;
  const linked = new Set([...board.arrivals.rows, ...board.departures.rows].map((row) => row.ride.rideBookingId).filter((id): id is string => id !== null));
  const loose = view.data.bookings.filter((booking) => booking.kind === "ride" && booking.status !== "cancelled" && booking.status !== "not_needed" && !linked.has(booking.id));
  const placeholders = loose.filter(isPlaceholder);
  const made = loose
    .filter((booking) => !isPlaceholder(booking))
    .map((booking) => subjectOfRide(view, booking, view.now))
    .sort((a, b) => (a.pickupAt && b.pickupAt ? Date.parse(a.pickupAt.at) - Date.parse(b.pickupAt.at) : a.pickupAt ? -1 : b.pickupAt ? 1 : 0));
  // A pickup whose people no longer count on it is asked about; once its time has passed it is only a line of the list.
  const orphans = made.filter((subject) => subject.orphan !== null && !subject.over);
  const others = made.filter((subject) => subject.orphan === null || subject.over);

  const open = arrivals.filter((subject) => subject.open);
  const toReserve = [...arrivals, ...departures, ...others].filter((subject) => subject.how === "car" && !subject.settled && !subject.over);
  const waiting = [...departures, ...others].filter((subject) => subject.open);
  const byRoad = board.arrivals.rows.filter((row) => (row.mode === "drive" || row.mode === "local") && row.status.value !== "cancelled").flatMap((row) => row.firstNames);
  return {
    arrivals,
    departures,
    others,
    missing: board.arrivals.missing,
    byRoad,
    nextOpen: open[0] ?? null,
    openCount: open.length,
    orphans,
    backToChoose: departures.filter((subject) => subject.how === "undecided" && !subject.over),
    toReserve,
    placeholders,
    hasArrivals: arrivals.length > 0,
    arrivalsChosen: arrivals.length > 0 && open.length === 0,
    allSettled: open.length === 0 && toReserve.length === 0 && waiting.length === 0 && placeholders.length === 0 && orphans.length === 0,
  };
}

/**
 * The ride a key names. A key made of row keys is looked up on the board again, row by row,
 * so a group that has since been split (or joined) is still found: the rows are what count.
 * Null when a row is no longer on the board, the rows are not all on one side, or the ride is gone.
 */
export function findSubject(view: RidesView, model: RidesModel, key: string | null | undefined): RideSubject | null {
  if (!key || key.length > 2000) return null;
  const known = [...model.arrivals, ...model.departures, ...model.others, ...model.orphans].find((subject) => subject.key === key);
  if (known) return known;
  if (key.startsWith("ride:")) return null;
  const wanted = unique(key.split("~"));
  if (wanted.length === 0 || wanted.length > 20) return null;
  for (const direction of ["arrival", "departure"] as const) {
    const side = direction === "arrival" ? view.people.board.arrivals : view.people.board.departures;
    const rows = wanted.map((rowKey) => side.rows.find((row) => row.key === rowKey && meetable(row)));
    if (rows.every((row): row is ArrivalRow => row !== undefined)) return subjectOfRows(view, direction, rows);
  }
  return null;
}

/**
 * Who could drive this ride: the grown-ups who are coming and are not on the flight themselves
 * (for a ride that meets no flight, anyone grown up). People marked as drivers come first.
 */
export function driverChoices(view: Pick<RidesView, "data">, subject: RideSubject): DriverChoice[] {
  const riders = subject.direction === "other" ? new Set<string>() : new Set(subject.personIds);
  const grownUps = view.data.people.filter((person: Person) => person.ageGroup === "adult" && isExpected(person) && !riders.has(person.id));
  const passengers = subject.direction === "other" ? Math.max(0, subject.personIds.length - 1) : subject.personIds.length;
  return [...grownUps.filter((person) => person.canDrive), ...grownUps.filter((person) => !person.canDrive)].map((person) => ({
    personId: person.id,
    name: person.name,
    firstName: firstNameOf(person.name),
    canDrive: person.canDrive,
    seats: person.vehicleSeats ?? null,
    fits: person.vehicleSeats == null ? null : person.vehicleSeats >= passengers,
  }));
}

/** The driver the form starts on: the one on record, else the one whose car is known to fit, else the only one who drives. */
export function likelyDriver(subject: RideSubject, choices: readonly DriverChoice[]): string {
  if (subject.driver && choices.some((choice) => choice.personId === subject.driver?.personId)) return subject.driver.personId;
  const fits = choices.filter((choice) => choice.canDrive && choice.fits === true);
  if (fits.length >= 1) return fits[0].personId;
  const drivers = choices.filter((choice) => choice.canDrive && choice.fits !== false);
  return drivers.length === 1 ? drivers[0].personId : choices.length === 1 ? choices[0].personId : "";
}

/** "Dana, Chris, Ruth and Walt"; "You" stands first when the organizer rides. */
export function ridersText(view: Pick<RidesView, "data">, subject: RideSubject, options: { you?: boolean } = {}): string {
  const organizer = view.data.people.find((person) => person.role === "organizer");
  const you = options.you !== false && subject.yours && organizer !== undefined && subject.personIds.includes(organizer.id);
  const others = namesOf(view, subject.personIds.filter((id) => !(you && id === organizer?.id)));
  const names = you ? ["You", ...others] : others;
  if (names.length > 6) return `${names.slice(0, 5).join(", ")} and ${names.length - 5} more`;
  return listOf(names);
}

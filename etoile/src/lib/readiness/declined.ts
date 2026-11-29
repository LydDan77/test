// When a guest says "Can't make it" (decision 9, finding F4).
//
// A person who has said no may still be written into the plan: driving an airport run, driving
// everyone to dinner, bringing Tuesday's dinner, down for a bed, holding a to-do. Nothing is
// rewritten in the database when they decline. Instead every reader asks this file what
// depended on them, and treats those things as open again:
//
//   whatDependedOnDeclined(data, now)   every household with someone who said no, and what
//                                       was counting on them (for the one Heads up note, and
//                                       for any screen that wants to say so beside the thing)
//   declinedDriverOf(booking, people)   the driver of a ride, when they have said no
//   declinedBringerOf(booking, people)  whoever was bringing a meal, when they have said no
//
// "Things left" (./readiness) reopens the ride and the meal; the arrivals board
// (@/lib/people/arrivals) reopens an airport pickup; a bed and a to-do are only named, because
// nothing has to be done about a free bed and a to-do is already in her own list.
//
// Pure. An id that names nobody is skipped, never thrown on.

import type { Booking, Person } from "@/db/schema";
import type { ZonedInstant } from "@/lib/domain";
import { counts } from "@/lib/people/shared";
import { firstNames, listOf } from "@/lib/people/text";
import type { PlanData } from "@/lib/plan-data";
import { localDateOf, toEpochMs, type InstantInput, type LocalDate } from "@/lib/time";

const saidNo = (person: Pick<Person, "rsvpStatus"> | undefined): person is Person => person !== undefined && person.rsvpStatus === "no";

/** The person down to drive a ride, when they have since said they can't make it. Otherwise null. */
export function declinedDriverOf(booking: Pick<Booking, "details" | "status">, peopleById: ReadonlyMap<string, Person>): Person | null {
  if (booking.details.kind !== "ride" || !counts(booking)) return null;
  const driver = booking.details.driverPersonId ? peopleById.get(booking.details.driverPersonId) : undefined;
  return saidNo(driver) ? driver : null;
}

/**
 * The person on the list who was bringing a meal ("Dan is bringing dinner"), when they have
 * since said they can't make it. Otherwise null. A meal someone brings stores their name, not
 * their id, so the name has to match exactly one person on the list.
 */
export function declinedBringerOf(booking: Pick<Booking, "kind" | "details" | "status" | "guestProvided">, people: readonly Person[]): Person | null {
  if (booking.details.kind !== "meal" || !booking.guestProvided || !counts(booking)) return null;
  const said = booking.details.vendorName?.trim().toLowerCase();
  if (!said) return null;
  const named = people.filter((person) => person.name.trim().toLowerCase() === said);
  return named.length === 1 && saidNo(named[0]) ? named[0] : null;
}

/** One thing that was counting on someone who has said no. */
export type DeclinedDependency =
  /** They were collecting a household at the airport (or taking them back). */
  | { kind: "pickup"; arrivalId: string; rideBookingId: string | null; who: string; direction: "arrival" | "departure"; date: LocalDate | null; at: ZonedInstant | null }
  /** They were driving a ride that is not an airport run: everyone to the birthday dinner. */
  | { kind: "ride"; bookingId: string; title: string; date: LocalDate | null; at: ZonedInstant | null }
  /** They were bringing a meal. */
  | { kind: "meal"; bookingId: string; title: string; date: LocalDate | null; at: ZonedInstant | null }
  /** They had a bed at a stay. */
  | { kind: "bed"; bookingId: string; placeName: string }
  /** A to-do was theirs. */
  | { kind: "todo"; taskId: string; title: string }
  /** They had said they would bring something from the list. */
  | { kind: "bring"; taskId: string; title: string };

/** A household with at least one person who has said no, and what was counting on them. */
export type DeclinedParty = {
  partyId: string;
  /** Everyone in the household who said no. */
  people: Person[];
  /** "Dan", "Dan and Renée". */
  names: string;
  /** When the latest of them replied, when that is known. */
  since: Date | null;
  /** What depended on them and is still ahead, soonest first; things with no time last. Empty when nothing did. */
  depends: DeclinedDependency[];
};

const ORDER: Record<DeclinedDependency["kind"], number> = { pickup: 0, ride: 1, meal: 2, bed: 3, todo: 4, bring: 5 };

function stayNameOf(booking: Booking): string {
  if (booking.details.kind === "lodging") return booking.details.propertyName ?? booking.details.place?.name ?? booking.vendorName ?? booking.title;
  return booking.vendorName ?? booking.title;
}

/**
 * Every household where someone has said they can't make it, with what in the plan was
 * counting on them and has not happened yet.
 *
 *   whatDependedOnDeclined(data, now)
 *   // [{ names: "Dan", depends: [
 *   //     { kind: "ride", title: "Ride to the birthday dinner", date: "2026-12-21", … },
 *   //     { kind: "meal", title: "Dan is bringing dinner", date: "2026-12-22", … },
 *   //     { kind: "bed", placeName: "Grandma June's house", … },
 *   //     { kind: "todo", title: "Bring the folding chairs", … } ] }]
 *
 * Something whose time has passed is left out: nobody needs a new driver for yesterday.
 */
export function whatDependedOnDeclined(data: Pick<PlanData, "plan" | "parties" | "people" | "arrivals" | "bookings" | "tasks">, now: InstantInput): DeclinedParty[] {
  const gone = data.people.filter((person) => person.rsvpStatus === "no");
  if (gone.length === 0) return [];
  const nowMs = toEpochMs(now);
  const peopleById = new Map(data.people.map((person) => [person.id, person]));
  const partyById = new Map(data.parties.map((party) => [party.id, party]));
  const ahead = (at: ZonedInstant | null) => at === null || toEpochMs(at.at) >= nowMs;
  const dateOf = (at: ZonedInstant | null) => (at ? localDateOf(at.at, at.tz) : null);

  const byPerson = new Map<string, DeclinedDependency[]>(gone.map((person) => [person.id, []]));
  const add = (personId: string | null | undefined, dependency: DeclinedDependency) => {
    if (personId) byPerson.get(personId)?.push(dependency);
  };

  // Airport runs they were driving.
  for (const arrival of data.arrivals) {
    if (!arrival.driverPersonId || !byPerson.has(arrival.driverPersonId)) continue;
    if (arrival.status === "cancelled" || arrival.status === "picked_up" || arrival.status === "arrived") continue;
    const moment = arrival.expectedAt ?? arrival.scheduledAt;
    const at: ZonedInstant | null = moment && arrival.tz ? { at: new Date(toEpochMs(moment)).toISOString(), tz: arrival.tz } : null;
    if (!ahead(at)) continue;
    // Anyone on it who is still coming; a household that has all said no needs no pickup.
    const riders = arrival.personIds.map((id) => peopleById.get(id)).filter((person): person is Person => person !== undefined && person.rsvpStatus !== "no");
    if (arrival.personIds.length > 0 && riders.length === 0) continue;
    const who = riders.length > 0 && riders.length <= 3 ? listOf(firstNames(riders)) : (partyById.get(arrival.partyId)?.name ?? "them");
    add(arrival.driverPersonId, { kind: "pickup", arrivalId: arrival.id, rideBookingId: arrival.rideBookingId, who, direction: arrival.direction, date: dateOf(at), at });
  }

  const pickedUp = new Set<string>();
  for (const list of byPerson.values()) for (const dependency of list) if (dependency.kind === "pickup" && dependency.rideBookingId) pickedUp.add(dependency.rideBookingId);
  const metByRide = new Set(data.arrivals.map((arrival) => arrival.rideBookingId).filter((id): id is string => id !== null));

  for (const booking of data.bookings) {
    if (!counts(booking)) continue;
    const details = booking.details;
    if (details.kind === "ride") {
      const driver = declinedDriverOf(booking, peopleById);
      // A ride that meets an arrival is that arrival's pickup: said once, above.
      if (!driver || pickedUp.has(booking.id)) continue;
      const at = details.pickupAt ?? null;
      if (!ahead(at)) continue;
      // An airport run recorded only as a ride (no arrival of its own carries the driver).
      const airportRun = details.fromPlace?.kind === "airport" || details.toPlace?.kind === "airport" || metByRide.has(booking.id) || details.arrivalIds.length > 0;
      add(driver.id, { kind: "ride", bookingId: booking.id, title: airportRun ? (details.toPlace?.kind === "airport" ? "The ride to the airport" : "The airport pickup") : booking.title, date: dateOf(at), at });
    } else if (details.kind === "meal") {
      const bringer = declinedBringerOf(booking, data.people);
      if (!bringer) continue;
      const at: ZonedInstant | null = details.windowStart ?? (booking.startsAt && booking.startTz ? { at: new Date(toEpochMs(booking.startsAt)).toISOString(), tz: booking.startTz } : null);
      if (!ahead(at)) continue;
      add(bringer.id, { kind: "meal", bookingId: booking.id, title: booking.title, date: dateOf(at), at });
    } else if (details.kind === "lodging") {
      // A bed is theirs when the stay names them: on the booking, in one of its rooms, or as the stay chosen on the person.
      const named = new Set<string>([...booking.personIds, ...details.rooms.flatMap((room) => room.personIds)]);
      for (const person of gone) {
        if (person.lodgingBookingId === booking.id) named.add(person.id);
      }
      // Once the stay is over, a free bed is no news.
      const lastDay = details.checkOutDate ?? data.plan.endDate ?? data.plan.startDate;
      if (lastDay && lastDay < localDateOf(nowMs, data.plan.tz)) continue;
      for (const id of named) add(id, { kind: "bed", bookingId: booking.id, placeName: stayNameOf(booking) });
    }
  }

  // To-dos that were theirs, and things from the bring list they had taken.
  for (const task of data.tasks) {
    if (task.done) continue;
    if (task.kind === "bring") add(task.claimedByPersonId, { kind: "bring", taskId: task.id, title: task.title });
    else add(task.assigneePersonId, { kind: "todo", taskId: task.id, title: task.title });
  }

  const parties = new Map<string, Person[]>();
  for (const person of gone) parties.set(person.partyId, [...(parties.get(person.partyId) ?? []), person]);

  const out: DeclinedParty[] = [];
  for (const [partyId, members] of parties) {
    const seen = new Set<string>();
    const depends = members
      .flatMap((person) => byPerson.get(person.id) ?? [])
      // One bed line per stay for a couple, and never the same thing twice.
      .filter((dependency) => {
        const key = dependency.kind === "pickup" ? `pickup:${dependency.arrivalId}` : dependency.kind === "todo" || dependency.kind === "bring" ? `task:${dependency.taskId}` : `${dependency.kind}:${dependency.bookingId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => {
        const at = (dependency: DeclinedDependency) => ("at" in dependency && dependency.at ? toEpochMs(dependency.at.at) : Number.POSITIVE_INFINITY);
        return at(a) - at(b) || ORDER[a.kind] - ORDER[b.kind];
      });
    const replied = members.map((person) => person.rsvpAt).filter((at): at is Date => at !== null && at !== undefined);
    out.push({
      partyId,
      people: members,
      names: listOf(firstNames(members)),
      since: replied.length > 0 ? new Date(Math.max(...replied.map((at) => toEpochMs(at)))) : null,
      depends,
    });
  }
  // The household with the soonest gap first; households nothing depended on last.
  const first = (party: DeclinedParty) => {
    const head = party.depends[0];
    return head && "at" in head && head.at ? toEpochMs(head.at.at) : party.depends.length > 0 ? Number.MAX_SAFE_INTEGER - 1 : Number.MAX_SAFE_INTEGER;
  };
  return out.sort((a, b) => first(a) - first(b) || a.names.localeCompare(b.names));
}

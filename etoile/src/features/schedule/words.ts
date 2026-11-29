// The words of Schedule. Pure: no React, no clock.

import type { StatusKind } from "@/components/ui/status";
import { pageName } from "@/features/plans/words";
import type { BookingStatus, PlaceRef, PlanTemplate, WorkMode } from "@/lib/domain";
import { firstNameOf, listOf } from "@/lib/people/text";
import { formatDate, weekdayName, zoneCityName, type LocalDate } from "@/lib/time";

/** "Thu Dec 24": a day the way the app writes one (DESIGN.md section 12), with no comma. */
export function dayWords(date: LocalDate): string {
  return formatDate(date, { weekday: true }).replace(",", "");
}

/** The two halves of a date block: "Thu" over "Dec 24". */
export function dateBlockWords(date: LocalDate): { weekday: string; date: string } {
  return { weekday: weekdayName(date), date: formatDate(date) };
}

/** "the family’s page", "the team’s page", "the trip’s page": the plan's page inside a sentence. */
export function pageInSentence(plan: { template: PlanTemplate; workMode: WorkMode | null }): string {
  const name = pageName(plan);
  return name[0].toLowerCase() + name.slice(1);
}

/**
 * Who something is for, in a few words: "Everyone", "Ruth and Walt", "Ruth, Walt and June",
 * "5 people". Null when it names people who are no longer on the list.
 *
 * Someone who has said they can't make it is not named beside a bed, a dinner or a ride they
 * were down for (finding F4): they are left out, and "everyone" means everyone still coming.
 */
export function whoWords(item: { personIds: readonly string[]; everyone: boolean }, people: readonly { id: string; name: string; rsvpStatus?: string }[]): string | null {
  if (item.everyone) return "Everyone";
  const coming = people.filter((person) => person.rsvpStatus !== "no");
  const names = item.personIds.map((id) => coming.find((person) => person.id === id)).filter((person): person is (typeof coming)[number] => person !== undefined);
  if (names.length === 0) return null;
  if (names.length >= coming.length && coming.length > 1) return "Everyone";
  if (names.length > 3) return `${names.length} people`;
  return listOf(names.map((person) => firstNameOf(person.name)));
}

/**
 * What a key moment still lacks before the schedule counts it as settled: a time (or "all
 * day") and a place. The same rule the plan's "things left" goes by. Null when it lacks nothing.
 */
export function needsWords(item: { timed: boolean; allDay: boolean; hasPlace: boolean }): string | null {
  const hasTime = item.timed || item.allDay;
  if (hasTime && item.hasPlace) return null;
  if (!hasTime && !item.hasPlace) return "a time and a place";
  return hasTime ? "a place" : "a time";
}

/** Where a booking stands, as a word plus a shape. */
export function bookingMark(status: BookingStatus | null): { shape: StatusKind; label: string } | null {
  switch (status) {
    case "booked":
    case "done":
      return { shape: "done", label: "Booked" };
    case "planned":
      return { shape: "going", label: "Planned" };
    case "looking":
      return { shape: "going", label: "Still looking" };
    case "needed":
      return { shape: "wait", label: "Not booked yet" };
    default:
      return null;
  }
}

/** A place in a row: its name, and nothing when the row's own words already say it. */
export function placeWords(place: PlaceRef | null, title: string): string | null {
  if (!place) return null;
  const name = place.name.trim();
  if (!name || title.toLowerCase().includes(name.toLowerCase())) return null;
  return name;
}

/** Whose clocks a time is read on: "Orlando time". The zone comes from the place, never from the person. */
export function zoneWords(tz: string, plan: { destination: PlaceRef | null; origin?: PlaceRef | null }): string {
  if (plan.destination && plan.destination.tz === tz) return `${plan.destination.name} time`;
  if (plan.origin && plan.origin.tz === tz) return `${plan.origin.name} time`;
  return `${zoneCityName(tz)} time`;
}

/** "3 things", "1 thing". */
export function thingsWords(count: number): string {
  return `${count} ${count === 1 ? "thing" : "things"}`;
}

/** "9 days", "1 day". */
export function daysWords(count: number): string {
  return `${count} ${count === 1 ? "day" : "days"}`;
}

/**
 * The verb that agrees with who is doing it: "Ruth and Walt land", "The Seattle Hartleys land",
 * "5 people land", "You land"; "Dana lands", "Everyone lands", "The Okafor household lands".
 */
export function verbFor(subject: string, many: string, one: string): string {
  if (/^you\b/i.test(subject)) return many;
  if (/\s(and|&)\s/i.test(subject) || /^\d+\s/.test(subject)) return many;
  return /^the\s.*[^s]s$/i.test(subject) ? many : one;
}

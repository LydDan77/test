// Schedule as its screens show it, read off the plan view. Pure: nothing here is worked out
// again. The days, the stops, the gaps and conflicts all come from view.schedule; this lines
// them up as rows with their words, says which day is today and where "now" falls in it, and
// gives every conflict the button that fixes it.

import type { Route } from "next";
import type { StatusKind } from "@/components/ui/status";
import type { ItineraryItem } from "@/db/schema";
import type { PlanView } from "@/features/plans/view-types";
import { curly } from "@/features/plans/words";
import type { BookingKind, BookingStatus, PlaceRef, ZonedInstant } from "@/lib/domain";
import type { Conflict, ConflictKind, ConflictLevel, TimelineDay, TimelineEntry, TimelineItem, ZoneChange } from "@/lib/itinerary";
import { resolveArrivals } from "@/lib/people/arrivals";
import { detailsOf, isExpected, isSettled, journeyEnd, journeyStart } from "@/lib/people/shared";
import { durationWords, firstNames, listOf } from "@/lib/people/text";
import { capitalize, TOOL_FOR_KIND } from "@/lib/templates";
import { addDays, compareDates, diffDays, formatDateRange, localDateOf, offsetMinutes, toEpochMs, utcToZoned, type LocalDate } from "@/lib/time";
import { dayAnchor, scheduleRoutes, type ScheduleRoutes } from "./routes";
import { bookingMark, dateBlockWords, dayWords, daysWords, needsWords, pageInSentence, placeWords, thingsWords, verbFor, whoWords, zoneWords } from "./words";

/** The plan view with its schedule: what every screen of this tool starts from. */
export type ScheduleView = PlanView<"schedule">;

// --- a stop ---------------------------------------------------------------------------------------

/**
 * When a stop is: at a time (shown both ways), all day, on its day with no time yet, or said in
 * two words where a clock time would mislead ("Before you fly", for a check-out whose own hour
 * comes after the flight has left).
 */
export type StopTime = { kind: "at"; at: string; tz: string } | { kind: "all_day" } | { kind: "none" } | { kind: "words"; words: string };

export type StopModel = {
  key: string;
  /** True for something she added by hand; false for something a booking put here. */
  own: boolean;
  title: string;
  time: StopTime;
  /** A time for the line under the title, and the words before it: "Until 8:00 PM", "Lands 4:00 PM, Orlando time", "The last lands 6:50 PM". */
  until: { word: string; at: string; tz: string; note: string | null } | null;
  /** Where, when the title does not already say. */
  where: string | null;
  /** Who it is for: "Everyone", "Ruth and Walt", "5 people". Null on a plan of one. */
  who: string | null;
  /** One more quiet line a booking brings: "8 nights.", "Alamo." */
  detail: string | null;
  /** Where it stands, as a word plus a shape: "Booked", "Planned", "Needs a place". */
  status: { shape: StatusKind; label: string } | null;
  /** Hers, and guests see it on the plan's page. */
  onPage: boolean;
  /** The clocks change from this row on: "Orlando time from here (1 hour ahead of Minneapolis)". */
  zoneNote: string | null;
  /** A booked thing: its booking in its tool. Hers: its own screen, where it is changed. */
  href: Route;
  /**
   * A row that opens: the travel of a day said once ("Everyone flies in"), with each household's
   * flight as a stop of its own inside, in the order they meet the plan's place and on its
   * clocks. Left out for an ordinary stop.
   */
  inside?: StopModel[];
};

export type ConflictModel = {
  key: string;
  level: ConflictLevel;
  /** What is wrong, in one plain sentence. */
  sentence: string;
  /** What to do about it. */
  advice: string;
  /** The button that fixes it. Null for something that is only worth knowing. */
  fix: { label: string; href: Route } | null;
};

export type DayModel = {
  kind: "day";
  date: LocalDate;
  /** The heading's id, so a link can land on the day. */
  anchor: string;
  /** "Thu Dec 24". */
  label: string;
  /** "Day 4" inside the plan's dates. */
  note: string | null;
  today: boolean;
  stops: StopModel[];
  /** On today: how many of the stops are behind "now". The line for now goes after them. */
  nowAfter: number | null;
  conflicts: ConflictModel[];
  addHref: Route;
};

/** A day with nothing on it, or several in a row, said once and in one line. */
export type GapModel = { kind: "gap"; key: string; from: LocalDate; to: LocalDate; label: string; days: number; addHref: Route };

export type ScheduleBlock = DayModel | GapModel;

export type ScheduleModel = {
  routes: ScheduleRoutes;
  /** What the tool is called on this plan: "Schedule", or "Agenda" for a work event. */
  name: string;
  /** The screen's one sentence, and what is next when the trip is under way. */
  sentence: { title: string; lead: string | null; next: { title: string; at: string; tz: string; /** "Sun Dec 27" when it is not today. */ day: string | null } | null };
  /** The screen's one filled button. */
  action: { label: string; href: Route; icon: "add" | "finish" };
  /** The days in order, with runs of empty days said once. */
  blocks: ScheduleBlock[];
  /** How many of the first blocks are days that are over (before today), while the plan itself is not: they are folded away. */
  earlier: number;
  /** Conflicts that belong to no day on the list. */
  loose: ConflictModel[];
  counts: { days: number; things: number };
  /** Nothing at all is on the schedule: no booking has a time and she has added nothing. */
  empty: boolean;
  /** The clocks' zone for "now": the plan's place. */
  tz: string;
};

type Lookup = {
  view: ScheduleView;
  routes: ScheduleRoutes;
  solo: boolean;
  hasPage: boolean;
  /** The plan's last day has passed (or it was put away). */
  over: boolean;
  itemsById: Map<string, ItineraryItem>;
  bookingKind: Map<string, BookingKind>;
  /**
   * Whose clocks the rows have been read on so far, as the list is walked from its first day:
   * the zone last said out loud, and a change a flight row carried without saying it.
   */
  clocks: { tz: string; unsaid: ZoneChange | null };
  /** The journeys that are said as rows about the plan's place, by the day they meet it. */
  travel: Map<LocalDate, Journey[]>;
  /** The flights those journeys are made of (`<bookingId>:<segment>`): they are not listed leg by leg. */
  covered: Set<string>;
};

/** What a hand-made item still needs before it counts as settled (null: nothing, or it is not a key moment). */
export function itemNeeds(item: Pick<ItineraryItem, "isKeyMoment" | "status" | "startsAt" | "allDay" | "place">): string | null {
  if (!item.isKeyMoment || item.status === "cancelled") return null;
  return needsWords({ timed: item.startsAt !== null, allDay: item.allDay, hasPlace: item.place !== null });
}

/**
 * The one more thing a booking's row says under its name. A flight says when it lands instead
 * (its length is on its own screen), and food says who it is for on the same line already.
 */
function bookedDetail(entry: TimelineEntry): string | null {
  const { item } = entry;
  if (item.type === "flight" || item.type === "meal" || !item.detail) return null;
  return curly(item.detail.replace(/\.$/, ""));
}

/**
 * "Orlando time from here (1 hour ahead of Minneapolis)": said on the first row that is read
 * on other clocks than the rows before it. A flight never says it: its own words name the city
 * it leaves and "Lands 4:00 PM, Orlando time" the one it reaches. So the change is said on the
 * first thing that happens on the new clocks.
 */
function zoneNoteFor(row: Pick<Row, "clock" | "leg" | "zoneChange">, look: Lookup): string | null {
  const at = row.clock;
  if (!at) return null;
  const { clocks, view } = look;
  if (row.leg) {
    if (row.zoneChange) clocks.unsaid = row.zoneChange;
    return null;
  }
  if (offsetMinutes(at.at, at.tz) === offsetMinutes(at.at, clocks.tz)) return null;
  const said = row.zoneChange?.tz === at.tz ? row.zoneChange : clocks.unsaid?.tz === at.tz ? clocks.unsaid : null;
  clocks.tz = at.tz;
  clocks.unsaid = null;
  if (said) return said.detail ? `${said.text} (${said.detail})` : said.text;
  const origin = view.data.plan.origin;
  const minutes = offsetMinutes(at.at, at.tz) - offsetMinutes(at.at, origin.tz);
  const fromHome = minutes === 0 ? "" : ` (${durationWords(Math.abs(minutes))} ${minutes > 0 ? "ahead of" : "behind"} ${origin.name})`;
  return `${zoneWords(at.tz, { destination: view.plan.destination, origin })} from here${fromHome}`;
}

function stopOf(entry: TimelineEntry, look: Lookup): StopModel {
  const { item, part } = entry;
  const { view, routes } = look;
  const own = item.itemId !== null;
  const at = part === "landing" ? item.end : item.start;
  const time: StopTime = entry.section === "all_day" ? { kind: "all_day" } : entry.section === "timed" && at ? { kind: "at", at: at.at, tz: at.tz } : { kind: "none" };

  const until = part === "item" && item.start && item.end && !item.allDay ? { word: item.type === "flight" ? ("Lands" as const) : ("Until" as const), at: item.end.at, tz: item.end.tz, note: entry.endNote } : null;

  let status: StopModel["status"] = null;
  if (own) {
    const row = look.itemsById.get(item.itemId!);
    // Once the trip is over nothing still "needs" anything.
    const needs = row && !look.over ? itemNeeds(row) : null;
    if (item.status === "cancelled") status = { shape: "none", label: "Called off" };
    else if (needs) status = { shape: "wait", label: `Needs ${needs}` };
    else if (item.status === "tentative") status = { shape: "going", label: "Not certain yet" };
  } else {
    status = bookingMark(item.bookingStatus);
  }

  const kind = item.bookingId ? look.bookingKind.get(item.bookingId) : undefined;
  const where = own ? [item.room, placeWords(item.place, entry.title)].filter(Boolean).join(", ") || null : item.type === "meal" ? placeWords(item.place, entry.title) : null;

  return {
    key: entry.key,
    own,
    title: curly(entry.title),
    time,
    until,
    where,
    who: look.solo ? null : whoWords(item, view.data.people),
    detail: own ? (item.owner ? `With ${item.owner}` : null) : bookedDetail(entry),
    status,
    onPage: own && look.hasPage && item.visibility !== "private" && item.status !== "cancelled",
    // Said once the day's rows are in their final order: see zoneNoteFor().
    zoneNote: null,
    href: own ? routes.item(item.itemId!) : item.bookingId && kind ? routes.booking(kind, item.bookingId) : routes.list,
  };
}

// --- conflicts ------------------------------------------------------------------------------------

/** The kind of booking that settles each kind of conflict, when it is always the same one. */
const SETTLED_IN: Partial<Record<ConflictKind, BookingKind>> = {
  no_bed: "lodging",
  tight_connection: "flight",
  lands_another_day: "flight",
  car_return: "car",
  car_before_landing: "car",
  ride_before_landing: "ride",
  early_arrival: "lodging",
  arrives_after_check_in: "lodging",
  long_wait_after_check_out: "lodging",
  seats: "ride",
};

function conflictOf(conflict: Conflict, look: Lookup): ConflictModel {
  const { view, routes } = look;
  const tools = view.words.tools;
  const base = { key: conflict.key, level: conflict.level, sentence: curly(conflict.sentence), advice: curly(conflict.action) };
  // The clocks changing, and a flight home that lands the next day, are only worth knowing: there is nothing to fix.
  if (conflict.kind === "clocks_change" || conflict.settled) return { ...base, fix: null };

  // Two things at once, and one of them is hers: that is the one she can move.
  if (conflict.kind === "overlap") {
    const ownKey = conflict.itemKeys.find((key) => key.startsWith("item:"));
    const own = ownKey ? look.itemsById.get(ownKey.slice("item:".length)) : undefined;
    if (own) return { ...base, fix: { label: `Change ${curly(own.title)}`, href: routes.item(own.id) } };
  }

  const want = SETTLED_IN[conflict.kind];
  // A night with no bed is a stay that does not exist yet: the tool, not one of its bookings.
  if (conflict.kind === "no_bed") return { ...base, fix: { label: `Open ${tools.stay}`, href: routes.tool("stay") } };
  const involved = conflict.bookingIds.map((id) => ({ id, kind: look.bookingKind.get(id) })).filter((booking): booking is { id: string; kind: BookingKind } => booking.kind !== undefined);
  const booking = (want ? involved.find((candidate) => candidate.kind === want) : undefined) ?? involved[0];
  if (booking) return { ...base, fix: { label: `Open ${tools[TOOL_FOR_KIND[booking.kind]]}`, href: routes.booking(booking.kind, booking.id) } };
  if (want) return { ...base, fix: { label: `Open ${tools[TOOL_FOR_KIND[want]]}`, href: routes.tool(TOOL_FOR_KIND[want]) } };
  return { ...base, fix: null };
}

// --- a day's travel, said at the plan's place -----------------------------------------------------

/**
 * One household's way there or way home: every flight of it, changes of planes included, as
 * the one moment that matters at the plan's place (the landing there, or the take-off from there).
 */
type Journey = {
  key: string;
  direction: "arrival" | "departure";
  bookingId: string;
  /** The flights it is made of, as `<bookingId>:<segment>`. */
  legs: string[];
  /** When it meets the plan's place, on that place's clocks. */
  at: ZonedInstant;
  date: LocalDate;
  personIds: string[];
  /** "UA 1722", "UA 2041". */
  designators: string[];
  /** The city at the other end: where they come from, or where they are headed. */
  otherEnd: string;
  /** The cities where they change planes. */
  via: string[];
  status: BookingStatus | null;
};

/** The town an airport on a flight row serves, or its code when nobody knows. */
function cityOf(place: PlaceRef | null | undefined, code: string): string {
  return place?.locality ?? code;
}

/**
 * Every journey the arrivals board reads from a recorded flight, each once (a flight two
 * households share is one journey). The board decides which flight lands at the plan's place
 * and which one leaves it; nothing about direction is worked out again here.
 */
function journeysOf(view: ScheduleView): Journey[] {
  const { data } = view;
  const board = resolveArrivals(data, view.now);
  const bookings = new Map(data.bookings.map((booking) => [booking.id, booking]));
  const legItems = new Map<string, TimelineItem>();
  for (const item of view.schedule.timeline) if (item.type === "flight" && item.bookingId && item.segmentIndex !== null) legItems.set(`${item.bookingId}:${item.segmentIndex}`, item);

  const found = new Map<string, Journey>();
  for (const side of [board.arrivals, board.departures]) {
    for (const row of side.rows) {
      const flight = row.flight;
      if (row.mode !== "flight" || !flight?.bookingId || flight.segmentIndex === null || !row.scheduled || row.status.value === "cancelled") continue;
      const booking = bookings.get(flight.bookingId);
      const segments = booking ? detailsOf(booking, "flight")?.segments : undefined;
      if (!booking || !segments || !segments[flight.segmentIndex]) continue;
      const arriving = row.direction === "arrival";
      const first = arriving ? journeyStart(segments, flight.segmentIndex) : flight.segmentIndex;
      const last = arriving ? flight.segmentIndex : journeyEnd(segments, flight.segmentIndex);
      const key = `${row.direction}:${booking.id}:${flight.segmentIndex}`;
      let journey = found.get(key);
      if (!journey) {
        const indexes = Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
        const far = arriving ? first : last;
        const farItem = legItems.get(`${booking.id}:${far}`);
        journey = {
          key,
          direction: row.direction,
          bookingId: booking.id,
          legs: indexes.map((index) => `${booking.id}:${index}`),
          at: row.scheduled,
          date: localDateOf(row.scheduled.at, row.scheduled.tz),
          personIds: [],
          designators: indexes.map((index) => legItems.get(`${booking.id}:${index}`)?.flight?.designator ?? `${segments[index].airlineIata} ${segments[index].flightNumber}`),
          otherEnd: arriving ? cityOf(farItem?.place, segments[far].originIata) : cityOf(farItem?.endPlace, segments[far].destinationIata),
          // Where they change planes: where every flight but the last one lands.
          via: indexes.slice(0, -1).map((index) => cityOf(legItems.get(`${booking.id}:${index}`)?.endPlace, segments[index].destinationIata)),
          status: booking.status,
        };
        found.set(key, journey);
      }
      for (const id of row.personIds) if (!journey.personIds.includes(id)) journey.personIds.push(id);
    }
  }
  return [...found.values()].sort((a, b) => toEpochMs(a.at.at) - toEpochMs(b.at.at) || a.key.localeCompare(b.key));
}

/**
 * Which journeys are said as rows about the plan's place, by day. The person making the plan
 * keeps her own flights leg by leg on a day when hers is the only journey (she has to catch
 * each one). Everybody else's travel, and any day when two or more households travel, is said
 * the way the place sees it: who lands and when, on the place's own clocks and in that order.
 */
function travelOf(view: ScheduleView): Pick<Lookup, "travel" | "covered"> {
  const travel = new Map<LocalDate, Journey[]>();
  const covered = new Set<string>();
  const people = view.data.people;
  if (people.length <= 1) return { travel, covered };
  const you = people.find((person) => person.role === "organizer")?.id;
  const byDay = new Map<LocalDate, Journey[]>();
  for (const journey of journeysOf(view)) byDay.set(journey.date, [...(byDay.get(journey.date) ?? []), journey]);
  for (const [date, journeys] of byDay) {
    if (journeys.length === 1 && (!you || journeys[0].personIds.includes(you))) continue;
    travel.set(date, journeys);
    for (const journey of journeys) for (const leg of journey.legs) covered.add(leg);
  }
  return { travel, covered };
}

/** Who is on a journey, to start its sentence: "Everyone", "The Minneapolis Hartleys", "You and Rob", "Ruth and Walt", "5 people". */
function travellers(personIds: readonly string[], look: Lookup): string {
  const { people, parties } = look.view.data;
  const on = new Set(personIds);
  const expected = people.filter(isExpected);
  if (expected.length > 1 && expected.every((person) => on.has(person.id))) return "Everyone";
  // Someone who has said no is not named on a flight they were booked on (finding F4).
  const mine = expected.filter((person) => on.has(person.id));
  if (mine.length === 0) return "Someone";
  const shown = firstNames(people);
  const firstOf = (person: (typeof people)[number]) => curly(shown[people.indexOf(person)]);
  // A whole household reads as its own name when it has more than three people ("The
  // Minneapolis Hartleys"), or when its name is its people's names already ("Dana and Chris").
  const partyIds = [...new Set(mine.map((person) => person.partyId))];
  if (partyIds.length === 1 && expected.filter((person) => person.partyId === partyIds[0]).every((person) => on.has(person.id))) {
    const name = parties.find((party) => party.id === partyIds[0])?.name.trim();
    const saysThem = name !== undefined && mine.every((person) => name.toLowerCase().includes(firstOf(person).toLowerCase()));
    if (name && (mine.length > 3 || saysThem) && !mine.some((person) => person.role === "organizer" && mine.length <= 3)) return curly(/^the\s/i.test(name) ? name[0].toUpperCase() + name.slice(1) : name);
  }
  if (mine.length > 3) return `${mine.length} people`;
  const names = mine.map((person) => (person.role === "organizer" ? "You" : firstOf(person)));
  return listOf([...names.filter((name) => name === "You"), ...names.filter((name) => name !== "You")]);
}

function journeyStop(journey: Journey, look: Lookup): StopModel {
  const arriving = journey.direction === "arrival";
  const who = travellers(journey.personIds, look);
  const route = `${listOf(journey.designators)} ${arriving ? "from" : "to"} ${journey.otherEnd}${journey.via.length > 0 ? `, changing in ${listOf(journey.via)}` : ""}`;
  return {
    key: `travel:${journey.key}`,
    own: false,
    title: `${who} ${arriving ? verbFor(who, "land", "lands") : verbFor(who, "fly home", "flies home")}`,
    time: { kind: "at", at: journey.at.at, tz: journey.at.tz },
    until: null,
    where: null,
    who: null,
    detail: route,
    status: bookingMark(journey.status),
    onPage: false,
    zoneNote: null,
    href: look.routes.booking("flight", journey.bookingId),
  };
}

/** Two or more journeys the same way on one day, as one row that opens. */
function travelGroup(date: LocalDate, journeys: Journey[], look: Lookup): StopModel {
  const arriving = journeys[0].direction === "arrival";
  const who = travellers([...new Set(journeys.flatMap((journey) => journey.personIds))], look);
  const last = journeys[journeys.length - 1];
  const booked = journeys.filter((journey) => journey.status && isSettled({ status: journey.status })).length;
  return {
    key: `travel:${date}:${journeys[0].direction}`,
    own: false,
    title: `${who} ${arriving ? verbFor(who, "fly in", "flies in") : verbFor(who, "fly home", "flies home")}`,
    time: { kind: "at", at: journeys[0].at.at, tz: journeys[0].at.tz },
    until: { word: arriving ? "the last lands" : "the last leaves", at: last.at.at, tz: last.at.tz, note: null },
    where: null,
    who: null,
    detail: `${journeys.length} flights`,
    status: booked === journeys.length ? { shape: "done", label: "All booked" } : { shape: "going", label: `${booked} of ${journeys.length} booked` },
    onPage: false,
    zoneNote: null,
    href: look.routes.tool("flights"),
    inside: journeys.map((journey) => journeyStop(journey, look)),
  };
}

// --- the days -------------------------------------------------------------------------------------

/** One row of a day while it is being put in order. */
type Row = {
  stop: StopModel;
  /** 0: all day. 1: at a time. 2: on the day, with no time yet. */
  rank: 0 | 1 | 2;
  /** The instant it is read at, for the order and for "now". */
  ms: number | null;
  /** The clock it is read on. */
  clock: ZonedInstant | null;
  /** A flight listed leg by leg: it never says the clocks changed (its own words name both cities). */
  leg: boolean;
  zoneChange: ZoneChange | null;
  entry: TimelineEntry | null;
};

function rowOfEntry(entry: TimelineEntry, look: Lookup): Row {
  const { item, part } = entry;
  const at = part === "landing" ? item.end : item.start;
  const timed = entry.section === "timed" && at && item.status !== "cancelled";
  return {
    stop: stopOf(entry, look),
    rank: entry.section === "all_day" ? 0 : entry.section === "timed" ? 1 : 2,
    ms: entry.section === "timed" && at ? toEpochMs(at.at) : null,
    clock: timed ? at : null,
    leg: item.type === "flight",
    zoneChange: entry.zoneChange,
    entry,
  };
}

function rowOfTravel(stop: StopModel): Row {
  const at = stop.time.kind === "at" ? { at: stop.time.at, tz: stop.time.tz } : null;
  return { stop, rank: 1, ms: at ? toEpochMs(at.at) : null, clock: at, leg: false, zoneChange: null, entry: null };
}

/** A row about people travelling: a day's travel said once, one household's landing, or a flight leg. */
const isTravel = (row: Row): boolean => row.leg || row.stop.key.startsWith("travel:");

/**
 * A check-out whose own hour comes after everyone staying there has flown: it is not something
 * to do at noon, it is something to do before leaving for the airport. The row moves ahead of
 * the day's flights and says so, with the place's own hour beside it.
 */
function checkOutBeforeFlying(rows: Row[], day: TimelineDay, look: Lookup): void {
  for (const row of rows) {
    const item = row.entry?.item;
    if (!item || item.type !== "check_out" || !item.start || row.ms === null || !/^Check out/.test(item.title)) continue;
    const mine = (other: TimelineItem) => item.everyone || other.everyone || other.personIds.some((id) => item.personIds.includes(id));
    const flights = look.view.schedule.timeline.filter((other) => other.type === "flight" && other.status !== "cancelled" && other.start !== null && other.localDate === day.date && mine(other));
    // Only the flights that leave this place: a change of planes later the same day is somebody already gone.
    const leaving = flights.filter((flight) => !flights.some((earlier) => earlier !== flight && earlier.bookingId === flight.bookingId && toEpochMs(earlier.start!.at) < toEpochMs(flight.start!.at)));
    if (leaving.length === 0 || leaving.some((flight) => toEpochMs(flight.start!.at) >= row.ms!)) continue;
    const latest = leaving.reduce((a, b) => (toEpochMs(a.start!.at) >= toEpochMs(b.start!.at) ? a : b));
    const firstTravel = rows.filter((other) => other !== row && other.ms !== null && isTravel(other)).reduce<number | null>((least, other) => (least === null || other.ms! < least ? other.ms! : least), null);
    row.stop = {
      ...row.stop,
      time: { kind: "words", words: "Before you fly" },
      until: { word: "Check-out is until", at: item.start.at, tz: item.start.tz, note: `after ${latest.flight?.designator ?? "the flight"} has left` },
    };
    row.ms = (firstTravel ?? toEpochMs(leaving[0].start!.at)) - 1;
  }
}

function dayOf(day: TimelineDay, look: Lookup, conflicts: ConflictModel[]): DayModel {
  const { view, routes } = look;
  const today = day.date === view.today;
  // Flights that are said as a household's landing or leaving are not also listed leg by leg.
  const kept = day.entries.filter((entry) => !(entry.item.type === "flight" && entry.item.bookingId && look.covered.has(`${entry.item.bookingId}:${entry.item.segmentIndex}`)));
  const rows = kept.map((entry) => rowOfEntry(entry, look));
  const journeys = look.travel.get(day.date) ?? [];
  for (const direction of ["arrival", "departure"] as const) {
    const same = journeys.filter((journey) => journey.direction === direction);
    if (same.length >= 2) rows.push(rowOfTravel(travelGroup(day.date, same, look)));
    else if (same.length === 1) rows.push(rowOfTravel(journeyStop(same[0], look)));
  }
  checkOutBeforeFlying(rows, day, look);
  // All day first, then by the instant things happen, then what has no time yet. At the same
  // minute, landing comes before what happens at the place (nobody checks in before they land);
  // otherwise ties keep the order they came in.
  const order = new Map(rows.map((row, index) => [row, index]));
  rows.sort((a, b) => a.rank - b.rank || (a.ms !== null && b.ms !== null ? a.ms - b.ms : 0) || Number(isTravel(b) && !b.leg) - Number(isTravel(a) && !a.leg) || order.get(a)! - order.get(b)!);
  for (const row of rows) row.stop = { ...row.stop, zoneNote: zoneNoteFor(row, look) };

  const nowMs = view.now.getTime();
  return {
    kind: "day",
    date: day.date,
    anchor: dayAnchor(day.date),
    label: dayWords(day.date),
    note: day.dayNumber !== null ? `Day ${day.dayNumber}` : null,
    today,
    stops: rows.map((row) => row.stop),
    nowAfter: today && rows.length > 0 ? rows.filter((row) => row.rank === 0 || (row.ms !== null && row.ms <= nowMs)).length : null,
    conflicts,
    addHref: routes.add(day.date),
  };
}

/** True for a day that would show nothing at all once its flights are said elsewhere. */
function isBare(day: TimelineDay, look: Lookup): boolean {
  if ((look.travel.get(day.date) ?? []).length > 0) return false;
  return day.entries.every((entry) => entry.item.type === "flight" && entry.item.bookingId !== null && look.covered.has(`${entry.item.bookingId}:${entry.item.segmentIndex}`));
}

function blocksOf(look: Lookup, byDate: Map<LocalDate, ConflictModel[]>): ScheduleBlock[] {
  const { view, routes } = look;
  const blocks: ScheduleBlock[] = [];
  let run: TimelineDay[] = [];
  const flush = () => {
    if (run.length > 0) {
      const from = run[0].date;
      const to = run[run.length - 1].date;
      // One day: "Fri Dec 25", and "Add" goes straight to it. Several: "Dec 22–23", and "Add" goes to "Pick a day".
      blocks.push({ kind: "gap", key: `gap-${from}`, from, to, label: run.length === 1 ? dayWords(from) : formatDateRange(from, to), days: run.length, addHref: run.length === 1 ? routes.add(from) : routes.add() });
    }
    run = [];
  };
  for (const day of view.schedule.days) {
    const conflicts = byDate.get(day.date) ?? [];
    const quiet = isBare(day, look) && conflicts.length === 0 && day.date !== view.today;
    // An empty day outside the plan's own dates is only the space between two things: not a day of the trip.
    if (quiet && day.dayNumber === null) {
      flush();
      continue;
    }
    if (quiet) {
      run.push(day);
      continue;
    }
    flush();
    blocks.push(dayOf(day, look, conflicts));
  }
  flush();
  return blocks;
}

// --- the whole screen -----------------------------------------------------------------------------

/**
 * Schedule for one plan, as its screen shows it.
 *
 *   const model = scheduleModel(view);
 *   model.sentence.title        // "3 key moments need a time and a place."
 *   model.action                // the one filled button
 *   model.blocks                // each day with its stops; empty days in a row said once
 */
export function scheduleModel(view: ScheduleView): ScheduleModel {
  const routes = scheduleRoutes(view.plan.id);
  const { plan, data, schedule } = view;
  const look: Lookup = {
    view,
    routes,
    solo: data.people.length <= 1,
    hasPage: data.site !== null,
    over: plan.status === "past" || plan.status === "archived",
    itemsById: new Map(data.items.map((item) => [item.id, item])),
    bookingKind: new Map(data.bookings.map((booking) => [booking.id, booking.kind])),
    clocks: { tz: data.plan.origin.tz, unsaid: null },
    ...travelOf(view),
  };

  const shownDates = new Set(schedule.days.map((day) => day.date));
  const byDate = new Map<LocalDate, ConflictModel[]>();
  const loose: ConflictModel[] = [];
  for (const conflict of schedule.conflicts) {
    const model = conflictOf(conflict, look);
    if (conflict.date && shownDates.has(conflict.date)) byDate.set(conflict.date, [...(byDate.get(conflict.date) ?? []), model]);
    else loose.push(model);
  }

  const blocks = blocksOf(look, byDate);
  const days = blocks.filter((block): block is DayModel => block.kind === "day");
  const things = days.reduce((sum, day) => sum + day.stops.length, 0);
  const name = view.words.timeline;
  const underWay = plan.status === "in_progress";
  // Days that are over are folded away while the plan is not: the send-by day of three weeks ago,
  // the first days of a trip that is under way. A plan that is over shows all of its days: it is the record.
  const fromToday = blocks.findIndex((block) => compareDates(block.kind === "day" ? block.date : block.to, view.today) >= 0);
  const earlier = !look.over && fromToday > 0 ? fromToday : 0;

  // The first key moment that still needs a time or a place, in the order of the days.
  const unfinished = days.flatMap((day) => day.stops).filter((stop) => stop.own && stop.status?.shape === "wait");
  const thing = view.thingsLeft.items.find((item) => item.kind === "schedule") ?? null;
  const next = underWay ? (schedule.comingUp[0] ?? null) : null;

  let sentence: ScheduleModel["sentence"];
  if (underWay) {
    sentence = {
      title: `Today is ${dayWords(view.today)}.`,
      lead: next ? null : "Nothing else is on the schedule today.",
      next: next?.start ? { title: curly(next.title), at: next.start.at, tz: next.start.tz, day: next.localDate === view.today ? null : dayWords(next.localDate) } : null,
    };
  } else if (thing) {
    sentence = { title: curly(thing.sentence), lead: thing.detail ? curly(thing.detail) : null, next: null };
  } else if (things === 0) {
    sentence = { title: `Nothing on the ${name.toLowerCase()} yet.`, lead: "What you book shows up here by itself. Add anything else: a dinner, a tour, a day out.", next: null };
  } else {
    const length = plan.startDate && plan.endDate ? diffDays(plan.startDate, plan.endDate) + 1 : null;
    const where = plan.destination ? ` in ${plan.destination.name}` : "";
    sentence = {
      title: plan.status === "past" || plan.status === "archived" ? "Here’s how the days went." : length ? `${daysWords(length)}${where}, day by day.` : `The ${name.toLowerCase()} so far.`,
      lead: plan.status === "past" || plan.status === "archived" ? null : "What you book shows up here by itself. Add anything else, and change it any time.",
      next: null,
    };
  }

  let action: ScheduleModel["action"] = { label: underWay ? "Add something to today" : "Add something", href: underWay ? routes.add(view.today) : routes.add(), icon: "add" };
  if (!underWay && thing && unfinished.length > 0) {
    const first = unfinished[0];
    const needs = first.status?.label.replace(/^Needs /, "") ?? "a time and a place";
    action = { label: unfinished.length === 1 ? `Add ${needs}` : `Start with “${first.title}”`, href: first.href, icon: "finish" };
  }

  return { routes, name, sentence, action, blocks, earlier, loose, counts: { days: days.length, things }, empty: things === 0, tz: plan.tz };
}

// --- "Pick a day" ---------------------------------------------------------------------------------

export type PickDay = { date: LocalDate; weekday: string; monthDay: string; today: boolean; title: string; sub: string | null; href: Route };

/** A plan longer than this is not listed day by day: the date field does the picking. */
export const MOST_DAYS_LISTED = 62;

/**
 * The days to choose from when adding something: every day of the plan, each with what is on
 * it so far. A plan without dates lists the days that have something on them.
 */
export function pickDays(view: ScheduleView): PickDay[] {
  const routes = scheduleRoutes(view.plan.id);
  const { plan, schedule } = view;
  const byDate = new Map(schedule.days.map((day) => [day.date, day]));
  const dates: LocalDate[] = [];
  if (plan.startDate) {
    const last = plan.endDate && compareDates(plan.endDate, plan.startDate) >= 0 ? plan.endDate : plan.startDate;
    for (let date = plan.startDate, n = 0; compareDates(date, last) <= 0 && n < MOST_DAYS_LISTED; date = addDays(date, 1), n++) dates.push(date);
  } else {
    for (const day of schedule.days) if (day.entries.length > 0) dates.push(day.date);
  }
  return dates.map((date) => {
    const day = byDate.get(date);
    // What she added says more about a day than its flights do: those lead.
    const entries = day?.entries ?? [];
    const titles = [...entries.filter((entry) => entry.item.itemId !== null), ...entries.filter((entry) => entry.item.itemId === null)].map((entry) => curly(entry.title));
    const block = dateBlockWords(date);
    const number = day?.dayNumber ?? (plan.startDate ? diffDays(plan.startDate, date) + 1 : null);
    const today = date === view.today;
    return {
      date,
      weekday: block.weekday,
      monthDay: block.date,
      today,
      title: titles.length === 0 ? "Nothing yet" : titles.length === 1 ? titles[0] : `${titles[0]} and ${titles.length - 1} more`,
      sub: [number ? `Day ${number}` : null, today ? "Today" : null].filter(Boolean).join(" · ") || null,
      href: routes.add(date),
    };
  });
}

// --- the form -------------------------------------------------------------------------------------

export type ItemValues = {
  title: string;
  /** "time": at a time. "all_day". "none": on its day, with no time yet. */
  when: "time" | "all_day" | "none";
  startTime: string;
  endTime: string;
  place: PlaceRef | null;
  who: "everyone" | "some";
  personIds: string[];
  onPage: boolean;
  keyMoment: boolean;
  description: string;
  link: string;
  room: string;
  owner: string;
};

export type ItemFormContext = {
  planId: string;
  /** The item being changed; left out when adding. */
  itemId?: string;
  day: LocalDate;
  /** "Thu Dec 24". */
  dayLabel: string;
  /** Whose clocks the times are read on: "Orlando time". */
  zone: string;
  /** Everyone on the list, to choose "some of us" from. Empty on a plan of one. */
  people: { id: string; name: string }[];
  /** Where everyone is staying, to fill "Where" in with one tap. */
  stay: { name: string; place: PlaceRef } | null;
  /** "the family’s page". Null when the plan has no page. */
  page: string | null;
  /** Who reads that page, to start a sentence: "Guests", "Travelers", "Attendees". */
  readers: string;
  /** A work event: a session has a room and someone leading it. */
  session: boolean;
  values: ItemValues;
};

/** A place for a schedule item: what a page may show of it, and nothing she typed for herself. */
export function placeForSchedule(place: PlaceRef): PlaceRef {
  const { notes: _notes, phone: _phone, url: _url, ...rest } = place;
  void _notes;
  void _phone;
  void _url;
  return rest;
}

function stayOf(view: ScheduleView): ItemFormContext["stay"] {
  for (const booking of view.data.bookings) {
    if (booking.details.kind !== "lodging" || booking.status === "cancelled" || booking.status === "not_needed") continue;
    const place = booking.details.place;
    if (!place) continue;
    return { name: booking.details.propertyName ?? place.name, place: placeForSchedule(place) };
  }
  return null;
}

/**
 * What the add and change form starts from: the day, whose clocks, who can be chosen, and the
 * answers so far. For a change, pass the stored item; its times are read on its own clocks.
 */
export function itemFormContext(view: ScheduleView, day: LocalDate, item?: ItineraryItem): ItemFormContext {
  const { plan, data } = view;
  const session = view.template.key === "work_event";
  const tz = item?.place?.tz ?? item?.startTz ?? plan.tz;
  const start = item?.startsAt ? utcToZoned(item.startsAt, item.startTz) : null;
  const end = item?.endsAt ? utcToZoned(item.endsAt, item.endTz ?? item.startTz) : null;
  const known = new Set(data.people.map((person) => person.id));
  const chosen = (item?.personIds ?? []).filter((id) => known.has(id));
  const values: ItemValues = item
    ? {
        title: item.title,
        when: item.allDay ? "all_day" : start ? "time" : "none",
        startTime: start && !item.allDay ? start.time : "",
        endTime: end && !item.allDay ? end.time : "",
        place: item.place,
        who: chosen.length > 0 ? "some" : "everyone",
        personIds: chosen,
        onPage: item.visibility !== "private",
        keyMoment: item.isKeyMoment,
        description: item.description ?? "",
        link: item.link ?? "",
        room: item.room ?? "",
        owner: item.owner ?? "",
      }
    : {
        title: "",
        when: "time",
        startTime: "",
        endTime: "",
        place: null,
        who: "everyone",
        personIds: [],
        // Her own meetings on a work trip are hers; everything else is the plan's to show.
        onPage: view.template.key !== "work_travel",
        // The first thing she adds is taken for one of the plan's key moments (that is what the
        // trip asks her for). After that it is hers to say: something small added later never
        // puts the schedule back among the things left.
        keyMoment: !data.items.some((row) => row.isKeyMoment && row.status !== "cancelled"),
        description: "",
        link: "",
        room: "",
        owner: "",
      };
  return {
    planId: plan.id,
    itemId: item?.id,
    day,
    dayLabel: dayWords(day),
    zone: zoneWords(tz, { destination: plan.destination, origin: data.plan.origin }),
    people: data.people.length > 1 ? data.people.map((person) => ({ id: person.id, name: person.name })) : [],
    stay: stayOf(view),
    page: data.site ? pageInSentence(plan) : null,
    readers: capitalize(view.words.people),
    session,
    values,
  };
}

/** One line that says when and where a thing of hers is: "Thu Dec 24 · Lakeside house". The time is drawn beside it. */
export function itemSummary(item: ItineraryItem): { day: string; where: string | null; start: { at: string; tz: string } | null; allDay: boolean } {
  return {
    day: dayWords(item.localDate),
    where: item.place?.name ?? null,
    start: item.startsAt && !item.allDay ? { at: item.startsAt.toISOString(), tz: item.startTz } : null,
    allDay: item.allDay,
  };
}

/** "9 days, 21 things." for the foot of the list. */
export function countsLine(model: Pick<ScheduleModel, "counts">): string {
  return `${daysWords(model.counts.days)}, ${thingsWords(model.counts.things)}.`;
}

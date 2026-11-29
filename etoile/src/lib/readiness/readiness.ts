// "Things left": how prepared a plan is, what is missing, and what to do next
// (product spec section 11; wording per BUILD-SPEC section 3).
//
//   const r = computeReadiness(planData, templateConfig(plan), now);
//   r.headline            // "3 things left"
//   r.thingsLeft          // plain sentences, each with a button label and where it goes
//   r.nextAction          // the one to put first
//   r.score, r.pace       // for a quiet progress ring; never the headline
//
//   toolStates(planData, templateConfig(plan), now)   // one line for each of the ten tool tiles
//
// How the number is made (product spec 11.2): ten components, each with a weight from the
// template and a credit from 0 to 1. A component that does not apply to this plan is left out
// and the rest are scaled to 100. The score shows 100 only when every counted component is
// complete; otherwise it stops at 99.
//
// Money is not part of it: a plan can be ready and over budget.

import type { Booking, Person } from "@/db/schema";
import { CATERING_NOTICE_DAYS, providerName } from "@/lib/booking/providers";
import { isSiteLive, parcelsHaveGone, parcelsHaveProblem, type ActBy, type BookingKind, type MealDetails, type RideDetails, type ShipmentDetails } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import { moneySummary } from "@/lib/money/totals";
import { isOnRecord, resolveArrivals, travelByPerson, type ArrivalRow, type ArrivalsBoard } from "@/lib/people/arrivals";
import { counts, detailsOf, flightPassengerIds, hasReplied, isExpected, isSettled, isUnderway, statusCredit, stayName } from "@/lib/people/shared";
import { sleepingPlan } from "@/lib/people/sleeping";
import { DEFAULT_PEOPLE_WORDS, type PeopleWords } from "@/lib/people/summary";
import { asSentence, clockText, count, dayText, firstNameOf, firstNames, listOf, upperFirst, type Wording } from "@/lib/people/text";
import { addDays, compareDates, diffDays, formatDate, localDateOf, toEpochMs, type InstantInput, type LocalDate } from "@/lib/time";
import { declinedBringerOf, declinedDriverOf } from "./declined";
import {
  READINESS_COMPONENTS,
  TOOLS,
  type BreakdownRow,
  type Pace,
  type Readiness,
  type ReadinessComponent,
  type ReadinessConfig,
  type ThingLeft,
  type ThingTarget,
  type ToolKey,
  type ToolState,
  type ToolTone,
  type Urgency,
} from "./types";

export type ReadinessOptions = { wording?: Wording };

// --- deadlines ------------------------------------------------------------------------------------

type Deadline = { recommended?: LocalDate; hard?: LocalDate };
type Pressure = { urgency: Urgency; level: "none" | "soon" | "past_recommended" | "past_hard"; dueBy: LocalDate | null };

/** Product spec 11.4: 3 at or past "hard by", 2 past "recommended by", 1.5 within 7 days of it, otherwise 1. */
function pressureOf(deadline: Deadline | null, today: LocalDate): Pressure {
  if (!deadline) return { urgency: 1, level: "none", dueBy: null };
  const { recommended, hard } = deadline;
  if (hard && compareDates(today, hard) >= 0) return { urgency: 3, level: "past_hard", dueBy: hard };
  if (recommended && compareDates(today, recommended) > 0) return { urgency: 2, level: "past_recommended", dueBy: hard ?? recommended };
  const next = recommended ?? hard ?? null;
  if (next && diffDays(today, next) <= 7) return { urgency: 1.5, level: "soon", dueBy: next };
  return { urgency: 1, level: "none", dueBy: next };
}

function deadlineOf(...sources: (ActBy | Deadline | null | undefined)[]): Deadline | null {
  const merged: Deadline = {};
  for (const source of sources) {
    merged.recommended ??= source?.recommended;
    merged.hard ??= source?.hard;
  }
  return merged.recommended || merged.hard ? merged : null;
}

/** True once the day a thing was best done by has gone, with no later "last day" still ahead to name. */
function isLate(deadline: Deadline | null, today: LocalDate): boolean {
  const p = pressureOf(deadline, today);
  if (p.level === "past_hard") return p.dueBy !== today;
  return p.level === "past_recommended" && !deadline?.hard;
}

/**
 * "Book by Dec 5.", "Book today.", and once the day has gone by, "Book as soon as you can."
 * Null when there is no date.
 *
 * Never "This was due …" (decision 4, finding D6): a plan made this morning is not late for
 * anything, and a thing that really is late is said as what to do now, not as a chore missed.
 */
function byWords(verb: string, deadline: Deadline | null, today: LocalDate): string | null {
  const p = pressureOf(deadline, today);
  if (!p.dueBy) return null;
  if (isLate(deadline, today)) return `${verb} as soon as you can.`;
  if (p.level === "past_hard") return `${verb} today.`;
  return `${verb} by ${formatDate(p.dueBy)}.`;
}

/**
 * The date line of a booking with its reason: "Book by Dec 5. Holiday rentals sell out.", or
 * late, "Book as soon as you can. Flights fill up closer in." The holiday is always the reason
 * when there is one; otherwise a reason is given only once the day has passed.
 */
function byWithReason(verb: string, deadline: Deadline | null, today: LocalDate, reasons: { holiday: string | null; late: string }): string | null {
  const by = byWords(verb, deadline, today);
  if (!by) return null;
  return join(by, reasons.holiday ?? (isLate(deadline, today) ? reasons.late : null));
}

const join = (...parts: (string | null | undefined | false)[]): string | null => {
  const text = parts.filter((part): part is string => typeof part === "string" && part.length > 0).join(" ");
  return text.length ? text : null;
};

// --- the working shapes ---------------------------------------------------------------------------

type Draft = {
  key: string;
  kind: ThingLeft["kind"];
  sentence: string;
  detail: string | null;
  actionLabel: string;
  target: Omit<ThingTarget, "href">;
  deadline: Deadline | null;
  /** Shown as the date that matters when it differs from what the deadline says (a to-do's own due date). */
  dueBy?: LocalDate | null;
  waiting: boolean;
  /** Its share of the component's missing points, relative to the component's other things. */
  weight: number;
  /** False for dates that order the list without making the plan "needs attention" (publishing the page). */
  affectsPace: boolean;
  /**
   * The last day this is still worth saying: the day of the moment it is about (the landing, the
   * first evening, the pick-up, the day a box had to be there, the plan's last day). After it
   * the thing is dropped and its tile goes quiet. Left out or null: it never lapses.
   */
  until?: LocalDate | null;
  /** The day that counts as "today" for this thing, when it is not today at the plan's place (a box still at home). */
  today?: LocalDate;
};

type Tile = { state: string; note: string | null; tone: ToolTone };

type Evaluation = {
  component: ReadinessComponent;
  applies: boolean;
  credit: number;
  state: string;
  things: Draft[];
  tile: Tile;
};

type Ctx = {
  input: PlanData;
  config: ReadinessConfig;
  nowMs: number;
  /** Today at the plan's place. */
  today: LocalDate;
  /** Today where the plan sets out from: the day that counts for a box that has not been sent yet. */
  todayAtOrigin: LocalDate;
  /** The plan's first and last day, when it has dates. */
  start: LocalDate | null;
  end: LocalDate | null;
  /** True from the day after the plan's first day: the way there and the first evening are behind. */
  started: boolean;
  /** True from the day after the plan's last day. */
  over: boolean;
  wording: Wording;
  words: PeopleWords & { timeline: string; keyMoments?: string };
  board: ArrivalsBoard;
  expected: Person[];
  peopleById: Map<string, Person>;
};

const KIND_OF: Partial<Record<ReadinessComponent, BookingKind>> = {
  gettingThere: "flight",
  lodging: "lodging",
  car: "car",
  rides: "ride",
  meals: "meal",
  shipAhead: "shipment",
};

const LABELS: Record<ReadinessComponent, string> = {
  gettingThere: "Getting there",
  lodging: "Stay",
  car: "Car",
  rides: "Rides",
  meals: "Food",
  shipAhead: "Send ahead",
  people: "Who's coming",
  schedule: "Schedule",
  site: "Share page",
  tasks: "To-dos",
};

const TOOL_OF: Record<ReadinessComponent, ToolKey | "hub"> = {
  gettingThere: "flights",
  lodging: "stay",
  car: "car",
  rides: "rides",
  meals: "food",
  shipAhead: "send-ahead",
  people: "people",
  schedule: "schedule",
  site: "page",
  tasks: "hub",
};

/**
 * The dates a booking should be done by. First the dates every screen shares (the config's
 * `bookingActBy`, from actByFor), so "things left", the tool's tile and Heads up give the same
 * day; then dates stored on the booking; then `own`, this file's own arithmetic for a caller
 * that passed no shared dates; then the kind's dates for the plan.
 */
function bookingDeadline(ctx: Ctx, booking: Booking, own: Deadline | null = null): Deadline | null {
  return deadlineOf(ctx.config.bookingActBy?.[booking.id], booking.actBy, own, ctx.config.actBy?.[booking.kind]);
}

/** "Google Flights" for a stored provider id; a name the registry does not know as it was typed. */
function providerWords(provider: string): string {
  return upperFirst(providerName(provider));
}

/** The day before `date`, or null. */
const dayBefore = (date: LocalDate | null | undefined): LocalDate | null => (date ? addDays(date, -1) : null);

function bookingsOf(ctx: Ctx, kind: BookingKind): Booking[] {
  return ctx.input.bookings.filter((booking) => booking.kind === kind && counts(booking));
}

/** A kind counts when the plan uses it or something of that kind exists, unless the person said it is not needed. */
function kindApplies(ctx: Ctx, kind: BookingKind): boolean {
  const { plan } = ctx.input;
  if (plan.kindsNotNeeded.includes(kind)) return false;
  const all = ctx.input.bookings.filter((booking) => booking.kind === kind);
  if (all.some(counts)) return true;
  // Every booking of the kind was marked "not needed": the person has said so.
  if (all.some((booking) => booking.status === "not_needed")) return false;
  return plan.kindsInUse.includes(kind);
}

/**
 * True for a trip, or work travel, that is for one or two people: her own trip. It has nobody
 * to invite and no page to send, so Share page is not a thing and Who's coming is only the
 * names (DESIGN.md section 1: "A trip starts with Flights, Stay, Car, Rides and Schedule").
 */
function isSmallOwnTrip(plan: Pick<PlanData["plan"], "template" | "workMode" | "expectedPeople">, onTheList: number): boolean {
  const own = plan.template === "trip" || (plan.template === "work" && plan.workMode !== "event");
  return own && Math.max(plan.expectedPeople, onTheList) < 3;
}

function average(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function names(ctx: Ctx, ids: readonly string[], limit = 3): string | null {
  const people = ids.map((id) => ctx.peopleById.get(id)).filter((p): p is Person => p !== undefined);
  if (people.length === 0) return null;
  return people.length > limit ? count(people.length, ctx.words.person, ctx.words.people) : listOf(firstNames(people));
}

const off = (ctx: Ctx, kind: BookingKind): Tile => ({
  state: ctx.input.plan.kindsNotNeeded.includes(kind) ? "Not needed" : "Not planned",
  note: null,
  tone: "off",
});

function statusTile(bookings: Booking[], bookedWords: string): Tile {
  if (bookings.length === 0) return { state: "Needs you", note: null, tone: "needs_you" };
  if (bookings.every(isSettled)) return { state: bookedWords, note: null, tone: "done" };
  if (bookings.some((b) => b.status === "looking")) return { state: "Still looking", note: null, tone: "needs_you" };
  if (bookings.some((b) => b.status === "planned")) return { state: "Planned", note: null, tone: "underway" };
  return { state: "Needs you", note: null, tone: "needs_you" };
}

// --- getting there --------------------------------------------------------------------------------

function gettingThere(ctx: Ctx): Evaluation {
  const component = "gettingThere" as const;
  const { input, today } = ctx;
  const holiday = ctx.config.holidayPeriod ? "Holiday flights fill early." : null;
  const LATE_FLIGHTS = "Flights fill up closer in.";
  const flights = bookingsOf(ctx, "flight");
  const open = flights.filter((booking) => !isSettled(booking));
  const applies = !input.plan.kindsNotNeeded.includes("flight") && (kindApplies(ctx, "flight") || input.arrivals.length > 0);
  const things: Draft[] = [];
  const fallback = ctx.config.actBy?.flight;

  for (const booking of open) {
    const deadline = bookingDeadline(ctx, booking);
    const who = open.length > 1 ? names(ctx, booking.personIds) : null;
    const forWho = who ? ` for ${who}` : "";
    const looking = booking.status === "looking";
    const by = byWithReason("Book", deadline, today, { holiday, late: LATE_FLIGHTS });
    const details = detailsOf(booking, "flight");
    const first = details?.segments[0];
    things.push({
      key: `flights:${booking.id}`,
      kind: "flights",
      sentence: looking ? `Did you book the flights${forWho}?` : `Book the flights${forWho}.`,
      detail: join(looking && (booking.provider ? `You were looking on ${providerWords(booking.provider)}.` : "You went looking and have not said how it went."), by),
      // Its own day when it has one, else the day the plan starts.
      until: details?.search?.departDate ?? (first ? localDateOf(first.departsAt, first.originTz) : ctx.start),
      actionLabel: looking ? "Add the booking" : "Find flights",
      target: { tool: "flights", bookingId: booking.id },
      deadline,
      waiting: false,
      weight: Math.max(1, booking.personIds.length) * (1 - (statusCredit(booking.status) ?? 0)),
      affectsPace: true,
    });
  }

  const n = ctx.expected.length;
  if (n === 0) {
    const credit = average(flights.map((booking) => statusCredit(booking.status) ?? 0));
    if (flights.length === 0) {
      const deadline = deadlineOf(fallback);
      const by = byWithReason("Book", deadline, today, { holiday, late: LATE_FLIGHTS });
      things.push({
        key: "flights:none",
        kind: "flights",
        sentence: "Add your flights.",
        detail: join("Search with your dates filled in, or add what you already booked.", by),
        actionLabel: "Add flights",
        target: { tool: "flights" },
        deadline,
        waiting: false,
        weight: 1,
        affectsPace: true,
        until: ctx.end,
      });
    }
    return { component, applies, credit, state: flights.length ? (credit === 1 ? "Booked" : "Not booked yet") : "No flights yet", things, tile: statusTile(flights, "Booked") };
  }

  const travel = travelByPerson(ctx.board);
  /** Credit from a flight that is being arranged but not recorded yet: it has no segments, so it counts for both ways. */
  const arranging = (personId: string): number =>
    Math.max(0, ...open.filter((booking) => flightPassengerIds(booking, input).includes(personId)).map((booking) => statusCredit(booking.status) ?? 0));

  // A flight booking with nothing recorded on it yet already has its own line ("Book the
  // flights."). The people it stands for are not listed a second time as having no travel: the
  // people ticked on it, or everyone when nobody is ticked.
  const pending = open.filter((booking) => (detailsOf(booking, "flight")?.segments.length ?? 0) === 0);
  const pendingForAll = pending.some((booking) => booking.personIds.length === 0);
  const spokenFor = (personId: string) => pendingForAll || pending.some((booking) => booking.personIds.includes(personId));

  let sum = 0;
  const missingThere: string[] = [];
  const missingHome: string[] = [];
  let complete = 0;
  let flying = true;
  for (const person of ctx.expected) {
    const mine = travel.get(person.id);
    const there = isOnRecord(mine?.arrival);
    const home = isOnRecord(mine?.departure);
    const partial = arranging(person.id);
    sum += 0.6 * (there ? 1 : partial) + 0.4 * (home ? 1 : partial);
    if (there && home) complete += 1;
    if (!there && partial === 0 && !spokenFor(person.id)) missingThere.push(person.id);
    if (!home && partial === 0 && !spokenFor(person.id)) missingHome.push(person.id);
    if ((there && mine!.arrival!.mode !== "flight") || (home && mine!.departure!.mode !== "flight")) flying = false;
  }
  const credit = sum / n;

  const unlisted = flights.some((booking) => isSettled(booking) && flightPassengerIds(booking, input).length === 0);
  const hint = unlisted ? "If they are on a flight you already added, tick their names on it." : null;
  const deadline = deadlineOf(fallback);
  // "We don't know how Ruth is getting there yet.": said the way a neighbour would, never "on record".
  const unknown = (who: string, ids: string[], where: string) =>
    ids.length === n ? `We don't know how anyone is getting ${where} yet.` : `We don't know how ${who} ${ids.length === 1 ? "is" : "are"} getting ${where} yet.`;
  const missing = (key: string, ids: string[], solo: string, group: (who: string) => string, share: number, until: LocalDate | null) => {
    if (ids.length === 0) return;
    const who = names(ctx, ids) ?? "";
    things.push({
      key: `flights:${key}`,
      kind: "flights",
      sentence: n === 1 ? solo : group(who),
      detail: join(n === 1 ? "Add your flight, or say you are driving." : "Add their flight, or say they are driving.", n === 1 ? null : hint, byWords("Book", deadline, today)),
      actionLabel: n === 1 ? "Add your travel" : "Add their travel",
      target: { tool: n === 1 ? "flights" : "people" },
      deadline,
      waiting: false,
      weight: ids.length * share,
      affectsPace: true,
      until,
    });
  };
  // Once the plan has started the way there is behind them; the way home is still worth asking about.
  const same = !ctx.started && missingThere.length > 0 && missingThere.length === missingHome.length && missingThere.every((id) => missingHome.includes(id));
  if (same) {
    missing("missing", missingThere, "Add how you are getting there and back.", (who) => unknown(who, missingThere, "there"), 1, ctx.end);
  } else {
    missing("missing-there", missingThere, "Add how you are getting there.", (who) => unknown(who, missingThere, "there"), 0.6, ctx.start);
    missing("missing-home", missingHome, "Add how you are getting home.", (who) => unknown(who, missingHome, "home"), 0.4, ctx.end);
  }

  const thereCount = n - ctx.expected.filter((person) => !isOnRecord(travel.get(person.id)?.arrival)).length;
  const homeCount = n - ctx.expected.filter((person) => !isOnRecord(travel.get(person.id)?.departure)).length;
  const state =
    complete === n
      ? flying
        ? `${n} of ${n} seats booked, both ways`
        : n === 1
          ? "There and back, sorted"
          : `All ${n} have a way there and back`
      : `${thereCount} of ${n} have a way there, ${homeCount} of ${n} a way home`;

  let tile: Tile;
  if (complete === n) tile = { state: n === 1 ? (flying ? "Booked" : "Sorted") : flying ? `All ${n} booked` : `All ${n} sorted`, note: null, tone: "done" };
  else if (thereCount > 0 || homeCount > 0) {
    // The way there is the headline; trips home still missing go in the note.
    const note = homeCount < n ? `${count(n - homeCount, "trip")} home to add` : null;
    tile = { state: `${thereCount} of ${n} ${flying ? "booked" : "sorted"}`, note, tone: "needs_you" };
  } else tile = statusTile(open, "Booked");

  return { component, applies, credit, state, things, tile };
}

// --- stay -----------------------------------------------------------------------------------------

function lodging(ctx: Ctx, now: InstantInput): Evaluation {
  const component = "lodging" as const;
  const { input, today } = ctx;
  const holiday = ctx.config.holidayPeriod ? "Holiday stays go early." : null;
  const LATE_STAYS = "The good places go first.";
  const stays = bookingsOf(ctx, "lodging");
  const open = stays.filter((booking) => !isSettled(booking));
  const sleeping = sleepingPlan(input, now);
  const fallback = ctx.config.actBy?.lodging;
  const things: Draft[] = [];

  // The last night anyone could still book: the night before the plan's last day.
  const lastNight = ctx.end && ctx.start && compareDates(ctx.end, ctx.start) > 0 ? dayBefore(ctx.end) : ctx.end;
  for (const booking of open) {
    const deadline = bookingDeadline(ctx, booking);
    const named = detailsOf(booking, "lodging")?.propertyName ?? detailsOf(booking, "lodging")?.place?.name ?? null;
    const looking = booking.status === "looking";
    const by = byWithReason("Book", deadline, today, { holiday, late: LATE_STAYS });
    things.push({
      key: `stay:${booking.id}`,
      kind: "stay",
      sentence: looking ? (named ? `Did you book ${named}?` : "Did you book a place to stay?") : named ? `Book ${named}.` : "Find a place to stay.",
      detail: join(looking && (booking.provider ? `You were looking on ${providerWords(booking.provider)}.` : null), by),
      until: dayBefore(detailsOf(booking, "lodging")?.checkOutDate) ?? lastNight,
      actionLabel: looking ? "Add the booking" : named ? "Book the stay" : "Find a stay",
      target: { tool: "stay", bookingId: booking.id },
      deadline,
      waiting: false,
      weight: 1 - (statusCredit(booking.status) ?? 0),
      affectsPace: true,
    });
  }

  let credit: number;
  let applies = kindApplies(ctx, "lodging");
  if (sleeping.credit !== null) {
    credit = sleeping.credit;
    if (stays.length === 0) {
      const deadline = deadlineOf(fallback);
      const by = byWithReason("Book", deadline, today, { holiday, late: LATE_STAYS });
      const nights = sleeping.nights.length;
      things.push({
        key: "stay:none",
        kind: "stay",
        sentence: "Find a place to stay.",
        detail: join(`${count(nights, "night")} for ${count(ctx.expected.length, "person", "people")}.`, by),
        actionLabel: "Find a stay",
        target: { tool: "stay" },
        deadline,
        waiting: false,
        weight: 1,
        affectsPace: true,
        until: lastNight,
      });
    } else if (stays.some(isUnderway)) {
      // Nights nobody has arranged anything for, once a stay with dates is on record. Nights on
      // a stay that is only planned are covered by its own line above, and a bare "Needs you"
      // stay is already the one line: "Find a place to stay."
      for (const gap of sleeping.gaps.slice(0, 3)) {
        const who = gap.everyone ? null : names(ctx, gap.personIds);
        const have = gap.personIds.length === 1 ? "has" : "have";
        const deadline = deadlineOf(fallback);
        things.push({
          key: `stay:gap:${gap.from}:${[...gap.personIds].sort().join(",")}`,
          kind: "stay",
          sentence: who ? `${upperFirst(who)} ${have} nowhere to stay on ${gap.when}.` : `Nowhere to stay on ${gap.when} yet.`,
          detail: join("Add a stay, or check the dates on the one you have.", byWords("Book", deadline, today)),
          actionLabel: "Sort out the stay",
          target: { tool: "stay" },
          deadline,
          waiting: false,
          weight: gap.nights.length * gap.personIds.length,
          affectsPace: true,
          until: gap.to,
        });
      }
    }
  } else {
    // Nobody needs a bed that can be counted (no dates, no people, a one-day plan, or everyone lives there).
    credit = average(stays.map((booking) => statusCredit(booking.status) ?? 0));
    const countable = ctx.expected.length > 0 && input.plan.startDate !== null && input.plan.endDate !== null;
    if (stays.length === 0) {
      if (countable) applies = false;
      else {
        things.push({
          key: "stay:none",
          kind: "stay",
          sentence: "Find a place to stay.",
          detail: byWithReason("Book", deadlineOf(fallback), today, { holiday, late: LATE_STAYS }),
          actionLabel: "Find a stay",
          target: { tool: "stay" },
          deadline: deadlineOf(fallback),
          waiting: false,
          weight: 1,
          affectsPace: true,
          until: lastNight,
        });
      }
    }
  }

  const stayNames = [...new Set(stays.filter(isSettled).map(stayName))];
  const complete = credit === 1;
  const state =
    sleeping.credit !== null
      ? complete
        ? `${listOf(stayNames)}, ${count(sleeping.nights.length, "night")}, ${ctx.expected.length === 1 ? "sorted" : `all ${ctx.expected.length}`}`
        : `${sleeping.booked} of ${sleeping.needed} nights booked`
      : complete
        ? `Booked: ${listOf(stayNames)}`
        : stays.length
          ? "Not booked yet"
          : "Nowhere to stay yet";

  let tile: Tile;
  if (complete && stayNames.length === 1) tile = { state: `Booked: ${stayNames[0]}`, note: null, tone: "done" };
  else if (complete) tile = { state: `${count(stayNames.length, "stay")} booked`, note: null, tone: "done" };
  else if (stayNames.length > 0 && sleeping.credit !== null) {
    tile = { state: `${sleeping.booked} of ${sleeping.needed} nights booked`, note: stayNames.length === 1 ? stayNames[0] : null, tone: "needs_you" };
  } else if (open.length === 1 && open[0].status === "planned") {
    const named = detailsOf(open[0], "lodging")?.propertyName;
    tile = { state: named ? `Planned: ${named}` : "Planned", note: null, tone: "underway" };
  } else tile = statusTile(stays, "Booked");

  return { component, applies, credit, state, things, tile };
}

// --- car ------------------------------------------------------------------------------------------

function carWord(booking: Booking | undefined): string {
  switch (booking ? detailsOf(booking, "car")?.vehicleClass : undefined) {
    case "minivan":
      return "minivan";
    case "van":
      return "van";
    case "suv":
      return "SUV";
    case "pickup":
      return "truck";
    default:
      return "car";
  }
}

const aOrAn = (word: string) => (/^(SUV|[aeiou])/i.test(word) ? `an ${word}` : `a ${word}`);

function car(ctx: Ctx): Evaluation {
  const component = "car" as const;
  const { today } = ctx;
  const cars = bookingsOf(ctx, "car");
  const open = cars.filter((booking) => !isSettled(booking));
  const holiday = ctx.config.holidayPeriod ? "Holiday rentals sell out." : null;
  const fallback = ctx.config.actBy?.car;
  const things: Draft[] = [];

  const draft = (booking: Booking | undefined): Draft => {
    const word = carWord(booking);
    const deadline = booking ? bookingDeadline(ctx, booking) : deadlineOf(fallback);
    const looking = booking?.status === "looking";
    const by = byWithReason("Book", deadline, today, { holiday, late: "Rental cars get scarce closer in." });
    const pickup = booking ? detailsOf(booking, "car")?.pickupAt : undefined;
    return {
      key: booking ? `car:${booking.id}` : "car:none",
      kind: "car",
      sentence: looking ? `Did you book the ${word}?` : `Find the ${word}.`,
      detail: join(looking && booking?.provider ? `You were looking on ${providerWords(booking.provider)}.` : null, by),
      // The day it would be picked up: its own, else the plan's first day.
      until: pickup ? localDateOf(pickup.at, pickup.tz) : ctx.start,
      actionLabel: looking ? "Add the booking" : `Find ${aOrAn(word)}`,
      target: booking ? { tool: "car", bookingId: booking.id } : { tool: "car" },
      deadline,
      waiting: false,
      weight: 1 - (booking ? (statusCredit(booking.status) ?? 0) : 0),
      affectsPace: true,
    };
  };
  if (cars.length === 0) things.push(draft(undefined));
  for (const booking of open) things.push(draft(booking));

  const credit = average(cars.map((booking) => statusCredit(booking.status) ?? 0));
  const company = cars.length === 1 ? (detailsOf(cars[0], "car")?.company ?? cars[0].vendorName) : null;
  const tile = statusTile(cars, company ? `Booked: ${company}` : "Booked");
  return { component, applies: kindApplies(ctx, "car"), credit, state: tile.state, things, tile };
}

// --- rides ----------------------------------------------------------------------------------------

function rideName(details: RideDetails | null): string {
  if (details?.fromPlace?.kind === "airport") return "airport pickup";
  if (details?.toPlace?.kind === "airport") return "ride to the airport";
  return "ride";
}

/**
 * True for the bare ride a new plan starts with: nobody has said who it is for, where it goes
 * or when. It is the tool's place in the plan, not a ride to plan yet (finding F29: a
 * brand-new plan must not say "Plan the ride. Reserve by Dec 12" before any flight is known).
 */
function isUntouchedRide(booking: Booking): boolean {
  if (booking.status !== "needed" || booking.provider || booking.vendorName || booking.startsAt) return false;
  const details = detailsOf(booking, "ride");
  if (!details) return true;
  return !details.rideType && !details.fromPlace && !details.toPlace && !details.pickupAt && !details.driverPersonId && details.passengerIds.length === 0 && details.arrivalIds.length === 0;
}

function rides(ctx: Ctx): Evaluation {
  const component = "rides" as const;
  const { today } = ctx;
  const rows = [...ctx.board.arrivals.rows, ...ctx.board.departures.rows].filter((row) => row.status.value !== "cancelled");
  const needing = rows.filter((row) => row.ride.credit !== null);
  const linked = new Set(rows.map((row) => row.ride.rideBookingId).filter((id): id is string => id !== null));
  const bookings = bookingsOf(ctx, "ride").filter((booking) => !isUntouchedRide(booking));
  const loose = bookings.filter((booking) => !linked.has(booking.id));
  const things: Draft[] = [];
  // A ride someone was going to drive, who has since said they can't make it, is open again
  // whatever its status says (decision 9).
  const driverGone = (booking: Booking): Person | null => declinedDriverOf(booking, ctx.peopleById);
  const creditOf = (booking: Booking) => (driverGone(booking) ? 0 : (statusCredit(booking.status) ?? 0));
  const settledRide = (booking: Booking) => isSettled(booking) && !driverGone(booking);

  const credits = [...needing.map((row) => row.ride.credit ?? 0), ...loose.map(creditOf)];
  const total = credits.length;
  const credit = average(credits);

  // A landing or a flight that has already happened is not something to arrange any more.
  const ahead = needing.filter((row) => !row.past);

  // People who asked for a ride and have none, a day at a time.
  const byDay = new Map<string, ArrivalRow[]>();
  for (const row of ahead) {
    if (row.ride.state !== "needs_ride") continue;
    // Its own ride is open again because the driver can't come: that ride's line says so, once.
    const meets = row.ride.rideBookingId ? bookings.find((booking) => booking.id === row.ride.rideBookingId) : undefined;
    if (meets && driverGone(meets)) continue;
    const key = `${row.direction}:${row.localDate ?? "undated"}`;
    byDay.set(key, [...(byDay.get(key) ?? []), row]);
  }
  /** Whoever was down to collect one of these rows and has since said no. */
  const lostDriver = (dayRows: ArrivalRow[]): Person | null => {
    for (const row of dayRows) {
      const stored = row.arrivalId ? ctx.input.arrivals.find((arrival) => arrival.id === row.arrivalId) : undefined;
      const driver = stored?.driverPersonId ? ctx.peopleById.get(stored.driverPersonId) : undefined;
      if (driver && driver.rsvpStatus === "no") return driver;
    }
    return null;
  };
  for (const [key, dayRows] of byDay) {
    const ids = dayRows.flatMap((row) => row.personIds);
    const date = dayRows[0].localDate;
    const arriving = dayRows[0].direction === "arrival";
    const who = names(ctx, ids) ?? dayRows.map((row) => row.partyName).join(", ");
    const one = ids.length === 1;
    // Product spec D4: worth a look a week out, urgent two days out.
    const deadline = date ? { recommended: addDays(date, -7), hard: addDays(date, -2) } : null;
    things.push({
      key: `rides:needs:${key}`,
      kind: "rides",
      sentence: arriving
        ? date
          ? `${upperFirst(who)} ${one ? "lands" : "land"} ${dayText(date)} with no ride.`
          : `${upperFirst(who)} ${one ? "needs" : "need"} a ride from the airport.`
        : `${upperFirst(who)} ${one ? "needs" : "need"} a ride to the airport${date ? ` on ${dayText(date)}` : ""}.`,
      detail: join(lostDriver(dayRows) && `${firstNameOf(lostDriver(dayRows)!.name)} was driving and can't make it.`, "Pick someone to drive, or plan a ride."),
      actionLabel: "Sort out the ride",
      target: { tool: "rides" },
      deadline,
      waiting: false,
      weight: dayRows.length,
      affectsPace: true,
      until: date ?? ctx.end,
    });
  }

  // Arrivals where nobody has said whether a ride is needed. The organizer's own household is
  // theirs to decide; everyone else has to be asked.
  const unknown = ahead.filter((row) => row.ride.state === "unknown");
  const isOwn = (row: ArrivalRow) => row.personIds.some((id) => ctx.peopleById.get(id)?.role === "organizer") || ctx.expected.length === 1;
  const askAbout = (key: string, rows: ArrivalRow[], sentence: string, detail: string, actionLabel: string, tool: "rides" | "people") => {
    if (rows.length === 0) return;
    const dates = rows.map((row) => row.localDate).filter((d): d is LocalDate => d !== null).sort(compareDates);
    things.push({
      key,
      kind: "rides",
      sentence,
      detail,
      actionLabel,
      target: { tool },
      deadline: dates.length ? { recommended: addDays(dates[0], -7), hard: addDays(dates[0], -2) } : null,
      waiting: false,
      weight: rows.length,
      affectsPace: true,
      until: dates.length ? dates[dates.length - 1] : ctx.end,
    });
  };
  const own = unknown.filter(isOwn);
  const others = unknown.filter((row) => !isOwn(row));
  const otherParties = [...new Set(others.map((row) => row.partyName))];
  askAbout("rides:own", own, "Decide how you are getting from the airport.", "A ride, a car you rent, or someone picking you up.", "Plan the ride", "rides");
  askAbout(
    "rides:unknown",
    others,
    otherParties.length <= 2 ? `Ask ${listOf(otherParties)} about a ride.` : `Ask ${count(otherParties.length, ctx.words.party, ctx.words.parties)} about a ride.`,
    "Nobody has said whether they need one from the airport.",
    "See arrivals",
    "people",
  );

  for (const booking of bookings) {
    if (settledRide(booking)) continue;
    const details = detailsOf(booking, "ride");
    // A ride whose time has come and gone is over, reserved or not.
    if (details?.pickupAt && toEpochMs(details.pickupAt.at) < ctx.nowMs) continue;
    const name = rideName(details);
    const gone = driverGone(booking);
    const date = details?.pickupAt ? localDateOf(details.pickupAt.at, details.pickupAt.tz) : null;
    // Product spec 10.4: reserve two days ahead; the last moment is about three hours before
    // pick-up, which for a ride in the small hours is the evening before.
    const lastMoment = details?.pickupAt ? localDateOf(toEpochMs(details.pickupAt.at) - 3 * 3_600_000, details.pickupAt.tz) : null;
    const deadline = bookingDeadline(ctx, booking, date ? { recommended: addDays(date, -2), hard: lastMoment ?? date } : null);
    const looking = !gone && booking.status === "looking";
    const when = details?.pickupAt ? `${dayText(date!)} at ${clockText(details.pickupAt.at, details.pickupAt.tz, ctx.wording)}` : null;
    const personal = gone !== null || details?.rideType === "personal_pickup";
    things.push({
      key: `rides:${booking.id}`,
      kind: "rides",
      sentence: gone
        ? `Find a new driver for the ${name}.`
        : looking
          ? `Did you reserve the ${name}?`
          : booking.status === "needed"
            ? `Plan the ${name}.`
            : personal
              ? `Find a driver for the ${name}.`
              : `Reserve the ${name}.`,
      detail: join(gone && `${firstNameOf(gone.name)} was driving and can't make it.`, when && `Planned for ${when}.`, byWords(personal ? "Settle it" : "Reserve", deadline, today)),
      actionLabel: looking ? "Add the booking" : personal ? "Pick a driver" : booking.status === "needed" ? "Plan the ride" : "Reserve the ride",
      target: { tool: "rides", bookingId: booking.id },
      deadline,
      waiting: false,
      weight: 1 - creditOf(booking),
      affectsPace: true,
      until: date ?? ctx.end,
    });
  }

  const kind = kindApplies(ctx, "ride");
  let applies = kind || needing.length > 0;
  let waiting = false;
  const solo = ctx.expected.length <= 1 && ctx.input.plan.expectedPeople <= 1;
  if (total === 0) {
    if (rows.length > 0) applies = false; // Everyone on the board is covered: own car, rental car, already there.
    else if (applies) {
      waiting = true;
      things.push({
        key: "rides:none",
        kind: "rides",
        // Said as what will happen, not as a chore: there is nothing to plan until a flight is known.
        sentence: solo ? "Your ride from the airport comes after your flights." : "Rides come after flights.",
        detail: solo ? "Once your flight is in, we'll work out when you need it." : "Once flights are in, you'll see who needs picking up.",
        actionLabel: solo ? "See rides" : "See arrivals",
        target: { tool: solo ? "rides" : "people" },
        deadline: null,
        waiting: true,
        weight: 1,
        affectsPace: false,
        until: ctx.start,
      });
    }
  }

  const sorted = credits.filter((c) => c === 1).length;
  const state = total === 0 ? (waiting ? "Waiting for arrivals" : "Nothing to arrange") : `${sorted} of ${count(total, "ride")} sorted`;

  const needCount = ahead.filter((row) => row.ride.state === "needs_ride").reduce((sum, row) => sum + row.headCount, 0);
  const isOver = (booking: Booking) => {
    const pickup = detailsOf(booking, "ride")?.pickupAt;
    return pickup !== undefined && toEpochMs(pickup.at) < ctx.nowMs;
  };
  const openBookings = bookings.filter((booking) => !settledRide(booking) && !isOver(booking));
  let tile: Tile;
  if (total === 0) tile = waiting ? { state: "Nothing to plan yet", note: null, tone: "waiting" } : { state: "Everyone is covered", note: null, tone: "done" };
  else if (needCount > 0) tile = { state: `${needCount} ${needCount === 1 ? "needs" : "need"} a ride`, note: null, tone: "needs_you" };
  // Her own ride is hers to decide; only other households are "to ask".
  else if (others.length > 0) tile = { state: `${count(others.length, ctx.words.party, ctx.words.parties)} to ask`, note: null, tone: "needs_you" };
  else if (own.length > 0) tile = { state: "Decide your ride", note: null, tone: "needs_you" };
  else if (openBookings.length === 1 && (total === 1 || (bookings.length === 1 && needing.every((row) => row.ride.rideBookingId === openBookings[0].id)))) {
    // One ride to settle, however many households it meets: one run from the airport is one thing.
    const b = openBookings[0];
    const word = driverGone(b) ? "needs a driver" : b.status === "looking" ? "still open" : b.status === "needed" ? "to plan" : "planned";
    tile = { state: `${upperFirst(rideName(detailsOf(b, "ride")))} ${word}`, note: null, tone: b.status === "planned" && !driverGone(b) ? "underway" : "needs_you" };
  } else if (openBookings.length > 0) tile = { state: `${sorted} of ${count(total, "ride")} set`, note: `${openBookings.length} still to reserve`, tone: "underway" };
  // Whatever was not settled is behind them now (a landing nobody arranged a ride for): say so quietly.
  else if (sorted < total) tile = { state: sorted > 0 ? `${sorted} of ${count(total, "ride")} set` : "Not planned", note: null, tone: "off" };
  else if (total === 1 && bookings.length === 1) tile = { state: `${upperFirst(rideName(detailsOf(bookings[0], "ride")))} set`, note: null, tone: "done" };
  else tile = { state: `${count(total, "ride")} set`, note: null, tone: "done" };

  return { component, applies, credit, state, things, tile };
}

// --- food -----------------------------------------------------------------------------------------

function mealName(booking: Booking, details: MealDetails | null): string {
  if (details?.mealType === "groceries") return "the groceries";
  if (details?.mealType === "catering") return "the catering";
  const vendor = details?.vendorName ?? booking.vendorName;
  return vendor ? `the food from ${vendor}` : "the food delivery";
}

/** True for the bare food booking a new plan starts with: no kind of meal, no day, no place, no list. */
function isUntouchedMeal(booking: Booking): boolean {
  if (booking.status !== "needed" || booking.provider || booking.vendorName || booking.startsAt || booking.guestProvided) return false;
  const details = detailsOf(booking, "meal");
  if (!details) return true;
  return !details.mealType && !details.vendorName && !details.windowStart && !details.deliverToPlace && details.list.length === 0;
}

function meals(ctx: Ctx): Evaluation {
  const component = "meals" as const;
  const { today } = ctx;
  // The bare booking a new plan starts with is the tool's place in the plan: "Plan the food."
  const orders = bookingsOf(ctx, "meal").filter((booking) => !isUntouchedMeal(booking));
  const fallback = ctx.config.actBy?.meal;
  const things: Draft[] = [];
  const credits: number[] = [];
  let waitingCount = 0;
  let reopened = 0;

  for (const booking of orders) {
    const details = detailsOf(booking, "meal");
    // Something a guest was bringing, and the guest has since said they can't make it: that
    // meal is open again (decision 9), until its day has passed.
    const bringer = declinedBringerOf(booking, ctx.input.people);
    if (bringer) {
      const day = details?.windowStart ? localDateOf(details.windowStart.at, details.windowStart.tz) : booking.startsAt ? localDateOf(booking.startsAt, booking.startTz ?? ctx.input.plan.tz) : null;
      credits.push(0);
      reopened += 1;
      things.push({
        key: `food:${booking.id}`,
        kind: "food",
        sentence: day ? `Plan the food for ${dayText(day)}.` : "Plan the food again.",
        detail: `${firstNameOf(bringer.name)} was bringing it and can't make it.`,
        actionLabel: "Plan it",
        target: { tool: "food", bookingId: booking.id },
        deadline: day ? { recommended: addDays(day, -2), hard: day } : null,
        dueBy: day,
        waiting: false,
        weight: 1,
        affectsPace: true,
        until: day ?? ctx.end,
      });
      continue;
    }
    const shared = ctx.config.bookingActBy?.[booking.id];
    // A caterer takes orders any time: there is no window to wait for.
    const catering = details?.mealType === "catering";
    const opensOn = shared ? (shared.opensOn ?? null) : catering ? null : (details?.orderOpensOn ?? booking.actBy.opensOn ?? null);
    const windowClosed = booking.status === "planned" && opensOn !== null && compareDates(today, opensOn) < 0;
    // Product spec 11.2: planned and waiting for the provider's window to open counts as half done.
    credits.push(windowClosed ? 0.5 : (statusCredit(booking.status) ?? 0));
    if (isSettled(booking)) continue;

    const name = mealName(booking, details);
    const date = details?.windowStart ? localDateOf(details.windowStart.at, details.windowStart.tz) : null;
    const forDay = date ? ` for ${dayText(date)}` : "";
    // The last day to order: the day before delivery, or the caterer's notice.
    const lastOrderDay = date ? addDays(date, catering ? -CATERING_NOTICE_DAYS : -1) : undefined;
    const deadline = bookingDeadline(ctx, booking, { recommended: opensOn ?? undefined, hard: lastOrderDay });
    const until = date ?? ctx.end;
    if (windowClosed) {
      waitingCount += 1;
      things.push({
        key: `food:${booking.id}`,
        kind: "food",
        sentence: `${upperFirst(name)} can be ordered from ${formatDate(opensOn!)}.`,
        detail: join(date && `Planned for ${dayText(date)}.`, "The order window is not open yet."),
        actionLabel: "See the plan",
        target: { tool: "food", bookingId: booking.id },
        deadline,
        waiting: true,
        weight: 0.5,
        affectsPace: false,
        until,
      });
      continue;
    }
    const looking = booking.status === "looking";
    // "Best done by" for food is the day the window opens, so the date worth showing is the last day.
    const lastDay = deadline?.hard ?? null;
    things.push({
      key: `food:${booking.id}`,
      kind: "food",
      sentence: looking ? `Did you order ${name}${forDay}?` : booking.status === "needed" ? `Plan ${name}${forDay}.` : `Order ${name}${forDay}.`,
      detail: join(booking.status === "planned" && opensOn && "The order window is open.", byWords("Order", lastDay ? { hard: lastDay } : null, today)),
      actionLabel: looking ? "Add the order" : booking.status === "needed" ? "Plan it" : "Place the order",
      target: { tool: "food", bookingId: booking.id },
      deadline,
      dueBy: lastDay,
      waiting: false,
      weight: 1 - (statusCredit(booking.status) ?? 0),
      affectsPace: true,
      until,
    });
  }

  if (orders.length === 0) {
    things.push({
      key: "food:none",
      kind: "food",
      sentence: "Plan the food.",
      detail: "Dinner on the first night, or groceries waiting at the door.",
      actionLabel: "Plan food",
      target: { tool: "food" },
      deadline: deadlineOf(fallback),
      waiting: false,
      weight: 1,
      affectsPace: true,
      // It is about the first evening.
      until: ctx.start,
    });
  }

  const placed = orders.filter(isSettled).length - reopened;
  const open = orders.length - placed;
  const state = orders.length === 0 ? "Nothing planned yet" : `${placed} of ${count(orders.length, "order")} placed`;
  let tile: Tile;
  if (orders.length === 0) tile = { state: "Needs you", note: null, tone: "needs_you" };
  // A night settled without a delivery (a table, someone cooking, a guest bringing it: a meal
  // with no kind of order) is a meal, not a delivery.
  else if (placed > 0) {
    const allDelivered = orders.filter(isSettled).every((booking) => detailsOf(booking, "meal")?.mealType !== undefined);
    tile = { state: `${allDelivered ? count(placed, "delivery", "deliveries") : count(placed, "meal")} set`, note: reopened ? `${reopened} to plan again` : open ? `${open} more planned` : null, tone: open > waitingCount ? "needs_you" : open ? "waiting" : "done" };
  }
  else if (reopened > 0) tile = { state: `${count(reopened, "meal")} to plan again`, note: null, tone: "needs_you" };
  else if (orders.some((booking) => booking.status === "looking")) tile = { state: "Still looking", note: null, tone: "needs_you" };
  else if (orders.some((booking) => booking.status === "planned")) tile = { state: `${count(open, "delivery", "deliveries")} planned`, note: null, tone: open > waitingCount ? "needs_you" : "waiting" };
  else tile = { state: "Needs you", note: null, tone: "needs_you" };

  return { component, applies: kindApplies(ctx, "meal"), credit: average(credits), state, things, tile };
}

// --- send ahead -----------------------------------------------------------------------------------

function parcelNoun(details: ShipmentDetails | null): [string, string] {
  switch (details?.shipmentKind) {
    case "luggage":
      return ["bag", "bags"];
    case "mail":
      return ["package", "packages"];
    case "retail_order":
      return ["order", "orders"];
    default:
      return ["box", "boxes"];
  }
}

type ShipmentStage = "planning" | "ready" | "on_its_way" | "problem" | "arrived";

function shipmentStage(booking: Booking, details: ShipmentDetails | null): { stage: ShipmentStage; credit: number } {
  const parcels = details?.parcels ?? [];
  const arrived = (status: string) => status === "delivered" || status === "picked_up";
  if (booking.status === "done" || (parcels.length > 0 && parcels.every((parcel) => arrived(parcel.status)))) return { stage: "arrived", credit: 1 };
  // "Has it been sent" is read in one place for the whole app (parcelsHaveGone): a parcel
  // marked as a problem was sent, and must never come back as something to send.
  if (parcelsHaveGone(parcels)) return { stage: parcelsHaveProblem(parcels) ? "problem" : "on_its_way", credit: 0.75 };
  // Product spec 11.2: planned 0.25, booked 0.5, shipped 0.75, delivered 1.
  if (booking.status === "booked") return { stage: "ready", credit: 0.5 };
  return { stage: "planning", credit: statusCredit(booking.status) ?? 0 };
}

/** True for the bare send-ahead a new plan starts with: nothing to send has been named yet. */
function isUntouchedShipment(booking: Booking): boolean {
  if (booking.status !== "needed" || booking.provider || booking.vendorName) return false;
  const details = detailsOf(booking, "shipment");
  if (!details) return true;
  return (
    !details.shipmentKind && !details.destinationType && !details.lodgingBookingId && !details.recipientName && !details.propertyName && !details.serviceKey &&
    !details.arrivalDate && !details.shipByDate && !details.targetDeliveryDate && details.labelLines.length === 0 && details.contents.length === 0 && details.parcels.length === 0
  );
}

function shipAhead(ctx: Ctx): Evaluation {
  const component = "shipAhead" as const;
  const { today } = ctx;
  // "Send ahead is added when she first sends something" (DESIGN.md section 1): until she has
  // named something to send, it is an offer on its tile, not a thing left (finding F29).
  const shipments = bookingsOf(ctx, "shipment").filter((booking) => !isUntouchedShipment(booking));
  const things: Draft[] = [];
  const credits: number[] = [];
  let onTheWay = 0;
  let arrivedCount = 0;
  let nextArrival: LocalDate | null = null;
  let nextShipBy: LocalDate | null = null;
  let noun: [string, string] = ["box", "boxes"];
  let late = false;
  let troubled = 0;
  // A box that has gone is followed for two weeks past its due day or the plan's last day.
  const followUntil = (target: LocalDate | null) => {
    const last = [target, ctx.end].filter((date): date is LocalDate => date !== null).sort(compareDates).pop();
    return last ? addDays(last, 14) : null;
  };

  for (const booking of shipments) {
    const details = detailsOf(booking, "shipment");
    const { stage, credit } = shipmentStage(booking, details);
    credits.push(credit);
    const n = Math.max(1, details?.parcels.length ?? 1);
    const [one, many] = parcelNoun(details);
    noun = [one, many];
    const what = n === 1 ? `the ${one}` : `the ${n} ${many}`;
    const target = details?.targetDeliveryDate ?? null;
    const shipBy = details?.shipByDate ?? null;
    if (stage === "arrived") {
      arrivedCount += n;
      continue;
    }
    if (stage === "problem") {
      troubled += n;
      things.push({
        key: `send-ahead:${booking.id}`,
        kind: "send-ahead",
        sentence: `Check on ${what}.`,
        detail: `${n === 1 ? "It has" : "One of them has"} a problem. Open the tracking page to see what happened, then call the carrier.`,
        actionLabel: "Track it",
        target: { tool: "send-ahead", bookingId: booking.id },
        // Worth attention from the moment it is marked.
        deadline: { recommended: addDays(today, -1) },
        dueBy: null,
        waiting: false,
        weight: 0.25,
        affectsPace: true,
        until: followUntil(target),
      });
      continue;
    }
    if (stage === "on_its_way") {
      onTheWay += n;
      if (target && (!nextArrival || compareDates(target, nextArrival) < 0)) nextArrival = target;
      const overdue = target !== null && compareDates(today, target) > 0;
      // Sent and on time is settled as far as she is concerned: "1 box on its way, arrives
      // Dec 21" is a tick and a lit star (DESIGN.md section 7, the status table), and nothing
      // is left for her to do. The quiet score still keeps its last quarter for the day it
      // lands (product spec 11.2: shipped 0.75, delivered 1).
      if (!overdue) continue;
      late = true;
      things.push({
        key: `send-ahead:${booking.id}`,
        kind: "send-ahead",
        sentence: `Check that ${what} arrived.`,
        detail: `${n === 1 ? "It" : "They"} should have arrived ${formatDate(target!)}.`,
        actionLabel: "Mark it delivered",
        target: { tool: "send-ahead", bookingId: booking.id },
        // Product spec D10: a day past the target with no word is worth attention.
        deadline: { recommended: target! },
        waiting: false,
        weight: 0.25,
        affectsPace: true,
        until: followUntil(target),
      });
      continue;
    }
    if (shipBy && (!nextShipBy || compareDates(shipBy, nextShipBy) < 0)) nextShipBy = shipBy;
    const deadline = deadlineOf(booking.actBy, shipBy ? { recommended: addDays(shipBy, -5), hard: shipBy } : null);
    // Until it ships, "today" is today where it ships from: home on the way out, the plan's
    // place on the way back. The Send ahead screen and Heads up read the same day.
    const outbound = details?.direction !== "return";
    const shipDay = outbound ? ctx.todayAtOrigin : today;
    const past = shipBy !== null && compareDates(shipDay, shipBy) > 0;
    things.push({
      key: `send-ahead:${booking.id}`,
      kind: "send-ahead",
      // No use once the day it had to be there has gone; a box going home is followed for two weeks.
      until: outbound ? (details?.arrivalDate ?? ctx.start) : ctx.end ? addDays(ctx.end, 14) : null,
      today: shipDay,
      sentence: !shipBy ? `Finish planning ${what}.` : past ? `Send ${what} as soon as you can.` : shipBy === shipDay ? `Send ${what} today.` : `Send ${what} by ${formatDate(shipBy)}.`,
      detail: !shipBy
        ? "Pick where it is going and the last safe day to send it."
        : past
          ? `The last safe day was ${formatDate(shipBy)}. A faster service may still get it there.`
          : target
            ? `That gets it there by ${formatDate(target)}.`
            : null,
      actionLabel: stage === "ready" ? "Add the tracking number" : "Get it ready",
      target: { tool: "send-ahead", bookingId: booking.id },
      deadline,
      dueBy: shipBy,
      waiting: false,
      weight: 1 - credit,
      affectsPace: true,
    });
  }

  const pending = shipments.length - credits.filter((c) => c >= 0.75).length;
  const state =
    shipments.length === 0
      ? "Nothing planned yet"
      : onTheWay > 0
        ? `${count(onTheWay, noun[0], noun[1])} in transit`
        : pending === 0
          ? `${count(arrivedCount, noun[0], noun[1])} arrived`
          : `${count(pending, noun[0], noun[1])} to send`;

  let tile: Tile;
  // Nothing named to send: the tool is there to be used, and asks for nothing.
  if (shipments.length === 0) tile = { state: "Nothing yet", note: null, tone: "off" };
  else if (troubled > 0) tile = { state: `${count(troubled, noun[0], noun[1])} ${troubled === 1 ? "has" : "have"} a problem`, note: null, tone: "needs_you" };
  else if (pending > 0) tile = { state: nextShipBy ? `Send by ${formatDate(nextShipBy)}` : "Needs you", note: onTheWay ? `${count(onTheWay, noun[0], noun[1])} on the way` : null, tone: "needs_you" };
  else if (onTheWay > 0) {
    tile = {
      state: `${count(onTheWay, noun[0], noun[1])} on ${onTheWay === 1 ? "its" : "their"} way${nextArrival ? `, ${late ? "expected" : "arrives"} ${formatDate(nextArrival)}` : ""}`,
      note: null,
      tone: late ? "needs_you" : "done",
    };
  } else tile = { state: `${count(arrivedCount, noun[0], noun[1])} arrived`, note: null, tone: "done" };

  // With nothing to send it does not count at all: no thing, no star, and the plan can be "All set".
  return { component, applies: shipments.length > 0 && kindApplies(ctx, "shipment"), credit: average(credits), state, things, tile };
}

// --- who's coming ---------------------------------------------------------------------------------

function people(ctx: Ctx): Evaluation {
  const component = "people" as const;
  const { input, today } = ctx;
  const everyone = input.people;
  const total = everyone.length;
  const solo = total <= 1 && input.plan.expectedPeople <= 1;
  const things: Draft[] = [];
  const replied = everyone.filter(hasReplied).length;
  const coming = everyone.filter((person) => person.rsvpStatus === "yes").length;
  const waitingOn = everyone.filter((person) => !hasReplied(person));
  const replyBy = input.site?.replyDeadline ?? input.plan.replyDeadline;
  const deadline: Deadline | null = replyBy ? { recommended: replyBy } : null;

  // Replies are for planning the trip: once it has started nobody is chased for one.
  const until = ctx.start;
  // She said how many are coming before she gave any names. Until the list holds that many,
  // Who's coming is under way, never done: "1 of 2", "1 to add" (finding D18).
  const planned = Math.max(total, input.plan.expectedPeople);
  const toAdd = planned - total;
  // A trip or a work trip for one or two has no page to send and nobody to ask: Who's coming
  // is only the names. It is done once they are on the list.
  const small = isSmallOwnTrip(input.plan, total);
  // Asked and not answered, and never asked, are two different things to do. The organizer is
  // always on the list and always coming, so "nobody has been asked" is about everyone else.
  const guests = everyone.filter((person) => person.role !== "organizer");
  const asked = waitingOn.filter((person) => person.rsvpStatus === "invited");
  const notAsked = guests.filter((person) => person.rsvpStatus === "not_invited");
  // Asked for only while nobody but her is on the list. Once she has typed some names, the
  // number she gave first was a guess: the next thing is to invite them, and the tile still
  // says how many places are open ("3 to add") without a second chore beside it.
  if (!solo && toAdd > 0 && total <= 1) {
    things.push({
      key: "people:add",
      kind: "people",
      sentence: total === 0 ? `Add the ${ctx.words.people} coming.` : "Add who's coming with you.",
      detail: join(total > 0 && `You said ${planned}, and only you are on the list so far.`, small ? "A name is enough." : `Names are enough. Each ${ctx.words.party} gets its own link to reply.`),
      actionLabel: "Add people",
      target: { tool: "people" },
      deadline: null,
      waiting: false,
      weight: toAdd,
      affectsPace: false,
      until,
    });
  }
  if (!solo && !small && total > 0) {
    if (asked.length > 0) {
      // Past the day she asked for: said as what she asked, not as something that is late.
      const due = replyBy ? (compareDates(today, replyBy) > 0 ? `You asked for replies by ${formatDate(replyBy)}.` : `Replies are due ${formatDate(replyBy)}.`) : null;
      const who = names(ctx, asked.map((person) => person.id)) ?? "";
      things.push({
        key: "people:replies",
        kind: "people",
        sentence: `${upperFirst(who)} ${asked.length === 1 ? "has" : "have"} not replied.`,
        detail: due,
        actionLabel: "Send a nudge",
        target: { tool: "people" },
        deadline,
        waiting: false,
        weight: asked.length,
        affectsPace: true,
        until,
      });
    }
    if (notAsked.length > 0) {
      const nobodyAsked = notAsked.length === guests.length;
      const who = names(ctx, notAsked.map((person) => person.id)) ?? "";
      const whom = nobodyAsked ? `your ${ctx.words.people}` : who;
      // An invite is a link to the page. Until the page is up, whoever opens one is told it is
      // not ready: the card says so, and its button goes to the page first (finding D28).
      const page = input.site;
      const pageUp = page ? isSiteLive(page, today) : false;
      const pageDown = page ? page.status === "unpublished" || (page.status === "published" && !pageUp) : false;
      things.push({
        key: "people:invite",
        kind: "people",
        sentence: pageUp ? `Invite ${whom}.` : pageDown ? `Put the page back up, then invite ${whom}.` : `Publish the page, then invite ${whom}.`,
        detail: nobodyAsked
          ? `${count(notAsked.length, ctx.words.person, ctx.words.people)} on the list, and nobody has been asked yet.`
          : "On the list, and not asked yet.",
        actionLabel: pageUp ? "Copy the invite" : "Review and publish",
        target: { tool: pageUp ? "people" : "page" },
        // Nobody can be late replying to an invitation that was never sent: no date, and it
        // never sets the pace.
        deadline: null,
        waiting: false,
        weight: notAsked.length,
        affectsPace: false,
        until,
      });
    }
  }

  // On a small trip of her own everyone on the list is going: nobody is asked, so nobody "has not replied".
  const others = firstNames(guests);
  const tile: Tile = solo
    ? { state: "Just you", note: null, tone: "done" }
    : total === 0
      ? { state: "Add people", note: null, tone: "needs_you" }
      : toAdd > 0
        ? { state: `${small ? total : coming} of ${planned}`, note: `${toAdd} to add`, tone: "underway" }
        : small
          ? { state: others.length === 1 ? `You and ${others[0]}` : `${total} of ${total}`, note: null, tone: "done" }
          : {
              state: `${coming} of ${total}`,
              note: asked.length ? `${asked.length} ${asked.length === 1 ? "has" : "have"} not replied` : notAsked.length ? `${notAsked.length} to invite` : null,
              tone: waitingOn.length ? "underway" : "done",
            };

  // Each place still to fill counts like a reply still to come.
  const credit = planned === 0 ? 0 : (small ? total : replied) / planned;
  return {
    component,
    applies: !solo,
    credit,
    state: total === 0 ? "Nobody added yet" : toAdd > 0 ? `${total} of ${planned} on the list` : small ? "Everyone is on the list" : `${replied} of ${total} replied`,
    things,
    tile,
  };
}

// --- schedule -------------------------------------------------------------------------------------

function schedule(ctx: Ctx): Evaluation {
  const component = "schedule" as const;
  const live = ctx.input.items.filter((item) => item.status !== "cancelled");
  const key = live.filter((item) => item.isKeyMoment);
  const hasTime = (item: (typeof key)[number]) => item.startsAt !== null || item.allDay;
  const unfinished = key.filter((item) => !(hasTime(item) && item.place !== null));
  const done = key.length - unfinished.length;
  const things: Draft[] = [];
  const timeline = ctx.words.timeline.toLowerCase();

  if (key.length === 0) {
    things.push({
      key: "schedule:none",
      kind: "schedule",
      sentence: `Add the main moments to the ${timeline}.`,
      // The examples are the template's own: a family day, a trip, a work trip, an event.
      detail: `${ctx.words.keyMoments ?? "The big dinner, the day itself, the goodbye."} Give each a time and a place.`,
      actionLabel: `Open the ${timeline}`,
      target: { tool: "schedule" },
      deadline: null,
      waiting: false,
      weight: 1,
      affectsPace: false,
      until: ctx.end,
    });
  } else if (unfinished.length === 1) {
    const item = unfinished[0];
    const needs = !hasTime(item) && item.place === null ? "a time and a place" : !hasTime(item) ? "a time" : "a place";
    things.push({
      key: "schedule:unfinished",
      kind: "schedule",
      sentence: `${item.title} needs ${needs}.`,
      detail: `It is on ${dayText(item.localDate)}.`,
      actionLabel: `Finish the ${timeline}`,
      target: { tool: "schedule", itemId: item.id },
      deadline: null,
      waiting: false,
      weight: 1,
      affectsPace: false,
      until: item.localDate,
    });
  } else if (unfinished.length > 1) {
    const titles = unfinished.map((item) => item.title);
    things.push({
      key: "schedule:unfinished",
      kind: "schedule",
      sentence: `${unfinished.length} key moments need a time and a place.`,
      detail: titles.length <= 4 ? `${listOf(titles)}.` : `${titles.slice(0, 3).join(", ")} and ${titles.length - 3} more.`,
      actionLabel: `Finish the ${timeline}`,
      target: { tool: "schedule" },
      deadline: null,
      waiting: false,
      weight: 1,
      affectsPace: false,
      until: unfinished.map((item) => item.localDate).sort(compareDates).pop() ?? ctx.end,
    });
  }

  const tile: Tile =
    live.length === 0
      ? { state: "Nothing yet", note: null, tone: "needs_you" }
      : {
          state: `${count(live.length, "thing")} planned`,
          note: unfinished.length ? `${unfinished.length} ${unfinished.length === 1 ? "needs" : "need"} a time or place` : null,
          tone: key.length > 0 && unfinished.length === 0 ? "done" : "underway",
        };

  return {
    component,
    applies: true,
    credit: key.length === 0 ? 0 : done / key.length,
    state: key.length === 0 ? "No key moments yet" : `${done} of ${key.length} key moments have a time and place`,
    things,
    tile,
  };
}

// --- share page -----------------------------------------------------------------------------------

function site(ctx: Ctx): Evaluation {
  const component = "site" as const;
  const page = ctx.input.site;
  // Up means up for a visitor: published, and not yet at its take-down day. A page past that
  // day is down, whatever its stored status still says.
  const published = page ? isSiteLive(page, ctx.today) : false;
  const takenDown = page ? page.status === "unpublished" || (page.status === "published" && !published) : false;
  const start = ctx.input.plan.startDate;
  const things: Draft[] = [];
  // A trip or a work trip for one or two has nobody to send a page to: it is not a thing and
  // has no star (finding D18). If she puts one up anyway it shows as live, like any other.
  if (!published && isSmallOwnTrip(ctx.input.plan, ctx.input.people.length)) {
    return { component, applies: false, credit: 0, state: "Not needed", things, tile: { state: "Not needed", note: null, tone: "off" } };
  }
  if (!published) {
    things.push({
      key: "page:publish",
      kind: "page",
      sentence: takenDown ? "Put your page back up." : "Publish your page.",
      detail: page ? "The draft is ready. One link gives everyone the details." : "One link gives everyone the details.",
      actionLabel: "Review and publish",
      target: { tool: "page" },
      // Product spec 10.4: published a month out. It orders the list; it never makes the plan "needs attention".
      deadline: start ? { recommended: addDays(start, -30) } : null,
      waiting: false,
      weight: 1,
      affectsPace: false,
      until: ctx.end,
    });
  }
  const state = published ? "Live" : takenDown ? "Taken down" : page ? "Draft" : "Not started";
  return {
    component,
    applies: true,
    credit: published ? 1 : 0,
    state,
    things,
    tile: { state, note: null, tone: published ? "done" : "needs_you" },
  };
}

// --- to-dos ---------------------------------------------------------------------------------------

/**
 * The last day a to-do is still worth saying (decision 4, finding D7: a thing whose moment has
 * passed stops counting instead of becoming a late chore).
 *  - tied to a booking with a moment of its own (a ride to reserve, a flight to check in for,
 *    a delivery to order): the day of that moment;
 *  - dated on or before the plan's first day ("Arrange airport pickups", "Hold the mail"): the
 *    first day. It was about getting ready, and by day two everyone is there;
 *  - dated after the plan ("Submit expenses"): two weeks past its date;
 *  - anything else: the plan's last day.
 */
function taskUntil(ctx: Ctx, task: PlanData["tasks"][number]): LocalDate | null {
  const due = task.dueDate;
  if (due && ctx.end && compareDates(due, ctx.end) > 0) return addDays(due, 14);
  // A box has no one moment (it is packed, sent, and arrives): its to-dos go by their own dates.
  const booking = task.bookingId ? ctx.input.bookings.find((candidate) => candidate.id === task.bookingId && candidate.kind !== "shipment") : undefined;
  if (booking?.startsAt) return localDateOf(booking.startsAt, booking.startTz ?? ctx.input.plan.tz);
  if (due && ctx.start && compareDates(due, ctx.start) <= 0) return ctx.start;
  return ctx.end;
}

/**
 * True when a to-do is about a booking that has since been cancelled or marked not needed: the
 * thing it was for is no longer part of the plan. (A settled booking does not settle its
 * to-dos: "Check in for AS 1054" and "Tell Marisol which day the box arrives" come after it.)
 */
function taskIsMoot(ctx: Ctx, task: PlanData["tasks"][number]): boolean {
  if (!task.bookingId) return false;
  const booking = ctx.input.bookings.find((candidate) => candidate.id === task.bookingId);
  return booking !== undefined && !counts(booking);
}

/** The plan's own starting to-dos that a tool answers for, by the key they were made with (src/lib/templates.ts). */
const PICKUPS_TODO = "template:airport-pickups";
const PROJECT_CODE_TODO = "template:project-code";

/**
 * True when a tool has already done what one of the plan's starting to-dos asks, ticked or
 * not (finding F37: "Arrange airport pickups" was still one of the things left after Rides
 * said "Everyone has a ride"):
 *  - "Arrange airport pickups": Rides shows a tick and has nothing left to arrange;
 *  - "Note the project code": the plan has one.
 * The To-do screen shows the same to-dos as "Settled in Rides" / "Settled in Money" by the
 * same rule (settledByTool in src/features/tasks/model.ts): keep the two in step, or the
 * count here and the list there disagree.
 */
function taskIsSettledByTool(ctx: Ctx, task: PlanData["tasks"][number], ridesNow: Evaluation): boolean {
  if (task.kind !== "todo") return false;
  if (task.ruleKey === PROJECT_CODE_TODO) return Boolean(ctx.input.plan.projectCode?.trim());
  if (task.ruleKey !== PICKUPS_TODO) return false;
  // As the Rides tile reads it: in use, a tick, and nothing in "things left" under its name
  // (a part that does not count, or is complete, lists nothing: see computeReadiness).
  if (!kindUsed(ctx, "rides", "ride", ridesNow) || ridesNow.tile.tone !== "done") return false;
  const listed = ridesNow.applies && ctx.config.weights.rides > 0 && ridesNow.credit <= 1 - 1e-9;
  return !listed || ridesNow.things.every((draft) => hasLapsed(draft, ctx));
}

function tasks(ctx: Ctx, ridesNow: Evaluation): Evaluation {
  const component = "tasks" as const;
  const { today } = ctx;
  const essential = ctx.input.tasks.filter((task) => task.essential);
  const open = essential
    .filter((task) => !task.done && !taskIsMoot(ctx, task) && !taskIsSettledByTool(ctx, task, ridesNow))
    .sort((a, b) => (a.dueDate && b.dueDate ? compareDates(a.dueDate, b.dueDate) : a.dueDate ? -1 : b.dueDate ? 1 : 0) || a.sortOrder - b.sortOrder);
  const things: Draft[] = open.map((task) => {
    const due = task.dueDate;
    return {
      key: `task:${task.id}`,
      kind: "task",
      sentence: asSentence(task.title),
      // A late to-do is said as what to do, never as "This was due …" (decision 4, finding D6).
      detail: !due ? null : compareDates(today, due) > 0 ? "Do this soon." : due === today ? "Due today." : `Due ${formatDate(due)}.`,
      actionLabel: "Mark done",
      target: { tool: "hub", taskId: task.id, ...(task.bookingId ? { bookingId: task.bookingId } : {}) },
      // Past its day a to-do wants a look. It has no "last day": a chore never puts a plan "at
      // risk" and never outranks a booking that really is at its last day.
      deadline: due ? { recommended: due } : null,
      dueBy: due,
      waiting: false,
      weight: 1,
      affectsPace: true,
      until: taskUntil(ctx, task),
    };
  });
  // Ticked, about a booking that is no longer part of the plan, or done by its tool. (A to-do
  // whose moment has passed drops out of the list later, by taskUntil, without being counted as done.)
  const done = essential.length - open.length;
  return {
    component,
    applies: essential.length > 0,
    credit: essential.length === 0 ? 0 : done / essential.length,
    state: `${done} of ${essential.length} essential to-dos done`,
    things,
    tile: { state: "", note: null, tone: "off" },
  };
}

// --- putting it together --------------------------------------------------------------------------

type Evaluated = { ctx: Ctx; evaluations: Record<ReadinessComponent, Evaluation> };

function evaluate(input: PlanData, config: ReadinessConfig, now: InstantInput, options: ReadinessOptions): Evaluated {
  const wording = options.wording ?? {};
  const words = { ...DEFAULT_PEOPLE_WORDS, timeline: "Schedule", ...config.words };
  const today = localDateOf(now, input.plan.tz);
  const start = input.plan.startDate;
  const end = input.plan.endDate ?? start;
  const ctx: Ctx = {
    input,
    config,
    nowMs: toEpochMs(now),
    today,
    todayAtOrigin: localDateOf(now, input.plan.origin.tz),
    start,
    end,
    started: start !== null && compareDates(today, start) > 0,
    over: end !== null && compareDates(today, end) > 0,
    wording,
    words,
    board: resolveArrivals(input, now, { wording }),
    expected: input.people.filter(isExpected),
    peopleById: new Map(input.people.map((person) => [person.id, person])),
  };
  const ridesNow = rides(ctx);
  const evaluations: Record<ReadinessComponent, Evaluation> = {
    gettingThere: gettingThere(ctx),
    lodging: lodging(ctx, now),
    car: car(ctx),
    rides: ridesNow,
    meals: meals(ctx),
    shipAhead: shipAhead(ctx),
    people: people(ctx),
    schedule: schedule(ctx),
    site: site(ctx),
    // A to-do a tool has already done is done: the Rides evaluation says whether pickups are arranged.
    tasks: tasks(ctx, ridesNow),
  };
  for (const component of READINESS_COMPONENTS) {
    const weight = config.weights[component];
    if (!(weight > 0)) evaluations[component].applies = false;
    const kind = KIND_OF[component];
    if (kind && input.plan.kindsNotNeeded.includes(kind)) evaluations[component].applies = false;

    // Drop what is no longer worth saying: the moment it was about has passed. A tool left with
    // nothing to ask and nothing settled goes quiet instead of saying "Needs you" for ever.
    const evaluation = evaluations[component];
    const live = evaluation.things.filter((draft) => !hasLapsed(draft, ctx));
    if (live.length < evaluation.things.length && live.length === 0 && evaluation.tile.tone !== "done" && evaluation.tile.tone !== "off") {
      evaluation.tile = quietTile(component, evaluation);
    }
    evaluation.things = live;
  }
  return { ctx, evaluations };
}

/** True once the moment a thing is about has gone by (see Draft.until). */
function hasLapsed(draft: Draft, ctx: Ctx): boolean {
  return draft.until !== undefined && draft.until !== null && compareDates(draft.today ?? ctx.today, draft.until) > 0;
}

const QUIET_WORDS: Partial<Record<ReadinessComponent, string>> = {
  gettingThere: "Not booked",
  lodging: "Not booked",
  car: "Not booked",
  rides: "Not arranged",
  meals: "Not ordered",
  shipAhead: "Not sent",
};
/** Words that ask for something: they are not said about a moment that has passed. */
const ASKING = /^(Needs you|Still looking|Send by |Add people|Nothing to plan yet|Decide your ride)|( to ask| need a ride| needs a ride)$/;

/**
 * The tile of a tool whose moment has passed with it unfinished: what is true, said quietly.
 * A tool she never touched reads like any tool that is not part of the plan, "Not planned":
 * on day four of a trip, "Car: Not booked" beside "Rides: Not arranged" is a list of things
 * she failed to do (finding D7). Something she did start and did not finish keeps its plain
 * word ("Not booked", "Not sent").
 */
function quietTile(component: ReadinessComponent, evaluation: Evaluation): Tile {
  const words = QUIET_WORDS[component];
  const state = !words ? evaluation.tile.state : evaluation.credit === 0 ? "Not planned" : ASKING.test(evaluation.tile.state) ? words : evaluation.tile.state;
  return { state, note: null, tone: "off" };
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const PACE_LABELS: Record<Pace, string> = { on_track: "On track", needs_attention: "Needs attention", at_risk: "At risk", ready: "Ready", finished: "Finished" };

/**
 * How prepared a plan is and what is left to do.
 *
 * @param input  Everything about the plan (`loadPlanData`).
 * @param config The template's weights and words: pass `templateConfig(plan)` (see ReadinessConfig).
 * @param now    The current instant. "Today" is read in the plan's own zone (and, for a box
 *               that has not been sent yet, where the plan sets out from).
 *
 * A thing is listed only while it can still be done: once the moment it is about has passed
 * (the landing, the first evening, the pick-up, the day a box had to be there) it is dropped,
 * and after the plan's last day nothing is left but a box still on its way and to-dos dated
 * after the plan. A finished plan's pace is "finished".
 *
 * `thingsLeft` is ordered the way the product spec ranks the next action: the component with
 * the most to gain comes first, where gain is its missing points times how pressing its dates
 * are (3 at or past the last day, 2 past "best done by", 1.5 within a week of it, otherwise 1),
 * and ties go to the fixed order Flights, Stay, Car, Rides, Food, Send ahead, Who's coming,
 * Schedule, Share page, To-dos. Things that are only waiting come last.
 */
export function computeReadiness(input: PlanData, config: ReadinessConfig, now: InstantInput, options: ReadinessOptions = {}): Readiness {
  const { ctx, evaluations } = evaluate(input, config, now, options);
  const counted = READINESS_COMPONENTS.filter((component) => evaluations[component].applies);
  const leftOut = READINESS_COMPONENTS.filter((component) => !evaluations[component].applies);
  const totalWeight = counted.reduce((sum, component) => sum + config.weights[component], 0);
  const planHref = `/plans/${input.plan.id}`;

  let exact = 0;
  let allComplete = true;
  type Ranked = { row: BreakdownRow; things: ThingLeft[]; rank: number; paceLevels: Pressure["level"][]; order: number };
  const ranked: Ranked[] = counted.map((component, order) => {
    const evaluation = evaluations[component];
    const weight = (config.weights[component] * 100) / totalWeight;
    const credit = Math.min(1, Math.max(0, evaluation.credit));
    // Guard against 0.9999999 from averaging thirds: complete means every part is complete.
    const complete = credit > 1 - 1e-9;
    if (!complete) allComplete = false;
    exact += weight * credit;
    const available = complete ? 0 : weight * (1 - credit);

    const drafts = complete ? [] : evaluation.things;
    const weights = drafts.reduce((sum, draft) => sum + Math.max(0, draft.weight), 0);
    const paceLevels: Pressure["level"][] = [];
    const things: ThingLeft[] = drafts.map((draft) => {
      const pressure = pressureOf(draft.deadline, draft.today ?? ctx.today);
      if (draft.affectsPace && !draft.waiting) paceLevels.push(pressure.level);
      const tool = draft.target.tool;
      return {
        key: draft.key,
        kind: draft.kind,
        component,
        sentence: draft.sentence,
        detail: draft.detail,
        actionLabel: draft.actionLabel,
        target: { ...draft.target, href: tool === "hub" ? planHref : `${planHref}/${tool}` },
        dueBy: draft.dueBy !== undefined ? draft.dueBy : pressure.dueBy,
        urgency: pressure.urgency,
        waiting: draft.waiting,
        gain: round2(weights > 0 ? (available * Math.max(0, draft.weight)) / weights : available / Math.max(1, drafts.length)),
      };
    });
    // Within a component: what needs the person first, then the most pressing, then the most to gain.
    things.sort((a, b) => Number(a.waiting) - Number(b.waiting) || b.urgency - a.urgency || b.gain - a.gain);
    const urgency = things.filter((thing) => !thing.waiting).reduce<Urgency>((max, thing) => (thing.urgency > max ? thing.urgency : max), 1);
    return {
      row: {
        component,
        label: component === "schedule" ? ctx.words.timeline : LABELS[component],
        weight: round2(weight),
        credit: round2(credit),
        points: round2(weight * credit),
        pointsAvailable: round2(available),
        state: evaluation.state,
        urgency,
      },
      things,
      rank: available * urgency,
      paceLevels,
      order,
    };
  });

  const byRank = [...ranked].sort((a, b) => b.rank - a.rank || a.order - b.order);
  const all = byRank.flatMap((entry) => entry.things);
  const thingsLeft = [...all.filter((thing) => !thing.waiting), ...all.filter((thing) => thing.waiting)];
  const needsYou = thingsLeft.filter((thing) => !thing.waiting);

  // Thirds and ninths leave a float a hair off (67.49999999): settle that before rounding to a whole percent.
  const score = totalWeight === 0 ? 100 : allComplete ? 100 : Math.min(99, Math.round(Math.round(exact * 1e6) / 1e6));
  const levels = ranked.flatMap((entry) => entry.paceLevels);
  // A plan that is over has no pace: nothing is late any more, and nothing is "on track".
  const pace: Pace = ctx.over
    ? "finished"
    : score === 100
      ? "ready"
      : levels.includes("past_hard")
        ? "at_risk"
        : levels.includes("past_recommended")
          ? "needs_attention"
          : "on_track";
  const paceUrgency = pace === "at_risk" ? 3 : pace === "needs_attention" ? 2 : null;
  const paceReason = paceUrgency ? (needsYou.find((thing) => thing.urgency === paceUrgency)?.sentence ?? null) : null;

  return {
    score,
    pace,
    paceLabel: PACE_LABELS[pace],
    paceReason,
    breakdown: [...ranked].sort((a, b) => b.row.pointsAvailable - a.row.pointsAvailable || a.order - b.order).map((entry) => entry.row),
    leftOut,
    nextAction: needsYou[0] ?? null,
    thingsLeft,
    thingsLeftCount: needsYou.length,
    headline:
      needsYou.length === 0 ? (thingsLeft.length > 0 ? "Nothing needs you right now" : "All set") : needsYou.length === 1 ? "1 thing left" : `${needsYou.length} things left`,
  };
}

const TOOL_LABELS: Record<ToolKey, string> = {
  flights: "Flights",
  stay: "Stay",
  car: "Car",
  rides: "Rides",
  food: "Food",
  "send-ahead": "Send ahead",
  people: "Who's coming",
  schedule: "Schedule",
  money: "Money",
  page: "Share page",
};

/**
 * One line of plain words for each of a plan's ten tools, in display order: Flights, Stay, Car,
 * Rides, Food, Send ahead, Who's coming, Schedule, Money, Share page.
 *
 *   toolStates(planData, templateConfig(plan), now).map((t) => `${t.label}: ${t.state}`)
 *   // ["Flights: All 9 booked", "Stay: Booked: Lakeside house", "Car: Needs you",
 *   //  "Rides: Airport pickup planned", "Food: 2 deliveries set",
 *   //  "Send ahead: 1 box on its way, arrives Dec 21", "Who's coming: 7 of 9",
 *   //  "Schedule: 5 things planned", "Money: $4,280 so far", "Share page: Live"]
 *
 * A booking kind the plan does not use reads "Not planned", or "Not needed" when the person
 * said so; its tone is "off".
 */
export function toolStates(input: PlanData, config: ReadinessConfig, now: InstantInput, options: ReadinessOptions = {}): ToolState[] {
  const { ctx, evaluations } = evaluate(input, config, now, options);
  const planHref = `/plans/${input.plan.id}`;
  const componentOf = (tool: ToolKey): ReadinessComponent | null =>
    READINESS_COMPONENTS.find((component) => TOOL_OF[component] === tool) ?? null;

  return TOOLS.map((tool): ToolState => {
    const base = { tool, label: tool === "schedule" ? ctx.words.timeline : TOOL_LABELS[tool], href: `${planHref}/${tool}` };
    if (tool === "money") {
      const money = moneySummary(input);
      return { ...base, state: money.line, note: money.budgetLine, tone: money.overBudget ? "needs_you" : money.entries ? "underway" : "off" };
    }
    const component = componentOf(tool)!;
    const kind = KIND_OF[component];
    // A booking kind this plan does not use. The other tools always have something to say.
    if (kind && !kindUsed(ctx, component, kind, evaluations[component])) return { ...base, ...off(ctx, kind) };
    return { ...base, ...evaluations[component].tile };
  });
}

function kindUsed(ctx: Ctx, component: ReadinessComponent, kind: BookingKind, evaluation: Evaluation): boolean {
  if (ctx.input.plan.kindsNotNeeded.includes(kind)) return false;
  if (component === "gettingThere") return kindApplies(ctx, kind) || ctx.input.arrivals.length > 0;
  if (component === "rides") return kindApplies(ctx, kind) || evaluation.applies || ctx.board.arrivals.rows.length + ctx.board.departures.rows.length > 0;
  if (component === "lodging") return kindApplies(ctx, kind);
  return kindApplies(ctx, kind);
}

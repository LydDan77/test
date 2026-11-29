import "server-only";

// Travel day: what Home becomes on the day she travels (DESIGN.md section 10, drawn in
// 6-travel-day.png; product spec 6.6 and 12.5).
//
//   const day = travelDayFrom(planData, user, now);     // null on any other day
//   day.leave          // "Leave home by", its time, its reason, and what "Tell everyone" sends
//   day.stops          // today's stops in order, each with where it links
//   day.nowIndex       // where the line for now goes among them
//   day.whosWhere      // one row per household (at work: one per flight, landed or not)
//   day.tonight        // this evening's meals and moments, and who will be there
//
// Pure: plan rows and `now` in, finished wording out. Nothing here is worked out twice:
//  - the leave-by time is the Heads up engine's own (leaveByPlans in @/lib/intel/rules), so
//    this screen and the "Leave by about 8:40 AM" note in Heads up can never disagree;
//  - the stops are travelDay() from @/lib/itinerary, read off the plan's one schedule;
//  - who is where comes from the arrivals board and whereIsEverybody() in @/lib/people.
//
// The app cannot see a plane. Every line about somebody else is arithmetic on booked times or
// on what people tapped ("I've landed"), and the words say so ("by the schedule").
//
// Nothing private is copied in: no confirmation codes, prices, door codes or notes.

import { planViewFrom, type PlanSummary, type PlanView, type PlanViewer } from "@/features/plans/view";
import { flightStatusLinks } from "@/lib/booking";
import type { ZonedInstant } from "@/lib/domain";
import { leaveByPlans, planFacts, type FlightLeg } from "@/lib/intel/rules";
import { travelDay, type TimelineItem, type TravelDayStep } from "@/lib/itinerary";
import { clockText, firstNames, flightJourneys, isExpected, listOf, type ArrivalRow, type HouseholdWhereabouts } from "@/lib/people";
import { airportByIata } from "@/lib/places";
import type { PlanData } from "@/lib/plan-data";
import type { ToolKey } from "@/lib/readiness";
import { compareDates, formatClock, formatDate, localDateOf, toEpochMs, type LocalDate } from "@/lib/time";

// --- what comes back ------------------------------------------------------------------------------

/** "Leave home by": the plan's one time on travel day. */
export type TravelDayLeave = {
  /** "Leave home by" on the way out; "Leave for the airport by" on the way back. */
  label: string;
  /** When to leave, in the time of the place she leaves from. */
  at: ZonedInstant;
  /** "8:40 AM", in her style. */
  timeText: string;
  /** "28 min from now", "1 hr 18 min from now", "Now", "20 min ago": how far off it is at `now`. */
  fromNow: string;
  /** "For your 11:45 AM flight: 2 hours 30 minutes at the airport, 30 minutes' drive, 5 minutes to spare." */
  reason: string;
  /** Live directions for the drive to the airport, when there is a link to give. */
  directions: { label: string; href: string } | null;
  /**
   * What "Tell everyone" sends, when there is anyone to tell: the button's words ("Tell
   * everyone: 8:40 AM") and the message for the phone's share sheet. Null for a trip of one.
   */
  tell: { label: string; title: string; text: string; path: string | null } | null;
};

export type TravelDayStop = {
  key: string;
  kind: TravelDayStep["kind"];
  /** When, in the time of the place where it happens. */
  at: ZonedInstant;
  /** "Fly to Orlando", "Land in Orlando", "Lakeside house". */
  title: string;
  /** "Delta Air Lines 1482 · MSP to MCO" */
  sub: string | null;
  /** One bold line the rest of the day hangs on: "Orlando time from here on". */
  note: string | null;
  /** Where a booking stands when it is not settled yet: "Planned", "Still looking". */
  open: string | null;
  /** For a flight: where its live status opens ("Live status on FlightAware"). */
  live: string | null;
  /** Where the row goes: its booking's tool, or for a flight its live status on another site. */
  href: string;
  external: boolean;
  /** True once its time has passed. */
  past: boolean;
};

export type WhereKind = "done" | "going" | "wait";

export type WhosWhereRow = {
  key: string;
  /** For the initials: the people in the row, the organizer first. */
  people: { name: string }[];
  /** The names, written out: "You, Rob, Theo, June and Wes". */
  names: string;
  /** done: there. going: on the way. wait: not left yet, or nothing known. */
  kind: WhereKind;
  /** "At home. Leaving 8:40 AM", "In the air from Seattle", "Landed 6:52 PM". */
  words: string;
  /** Where the fact comes from, when it is not her own: "Alaska Airlines schedule: lands 6:50 PM". */
  asOf: string | null;
};

export type TravelDayTonight = {
  key: string;
  kind: "meal" | "event" | "suggestion";
  /** "Pizza night, 8:00 PM" */
  title: string;
  /** "Food from Dockside Pizza Co. For 9 people. All 9 of you should be there by then." */
  sub: string | null;
  /** Its one soft button. */
  action: { label: string; href: string };
};

export type TravelDayView = {
  /** The plan the day belongs to, and what Home's plate needs to draw it. */
  plan: PlanSummary;
  figure: PlanView["figure"];
  thingsLeft: { headline: string; count: number };
  /** "there": the day she sets out. "home": the day she travels back. */
  direction: "there" | "home";
  /** The day, where it starts, and as words: "Sat Dec 19". */
  date: LocalDate;
  dateText: string;
  /** The one sentence under "Travel day, Lydia.": a quiet lead and the part that matters. */
  sentence: { lead: string | null; strong: string; tail: string | null };
  /** Null when there is no flight to leave for, or it has already left: the plate is then the trip's own. */
  leave: TravelDayLeave | null;
  stops: TravelDayStop[];
  /** How many stops are behind her: the line for now goes before `stops[nowIndex]`. */
  nowIndex: number;
  /** The line for now: the zone to show the time in, and a few words ("You're at home."). */
  nowLine: { tz: string; words: string | null };
  whosWhere: {
    /** "Who's where" for a family or a trip; "Flights today" at work. */
    title: string;
    /** "9 coming", "3 flights". */
    note: string | null;
    /** "You are first to land, at 4:00 PM. Ruth and Walt are last, at 6:50 PM." */
    sentence: string | null;
    rows: WhosWhereRow[];
    /** Where the whole board lives: the plan's Who's coming tool. */
    href: string;
  };
  tonight: TravelDayTonight[];
};

// --- small helpers --------------------------------------------------------------------------------

const TRAVEL_KINDS = new Set<TravelDayStep["kind"]>(["leave", "takeoff", "landing", "arrive"]);
/** From this hour of the clock a meal or a moment belongs to "Tonight". */
const EVENING_HOUR = 17;

const cityOf = (iata: string | null | undefined): string | null => (iata ? airportByIata(iata)?.city || iata : null);

const TOOL_OF: Partial<Record<TravelDayStep["kind"], ToolKey>> = {
  takeoff: "flights",
  landing: "flights",
  leave: "flights",
  arrive: "people",
  car_pickup: "car",
  car_return: "car",
  ride: "rides",
  check_in: "stay",
  check_out: "stay",
  meal: "food",
  event: "schedule",
};

const OPEN_WORDS: Partial<Record<NonNullable<TimelineItem["bookingStatus"]>, string>> = { needed: "Not booked yet", planned: "Planned, not booked yet", looking: "Still looking" };

/** "You, Rob, Theo, June and Wes"; past five people, "You and 6 others" (or the household's own name). */
function namesOf(people: readonly { name: string; role: string }[], partyName: string): { names: string; ordered: { name: string }[] } {
  const ordered = [...people].sort((a, b) => Number(b.role === "organizer") - Number(a.role === "organizer"));
  const firsts = firstNames(ordered);
  const words = ordered.map((person, index) => (person.role === "organizer" ? "You" : firsts[index]));
  const mine = ordered.some((person) => person.role === "organizer");
  const names = words.length === 0 ? partyName : words.length <= 5 ? listOf(words) : mine ? `You and ${words.length - 1} others` : partyName;
  return { names, ordered: ordered.map((person) => ({ name: person.name })) };
}

const are = (names: string, count: number) => (names.startsWith("You") || count !== 1 ? "are" : "is");

/** "1 hr 18 min from now", "28 min from now", "Now", "20 min ago". */
function fromNowWords(ms: number): string {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  if (minutes === 0) return "Now";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const length = hours === 0 ? `${rest} min` : rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
  return ms > 0 ? `${length} from now` : `${length} ago`;
}

/** "Sat Dec 19": a date the way the screens write one (DESIGN.md section 12). */
const dayWords = (date: LocalDate) => formatDate(date, { weekday: true }).replace(",", "");

/** A title as a sentence: "Food from Dockside Pizza Co." keeps its one full stop. */
const sentenceOf = (words: string) => (/[.!?]$/.test(words) ? words : `${words}.`);

// --- the day --------------------------------------------------------------------------------------

/**
 * Travel day for one plan, or null when today is not one.
 *
 * Today is a travel day when her own household flies, lands or arrives today (by the clocks of
 * the place each thing happens), or, for a plan with nothing like that on record, on the
 * plan's first day and on its last. The day after, this is null again and Home is Home.
 */
export function travelDayFrom(data: PlanData, viewer: PlanViewer, now: Date): TravelDayView | null {
  const view = planViewFrom(data, viewer, { now, include: ["schedule", "people", "sharePage"] });
  const { plan } = data;
  if (view.plan.status !== "upcoming" && view.plan.status !== "in_progress") return null;

  const wording = { style: viewer.timeStyle, militaryStyle: viewer.militaryStyle };
  const expected = data.people.filter(isExpected);
  const organizer = data.people.find((person) => person.role === "organizer") ?? (data.people.length === 1 ? data.people[0] : undefined);
  const household = organizer ? expected.filter((person) => person.partyId === organizer.partyId) : expected;
  const who = { personIds: household.map((person) => person.id) };
  const mine = new Set(who.personIds);

  // The day, by the clocks of where she is: home's on the way out, the plan's on the way back.
  const dates = [...new Set([localDateOf(now, viewer.home.tz), localDateOf(now, plan.tz)])];
  const options = { wording, airportCity: (iata: string) => airportByIata(iata)?.city || null };
  let day = null as ReturnType<typeof travelDay> | null;
  for (const date of dates) {
    const candidate = travelDay(data, who, date, undefined, options);
    if (candidate.steps.some((step) => TRAVEL_KINDS.has(step.kind))) {
      day = candidate;
      break;
    }
  }
  const todayThere = localDateOf(now, plan.tz);
  if (!day) {
    const first = plan.startDate !== null && todayThere === plan.startDate;
    const last = plan.endDate !== null && todayThere === plan.endDate && plan.endDate !== plan.startDate;
    if (!first && !last) return null;
    day = travelDay(data, who, todayThere, undefined, options);
  }
  const date = day.date;

  const facts = planFacts(data, { now, viewer, airports: airportByIata });
  const myLegs = facts.flights.filter((leg) => leg.personIds.some((id) => mine.has(id)) || (mine.size === 0 && leg.personIds.length === 0));
  const legOf = (step: TravelDayStep): FlightLeg | undefined => myLegs.find((leg) => leg.timelineKey === step.itemKey);
  const firstLegToday = day.steps.map(legOf).find((leg) => leg !== undefined);
  const way = firstLegToday?.way ?? null;
  const onLastDay = plan.startDate !== null && plan.endDate !== null && plan.endDate !== plan.startDate && compareDates(date, plan.endDate) >= 0;
  const direction: "there" | "home" = way === "home" || (way === null && onLastDay) ? "home" : "there";
  /** True on the day she sets out: people are on their way in. */
  const outbound = direction === "there";

  const timeline = new Map(view.schedule.timeline.map((item) => [item.key, item]));
  const bookingOf = (item: TimelineItem | undefined) => (item?.bookingId ? data.bookings.find((candidate) => candidate.id === item.bookingId) : undefined);
  const isGroceries = (item: TimelineItem | undefined) => {
    const details = bookingOf(item)?.details;
    return details?.kind === "meal" && details.mealType === "groceries";
  };
  const hub = view.plan.href;
  const toolHref = (kind: TravelDayStep["kind"]) => `${hub}/${TOOL_OF[kind] ?? "schedule"}`;
  const nowMs = now.getTime();

  // --- "Leave home by": the Heads up engine's own arithmetic ---------------------------------------
  const leavePlan = leaveByPlans(facts)
    .filter((entry) => entry.leg.departDate === date || localDateOf(entry.leaveBy.at.at, entry.leaveBy.at.tz) === date)
    .sort((a, b) => toEpochMs(a.leaveBy.at.at) - toEpochMs(b.leaveBy.at.at))[0];
  let leave: TravelDayLeave | null = null;
  if (leavePlan) {
    const { leg, leaveBy } = leavePlan;
    const flightTime = clockText(leg.departs.at, leg.departs.tz, wording);
    // every minute taken off is named, so the reason adds up to the time on the plate (finding P8)
    const [, atAirport, drive, spare] = leaveBy.steps;
    const reason = `For your ${flightTime} flight: ${[atAirport?.label, drive?.label, spare?.label].filter(Boolean).join(", ")}.`;
    const others = expected.length > household.length;
    const landing = myLegs.filter((entry) => entry.bookingId === leg.bookingId && entry.way === leg.way && entry.departDate >= leg.departDate).sort((a, b) => toEpochMs(b.arrives.at) - toEpochMs(a.arrives.at))[0] ?? leg;
    const we = household.length > 1;
    const from = outbound ? "home" : "for the airport";
    const lands = `${we ? "We land" : "I land"} in ${cityOf(landing.destinationIata)} at ${clockText(landing.arrives.at, landing.arrives.tz, wording)}.`;
    leave = {
      label: leaveBy.label,
      at: leaveBy.at,
      timeText: leaveBy.timeText,
      fromNow: fromNowWords(toEpochMs(leaveBy.at.at) - nowMs),
      reason,
      directions: leavePlan.directions ? { label: "Get directions", href: leavePlan.directions.url } : null,
      tell: others
        ? {
            // The time as it is written everywhere else, AM or PM included ("Tell everyone: 8:40 AM").
            label: `${plan.template === "work" ? "Tell the team" : "Tell everyone"}: ${leaveBy.timeText}`,
            title: plan.title,
            text: `${we ? "We’re" : "I’m"} leaving ${from} at ${leaveBy.timeText} for ${we ? "our" : "my"} ${flightTime} flight (${leg.designator}). ${lands}`,
            // The plan's page, when it is up: where everyone can see who lands when.
            path: view.sharePage?.isLive ? view.sharePage.path : null,
          }
        : null,
    };
  }

  // --- today's stops, and what belongs to tonight --------------------------------------------------
  const stops: TravelDayStop[] = [];
  const evening: { step: TravelDayStep; item: TimelineItem | undefined }[] = [];
  let lastTz = outbound ? viewer.home.tz : plan.tz;
  for (const step of day.steps) {
    const item = step.itemKey ? timeline.get(step.itemKey) : undefined;
    // A dinner or a moment this evening belongs to "Tonight". A grocery delivery is a stop like any other.
    const soft = (step.kind === "meal" && !isGroceries(item)) || step.kind === "event";
    if (soft && (step.at === null || formatClock(step.at.at, step.at.tz).h24.hour >= EVENING_HOUR)) {
      evening.push({ step, item });
      continue;
    }
    if (step.at === null) continue;
    const leg = legOf(step);
    const base = { key: step.key, kind: step.kind, at: step.at, note: null as string | null, open: null as string | null, live: null as string | null, external: false, past: toEpochMs(step.at.at) <= nowMs };
    if (step.kind === "takeoff" && leg) {
      const tracker = flightStatusLinks({ airlineIata: leg.airlineIata, flightNumber: leg.flightNumber, departsAt: leg.departs.at, originTz: leg.departs.tz })[0];
      stops.push({
        ...base,
        title: `Fly to ${cityOf(leg.destinationIata)}`,
        sub: [`${leg.airlineName ?? leg.airlineIata} ${leg.flightNumber} · ${leg.originIata} to ${leg.destinationIata}`, step.detail].filter(Boolean).join(". "),
        live: tracker ? `Live status on ${tracker.name}` : null,
        href: tracker?.url ?? toolHref(step.kind),
        external: tracker !== undefined,
      });
    } else if (step.kind === "landing" && leg) {
      const city = cityOf(leg.destinationIata);
      const changed = step.at.tz !== lastTz && formatClock(step.at.at, step.at.tz).h24.colon !== formatClock(step.at.at, lastTz).h24.colon;
      stops.push({
        ...base,
        title: `Land in ${city}`,
        sub: [changed ? `${clockText(step.at.at, lastTz, wording)} ${lastTz === viewer.home.tz ? "at home" : `in ${cityOf(leg.originIata)}`}.` : null, step.detail].filter(Boolean).join(" ") || null,
        note: changed ? `${city} time from here on` : null,
        href: toolHref(step.kind),
      });
    } else if (step.kind === "check_in" || step.kind === "check_out") {
      const name = item?.place?.name ?? null;
      stops.push({
        ...base,
        title: step.kind === "check_in" ? (name ?? step.title) : name ? `Check out of ${name}` : step.title,
        sub: [step.kind === "check_in" ? "Check in any time from then." : "Be out by then.", step.kind === "check_in" ? step.detail : null].filter(Boolean).join(" "),
        open: item?.bookingStatus ? (OPEN_WORDS[item.bookingStatus] ?? null) : null,
        href: toolHref(step.kind),
      });
    } else {
      stops.push({ ...base, title: step.title, sub: step.detail, open: item?.bookingStatus ? (OPEN_WORDS[item.bookingStatus] ?? null) : null, href: toolHref(step.kind) });
    }
    lastTz = step.at.tz;
  }
  const nowIndex = stops.filter((stop) => stop.past).length;
  // The latest thing behind her is a take-off: by the schedule she is in the air.
  const flying = nowIndex > 0 && stops[nowIndex - 1].kind === "takeoff";
  const nowTz = nowIndex > 0 ? stops[nowIndex - 1].at.tz : outbound ? viewer.home.tz : plan.tz;
  const nowWords =
    nowIndex >= stops.length && stops.length > 0
      ? "That’s today’s travel done."
      : flying
        ? "You’re in the air, if the flight is on time."
        : nowIndex === 0 && outbound && (!leave || toEpochMs(leave.at.at) > nowMs)
          ? "You’re at home."
          : null;

  // --- who's where ---------------------------------------------------------------------------------
  const board = outbound ? view.people.board.arrivals : view.people.board.departures;
  const households = new Map<string, HouseholdWhereabouts>();
  for (const entry of view.people.whereabouts.households) if (entry.rowKey) households.set(entry.rowKey, entry);
  const byId = new Map(data.people.map((person) => [person.id, person]));
  const work = plan.template === "work";

  const journeyLegs = (row: ArrivalRow): FlightLeg[] => {
    const flight = row.flight;
    const index = flight?.segmentIndex ?? null;
    if (!flight?.bookingId || index === null) return [];
    const booking = data.bookings.find((candidate) => candidate.id === flight.bookingId);
    if (!booking || booking.details.kind !== "flight") return [];
    const journey = flightJourneys(booking.details.segments).find((run) => index >= run.first && index <= run.last);
    if (!journey) return [];
    return facts.flights.filter((leg) => leg.bookingId === flight.bookingId && leg.segmentIndex >= journey.first && leg.segmentIndex <= journey.last).sort((a, b) => toEpochMs(a.departs.at) - toEpochMs(b.departs.at));
  };

  const rows: WhosWhereRow[] = [];
  const timed: { names: string; count: number; at: ZonedInstant; flight: boolean }[] = [];
  for (const row of board.rows) {
    if (row.status.value === "cancelled") continue;
    if (work && row.mode !== "flight") continue;
    const people = row.personIds.map((id) => byId.get(id)).filter((person) => person !== undefined);
    const { names, ordered } = namesOf(people, row.partyName);
    const isMine = row.personIds.some((id) => mine.has(id));
    const legs = journeyLegs(row);
    const last = legs[legs.length - 1];
    const first = legs[0];
    const airline = last ? (last.airlineName ?? last.designator) : null;
    const arriving = outbound;
    const at = row.at;
    let kind: WhereKind = "wait";
    let words = "No time yet";
    let asOf: string | null = null;

    const marked = row.status.value === "landed" || row.status.value === "picked_up" || row.status.value === "arrived";
    if (arriving && (row.here || marked)) {
      kind = "done";
      words = row.here && !marked ? "Here" : row.status.label;
    } else if (work) {
      // At work: the flight, landed or not. Never where a colleague is.
      const where = arriving ? "" : ` in ${cityOf(last?.destinationIata) ?? row.otherEnd ?? "their city"}`;
      if (at && toEpochMs(at.at) <= nowMs) {
        kind = "going";
        words = `Was due${where} at ${clockText(at.at, at.tz, wording)}`;
      } else if (at) words = `Lands${where} ${row.localDate && row.localDate !== date ? `${dayWords(row.localDate)} at ` : "at "}${clockText(at.at, at.tz, wording)}`;
      asOf = row.flight ? [row.flight.designator, row.otherEnd ? `${arriving ? "from" : "to"} ${cityOf(row.otherEnd) ?? row.otherEnd}` : null].filter(Boolean).join(" ") : null;
    } else if (row.localDate && row.localDate !== date && at && toEpochMs(at.at) > nowMs && !(first && toEpochMs(first.departs.at) <= nowMs)) {
      words = `${arriving ? "Arrives" : "Leaves"} ${dayWords(row.localDate)}`;
    } else if (first && last) {
      const current = legs.find((leg) => toEpochMs(leg.departs.at) <= nowMs && nowMs < toEpochMs(leg.arrives.at));
      const nextLeg = legs.find((leg) => toEpochMs(leg.departs.at) > nowMs);
      const lands = `lands ${clockText(last.arrives.at, last.arrives.tz, wording)}`;
      const landed = clockText(last.arrives.at, last.arrives.tz, wording);
      if (nowMs < toEpochMs(first.departs.at)) {
        const takeoff = clockText(first.departs.at, first.departs.tz, wording);
        // Her own household, before it is time to go: where she is and when she leaves.
        if (isMine && leave && toEpochMs(leave.at.at) > nowMs) words = arriving ? `At home. Leaving ${leave.timeText}` : `Leaving for the airport at ${leave.timeText}`;
        else words = arriving ? `Flies from ${cityOf(first.originIata)} at ${takeoff}` : `Flies home to ${cityOf(last.destinationIata)} at ${takeoff}`;
      } else if (current) {
        kind = "going";
        words = arriving ? `In the air from ${cityOf(current.originIata)}` : `In the air to ${cityOf(current.destinationIata)}`;
        asOf = `${airline} schedule: ${lands}`;
      } else if (nextLeg) {
        kind = "going";
        words = `Changing planes in ${cityOf(nextLeg.originIata)}`;
        asOf = `${airline} schedule: ${lands}`;
      } else if (isMine || !arriving) {
        // Her own flight, or someone who has gone home: by the schedule it is over.
        kind = "done";
        words = isMine && arriving ? `In ${cityOf(last.destinationIata)} since about ${landed}` : `Landed in ${cityOf(last.destinationIata)} about ${landed}`;
        asOf = `${airline} schedule`;
      } else {
        kind = "going";
        words = `Should have landed at ${landed}`;
        asOf = `${airline} schedule`;
      }
    } else if (at) {
      const how = row.mode === "drive" ? "Driving" : row.mode === "train" ? "Coming by train" : row.mode === "bus" ? "Coming by bus" : "On the way";
      const from = row.otherEnd ? ` ${arriving ? "from" : "to"} ${row.otherEnd}` : "";
      if (toEpochMs(at.at) > nowMs) words = arriving ? `${how}${from}. Due ${row.timeText ?? clockText(at.at, at.tz, wording)}` : `Leaves${from} at ${row.timeText ?? clockText(at.at, at.tz, wording)}`;
      else {
        kind = "going";
        words = arriving ? (households.get(row.key)?.line ?? "Should be here by now") : `Left${from} about ${row.timeText ?? clockText(at.at, at.tz, wording)}`;
      }
    }
    const entry: WhosWhereRow = { key: row.key, people: ordered, names, kind, words, asOf };
    // Her own household leads the list.
    if (isMine) rows.unshift(entry);
    else rows.push(entry);
    if (at && row.localDate === date) timed.push({ names: isMine ? "You" : names, count: people.length, at, flight: row.mode === "flight" });
  }
  if (!work) {
    for (const missing of board.missing) {
      const people = missing.personIds.map((id) => byId.get(id)).filter((person) => person !== undefined);
      const { names, ordered } = namesOf(people, missing.partyName);
      rows.push({ key: `missing:${missing.partyId}`, people: ordered, names, kind: "wait", words: outbound ? "No travel details yet" : "No trip home added yet", asOf: null });
    }
  }

  timed.sort((a, b) => toEpochMs(a.at.at) - toEpochMs(b.at.at));
  let whereSentence: string | null = null;
  if (timed.length > 0) {
    const [firstIn] = timed;
    const lastIn = timed[timed.length - 1];
    const allFly = timed.every((entry) => entry.flight);
    const verb = !outbound ? "leave" : allFly ? "land" : "arrive";
    const time = (entry: (typeof timed)[number]) => clockText(entry.at.at, entry.at.tz, wording);
    if (work) whereSentence = timed.length === 1 ? `One flight today, ${outbound ? "landing" : "leaving"} at ${time(firstIn)}.` : `The first flight ${outbound ? "lands" : "leaves"} at ${time(firstIn)}, the last at ${time(lastIn)}.`;
    else if (timed.length === 1) whereSentence = `${firstIn.names} ${verb}${firstIn.names.startsWith("You") || firstIn.count !== 1 ? "" : "s"} at ${time(firstIn)}.`;
    else whereSentence = `${firstIn.names} ${are(firstIn.names, firstIn.count)} first to ${verb}, at ${time(firstIn)}. ${lastIn.names} ${are(lastIn.names, lastIn.count)} last, at ${time(lastIn)}.`;
  }

  // --- tonight -------------------------------------------------------------------------------------
  const tonight: TravelDayTonight[] = [];
  const thereBy = (at: ZonedInstant | null): string | null => {
    if (!outbound || expected.length < 2 || at === null) return null;
    const ms = toEpochMs(at.at);
    const all = view.people.whereabouts.households;
    const inTime = all.filter((entry) => entry.state === "here" || (entry.doorAt !== null && toEpochMs(entry.doorAt.at) <= ms));
    const late = all.filter((entry) => entry.doorAt !== null && toEpochMs(entry.doorAt.at) > ms);
    const count = inTime.reduce((sum, entry) => sum + entry.headCount, 0);
    if (count === 0) return null;
    if (count >= expected.length) return `All ${expected.length} of you should be there by then.`;
    const firstLate = late.sort((a, b) => toEpochMs(a.doorAt!.at) - toEpochMs(b.doorAt!.at))[0];
    const tail = firstLate?.doorAt ? ` ${firstLate.who} ${firstLate.headCount === 1 ? "gets" : "get"} in about ${clockText(firstLate.doorAt.at, firstLate.doorAt.tz, wording)}, so save ${firstLate.headCount === 1 ? "some" : "them some"}.` : "";
    return `${count} of you should be there by then.${tail}`;
  };
  // A moment with no time ("Everyone arrives") only when the evening has nothing else to show.
  const timedEvening = evening.filter(({ step }) => step.at !== null);
  for (const { step, item } of (timedEvening.length > 0 ? timedEvening : evening).slice(0, 3)) {
    const booking = bookingOf(item);
    const name = booking?.title ?? step.title;
    const time = step.at ? clockText(step.at.at, step.at.tz, wording) : null;
    const meal = step.kind === "meal";
    const open = item?.bookingStatus ? OPEN_WORDS[item.bookingStatus] : undefined;
    tonight.push({
      key: step.key,
      kind: meal ? "meal" : "event",
      title: time ? `${name}, ${time}` : name,
      sub: [meal && booking ? sentenceOf(step.title) : null, step.detail, open ? `${open}.` : null, meal ? thereBy(step.at) : null].filter(Boolean).join(" ") || null,
      action: meal ? { label: open ? "Sort it out" : "See the order", href: toolHref("meal") } : { label: `Open the ${view.words.timeline.toLowerCase()}`, href: toolHref("event") },
    });
  }
  const food = view.tools.find((tool) => tool.tool === "food");
  if (outbound && !evening.some(({ step }) => step.kind === "meal") && food && food.tone !== "off") {
    tonight.push({
      key: "dinner",
      kind: "suggestion",
      title: "Nothing planned for dinner tonight.",
      sub: expected.length > 1 ? `${expected.length} of you to feed on arrival night. A delivery to the door saves a trip out.` : "A delivery to the door saves a trip out after a day of travel.",
      action: { label: "Plan dinner", href: toolHref("meal") },
    });
  }

  // --- the one sentence ----------------------------------------------------------------------------
  // The day is not for chores: what is still open is on the trip's own screen, not in this
  // sentence (findings D17 and A19).
  const left = view.thingsLeft.count;
  const sentence =
    !outbound
      ? { lead: "You’re heading home.", strong: "Here’s how today goes.", tail: null }
      : left === 0
        ? { lead: "Everything’s booked.", strong: "Here’s how today goes.", tail: null }
        : { lead: null, strong: "Here’s how today goes.", tail: null };

  const flights = rows.length;
  return {
    plan: view.plan,
    figure: view.figure,
    thingsLeft: { headline: view.thingsLeft.headline, count: left },
    direction,
    date,
    dateText: dayWords(date),
    sentence,
    leave,
    stops,
    nowIndex,
    nowLine: { tz: nowTz, words: nowWords },
    whosWhere: {
      title: work ? "Flights today" : "Who’s where",
      note: work ? (flights > 0 ? `${flights} ${flights === 1 ? "flight" : "flights"}` : null) : view.whosComing.expected > 1 ? (outbound ? `${view.whosComing.expected} coming` : `${view.whosComing.expected} of you`) : null,
      sentence: whereSentence,
      rows,
      href: `${hub}/people`,
    },
    tonight,
  };
}

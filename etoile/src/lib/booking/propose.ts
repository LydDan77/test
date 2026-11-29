// proposeSearch: what to look for, already filled in from everything the plan knows.
//
// Each proposal is a search (`query`), the same thing as editable lines (`fields`, each with a
// "because" where the app worked the value out), and a list of what is still missing in plain
// words. It never throws for a thin plan: with no flights, no address or no dates it proposes
// what it can and says what would let it do better.

import type { Party, Person } from "@/db/schema";
import { clockText } from "@/lib/calendar";
import type { LodgingType, MealType, PlaceRef } from "@/lib/domain";
import { leaveBy } from "@/lib/itinerary/travel-day";
import { checkOutDayFor, firstNightFor, flightPassengerIds, inSmallHours, rentalCarFor } from "@/lib/people/shared";
import { sleepingPlan } from "@/lib/people/sleeping";
import { firstNameOf } from "@/lib/people/text";
import { distanceKm } from "@/lib/places/distance";
import { addDays, compareDates, diffDays, formatDate, localDateOf, offsetMinutes, utcToZoned, zonedToUtc } from "@/lib/time";
import {
  airportRuns,
  bookingsOf,
  comingPeople,
  dietarySummary,
  groupText,
  headCount,
  isBooked,
  isOwnRun,
  mainArrival,
  mainDeparture,
  organizerParty,
  plannedForWords,
  stayOf,
  TIMINGS,
  unnamedPeople,
  type AirportRun,
} from "./context";
import { fieldsForQuery, summaryForQuery, type Reasons } from "./fields";
import { FOOD_ORDER_WINDOW_DAYS, PROVIDERS, RIDE_RESERVATION_WINDOW_DAYS } from "./providers";
import type {
  BookingContext,
  CarProposal,
  CarQuery,
  FlightProposal,
  FlightQuery,
  FoodProposal,
  FoodQuery,
  Proposal,
  ProposalOf,
  RideProposal,
  RideQuery,
  SearchKind,
  SearchQuery,
  StayProposal,
  StayQuery,
} from "./types";
import { clockAt, dateText, durationWords, listOf, placeLabel } from "./wording";

// --- small helpers --------------------------------------------------------------------------------

// Why a value was chosen, said from her side of the table, never the system's (finding D21):
// "the day your trip starts", not "the day the plan starts"; "all 5 of you", not "everyone
// who's coming".
const FIRST_DAY = "the day your trip starts";
const LAST_DAY = "the day your trip ends";
const everyoneWords = (count: number) => (count === 1 ? "just you" : `all ${count} of you`);

const MINUTE = 60_000;

// Rounding is done on the clocks of the place, not on the instant: in a zone 45 minutes off the
// hour (Nepal, the Chatham Islands) the half hours people read are not UTC's half hours.

/** The instant rounded up to the next `minutes` on the clocks of `tz`. */
function roundUp(ms: number, minutes: number, tz: string): number {
  const step = minutes * MINUTE;
  const offset = offsetMinutes(ms, tz) * MINUTE;
  return Math.ceil((ms + offset) / step) * step - offset;
}

/** The instant rounded down to the last `minutes` on the clocks of `tz`. */
function roundDown(ms: number, minutes: number, tz: string): number {
  const step = minutes * MINUTE;
  const offset = offsetMinutes(ms, tz) * MINUTE;
  return Math.floor((ms + offset) / step) * step - offset;
}

function localAt(ms: number, tz: string): { date: string; time: string } {
  const zoned = utcToZoned(ms, tz);
  return { date: zoned.date, time: zoned.time };
}

/**
 * A household's name inside a sentence: "the Seattle Hartleys" for "The Seattle Hartleys", "the
 * Okafor household" for "Okafor household" (what a new plan calls a family). A person's own
 * name, or "Aunt Carol", is left as it is.
 */
export function inSentence(name: string): string {
  if (/^The\s/.test(name)) return name.replace(/^The\s/, "the ");
  return /\shousehold$/i.test(name) ? `the ${name}` : name;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "unknown";
}

type Draft<Q extends SearchQuery> = {
  key: string;
  title: string;
  query: Q;
  reasons: Reasons;
  missing: string[];
  notes?: string[];
  personIds?: string[];
  partyIds?: string[];
  coveredBy?: string;
};

function build<Q extends SearchQuery>(draft: Draft<Q>): Extract<Proposal, { kind: Q["kind"] }> {
  const proposal = {
    key: draft.key,
    kind: draft.query.kind,
    title: draft.title,
    summary: summaryForQuery(draft.query),
    query: draft.query,
    fields: fieldsForQuery(draft.query, draft.reasons),
    missing: draft.missing,
    notes: draft.notes ?? [],
    personIds: draft.personIds ?? [],
    partyIds: draft.partyIds ?? [],
    status: draft.coveredBy ? "covered" : "open",
    ...(draft.coveredBy ? { coveredBy: draft.coveredBy } : {}),
  };
  return proposal as unknown as Extract<Proposal, { kind: Q["kind"] }>;
}

/** Open proposals first, covered ones after, each group in the order it was built. */
function openFirst<P extends Proposal>(proposals: P[]): P[] {
  return [...proposals.filter((p) => p.status === "open"), ...proposals.filter((p) => p.status === "covered")];
}

/** The airport to fly into: the destination's own, else where booked flights land, else the nearest one. */
function destinationAirport(ctx: BookingContext, runs: AirportRun[]): { iata?: string; place?: PlaceRef; because?: string } {
  const destination = ctx.data.plan.destination;
  const withPlace = (iata: string, because: string) => ({
    iata,
    place: ctx.airport?.(iata) ?? ({ kind: "airport", name: iata, iata, tz: destination?.tz ?? ctx.data.plan.tz } satisfies PlaceRef),
    because,
  });
  if (destination?.iata) return withPlace(destination.iata, `the airport for ${destination.name}`);
  const landed = runs.find((run) => run.direction === "arrival" && run.airportIata);
  if (landed?.airportIata) return { iata: landed.airportIata, place: landed.airportPlace, because: "where the flights already booked land" };
  const nearest = destination ? ctx.nearestAirport?.(destination) : undefined;
  if (nearest && destination) return withPlace(nearest, `the nearest airport to ${destination.name}`);
  return {};
}

function airportLabel(ctx: BookingContext, iata: string | undefined): string | undefined {
  if (!iata) return undefined;
  const place = ctx.airport?.(iata);
  return place ? placeLabel({ ...place, kind: "airport", iata }) : undefined;
}

// --- flights --------------------------------------------------------------------------------------

type FlightGroup = { key: string; originIata?: string; originName: string; because?: string; parties: Party[]; people: Person[] };

function flightGroups(ctx: BookingContext, destinationIata: string | undefined): FlightGroup[] {
  const { data } = ctx;
  const plan = data.plan;
  const coming = comingPeople(data);
  const parties = [...data.parties].sort((a, b) => a.sortOrder - b.sortOrder);
  const groups = new Map<string, FlightGroup>();

  const originOf = (party: Party | undefined): { iata?: string; name: string; because?: string } => {
    const own = party?.origin ?? undefined;
    const place = own ?? plan.origin;
    if (place.iata) {
      return { iata: place.iata, name: place.name, because: own && party ? `where ${inSentence(party.name)} set out from` : "where you set out from" };
    }
    // The airport chosen in settings stands in whenever a household really sets out from the
    // person's home: the plan's own origin, or a household whose origin is that same place (a
    // new plan gives the organizer's household the plan's origin).
    const fromHome = place.name === ctx.home.name && place.tz === ctx.home.tz;
    if (fromHome && ctx.homeAirportIata) return { iata: ctx.homeAirportIata, name: place.name, because: "your home airport" };
    const nearest = ctx.nearestAirport?.(place);
    if (nearest) return { iata: nearest, name: place.name, because: `the nearest airport to ${place.name}` };
    return { name: place.name };
  };

  const add = (party: Party | undefined, people: Person[]) => {
    const origin = originOf(party);
    if (origin.iata && origin.iata === destinationIata) return; // already there
    const key = `flight:from:${origin.iata ?? slug(origin.name)}`;
    const group = groups.get(key) ?? { key, originIata: origin.iata, originName: origin.name, because: origin.because, parties: [], people: [] };
    if (party) group.parties.push(party);
    group.people.push(...people);
    groups.set(key, group);
  };

  if (parties.length === 0 || data.people.length === 0) {
    add(undefined, []);
    return [...groups.values()];
  }
  for (const party of parties) {
    const people = coming.filter((person) => person.partyId === party.id);
    if (people.length === 0) continue;
    // A household that drives, takes the train or is already there needs no flight.
    const arrival = data.arrivals.find((row) => row.partyId === party.id && row.direction === "arrival");
    if (arrival && arrival.mode !== "flight") continue;
    // So does a household that lives where the plan is.
    const home = party.origin;
    if (home && plan.destination && home.name === plan.destination.name && home.tz === plan.destination.tz) continue;
    add(party, people);
  }
  return [...groups.values()];
}

/**
 * How a group that flies together is named. The title keeps each household's name ("Flights for
 * the Okafor household"); the reason says who they are as people ("everyone in the Okafor
 * household", "Mark, Carol and Ruth"). The organizer's own group is "Your flights".
 */
function groupWords(group: FlightGroup, organizer: Person | undefined): { title: string; who: string } {
  const parts = group.parties.map((party) => {
    const members = group.people.filter((person) => person.partyId === party.id);
    const single = members.length === 1;
    const own = organizer !== undefined && party.id === organizer.partyId;
    return {
      single,
      own,
      // "Ruth" for a party of one named after its person; the household's name otherwise.
      inReason: own ? (single ? "you" : "your household") : single ? firstNameOf(members[0].name) : inSentence(party.name),
      inTitle: own ? (single ? "you" : "your household") : inSentence(party.name),
    };
  });
  const onlyOwn = parts.length === 1 && parts[0].own;
  const title = onlyOwn ? "Your flights" : `Flights for ${listOf(parts.map((part) => part.inTitle))}`;
  if (onlyOwn) return { title, who: parts[0].single ? "just you" : "everyone in your household" };
  const list = listOf(parts.map((part) => part.inReason));
  return { title, who: parts.every((part) => !part.single) ? `everyone in ${list}` : list };
}

function proposeFlights(ctx: BookingContext): FlightProposal[] {
  const { data } = ctx;
  const plan = data.plan;
  const runs = airportRuns(ctx);
  const destination = destinationAirport(ctx, runs);
  const stay = stayOf(data);
  const bookedStay = stay && isBooked(stay) ? stay : undefined;

  const departDate = bookedStay?.details.checkInDate ?? plan.startDate ?? undefined;
  const returnDate = bookedStay?.details.checkOutDate ?? plan.endDate ?? undefined;
  const departBecause = bookedStay?.details.checkInDate ? "the day you check in" : FIRST_DAY;
  const returnBecause = bookedStay?.details.checkOutDate ? "the day you check out" : LAST_DAY;
  const roundTrip = Boolean(departDate && returnDate && compareDates(returnDate, departDate) > 0);

  const bookedFlights = bookingsOf(data, "flight").filter((flight) => isBooked(flight) && flight.details.segments.length > 0);
  // Who is on a recorded flight is decided in one place (flightPassengerIds): the people ticked
  // on it, or everyone in a one-household plan. With several households and nobody ticked the
  // answer is not known, and the flight covers nobody until someone says.
  const passengers = new Map(bookedFlights.map((flight) => [flight.id, new Set(flightPassengerIds(flight, data))]));
  const bookedFor = (person: Person) => bookedFlights.find((flight) => passengers.get(flight.id)?.has(person.id));
  // A household that has told her its flight (typed on their own page, or by her under Who's
  // coming) is sorted too: its travel is known and there is nothing left to book for it. The
  // trip's own tile counts it so, and the tool must not go on saying it "still needs flights"
  // (finding F22).
  const told = new Map<string, string>();
  for (const arrival of data.arrivals) {
    // A row that was read from a flight booking is not something they told her: with the booking gone it says nothing.
    if (arrival.direction !== "arrival" || arrival.mode !== "flight" || arrival.status === "cancelled" || arrival.bookingId || arrival.source === "booking" || !arrival.scheduledAt) continue;
    told.set(arrival.partyId, [arrival.carrier, arrival.number].filter(Boolean).join(" ") || "their own flight");
  }
  const coveredBy = (person: Person): { title: string } | undefined => bookedFor(person) ?? (told.has(person.partyId) ? { title: told.get(person.partyId) as string } : undefined);
  const organizer = data.people.find((person) => person.role === "organizer");

  const groups = flightGroups(ctx, destination.iata);
  if (groups.length === 0) {
    // Everyone drives, takes the train or is already there. Still answer, so a screen has
    // something true to show.
    const count = headCount(comingPeople(data), unnamedPeople(data));
    return [
      build<FlightQuery>({
        key: "flight:nobody",
        title: "Flights",
        query: {
          kind: "flight",
          tripType: roundTrip ? "round_trip" : "one_way",
          cabin: "economy",
          destinationIata: destination.iata,
          destinationLabel: airportLabel(ctx, destination.iata),
          departDate,
          returnDate: roundTrip ? returnDate : undefined,
          adults: count.adults,
          children: count.children,
          infants: count.infants,
        },
        reasons: { to: destination.because, depart: departBecause, return: returnBecause },
        missing: [],
        notes: ["Nobody on this plan needs a flight: everyone is driving, taking the train or already there."],
        coveredBy: "Nobody needs to fly",
      }),
    ];
  }
  const several = groups.length > 1;
  // The people she planned for and has not named yet fly with her: her own group's search
  // carries their seats (finding P1). With no group of her own, the first one does.
  const unnamed = unnamedPeople(data);
  const hers = groups.find((group) => organizer !== undefined && group.parties.some((party) => party.id === organizer.partyId)) ?? groups[0];
  const proposals = groups.map((group) => {
    const open = group.people.filter((person) => !coveredBy(person));
    const everyoneCovered = group.people.length > 0 && open.length === 0;
    const flying = everyoneCovered ? group.people : open;
    const extra = group === hers && !everyoneCovered ? unnamed : 0;
    const count = headCount(flying, extra);
    const names = listOf(group.parties.map((party) => inSentence(party.name)));
    const words = groupWords(group, organizer);

    const query: FlightQuery = {
      kind: "flight",
      tripType: roundTrip ? "round_trip" : "one_way",
      cabin: "economy",
      originIata: group.originIata,
      destinationIata: destination.iata,
      originLabel: airportLabel(ctx, group.originIata),
      destinationLabel: airportLabel(ctx, destination.iata),
      departDate,
      returnDate: roundTrip ? returnDate : undefined,
      adults: count.adults,
      children: count.children,
      infants: count.infants,
      childAges: count.agesKnown && count.childAges.length > 0 ? count.childAges : undefined,
    };

    const missing: string[] = [];
    if (!plan.destination) missing.push("Choose where you're going and we'll find the airport.");
    else if (!destination.iata) missing.push(`We don't know which airport is nearest to ${plan.destination.name}. Choose one below.`);
    if (!group.originIata) missing.push(`We don't know which airport ${several && names ? names : "you"} would fly from. Choose one below.`);
    if (!departDate) missing.push("Pick your dates and we'll fill in the days to fly.");
    if (count.total === 0) missing.push("Add who's coming so we can count the seats.");

    const notes: string[] = [];
    if (!count.agesKnown) notes.push("Airlines ask each child's age. Add the ages under Who's coming and we'll fill them in.");

    const whoBecause =
      flying.length === 0
        ? "the number you gave when you made the plan"
        : extra > 0
          ? plannedForWords(data)
          : several && names
            ? words.who
            : open.length < group.people.length && !everyoneCovered
              ? "everyone who isn't booked yet"
              : everyoneWords(count.total);
    const covering = everyoneCovered ? [...new Set(group.people.map((person) => coveredBy(person)?.title).filter(Boolean))] : [];

    return build<FlightQuery>({
      key: group.key,
      title: several && names ? words.title : "Flights",
      query,
      reasons: {
        from: group.because,
        to: destination.because,
        depart: departBecause,
        return: returnBecause,
        travelers: whoBecause,
      },
      missing,
      notes,
      personIds: flying.map((person) => person.id),
      partyIds: group.parties.map((party) => party.id),
      // "Booked: AS 1054 SEA to MCO" for flights on record; "Their own flight: DL 2210" when all she has is what they told her.
      coveredBy: everyoneCovered ? `${group.people.some((person) => bookedFor(person)) ? "Booked" : "Their own flight"}: ${listOf(covering as string[])}` : undefined,
    });
  });
  return openFirst(proposals);
}

// --- stay -----------------------------------------------------------------------------------------

/** `unnamed`: the people planned for and not named yet, each an adult (see unnamedPeople). */
function roomsFor(ctx: BookingContext, type: LodgingType, people: Person[], unnamed: number): { rooms: number; because?: string } {
  if (type === "rental" || type === "family_home") return { rooms: 1, because: "one place for everyone" };
  const adultsOf = (list: Person[]) => list.filter((person) => person.ageGroup === "adult").length;
  if (ctx.data.plan.template === "work") return { rooms: Math.max(1, adultsOf(people) + unnamed), because: "a room each" };
  const byParty = new Map<string, Person[]>();
  for (const person of people) byParty.set(person.partyId, [...(byParty.get(person.partyId) ?? []), person]);
  // With one household (or nobody named yet) the unnamed share its rooms; with several they are
  // roomed two by two beside them.
  if (byParty.size <= 1) return { rooms: Math.max(1, Math.ceil((adultsOf(people) + unnamed) / 2)), because: "two adults to a room" };
  const rooms = [...byParty.values()].reduce((sum, list) => sum + Math.max(1, Math.ceil(adultsOf(list) / 2)), 0) + Math.ceil(unnamed / 2);
  return { rooms, because: "two adults to a room, household by household" };
}

function proposeStay(ctx: BookingContext): StayProposal[] {
  const { data } = ctx;
  const plan = data.plan;
  const runs = airportRuns(ctx);
  // Whoever lives nearby sleeps at home: no bed is looked for them (the sleeping plan's own
  // rule, so "Beds for" and "Who sleeps where" count the same people).
  const locals = new Set(
    sleepingPlan(data, ctx.now)
      .people.filter((person) => person.need === "lives_here")
      .map((person) => person.personId),
  );
  const coming = comingPeople(data).filter((person) => !locals.has(person.id));
  const atHome = comingPeople(data).filter((person) => locals.has(person.id));
  const unnamed = unnamedPeople(data);
  const count = headCount(coming, unnamed);
  const stay = stayOf(data);
  // "everyone but Rob and June, who live nearby": the count is not "all of you" when some sleep at home.
  const sleepers = atHome.length > 0 ? `everyone but ${listOf(atHome.map((person) => firstNameOf(person.name)))}, who ${atHome.length === 1 ? "lives" : "live"} nearby` : everyoneWords(count.total);

  const firstLanding = runs.find((run) => run.direction === "arrival");
  const lastLeaving = [...runs].reverse().find((run) => run.direction === "departure");
  // The same rule the sleeping plan uses (src/lib/people/shared.ts): a flight that lands before
  // 5 AM needs the room from the night before, and one that leaves before 5 AM does not need
  // the night it leaves in.
  const landsOvernight = firstLanding !== undefined && inSmallHours(firstLanding.at);
  const leavesOvernight = lastLeaving !== undefined && inSmallHours(lastLeaving.at);
  const checkInDate = firstLanding ? firstNightFor(firstLanding.at) : (plan.startDate ?? undefined);
  const checkOutDate = lastLeaving ? checkOutDayFor(lastLeaving.at) : (plan.endDate ?? undefined);

  const type: LodgingType = stay?.details.lodgingType ?? (plan.template === "work" ? "hotel" : count.total >= 5 ? "rental" : "hotel");
  const typeBecause = stay?.details.lodgingType
    ? undefined
    : plan.template === "work"
      ? "work trips usually mean a hotel"
      : count.total >= 5
        ? `${count.total} of you fit best under one roof`
        : "a hotel suits a small group";
  const rooms = roomsFor(ctx, type, coming, unnamed);

  const query: StayQuery = {
    kind: "lodging",
    lodgingType: type,
    place: plan.destination ?? undefined,
    checkInDate,
    checkOutDate: checkInDate && checkOutDate && compareDates(checkOutDate, checkInDate) > 0 ? checkOutDate : undefined,
    adults: count.adults,
    children: count.children,
    infants: count.infants,
    childAges: count.agesKnown ? count.childAges : [],
    rooms: rooms.rooms,
  };

  const missing: string[] = [];
  if (!plan.destination) missing.push("Choose where you're going and we'll look for places there.");
  if (!checkInDate) missing.push("Pick your dates and we'll fill in check-in and check-out.");
  else if (!query.checkOutDate) missing.push("Add the day you leave and we'll fill in check-out.");
  if (count.total === 0) missing.push("Add who's coming so we can count beds.");

  const notes: string[] = [];
  if (!count.agesKnown) notes.push("Most sites ask each child's age. Add the ages under Who's coming and we'll fill them in.");

  const main = build<StayQuery>({
    key: "lodging:main",
    title: "A place to stay",
    query,
    reasons: {
      where: "where you're going",
      checkIn: landsOvernight ? "you land in the small hours, so the room starts the night before" : firstLanding ? "the night you arrive" : FIRST_DAY,
      checkOut: leavesOvernight && lastLeaving
        ? `your flight home leaves at ${clockAt(lastLeaving.at)}, so the last night is the one before`
        : lastLeaving
          ? "the day you fly home"
          : LAST_DAY,
      guests: coming.length === 0 ? "the number you gave when you made the plan" : unnamed > 0 ? plannedForWords(data) : sleepers,
      type: typeBecause,
      rooms: rooms.because,
    },
    missing,
    notes,
    personIds: coming.map((person) => person.id),
    partyIds: data.parties.map((party) => party.id),
    coveredBy: stay && isBooked(stay) ? `Booked: ${stay.details.propertyName ?? stay.title}` : undefined,
  });

  // A trip with more stops gets one more search per stop, with that stop's own dates.
  const stops = plan.stops.map((stop, index) =>
    build<StayQuery>({
      key: `lodging:stop:${index}`,
      title: `A place to stay in ${stop.place.name}`,
      query: { ...query, place: stop.place, checkInDate: stop.arriveOn, checkOutDate: compareDates(stop.leaveOn, stop.arriveOn) > 0 ? stop.leaveOn : undefined },
      reasons: { where: "a stop on your trip", checkIn: "the day you reach this stop", checkOut: "the day you move on", guests: everyoneWords(count.total), type: typeBecause, rooms: rooms.because },
      missing: [],
      notes,
      personIds: coming.map((person) => person.id),
      partyIds: data.parties.map((party) => party.id),
    }),
  );
  return openFirst([main, ...stops]);
}

// --- car ------------------------------------------------------------------------------------------

function proposeCar(ctx: BookingContext): CarProposal[] {
  const { data } = ctx;
  const plan = data.plan;
  const runs = airportRuns(ctx);
  const landing = mainArrival(ctx, runs);
  const leaving = mainDeparture(ctx, runs);
  const airport = destinationAirport(ctx, runs);
  const coming = comingPeople(data);

  const pickupPlace = landing?.airportPlace ?? airport.place;
  const returnAirport = leaving?.airportPlace;
  // At least 45 minutes after landing and two and a half hours before the flight home, each on
  // the half hour. The reason says the gap that comes out, not the rule: 12:30 PM after an
  // 11:18 AM landing is "about 1 hour 10 minutes after you land", never "about 45" (finding F32).
  const pickupMs = landing ? roundUp(Date.parse(landing.at.at) + TIMINGS.carAfterLandingMinutes * MINUTE, 30, landing.at.tz) : undefined;
  const backMs = leaving ? roundDown(Date.parse(leaving.at.at) - TIMINGS.carReturnBeforeFlightMinutes * MINUTE, 30, leaving.at.tz) : undefined;
  const pickup = landing && pickupMs !== undefined ? localAt(pickupMs, landing.at.tz) : undefined;
  const back = leaving && backMs !== undefined ? localAt(backMs, leaving.at.tz) : undefined;
  const gapWords = (ms: number) => durationWords(Math.round(ms / (5 * MINUTE)) * 5);
  const afterLanding = landing && pickupMs !== undefined ? gapWords(pickupMs - Date.parse(landing.at.at)) : "";
  const backGap = leaving && backMs !== undefined ? Math.round((Date.parse(leaving.at.at) - backMs) / MINUTE) : 0;
  // Exactly the rule when the half hour falls on it; "about" when rounding moved it.
  const beforeFlight = backGap === TIMINGS.carReturnBeforeFlightMinutes ? durationWords(backGap) : `about ${gapWords(backGap * MINUTE)}`;

  // Who rides in it: the people on the landing it meets, else the organizer's household when
  // households arrive separately, else everyone. Friends who each came as a party of one share
  // the car: everyone who lands at that airport that day rides, or everyone when nobody has a
  // flight on record.
  const partySizes = new Map<string, number>();
  for (const person of coming) partySizes.set(person.partyId, (partySizes.get(person.partyId) ?? 0) + 1);
  const eachAlone = data.parties.length > 1 && [...partySizes.values()].every((size) => size === 1);
  const landingDay = landing ? localDateOf(landing.at.at, landing.at.tz) : undefined;
  const landingTogether = landing
    ? runs.filter((run) => run.direction === "arrival" && run.airportIata === landing.airportIata && localDateOf(run.at.at, run.at.tz) === landingDay).flatMap((run) => run.personIds)
    : [];
  const meets = eachAlone ? landingTogether : (landing?.personIds ?? []);
  const onLanding = coming.filter((person) => meets.includes(person.id));
  const household = data.parties.length > 1 && !eachAlone ? coming.filter((person) => person.partyId === organizerParty(data)?.id) : [];
  const riders = onLanding.length > 0 ? onLanding : household.length > 0 ? household : coming;
  // The people she planned for and has not named yet ride with her.
  const withHer = riders.length === 0 || riders.some((person) => person.role === "organizer");
  const unnamed = withHer ? unnamedPeople(data) : 0;
  const count = headCount(riders, unnamed);
  const ridersBecause =
    coming.length === 0
      ? "the number you gave when you made the plan"
      : unnamed > 0
        ? // Everyone the plan is for, or the ones landing with her and the people still to name.
          riders.length >= coming.length
          ? plannedForWords(data)
          : `everyone landing with you, and ${unnamed} not named yet`
        : onLanding.length > 0 && onLanding.length < coming.length
          ? "everyone landing with you"
          : household.length > 0 && onLanding.length === 0
            ? "your household"
            : everyoneWords(count.total);

  const query: CarQuery = {
    kind: "car",
    pickupPlace,
    pickupDate: pickup?.date ?? plan.startDate ?? undefined,
    pickupTime: pickup?.time,
    returnPlace: returnAirport && pickupPlace && returnAirport.iata !== pickupPlace.iata ? returnAirport : undefined,
    returnDate: back?.date ?? plan.endDate ?? undefined,
    returnTime: back?.time,
    seats: count.total,
    childSeats: count.needChildSeat,
  };

  const missing: string[] = [];
  if (!pickupPlace) missing.push(plan.destination ? `We don't know which airport you'll land at for ${plan.destination.name}. Choose where to pick the car up.` : "Choose where you're going and we'll suggest where to pick the car up.");
  if (!query.pickupDate) missing.push("Pick your dates and we'll fill in the pick-up and return days.");
  else if (!landing) missing.push("Add your flight and we'll time the pick-up to your landing.");
  if (query.pickupDate && landing && !leaving) missing.push("Add your flight home and we'll time the return.");
  if (count.total === 0) missing.push("Add who's coming so we can count seats.");

  const notes: string[] = [];
  if (!count.agesKnown) notes.push("Add the children's ages under Who's coming and we'll count the child seats.");
  if (count.total > 5) notes.push(`${count.total} people need a minivan or a large SUV, or two cars.`);

  const car = bookingsOf(data, "car").find(isBooked);
  return [
    build<CarQuery>({
      key: "car:main",
      title: "A car",
      query,
      reasons: {
        pickupPlace: landing ? "where you land" : airport.because,
        pickup: landing
          ? `about ${afterLanding} after you land${landing.changed ? `, now due ${clockAt(landing.at)}` : ` at ${clockAt(landing.at)}`}`
          : FIRST_DAY,
        returnPlace: leaving ? "where your flight home leaves from" : "the same place you pick it up",
        return: leaving
          ? `${beforeFlight} before your ${clockAt(leaving.at)} flight`
          : LAST_DAY,
        // With children along, the count itself is the reason: "4 of you: 2 adults, 2 children".
        seats: count.children + count.infants > 0 ? groupText(count) : ridersBecause,
        childSeats: `children ${TIMINGS.childSeatMaxAge} and under`,
      },
      missing,
      notes,
      personIds: riders.map((person) => person.id),
      partyIds: [...new Set(riders.map((person) => person.partyId))],
      coveredBy: car ? `Booked: ${car.details.company ?? car.title}` : undefined,
    }),
  ];
}

// --- rides ----------------------------------------------------------------------------------------

/** A rough drive time between two places with coordinates, in minutes, rounded up to five. Undefined when either has none. */
export function estimateDriveMinutes(from: PlaceRef | undefined, to: PlaceRef | undefined): number | undefined {
  if (!from || !to || from.lat === undefined || from.lon === undefined || to.lat === undefined || to.lon === undefined) return undefined;
  const km = distanceKm(from.lat, from.lon, to.lat, to.lon);
  // Roads wander (about 1.3 times the straight line) and average about 50 km/h door to door,
  // plus ten minutes to load up and get out of the airport or the driveway.
  const minutes = ((km * 1.3) / 50) * 60 + 10;
  return Math.max(15, Math.ceil(minutes / 5) * 5);
}

function rideCover(ctx: BookingContext, run: AirportRun): string | undefined {
  const { data } = ctx;
  const rides = bookingsOf(data, "ride").filter(isBooked);
  const ride = rides.find((r) => r.id === run.rideBookingId || (run.arrivalId !== undefined && r.details.arrivalIds.includes(run.arrivalId)));
  if (ride) return `Booked: ${ride.title}`;
  // Nobody has said, and a rental car is waiting at that airport for them: the board reads it
  // as "Renting a car", and so does this.
  if (run.rideNeed === "unknown" && rentalCarFor(data, { direction: run.direction, iata: run.airportIata, at: run.at, personIds: run.personIds })) {
    return "Covered by the rental car";
  }
  switch (run.rideNeed) {
    case "driver_assigned": {
      const driver = data.people.find((person) => person.id === run.driverPersonId);
      return driver ? `${driver.name.split(/\s+/)[0]} is driving` : "Someone is driving";
    }
    case "rental_car":
      return "Covered by the rental car";
    case "own_car":
      return "They have their own car";
    case "not_needed":
      return "No ride needed";
    default:
      return undefined;
  }
}

function rideNotes(ctx: BookingContext, pickupDate: string | undefined, tz: string): string[] {
  const notes = ["Uber and Lyft can't take a time from a link. Choose Reserve or Schedule in the app and enter the pick-up time."];
  if (pickupDate) {
    const opens = addDays(pickupDate, -RIDE_RESERVATION_WINDOW_DAYS);
    const today = localDateOf(ctx.now, tz);
    notes.push(
      compareDates(opens, today) > 0
        ? `Both take reservations up to ${RIDE_RESERVATION_WINDOW_DAYS} days ahead. You can reserve this ride from ${dateText(opens)}.`
        : `Both take reservations up to ${RIDE_RESERVATION_WINDOW_DAYS} days ahead, so you can reserve this ride now.`,
    );
  }
  return notes;
}

function proposeRides(ctx: BookingContext): RideProposal[] {
  const { data } = ctx;
  const plan = data.plan;
  const runs = airportRuns(ctx);
  const stay = stayOf(data);
  const stayAt = stay?.details.place;
  const whereStaying: PlaceRef | undefined = stayAt ?? plan.destination ?? undefined;
  const stayBecause = stayAt ? "where you're staying" : "your destination, until you add where you're staying";
  const coming = comingPeople(data);

  if (runs.length === 0) {
    const airport = destinationAirport(ctx, runs);
    const count = headCount(coming, unnamedPeople(data));
    const query: RideQuery = {
      kind: "ride",
      rideType: "rideshare",
      direction: "from_airport",
      fromPlace: airport.place,
      toPlace: whereStaying,
      pickupDate: plan.startDate ?? undefined,
      passengers: count.total,
      passengerIds: coming.map((person) => person.id),
      childSeatNeeded: count.needChildSeat > 0,
      arrivalIds: [],
    };
    const missing = ["Add your flights and we'll time the ride to your landing."];
    if (!stayAt) missing.push("Add where you're staying and we'll fill in the address.");
    if (!plan.startDate) missing.push("Pick your dates and we'll fill in the day.");
    return [
      build<RideQuery>({
        key: "ride:arrival:plan",
        title: "Ride from the airport",
        query,
        reasons: { from: airport.because, to: stayBecause, pickup: FIRST_DAY, riders: everyoneWords(count.total) },
        missing,
        notes: rideNotes(ctx, query.pickupDate, whereStaying?.tz ?? plan.tz),
        personIds: query.passengerIds,
        partyIds: data.parties.map((party) => party.id),
      }),
    ];
  }

  const proposals = runs.map((run) => {
    const landing = run.direction === "arrival";
    const people = coming.filter((person) => run.personIds.includes(person.id));
    const yours = isOwnRun(data, run);
    // The people she planned for and has not named yet land with her.
    const unnamed = yours ? unnamedPeople(data) : 0;
    const count = headCount(people, unnamed);
    const passengers = (people.length > 0 ? people.length : run.personIds.length) + unnamed;
    const who = run.partyName ? inSentence(run.partyName) : undefined;
    const flight = run.flight ?? "the flight";

    let pickup: { date: string; time: string };
    let pickupBecause: string;
    if (landing) {
      pickup = localAt(roundUp(Date.parse(run.at.at) + TIMINGS.rideAfterLandingMinutes * MINUTE, 5, run.at.tz), run.at.tz);
      pickupBecause = `${durationWords(TIMINGS.rideAfterLandingMinutes)} after ${yours ? "you land" : "they land"}${run.changed ? `, now due ${clockAt(run.at)}` : ""}`;
    } else {
      // One source for the time at the airport when the caller wires it in (the same one Heads
      // up's "Leave by" uses); the plain two or three hours otherwise.
      const airportMinutes =
        ctx.airportLeadMinutes?.({ departs: run.at, airport: run.airportPlace, international: run.international }) ??
        (run.international ? TIMINGS.airportMinutesInternational : TIMINGS.airportMinutesDomestic);
      // One arithmetic for "leave by" in the whole app (finding F15: Rides said 9:20 and Home
      // 9:35 for the same flight): the flight, less the time at the airport, the drive and five
      // minutes to spare, worked out by leaveBy() exactly as Heads up and travel day do. The
      // drive starts where they are staying; a stay with no place on the map yet is taken to
      // be at the plan's own place, never 45 minutes away by default.
      const from = stayAt && stayAt.lat !== undefined && stayAt.lon !== undefined ? stayAt : (plan.destination ?? stayAt);
      const estimate = estimateDriveMinutes(from, run.airportPlace);
      const drive = estimate ?? TIMINGS.defaultDriveMinutes;
      const leaveTz = whereStaying?.tz ?? run.at.tz;
      const roadFactor = ctx.roadFactor?.({ departs: run.at, airport: run.airportPlace, driveMinutes: drive }) ?? 1;
      const leave = leaveBy(run.at, { driveMinutes: drive, airportLeadMinutes: airportMinutes, roadFactor });
      pickup = localAt(Date.parse(leave.at.at), leaveTz);
      pickupBecause = `to be at the airport ${durationWords(airportMinutes)} before the ${clockAt(run.at)} flight, with about ${durationWords(Math.ceil(drive * roadFactor))} for the drive and 5 minutes to spare`;
    }

    const query: RideQuery = {
      kind: "ride",
      rideType: "rideshare",
      direction: landing ? "from_airport" : "to_airport",
      fromPlace: landing ? run.airportPlace : whereStaying,
      toPlace: landing ? whereStaying : run.airportPlace,
      pickupDate: pickup.date,
      pickupTime: pickup.time,
      passengers,
      passengerIds: people.map((person) => person.id),
      bags: run.bags,
      childSeatNeeded: count.needChildSeat > 0,
      arrivalIds: run.arrivalId ? [run.arrivalId] : [],
    };

    const missing: string[] = [];
    if (!stayAt) missing.push("Add where you're staying and we'll fill in the address.");
    if (!run.airportPlace) missing.push("We don't know which airport this flight uses. Choose it below.");
    if (passengers === 0) missing.push("Say who is on this flight so we can count riders.");

    const base = landing ? "Ride from the airport" : "Ride to the airport";
    return build<RideQuery>({
      key: `ride:${run.direction}:${run.key}`,
      title: who && data.parties.length > 1 ? `${base} for ${who}` : base,
      query,
      reasons: {
        from: landing ? `where ${flight} lands` : stayBecause,
        to: landing ? stayBecause : `where ${flight} leaves from`,
        pickup: pickupBecause,
        riders: who ? `${who}${run.flight ? ` on ${run.flight}` : ""}` : run.flight ? `everyone on ${run.flight}` : undefined,
        bags: "what they told you",
        childSeat: `a child ${TIMINGS.childSeatMaxAge} or under is riding`,
      },
      missing,
      notes: rideNotes(ctx, pickup.date, whereStaying?.tz ?? run.at.tz),
      personIds: query.passengerIds,
      partyIds: run.partyId ? [run.partyId] : [],
      coveredBy: rideCover(ctx, run),
    });
  });
  return openFirst(proposals);
}

// --- food -----------------------------------------------------------------------------------------

const FOOD_PROVIDERS_BY_TYPE: Readonly<Record<MealType, ReadonlyArray<keyof typeof FOOD_ORDER_WINDOW_DAYS>>> = {
  restaurant_delivery: ["uber_eats", "doordash", "grubhub"],
  groceries: ["instacart"],
  catering: ["ezcater"],
};

/**
 * One line on when a food provider starts taking an order for a delivery date:
 *   "DoorDash takes orders 4 days ahead. Ordering opens Tue, Dec 15."
 *   "DoorDash takes orders 4 days ahead, so you can order now."
 *   "ezCater takes orders any time. Give the caterer at least 2 days."
 * `today` is the local date at the delivery place.
 */
export function orderWindowNote(provider: keyof typeof FOOD_ORDER_WINDOW_DAYS, deliveryDate: string | undefined, today: string): string {
  const name = PROVIDERS[provider].name;
  const days = FOOD_ORDER_WINDOW_DAYS[provider];
  if (days === null) return `${name} takes orders any time. Give the caterer at least 2 days.`;
  const lead = `${name} takes orders ${days} days ahead`;
  if (!deliveryDate) return `${lead}.`;
  const opens = addDays(deliveryDate, -days);
  return compareDates(opens, today) > 0 ? `${lead}. Ordering opens ${dateText(opens)}.` : `${lead}, so you can order now.`;
}

/** The first day `provider` takes an order for `deliveryDate`, or null when it takes orders any time. */
export function orderOpensOn(provider: keyof typeof FOOD_ORDER_WINDOW_DAYS, deliveryDate: string): string | null {
  const days = FOOD_ORDER_WINDOW_DAYS[provider];
  return days === null ? null : addDays(deliveryDate, -days);
}

type DeliveryPlan = { date?: string; start?: string; end?: string; because?: string; late: boolean };

/** When to have food arrive on the first evening: after check-in, after the trip from the airport, and not before dinner time. */
function arrivalEveningWindow(ctx: BookingContext, landing: AirportRun | undefined): DeliveryPlan {
  const { data } = ctx;
  const stay = stayOf(data);
  const tz = stay?.details.place?.tz ?? data.plan.destination?.tz ?? data.plan.tz;
  const date = landing ? localDateOf(landing.at.at, tz) : (stay?.details.checkInDate ?? data.plan.startDate ?? undefined);
  if (!date) return { late: false };

  const at = (time: string) => zonedToUtc(`${date}T${time}`, tz).getTime();
  // Each rule gives an earliest time; the latest of them wins. On a tie the more specific
  // reason is the one given: the landing, then check-in, then plain dinner time.
  const rules: Array<{ ms: number; why: "landing" | "check_in" | "dinner" }> = [];
  if (landing) rules.push({ ms: Date.parse(landing.at.at) + TIMINGS.deliveryAfterLandingMinutes * MINUTE, why: "landing" });
  if (stay?.details.checkInDate === date) {
    rules.push({ ms: at(stay.details.checkInTime) + TIMINGS.deliveryAfterCheckInMinutes * MINUTE, why: "check_in" });
  }
  rules.push({ ms: at(TIMINGS.defaultDinnerTime), why: "dinner" });
  const rounded = rules.map((rule) => ({ ...rule, ms: roundUp(rule.ms, 30, tz) }));
  const governing = rounded.reduce((best, rule) => (rule.ms > best.ms ? rule : best));
  const startMs = governing.ms;

  // Too late for most kitchens (or past midnight): plan for the next morning instead.
  if (startMs > at(TIMINGS.lastSensibleDeliveryTime)) {
    return { date: addDays(date, 1), start: "09:00", end: "10:00", because: "you get in late, so this is for the next morning", late: true };
  }
  const start = localAt(startMs, tz);
  const end = localAt(startMs + TIMINGS.deliveryWindowMinutes * MINUTE, tz);
  const because =
    governing.why === "landing" && landing
      ? `${landing.changed ? `your flight is now due ${clockAt(landing.at)}` : `you land at ${clockAt(landing.at)}`}, so you should be in by about ${clockText(start.time)}`
      : governing.why === "check_in" && stay
        ? `an hour after check-in opens at ${clockText(stay.details.checkInTime)}`
        : "dinner time on the day you arrive";
  return { date: start.date, start: start.time, end: end.time, because, late: false };
}

function proposeFood(ctx: BookingContext): FoodProposal[] {
  const { data } = ctx;
  const plan = data.plan;
  const runs = airportRuns(ctx);
  const landing = mainArrival(ctx, runs);
  const stay = stayOf(data);
  const place = stay?.details.place;
  const coming = comingPeople(data);
  const unnamed = unnamedPeople(data);
  const count = headCount(coming, unnamed);
  const window = arrivalEveningWindow(ctx, landing);
  const tz = place?.tz ?? plan.destination?.tz ?? plan.tz;
  const today = localDateOf(ctx.now, tz);
  const organizer = data.people.find((person) => person.role === "organizer");
  const atHotel = stay?.details.lodgingType === "hotel" || stay?.details.lodgingType === "room_block";
  const arrivalDate = landing ? localDateOf(landing.at.at, tz) : (stay?.details.checkInDate ?? plan.startDate ?? undefined);
  // For a hotel the driver cannot come to the room, so say who it is for (product spec 5.7).
  const deliveryNote = atHotel && organizer && arrivalDate ? `Guest ${organizer.name}, arriving ${formatDate(arrivalDate)}. Leave with the front desk.` : undefined;

  const types: MealType[] = plan.template === "work" && plan.workMode === "event" ? ["catering", "restaurant_delivery", "groceries"] : ["restaurant_delivery", "groceries"];
  const titles: Record<MealType, string> = {
    restaurant_delivery: "Dinner on arrival night",
    groceries: "Groceries for when you arrive",
    catering: "Catering for the group",
  };
  const keys: Record<MealType, string> = { restaurant_delivery: "dinner", groceries: "groceries", catering: "catering" };
  const booked = bookingsOf(data, "meal").filter(isBooked);

  const proposals = types.map((mealType) => {
    const query: FoodQuery = {
      kind: "meal",
      mealType,
      deliverToPlace: place,
      date: window.date,
      windowStart: window.start,
      windowEnd: window.end,
      headcount: count.total,
      dietarySummary: dietarySummary(coming),
      deliveryNote,
    };
    const missing: string[] = [];
    if (!place) missing.push("Add where you're staying and we'll fill in the delivery address.");
    if (!window.date) missing.push("Pick your dates and we'll plan this for the night you arrive.");
    else if (!landing && !stay?.details.checkInDate) missing.push("Add your flight or where you're staying and we'll time the delivery to when you get in.");
    if (count.total === 0) missing.push("Add who's coming so we know how many to feed.");

    const notes = FOOD_PROVIDERS_BY_TYPE[mealType].map((provider) => orderWindowNote(provider, window.date, today));
    if (window.late) notes.push("You get in late. Most places stop delivering around 10 PM, so this is planned for the next morning.");
    const unanswered = coming.filter((person) => person.rsvpStatus !== "yes").length;
    if (coming.length > 0 && unanswered > 0 && !query.dietarySummary) notes.push("Not everyone has replied yet, so dietary needs may still come in.");

    const cover = booked.find(
      (meal) => meal.details.mealType === mealType && meal.details.windowStart && window.date && Math.abs(diffDays(localDateOf(meal.details.windowStart.at, meal.details.windowStart.tz), window.date)) <= 1,
    );
    return build<FoodQuery>({
      key: `meal:arrival-evening:${keys[mealType]}`,
      title: titles[mealType],
      query,
      reasons: {
        deliverTo: "where you're staying",
        when: window.because,
        headcount: coming.length === 0 ? "the number you gave when you made the plan" : unnamed > 0 ? plannedForWords(data) : count.children + count.infants > 0 ? groupText(count) : everyoneWords(count.total),
        dietary: "from people's replies",
        note: "hotels hold deliveries at the front desk",
      },
      missing,
      notes,
      personIds: coming.map((person) => person.id),
      partyIds: data.parties.map((party) => party.id),
      coveredBy: cover ? `Ordered: ${cover.details.vendorName ?? cover.title}` : undefined,
    });
  });
  return openFirst(proposals);
}

// --- the one function -----------------------------------------------------------------------------

/**
 * What to look for, for one booking kind, already filled in from the plan.
 *
 * Returns one proposal per search to run, open ones first:
 *   "flight"   one per group of households that fly from the same airport
 *   "lodging"  one for the destination, plus one for each extra stop of the trip
 *   "car"      one, picked up after the organizer's landing and returned before the flight home
 *   "ride"     one for each landing (airport to the stay) and each departure (stay to airport)
 *   "meal"     dinner and groceries for arrival night (and catering first, for a work event)
 * The list is never empty. A proposal the plan already covers has `status: "covered"` and says
 * by what; a proposal the app could not complete lists what is `missing` in plain words.
 *
 * Show `proposal.fields` as editable lines. When the person changes one, call `reviseProposal`.
 * Pass the proposal to `handoffLinks` for the provider buttons.
 */
export function proposeSearch<K extends SearchKind>(kind: K, ctx: BookingContext): ProposalOf<K>[] {
  switch (kind) {
    case "flight":
      return proposeFlights(ctx) as ProposalOf<K>[];
    case "lodging":
      return proposeStay(ctx) as ProposalOf<K>[];
    case "car":
      return proposeCar(ctx) as ProposalOf<K>[];
    case "ride":
      return proposeRides(ctx) as ProposalOf<K>[];
    case "meal":
      return proposeFood(ctx) as ProposalOf<K>[];
    default:
      throw new RangeError(`There is nothing to search for a ${String(kind)}`);
  }
}

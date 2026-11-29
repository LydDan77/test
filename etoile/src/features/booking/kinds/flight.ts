// Flights: what the shared booking flow needs to know about a flight booking.
//
//   the search    from, to, the days, who is flying together, the cabin    rows + their Change sheets
//   the record    the code, who is on it, and every flight of the booking  a form with a repeating group
//   on record     one row per flight, in the local time of each airport
//   besides       each household's arrival and departure are linked to the flight they were read from,
//                 so Rides, the stay dates and travel day all start from what was recorded here

import type { Booking } from "@/db/schema";
import { airlineName } from "@/lib/airlines";
import { flightJourneys, unnamedPeople, type FlightQuery } from "@/lib/booking";
import { CABINS, flightDesignator, type Cabin, type FlightDetails, type FlightSegment, type PlaceRef } from "@/lib/domain";
import { planFlightEnds } from "@/lib/people";
import { airportPlace, airportPlaceByIata, hasScheduledService, nearestAirports, searchAirports } from "@/lib/places";
import { calendarDayDifference, compareDates, zonedToUtc } from "@/lib/time";
import type { AfterSave, AskSpec, FieldSpec, FlowContext, FlowModel, FlowTarget, FormSpec, FormValues, KindSpec, RowSpec } from "../types";
import { bookedPrice, codeFields, costHint, datesNeedACheck, dayText, fieldsByKey, firstNamesOf, formatMoney, likelyPayer, localParts, paidByField, peopleChoices, placeValue, priceField, priceValues, readCode, readDate, readPaidBy, readPeople, readPlace, readPrice, upperFirst } from "./shared";

const CABIN_WORDS: Record<Cabin, { title: string; sub?: string }> = {
  economy: { title: "Economy" },
  premium_economy: { title: "Premium economy", sub: "More room, same cabin" },
  business: { title: "Business" },
  first: { title: "First" },
};

const MAX_LEGS = 8;
const LONGEST_FLIGHT_MS = 22 * 3_600_000;
const NOT_SET = "Not set yet";

function flightQuery(target: FlowTarget | null): FlightQuery | null {
  return target?.search.kind === "flight" ? target.search.query : null;
}

function flightDetails(booking: Booking | null | undefined): FlightDetails | null {
  return booking?.details.kind === "flight" ? booking.details : null;
}

const seatsOf = (query: FlightQuery) => query.adults + query.children + query.infants;

/** The people a search is for: the ones ticked on its booking, else the ones the plan proposed. */
function flyers(target: FlowTarget): string[] {
  return target.booking && target.booking.personIds.length > 0 ? target.booking.personIds : target.search.personIds;
}

/** True for another household's flights ("Flights for the Seattle Hartleys"): the words say "they", not "you". */
function isTheirs(target: Pick<FlowTarget, "search">): boolean {
  return /^Flights for (?!your household|you$)/.test(target.search.title);
}

/**
 * How many seats of this search are for people she planned for and has not named yet. They
 * are counted, never ticked: there is no name to tick (finding P1).
 */
function unnamedSeats(target: FlowTarget, ctx: FlowContext): number {
  const query = target.search.query as FlightQuery;
  const named = flyers(target).filter((id) => ctx.view.data.people.some((person) => person.id === id)).length;
  return unnamedPeople(ctx.view.data) > 0 ? Math.max(0, seatsOf(query) - named) : 0;
}

/** An airport typed in a field: the one chosen from the list, or three letters that are a code. */
function readAirport(values: FormValues, name: string): PlaceRef | null {
  const chosen = readPlace(values[name]);
  if (chosen?.iata) return chosen;
  const typed = (values[`${name}Text`] ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{3}$/.test(typed) ? airportPlaceByIata(typed) : null;
}

function rows(target: FlowTarget, ctx: FlowContext): RowSpec[] {
  const query = target.search.query as FlightQuery;
  const line = fieldsByKey(target.search);
  const people = peopleChoices(ctx.view);
  const who = flyers(target);
  const they = isTheirs(target);
  const unnamed = unnamedSeats(target, ctx);
  const names = firstNamesOf(ctx.view, who);
  const oneWay = query.tripType === "one_way";
  const days = query.departDate ? (oneWay || !query.returnDate ? `${dayText(query.departDate)}, one way` : `${dayText(query.departDate)} to ${dayText(query.returnDate)}`) : NOT_SET;
  const tripDates = line.depart?.because === "the day your trip starts" && line.return?.because === "the day your trip ends";
  const daysBecause = tripDates && !oneWay ? "Your trip’s dates" : line.depart?.because && (oneWay || line.return?.because) ? upperFirst(oneWay ? line.depart.because : `${line.depart.because} to ${line.return?.because}`) : undefined;

  return [
    {
      key: "from",
      icon: "plane-takeoff",
      label: "Flying from",
      value: line.from?.display ?? NOT_SET,
      because: line.from?.because ? upperFirst(line.from.because) : undefined,
      becauseIcon: "home",
      change: {
        title: they ? "Which airport are they leaving from?" : "Which airport are you leaving from?",
        fields: [{ type: "airport", name: "from", label: "Airport", placeholder: "City or code" }],
        values: { from: placeValue(query.originIata ? airportPlaceByIata(query.originIata) : null) },
      },
    },
    {
      key: "to",
      icon: "plane-landing",
      label: "Flying to",
      value: line.to?.display ?? NOT_SET,
      because: line.to?.because ? upperFirst(line.to.because) : undefined,
      becauseIcon: "map-pin",
      change: {
        title: they ? "Which airport are they flying into?" : "Which airport are you flying into?",
        fields: [{ type: "airport", name: "to", label: "Airport", placeholder: "City or code" }],
        values: { to: placeValue(query.destinationIata ? airportPlaceByIata(query.destinationIata) : null) },
      },
    },
    {
      key: "dates",
      icon: "calendar",
      label: "Days",
      value: days,
      because: daysBecause,
      becauseIcon: "bed",
      change: {
        title: they ? "Which days are they flying?" : "Which days are you flying?",
        fields: [
          { type: "segmented", name: "tripType", label: "Which way", options: [{ value: "round_trip", label: "Round trip" }, { value: "one_way", label: "One way" }] },
          { type: "date", name: "departDate", label: "Leaving", half: true },
          { type: "date", name: "returnDate", label: "Coming back", half: true, optional: true },
        ],
        values: { tripType: oneWay ? "one_way" : "round_trip", departDate: query.departDate ?? "", returnDate: query.returnDate ?? "" },
      },
    },
    {
      key: "travelers",
      icon: "users",
      label: "Who’s flying",
      value: line.travelers?.value ? line.travelers.display : NOT_SET,
      sub: unnamed > 0 ? (names ? `${names}, and ${unnamed} not named yet` : undefined) : names || undefined,
      because: line.travelers?.because ? upperFirst(line.travelers.because) : undefined,
      becauseIcon: "users",
      change:
        // With people still to name, the seats are a number: there is nobody to tick for them.
        people.length > 0 && unnamed === 0
          ? {
              title: "Who’s flying together?",
              sub: "Tick everyone who’ll be on this booking.",
              fields: [{ type: "people", name: "people", label: "On this booking", people }],
              values: { people: who.join(",") },
            }
          : {
              title: "How many seats?",
              fields: [
                { type: "stepper", name: "adults", label: "Adults", min: 0, max: 20, unit: ["adult", "adults"] },
                { type: "stepper", name: "children", label: "Children", min: 0, max: 20, unit: ["child", "children"] },
                { type: "stepper", name: "infants", label: "Infants", min: 0, max: 20, unit: ["infant", "infants"] },
              ],
              values: { adults: String(query.adults), children: String(query.children), infants: String(query.infants) },
            },
    },
    {
      key: "cabin",
      icon: "armchair",
      label: "Cabin",
      value: line.cabin?.display ?? "Economy",
      change: {
        title: "Which cabin?",
        fields: [{ type: "choice", name: "cabin", label: "Cabin", options: CABINS.map((cabin) => ({ value: cabin, ...CABIN_WORDS[cabin] })) }],
        values: { cabin: query.cabin },
      },
    },
  ];
}

// --- the one thing to ask first -----------------------------------------------------------------

/** Up to three airports people really fly from at a place: by its coordinates when it has them, else by its name. */
function airportsFor(place: PlaceRef | null | undefined): PlaceRef[] {
  if (!place) return [];
  if (place.lat !== undefined && place.lon !== undefined) return nearestAirports(place.lat, place.lon, 3).filter(hasScheduledService).map(airportPlace);
  // A home that is only a city's name (a new account's guess): that city's own airports, the
  // biggest first, and not the next town's ("Chicago/Rockford").
  const named = searchAirports(place.name, 8).filter(hasScheduledService);
  const own = named.filter((airport) => airport.city.toLocaleLowerCase("en-US") === place.name.toLocaleLowerCase("en-US"));
  return (own.length > 0 ? own : named).slice(0, 2).map(airportPlace);
}

/**
 * Flights cannot be searched without the airport she flies from, and a new account has none.
 * That is asked as one question with one button, the airports of her city offered as one tap,
 * and the answer can be kept as her home airport (findings D4, F21; decision 12). Then the
 * airport she flies into and the days, each only if the plan could not work it out.
 */
function ask(target: FlowTarget, ctx: FlowContext): AskSpec | null {
  const query = target.search.query as FlightQuery;
  const { view } = ctx;
  const they = isTheirs(target);
  const row = (key: string) => rows(target, ctx).find((entry) => entry.key === key)?.change;
  const last = (missing: number) => (missing <= 1 ? "Next: the search" : "Next");
  const missing = [query.originIata, query.destinationIata, query.departDate].filter((value) => !value).length;

  if (!query.originIata) {
    const change = row("from");
    if (!change) return null;
    // Where they set out from: the household's own place when it has one, else the plan's.
    const parties = view.data.parties.filter((party) => target.search.partyIds.includes(party.id));
    const from = parties.find((party) => party.origin)?.origin ?? view.data.plan.origin;
    const offered = airportsFor(from);
    return {
      rowKey: "from",
      title: they ? "Which airport are they flying from?" : "Which airport are you flying from?",
      lead: they ? "Choose it once and their search is ready." : "Choose it once and your search is ready.",
      fields: change.fields.map((field) => (field.type === "airport" ? { ...field, label: offered.length > 0 ? "Another airport" : "Airport", placeholder: "City or code", optional: offered.length > 0 } : field)),
      values: change.values,
      suggestions: offered.map((airport) => ({ key: airport.iata as string, title: `${airport.name} (${airport.iata})`, sub: [airport.locality, airport.region].filter(Boolean).join(", ") || undefined, values: { from: placeValue(airport) } })),
      suggestionsTitle: offered.length > 0 && from ? `Airports for ${from.name}` : undefined,
      // Her own flights on an account with no home airport yet: offer to keep the answer.
      remember: !they && !ctx.homeAirportIata ? { label: "Remember this as my home airport", sub: "Your next trip will start from it." } : undefined,
      button: last(missing),
    };
  }
  if (!query.destinationIata) {
    const change = row("to");
    if (!change) return null;
    const offered = airportsFor(view.plan.destination);
    return {
      rowKey: "to",
      title: they ? "Which airport are they flying into?" : "Which airport are you flying into?",
      lead: view.plan.destination ? `We couldn’t tell which airport is nearest to ${view.plan.destination.name}.` : "Choose where the flights land.",
      fields: change.fields.map((field) => (field.type === "airport" ? { ...field, label: offered.length > 0 ? "Another airport" : "Airport", placeholder: "City or code", optional: offered.length > 0 } : field)),
      values: change.values,
      suggestions: offered.map((airport) => ({ key: airport.iata as string, title: `${airport.name} (${airport.iata})`, sub: [airport.locality, airport.region].filter(Boolean).join(", ") || undefined, values: { to: placeValue(airport) } })),
      suggestionsTitle: offered.length > 0 && view.plan.destination ? `Airports for ${view.plan.destination.name}` : undefined,
      button: last(missing),
    };
  }
  if (!query.departDate) {
    const change = row("dates");
    if (!change) return null;
    return { rowKey: "dates", title: they ? "Which days are they flying?" : "Which days are you flying?", lead: "The day out and the day back. One way is fine too.", fields: change.fields, values: change.values, suggestions: [], button: last(missing) };
  }
  return null;
}

// --- the save form ------------------------------------------------------------------------------

/**
 * One flight's fields. An empty airport box says what to type, never an airport code that reads
 * as an answer already given ("MCO" on a trip to Duluth: finding F18). The example is the
 * trip's own place when it has one.
 */
function legFields(place: string | null): readonly FieldSpec[] {
  const hint = place ? `City or code, like ${place}` : "City or code";
  return [
    { type: "text", name: "flight", label: "Flight number", placeholder: "AS 1054", upper: true },
    // One to a row: side by side on a phone the airport's name was cut to "Duluth Ir" (finding F23).
    { type: "airport", name: "from", label: "From", placeholder: "City or code" },
    { type: "airport", name: "to", label: "To", placeholder: hint },
    { type: "date", name: "departDate", label: "Leaves", half: true },
    { type: "time", name: "departTime", label: "Leaves at", half: true },
    { type: "date", name: "arriveDate", label: "Lands", half: true },
    { type: "time", name: "arriveTime", label: "Lands at", half: true },
  ];
}

type Leg = { flight?: string; from?: PlaceRef | null; to?: PlaceRef | null; departDate?: string; departTime?: string; arriveDate?: string; arriveTime?: string };

function legValues(legs: readonly Leg[]): FormValues {
  const values: FormValues = { "legs.count": String(Math.max(1, legs.length)) };
  legs.forEach((leg, index) => {
    const at = (name: string) => `legs.${index}.${name}`;
    values[at("flight")] = leg.flight ?? "";
    values[at("from")] = placeValue(leg.from);
    values[at("to")] = placeValue(leg.to);
    values[at("departDate")] = leg.departDate ?? "";
    values[at("departTime")] = leg.departTime ?? "";
    values[at("arriveDate")] = leg.arriveDate ?? "";
    values[at("arriveTime")] = leg.arriveTime ?? "";
  });
  return values;
}

function form(target: FlowTarget | null, booking: Booking | null, ctx: FlowContext): FormSpec {
  const { view } = ctx;
  const people = peopleChoices(view);
  const settled = booking && (booking.status === "booked" || booking.status === "done") ? booking : null;
  const details = flightDetails(settled);
  const query = flightQuery(target);

  let legs: Leg[];
  if (details && details.segments.length > 0) {
    legs = details.segments.map((segment) => {
      const out = localParts(segment.departsAt, segment.originTz);
      const back = localParts(segment.arrivesAt, segment.destinationTz);
      return { flight: flightDesignator(segment), from: airportPlaceByIata(segment.originIata), to: airportPlaceByIata(segment.destinationIata), departDate: out.date, departTime: out.time, arriveDate: back.date, arriveTime: back.time };
    });
  } else {
    // The search already knows the airports and the days: a flight there, and one home.
    const from = query?.originIata ? airportPlaceByIata(query.originIata) : null;
    const to = query?.destinationIata ? airportPlaceByIata(query.destinationIata) : null;
    legs = [{ from, to, departDate: query?.departDate, arriveDate: query?.departDate }];
    if (query && query.tripType !== "one_way" && query.returnDate) legs.push({ from: to, to: from, departDate: query.returnDate, arriveDate: query.returnDate });
  }

  const who = settled ? settled.personIds : target ? flyers(target) : [];
  const paidBy = paidByField(view);
  return {
    fields: [
      ...codeFields("Confirmation code", "KXWQPL"),
      ...(people.length > 0 ? [{ type: "people" as const, name: "people", label: "Who’s on this booking?", people }] : []),
      { type: "repeat", name: "legs", itemLabel: "Flight", addLabel: "Add another flight", min: 1, max: MAX_LEGS, fields: legFields(ctx.view.plan.destination?.name ?? null) },
      priceField(view.plan.currency, costHint(view, { id: settled?.id, kind: "flight", personIds: who })),
      ...(paidBy ? [paidBy] : []),
    ],
    values: {
      code: settled?.confirmationCode ?? "",
      noCode: settled && !settled.confirmationCode ? "on" : "",
      people: who.join(","),
      ...(paidBy ? { paidBy: settled?.paidByPersonId ?? likelyPayer(view, who) } : {}),
      ...priceValues(bookedPrice(settled)),
      ...legValues(legs),
    },
  };
}

/** The people a confirmation names, matched to the plan's people by name. */
function matchPassengers(names: readonly string[], ctx: FlowContext): string[] {
  const people = ctx.view.data.people;
  const norm = (text: string) => text.toLocaleLowerCase("en-US").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  const ids: string[] = [];
  for (const name of names) {
    const wanted = norm(name);
    const exact = people.filter((person) => norm(person.name) === wanted);
    const first = people.filter((person) => norm(person.name).split(" ")[0] === wanted.split(" ")[0]);
    const match = exact.length === 1 ? exact[0] : exact.length === 0 && first.length === 1 ? first[0] : undefined;
    if (match && !ids.includes(match.id)) ids.push(match.id);
  }
  return ids;
}

type ReadLegs = { ok: true; segments: FlightSegment[] } | { ok: false; errors: Record<string, string> };

function readLegs(values: FormValues): ReadLegs {
  const errors: Record<string, string> = {};
  const count = Math.min(MAX_LEGS, Math.max(1, Number(values["legs.count"]) || 1));
  const segments: FlightSegment[] = [];
  const text = (index: number, name: string) => (values[`legs.${index}.${name}`] ?? "").trim();
  const untouched = (index: number) => !text(index, "flight") && !text(index, "departTime") && !text(index, "arriveTime");
  const filled = Array.from({ length: count }, (_, index) => index).filter((index) => !untouched(index));
  // A flight left empty (the one home, filled in from the search) is skipped; at least one is needed.
  const toRead = filled.length > 0 ? filled : [0];

  for (const index of toRead) {
    const at = (name: string) => `legs.${index}.${name}`;
    const designator = /^([A-Za-z0-9]{2})\s*-?\s*(\d{1,4}[A-Za-z]?)$/.exec(text(index, "flight"));
    if (!designator) errors[at("flight")] = "Write it like AS 1054: the airline’s two letters, then the number.";
    const from = readAirport(values, at("from"));
    const to = readAirport(values, at("to"));
    if (!from?.iata) errors[at("from")] = "Choose the airport from the list.";
    if (!to?.iata) errors[at("to")] = "Choose the airport from the list.";
    else if (from?.iata && from.iata === to.iata) errors[at("to")] = "A flight lands at a different airport from the one it leaves.";
    const departDate = readDate(values, at("departDate"), errors, "Choose the day it leaves.");
    // The landing day is the day it leaves unless she says otherwise.
    const arriveDate = text(index, "arriveDate") ? readDate(values, at("arriveDate"), errors, "Choose the day it lands.") : departDate;
    const departTime = text(index, "departTime");
    const arriveTime = text(index, "arriveTime");
    const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!isTime(departTime)) errors[at("departTime")] = "Add the time it leaves.";
    if (!isTime(arriveTime)) errors[at("arriveTime")] = "Add the time it lands.";
    if (!designator || !from?.iata || !to?.iata || !departDate || !arriveDate || !isTime(departTime) || !isTime(arriveTime) || errors[at("to")]) continue;

    let departs: Date;
    let arrives: Date;
    try {
      departs = zonedToUtc(`${departDate}T${departTime}`, from.tz);
      arrives = zonedToUtc(`${arriveDate}T${arriveTime}`, to.tz);
    } catch {
      errors[at("departTime")] = "We couldn’t read that time. Check it and try again.";
      continue;
    }
    const length = arrives.getTime() - departs.getTime();
    if (length <= 0) {
      errors[at("arriveTime")] = "That lands before it takes off. If it lands the next day, change the landing day.";
      continue;
    }
    if (length > LONGEST_FLIGHT_MS) {
      errors[at("arriveDate")] = "That is longer than any flight. Check the landing day.";
      continue;
    }
    const airlineIata = designator[1].toUpperCase();
    const name = airlineName(airlineIata);
    segments.push({
      airlineIata,
      ...(name ? { airlineName: name } : {}),
      flightNumber: designator[2].toUpperCase(),
      originIata: from.iata as string,
      destinationIata: to.iata as string,
      departsAt: departs.toISOString(),
      originTz: from.tz,
      arrivesAt: arrives.toISOString(),
      destinationTz: to.tz,
    });
  }
  // A booking's flights stand in the order they fly, whatever order they were typed in: the
  // first is the way there and the last the way home for everything that reads them (finding T4).
  segments.sort((a, b) => Date.parse(a.departsAt) - Date.parse(b.departsAt));
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, segments };
}

function flightTitle(segments: readonly FlightSegment[]): string {
  const [out] = flightJourneys(segments);
  const first = segments[out.first];
  return `${flightDesignator(first)} ${first.originIata} to ${segments[out.last].destinationIata}`;
}

/** "Sat, Dec 19 · 10:25 AM to 6:50 PM", with "(next day)" when it lands on another date. */
function segmentLine(segment: FlightSegment, ctx: FlowContext): string {
  const day = dayText(localParts(segment.departsAt, segment.originTz).date);
  const later = calendarDayDifference(segment.departsAt, segment.originTz, segment.arrivesAt, segment.destinationTz);
  const tail = later > 0 ? " (next day)" : later < 0 ? " (the day before)" : "";
  return `${day} · ${ctx.clock(segment.departsAt, segment.originTz)} to ${ctx.clock(segment.arrivesAt, segment.destinationTz)}${tail}`;
}

/** How a group is said in a sentence: "your household" ("your group", "your team"), "the Seattle Hartleys", "Dana and Chris". */
function groupWords(target: Pick<FlowTarget, "search">, ctx: FlowContext): string {
  const title = target.search.title;
  if (title === "Your flights") return `your ${ctx.view.words.party}`;
  if (!title.startsWith("Flights for ")) return "everyone";
  return title.replace(/^Flights for /, "").replace(/^your household$/, `your ${ctx.view.words.party}`);
}

function listOf(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export const flightSpec: KindSpec<"flight"> = {
  kind: "flight",
  toolName: "Flights",
  firstStep: "Who’s flying",
  star: "the flights’ star",

  noun: () => ({ word: "flights", plural: true }),

  ready: (target) => {
    const query = target.search.query as FlightQuery;
    return Boolean(query.originIata && query.destinationIata && query.departDate);
  },

  question: (target, ctx) => {
    const query = target.search.query as FlightQuery;
    if (!query.originIata || !query.destinationIata || !query.departDate) {
      // Her own flights (or the only ones) are "you"; another household's are "they".
      const theirs = isTheirs(target);
      // One question at a time: the airport first, since nothing can be searched without it.
      if (!query.originIata) return { title: theirs ? "Which airport are they flying from?" : "Which airport are you flying from?", lead: theirs ? "Choose it once and their search is ready." : "Choose it once and your search is ready." };
      return { title: theirs ? "Where are they flying to, and when?" : "Where are you flying to, and when?", lead: target.search.missing[0] ?? "Fill in the airport and the days and we’ll do the rest." };
    }
    const seats = seatsOf(query);
    const place = ctx.view.plan.destination;
    const to = place ? (place.kind === "airport" && place.locality ? place.locality : place.name) : query.destinationIata;
    const several = ctx.view.booking.flight.proposals.length > 1;
    return {
      title: seats > 0 ? `Ready to search for ${seats} ${seats === 1 ? "seat" : "seats"} to ${to}.` : `Ready to search for flights to ${to}.`,
      lead: several ? `${upperFirst(groupWords(target, ctx))} fly together. Change anything that looks off.` : "We filled this in from your dates and who’s coming. Change anything that looks off.",
    };
  },

  ask,
  rows,

  // "Your flights are booked." is only true of both ways (finding P3): a booking that only
  // flies there, or only home, says so, in the same reading of it the trip itself uses.
  onRecord: (booking, ctx) => {
    const details = flightDetails(booking);
    if (!details || details.segments.length === 0) return null;
    const ends = planFlightEnds(details, ctx.view.data);
    if (ends.arrival !== null && ends.departure === null) return { said: "Your flight there is booked." };
    if (ends.arrival === null && ends.departure !== null) return { said: "Your flight home is booked." };
    return null;
  },

  change: (rowKey, values, target, ctx) => {
    const query = target.search.query as FlightQuery;
    if (rowKey === "from" || rowKey === "to") {
      const airport = readAirport(values, rowKey);
      if (!airport?.iata) return { ok: false, fieldErrors: { [rowKey]: "Choose the airport from the list." } };
      const other = rowKey === "from" ? query.destinationIata : query.originIata;
      if (other && other === airport.iata) return { ok: false, fieldErrors: { [rowKey]: "Choose two different airports." } };
      // "Remember this as my home airport": only ever her own, never another household's.
      const remember = rowKey === "from" && (values.remember ?? "").split(",").includes("on") && !isTheirs(target);
      return { ok: true, patch: { details: { search: rowKey === "from" ? { originIata: airport.iata } : { destinationIata: airport.iata } }, ...(remember ? { homeAirportIata: airport.iata } : {}) } };
    }
    if (rowKey === "dates") {
      const errors: Record<string, string> = {};
      const oneWay = values.tripType === "one_way";
      const depart = readDate(values, "departDate", errors, "Choose the day they leave.");
      const back = oneWay ? null : readDate(values, "returnDate", errors, "Choose the day they come back, or pick One way.");
      if (depart && back && compareDates(back, depart) < 0) errors.returnDate = "They come back on or after the day they leave.";
      if (Object.keys(errors).length > 0 || !depart) return { ok: false, fieldErrors: errors };
      // null takes the day back off the search (see mergeDetails in the actions).
      return { ok: true, patch: { details: { tripType: oneWay ? "one_way" : "round_trip", search: { departDate: depart, returnDate: oneWay ? null : back } } } };
    }
    if (rowKey === "travelers") {
      // Tick boxes when everyone has a name; a number of seats while some are still to name.
      if (values.adults === undefined && (values.people !== undefined || peopleChoices(ctx.view).length > 0)) {
        const ids = readPeople(values.people, ctx.view.data.people);
        if (ids.length === 0) return { ok: false, fieldErrors: { people: "Tick at least one person." } };
        // Back to the counts that follow the names: one adult is the search's own default.
        return { ok: true, patch: { personIds: ids, details: { search: { adults: 1, children: 0, infants: 0, childAges: null } } } };
      }
      const counts = { adults: Number(values.adults), children: Number(values.children), infants: Number(values.infants) };
      const fine = Object.values(counts).every((n) => Number.isInteger(n) && n >= 0 && n <= 20);
      if (!fine || counts.adults + counts.children + counts.infants === 0) return { ok: false, fieldErrors: { adults: "Add at least one seat." } };
      return { ok: true, patch: { details: { search: counts } } };
    }
    if (rowKey === "cabin") {
      if (!(CABINS as readonly string[]).includes(values.cabin ?? "")) return { ok: false, fieldErrors: { cabin: "Choose a cabin." } };
      return { ok: true, patch: { details: { cabin: values.cabin } } };
    }
    return { ok: false, fieldErrors: { [rowKey]: "That can’t be changed here." } };
  },

  theirOwn: (target, ctx) => {
    const organizer = ctx.view.data.people.find((person) => person.role === "organizer");
    // Her own household's flights are hers to book.
    if (!organizer || target.search.partyIds.length === 0 || target.search.partyIds.includes(organizer.partyId)) return null;
    return groupWords(target, ctx);
  },

  choose: (model: FlowModel, ctx) => {
    const { view } = ctx;
    // Who still needs flights, by name when it is a few people out of a group that is partly
    // booked: "Dan, Megan and Tom still need flights", never "Everyone" once some are in (finding F22).
    const coming = peopleChoices(view).length;
    const open = model.open.map((target) => {
      const words = groupWords(target, ctx);
      const who = flyers(target);
      const names = firstNamesOf(view, who);
      const unnamed = unnamedSeats(target, ctx);
      if (words !== "everyone" || !names || who.length >= coming || who.length > 5) return words;
      // The ones with a name, and the seats for people she has not named yet.
      return unnamed > 0 ? `${firstNamesOf(view, who).replace(/ and /, ", ")} and ${unnamed} more not named yet` : names;
    });
    const covered = view.booking.flight.proposals.filter((proposal) => proposal.status === "covered" && proposal.personIds.length > 0).map((proposal) => groupWords({ search: proposal }, ctx));
    const sentences: string[] = [];
    // "Your household is booked", "The Seattle Hartleys are", "Dana and Chris are", "Ruth is".
    const several = (names: string[]) => names.length > 1 || / and /.test(names[0]) || (/s$/.test(names[0]) && !/^your /.test(names[0]));
    if (covered.length > 0) sentences.push(`${upperFirst(listOf(covered))} ${several(covered) ? "are" : "is"} booked.`);
    if (open.length > 0) sentences.push(`${upperFirst(listOf(open))} still ${several(open) ? "need" : "needs"} flights.`);
    return {
      title: open.length > 0 ? "Who are we booking flights for?" : "Everyone’s flights are booked.",
      lead: sentences.join(" ") || "Each group that travels together gets its own search, from its own airport.",
    };
  },

  record: {
    pasteLead: "The email from the airline or the site you booked on. We’ll pull out every flight, the times and the code.",
    form,

    fromParsed: (parsed, spec, ctx) => {
      const values: FormValues = { ...spec.values };
      const unsure: string[] = [];
      if (parsed.kind !== "flight") return { values, unsure, notes: parsed.warnings };
      if (parsed.fields.confirmationCode) values.code = parsed.fields.confirmationCode;
      if (parsed.fields.total) Object.assign(values, priceValues(parsed.fields.total));

      const named = matchPassengers(parsed.fields.passengerNames, ctx);
      if (named.length > 0) {
        values.people = named.join(",");
        // A confirmation for Priya alone is Priya's own ticket: she paid, unless the form is told otherwise.
        if (values.paidBy !== undefined) values.paidBy = likelyPayer(ctx.view, named);
      }
      else if (parsed.fields.passengerNames.length > 0 && values.people) unsure.push("people");

      if (parsed.segments.length > 0) {
        for (const key of Object.keys(values)) if (key.startsWith("legs.")) delete values[key];
        const legs: Leg[] = parsed.segments.slice(0, MAX_LEGS).map((segment, index) => {
          const from = segment.originIata ? airportPlaceByIata(segment.originIata) : null;
          const to = segment.destinationIata ? airportPlaceByIata(segment.destinationIata) : null;
          // A landing day the text did not print is taken to be the day it leaves: worth a look.
          if (!segment.arriveDate && segment.departDate) unsure.push(`legs.${index}.arriveDate`);
          if (datesNeedACheck(parsed.warnings) && segment.departDate) unsure.push(`legs.${index}.departDate`);
          return {
            flight: [segment.airlineIata, segment.flightNumber].filter(Boolean).join(" "),
            from,
            to,
            departDate: segment.departDate,
            departTime: segment.departTime,
            arriveDate: segment.arriveDate ?? segment.departDate,
            arriveTime: segment.arriveTime,
          };
        });
        Object.assign(values, legValues(legs));
      }
      return { values, unsure, notes: parsed.warnings };
    },

    toDraft: (values, target, booking, ctx) => {
      const { view } = ctx;
      const errors: Record<string, string> = {};
      const code = readCode(values, errors, "confirmation code");
      const price = readPrice(values, view.plan.currency, errors);
      const everyone = peopleChoices(view);
      const personIds = readPeople(values.people, view.data.people);
      if (everyone.length > 0 && personIds.length === 0) errors.people = "Tick who’s on this booking.";
      const legs = readLegs(values);
      if (!legs.ok) Object.assign(errors, legs.errors);
      if (Object.keys(errors).length > 0 || !legs.ok) return { ok: false, fieldErrors: errors };

      const segments = legs.segments;
      const journeys = flightJourneys(segments);
      const existing = flightDetails(booking ?? target?.booking);
      const query = flightQuery(target);
      const first = segments[0];
      const last = segments[segments.length - 1];
      const airline = airlineName(first.airlineIata) ?? first.airlineIata;
      return {
        ok: true,
        draft: {
          title: flightTitle(segments),
          vendorName: airline,
          confirmationCode: code,
          personIds,
          price,
          paidByPersonId: readPaidBy(values, view, personIds),
          startsAt: new Date(first.departsAt),
          startTz: first.originTz,
          endsAt: new Date(last.arrivesAt),
          endTz: last.destinationTz,
          details: {
            kind: "flight",
            tripType: journeys.length === 1 ? "one_way" : journeys.length === 2 ? "round_trip" : "multi_city",
            cabin: existing?.cabin ?? query?.cabin,
            // What was searched for stays on the row, so the search can be opened again.
            search: existing?.search,
            segments,
          },
        },
      };
    },
  },

  bookedRows: (booking, ctx) => {
    const details = flightDetails(booking);
    if (!details) return [];
    const out: RowSpec[] = details.segments.map((segment, index) => ({
      key: `leg-${index}`,
      icon: index === 0 ? "plane-takeoff" : "plane",
      label: [flightDesignator(segment), segment.airlineName].filter(Boolean).join(" · "),
      value: `${segment.originIata} to ${segment.destinationIata}`,
      sub: segmentLine(segment, ctx),
      moment: true,
    }));
    const who = firstNamesOf(ctx.view, booking.personIds);
    if (who) out.push({ key: "who", icon: "users", label: "Flying", value: who });
    if (booking.priceAmount != null && booking.priceCurrency) out.push({ key: "price", icon: "wallet", label: "Cost", value: formatMoney({ amount: booking.priceAmount, currency: booking.priceCurrency }) });
    return out;
  },

  moments: (booking, ctx) => {
    const details = flightDetails(booking);
    if (!details) return [];
    return details.segments.map((segment, index) => {
      const later = calendarDayDifference(segment.departsAt, segment.originTz, segment.arrivesAt, segment.destinationTz);
      const lands = `lands ${ctx.clock(segment.arrivesAt, segment.destinationTz)}${later > 0 ? " the next day" : later < 0 ? " the day before" : ""}`;
      return {
        key: `leg-${index}`,
        at: segment.departsAt,
        tz: segment.originTz,
        title: `${flightDesignator(segment)} · ${segment.originIata} to ${segment.destinationIata}`,
        sub: `${dayText(localParts(segment.departsAt, segment.originTz).date)} · ${lands}`,
      };
    });
  },

  place: (booking) => {
    const first = flightDetails(booking)?.segments[0];
    const place = first ? airportPlaceByIata(first.originIata) : null;
    return place ? { label: "the airport", place } : null;
  },

  bookedLine: (booking, ctx) => {
    const details = flightDetails(booking);
    const first = details?.segments[0];
    if (!first) return "Booked";
    // Who is on it and which way it goes: "4 flights" read like four people (finding P28).
    const journeys = flightJourneys(details.segments).length;
    const shape = journeys === 2 ? "there and back" : journeys === 1 ? "one way" : `${details.segments.length} flights`;
    const who = firstNamesOf(ctx.view, booking.personIds);
    return `${dayText(localParts(first.departsAt, first.originTz).date)}, ${ctx.clock(first.departsAt, first.originTz)} · ${who ? `${who}, ${shape}` : upperFirst(shape)}`;
  },

  afterSave: (booking, ctx): AfterSave => {
    const details = flightDetails(booking);
    if (!details || details.segments.length === 0) return {};
    const { view } = ctx;
    const ends = planFlightEnds(details, view.data);
    const byParty = new Map<string, string[]>();
    for (const person of view.data.people) {
      if (!booking.personIds.includes(person.id)) continue;
      byParty.set(person.partyId, [...(byParty.get(person.partyId) ?? []), person.id]);
    }
    const arrivals: NonNullable<AfterSave["arrivals"]> = [];
    for (const [partyId, personIds] of byParty) {
      if (ends.arrival !== null) arrivals.push({ partyId, personIds, direction: "arrival", segmentIndex: ends.arrival });
      if (ends.departure !== null) arrivals.push({ partyId, personIds, direction: "departure", segmentIndex: ends.departure });
    }
    return { arrivals };
  },
};

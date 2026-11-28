// Reads a plan once for the heads-up rules: its schedule, conflicts, things left, arrivals,
// act-by dates, send-ahead status, flights and the days people are on the move.
//
// planFacts() is pure: it calls the plan logic that already exists (itinerary, people,
// readiness, booking, shipping) and adds only what the rules need on top (flight legs, travel
// days). Nothing here fetches anything.

import { actByFor, planHolidayPeriod, type ActByDates, type HolidayPeriod } from "@/lib/booking";
import { flightDesignator, parcelsHaveGone, type ActBy, type BookingKind, type PlaceRef, type ShipmentDetails } from "@/lib/domain";
import { deriveItinerary, detectConflicts } from "@/lib/itinerary";
import { flightClues, flightEnds, flightPassengerIds, firstNames, listOf, resolveArrivals, type ArrivalRow } from "@/lib/people";
import { counts, isConnection, isSettled, isUnderway } from "@/lib/people/shared";
import type { PlanData } from "@/lib/plan-data";
import { computeReadiness, type ReadinessConfig } from "@/lib/readiness";
import { shipByPlanFromDetails, shipmentStatus, type ShipByPlan } from "@/lib/shipping";
import { templateConfig } from "@/lib/templates";
import { addDays, compareDates, diffDays, localDateOf, toEpochMs, type LocalDate } from "@/lib/time";
import type { AirportLookup, BriefingViewer } from "../briefing-types";
import type { FlightLeg, PlanFacts, ShipmentFacts, TravelDay } from "./types";

export type PlanFactsOptions = {
  /** The current time. */
  now: Date;
  /** How the person likes times and units written. */
  viewer?: BriefingViewer;
  /** Airport places (pass `airportByIata` on the server). Left out, flights are taken as domestic and US-ness is read from time zones. */
  airports?: AirportLookup;
};

/** Country codes the US holiday rules and the US sources speak for. */
const US_COUNTRIES = new Set(["US", "PR", "VI", "GU", "AS", "MP"]);
/** Zones that lie in the United States, for a place that carries no country code. */
const US_ZONES = new Set([
  "America/New_York", "America/Detroit", "America/Chicago", "America/Menominee", "America/Denver", "America/Boise",
  "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "America/Juneau", "America/Sitka", "America/Metlakatla",
  "America/Yakutat", "America/Nome", "America/Adak", "Pacific/Honolulu", "America/Puerto_Rico", "America/Indianapolis",
  "America/Louisville",
]);
const US_ZONE_PREFIXES = ["America/Indiana/", "America/Kentucky/", "America/North_Dakota/"];

/**
 * True when a place is in the United States: by its country code when it has one, otherwise by
 * its time zone. The holiday road and airport rules only speak for US places.
 */
export function isUnitedStates(place: { countryCode?: string | null; tz?: string | null } | null | undefined): boolean {
  if (!place) return false;
  const country = place.countryCode?.trim().toUpperCase();
  if (country) return US_COUNTRIES.has(country);
  const tz = place.tz ?? "";
  return US_ZONES.has(tz) || US_ZONE_PREFIXES.some((prefix) => tz.startsWith(prefix));
}

/** The place the plan happens at, with coordinates when anything on record has them: the destination, else the first stay. */
export function planPlace(data: PlanData): PlaceRef | null {
  const destination = data.plan.destination;
  if (destination && destination.lat !== undefined && destination.lon !== undefined) return destination;
  for (const booking of data.bookings) {
    if (booking.details.kind !== "lodging" || !counts(booking)) continue;
    const place = booking.details.place;
    if (place && place.lat !== undefined && place.lon !== undefined) return place;
  }
  return destination ?? null;
}

function phaseOf(data: PlanData, today: LocalDate): PlanFacts["phase"] {
  const { plan } = data;
  if (plan.archivedAt) return "archived";
  if (!plan.startDate) return "draft";
  if (compareDates(today, plan.startDate) < 0) return "upcoming";
  return compareDates(today, plan.endDate ?? plan.startDate) <= 0 ? "during" : "after";
}

// Which holiday period a plan touches is decided in one place for the whole app:
// planHolidayPeriod() in @/lib/booking. The book-by dates read the same answer.
const planHoliday = planHolidayPeriod;

function flightLegs(data: PlanData, airports: AirportLookup): FlightLeg[] {
  const legs: FlightLeg[] = [];
  const clues = flightClues(data);
  for (const booking of data.bookings) {
    if (booking.details.kind !== "flight" || !isUnderway(booking)) continue;
    const { segments } = booking.details;
    const ends = flightEnds(booking.details, data.plan, clues);
    const personIds = flightPassengerIds(booking, data);
    segments.forEach((segment, index) => {
      const from = airports(segment.originIata);
      const to = airports(segment.destinationIata);
      const way = ends.arrival !== null && index <= ends.arrival ? "there" : ends.departure !== null && index >= ends.departure ? "home" : null;
      legs.push({
        bookingId: booking.id,
        segmentIndex: index,
        timelineKey: `booking:${booking.id}:segment:${index}`,
        designator: flightDesignator(segment),
        airlineIata: segment.airlineIata,
        flightNumber: segment.flightNumber,
        airlineName: segment.airlineName ?? null,
        originIata: segment.originIata,
        destinationIata: segment.destinationIata,
        departs: { at: segment.departsAt, tz: segment.originTz },
        arrives: { at: segment.arrivesAt, tz: segment.destinationTz },
        departDate: localDateOf(segment.departsAt, segment.originTz),
        arriveDate: localDateOf(segment.arrivesAt, segment.destinationTz),
        personIds,
        way,
        isConnection: index > 0 && isConnection(segments[index - 1], segment),
        international: from && to ? from.country !== to.country : null,
        booked: isSettled(booking),
      });
    });
  }
  return legs.sort((a, b) => toEpochMs(a.departs.at) - toEpochMs(b.departs.at));
}

function rowNames(row: ArrivalRow): string {
  return row.firstNames.length > 0 && row.firstNames.length <= 3 ? listOf(row.firstNames) : row.partyName;
}

function travelDaysOf(data: PlanData, flights: FlightLeg[], rows: { arrivals: ArrivalRow[]; departures: ArrivalRow[] }, airports: AirportLookup): TravelDay[] {
  const { plan } = data;
  const days: TravelDay[] = [];
  const destinationName = plan.destination?.name ?? null;
  const atHome = isUnitedStates(plan.destination ?? { tz: plan.tz });

  // Flying days: every local date a flight leaves on.
  const byDate = new Map<LocalDate, FlightLeg[]>();
  for (const leg of flights) byDate.set(leg.departDate, [...(byDate.get(leg.departDate) ?? []), leg]);
  for (const [date, legs] of byDate) {
    const first = legs[0];
    const way = legs.find((leg) => leg.way !== null)?.way ?? (plan.endDate && compareDates(date, plan.endDate) >= 0 ? "home" : "there");
    const origin = airports(first.originIata);
    const origins = [...new Set(legs.filter((leg) => !leg.isConnection).map((leg) => leg.originIata))];
    const one = legs.length === 1;
    days.push({
      date,
      mode: "fly",
      leg: way,
      airport: origins.length === 1 ? origins[0] : null,
      countryCode: origin?.country ?? null,
      inUnitedStates: isUnitedStates({ countryCode: origin?.country, tz: first.departs.tz }),
      flights: legs,
      what: way === "home" ? (one ? "your flight home" : "your flights home") : destinationName ? `${one ? "your flight" : "your flights"} to ${destinationName}` : one ? "your flight" : "your flights",
      personIds: [...new Set(legs.flatMap((leg) => leg.personIds))],
      firstDeparture: first.departs,
    });
  }

  // Driving days: households that come or go by road.
  const drive = (row: ArrivalRow, leg: "there" | "home") => {
    if (row.mode !== "drive" || !row.localDate || row.status.value === "cancelled") return;
    const same = days.find((day) => day.mode === "drive" && day.date === row.localDate && day.leg === leg);
    if (same) {
      same.personIds = [...new Set([...same.personIds, ...row.personIds])];
      same.what = leg === "home" ? "the drive home" : "the drive there";
      return;
    }
    days.push({
      date: row.localDate,
      mode: "drive",
      leg,
      airport: null,
      countryCode: plan.destination?.countryCode ?? null,
      inUnitedStates: atHome,
      flights: [],
      what: leg === "home" ? `the drive home for ${rowNames(row)}` : `the drive there for ${rowNames(row)}`,
      personIds: row.personIds,
      firstDeparture: leg === "home" ? row.at : null,
    });
  };
  for (const row of rows.arrivals) drive(row, "there");
  for (const row of rows.departures) drive(row, "home");

  // No travel on record and no flights wanted: the first and last day are the days on the road.
  const flightsWanted = plan.kindsInUse.includes("flight") && !plan.kindsNotNeeded.includes("flight");
  const anyTravel = days.length > 0 || rows.arrivals.length > 0 || rows.departures.length > 0;
  if (!anyTravel && !flightsWanted && plan.startDate && plan.destination) {
    const road = (date: LocalDate, leg: "there" | "home"): TravelDay => ({
      date,
      mode: "drive",
      leg,
      airport: null,
      countryCode: plan.destination?.countryCode ?? null,
      inUnitedStates: atHome,
      flights: [],
      what: leg === "home" ? "the drive home" : destinationName ? `the drive to ${destinationName}` : "the drive there",
      personIds: [],
      firstDeparture: null,
    });
    days.push(road(plan.startDate, "there"));
    if (plan.endDate && plan.endDate !== plan.startDate) days.push(road(plan.endDate, "home"));
  }

  // The days in between, when people will have a car there. Only worth a word on the very worst days.
  const carInUse = data.bookings.some((booking) => booking.kind === "car" && counts(booking)) || (plan.kindsInUse.includes("car") && !plan.kindsNotNeeded.includes("car"));
  const drovethere = days.some((day) => day.mode === "drive");
  if ((carInUse || drovethere) && plan.startDate && plan.destination) {
    const last = plan.endDate ?? plan.startDate;
    const length = Math.min(diffDays(plan.startDate, last), 31);
    for (let offset = 0; offset <= length; offset++) {
      const date = addDays(plan.startDate, offset);
      if (days.some((day) => day.date === date)) continue;
      days.push({
        date,
        mode: "drive",
        leg: "stay",
        airport: null,
        countryCode: plan.destination.countryCode ?? null,
        inUnitedStates: atHome,
        flights: [],
        what: destinationName ? `your time in ${destinationName}` : "your stay",
        personIds: [],
        firstDeparture: null,
      });
    }
  }
  return days.sort((a, b) => compareDates(a.date, b.date) || (a.mode === b.mode ? 0 : a.mode === "fly" ? -1 : 1));
}

function shipmentFacts(data: PlanData, now: Date): ShipmentFacts[] {
  const out: ShipmentFacts[] = [];
  const atPlan = localDateOf(now, data.plan.tz);
  const atOrigin = localDateOf(now, data.plan.origin.tz);
  for (const booking of data.bookings) {
    if (booking.details.kind !== "shipment" || !counts(booking)) continue;
    const details: ShipmentDetails = booking.details;
    // "Today" for a parcel that has not gone is today where she ships it from: home on the way
    // out, the plan's place on the way back. Once it has gone, the day at the plan's place.
    const today = details.direction === "outbound" && !parcelsHaveGone(details.parcels) ? atOrigin : atPlan;
    const status = shipmentStatus({
      parcels: details.parcels,
      today,
      shipmentKind: details.shipmentKind,
      destination: details.destinationType,
      shipByDate: details.shipByDate,
      targetDeliveryDate: details.targetDeliveryDate,
      arrivalDate: details.arrivalDate,
      propertyConfirmed: details.propertyAnswers?.confirmed,
    });
    const notGone = status.stage === "planned" || status.stage === "packed";
    // Re-run from what the shipment has on record. Null when it says too little: the stored dates still speak.
    const shipBy: ShipByPlan | null = notGone ? shipByPlanFromDetails(details, { today }) : null;
    out.push({ booking, details, status, shipBy, today });
  }
  return out;
}

const NO_AIRPORTS: AirportLookup = () => null;

/**
 * The settings "things left" is worked out with here: the template's own, plus book-by dates for
 * every kind of booking the plan uses and whether its dates touch a holiday.
 *
 *   computeReadiness(data, readinessConfigFor(data, now), now)
 *
 * A booking only carries book-by dates of its own once someone has set them. Without the dates
 * passed here, a car that still needs booking would never read as late. A plan's hub that wants
 * to say exactly what Heads up says should use this config rather than templateConfig(plan) alone.
 */
export function readinessConfigFor(data: PlanData, now: Date, holiday: HolidayPeriod | null = planHoliday(data)): ReadinessConfig {
  const { plan } = data;
  const kinds = new Set<BookingKind>(plan.kindsInUse);
  for (const booking of data.bookings) if (counts(booking)) kinds.add(booking.kind);
  const kindDates: Partial<Record<BookingKind, ActBy>> = {};
  for (const kind of kinds) {
    // Send ahead keeps its own dates on each shipment.
    if (kind === "shipment") continue;
    const dates = actByFor(kind, data, null, now);
    if (dates.recommended || dates.hard) kindDates[kind] = { recommended: dates.recommended, hard: dates.hard, opensOn: dates.opensOn };
  }
  // And the dates of each booking that is still open, so a thing's last day is the day the
  // tool's own tile gives (its pick-up, its delivery day, its check-in), not the plan's first day.
  const bookingActBy: Record<string, ActBy> = {};
  for (const booking of data.bookings) {
    if (!counts(booking) || isSettled(booking) || booking.kind === "shipment") continue;
    const dates = actByFor(booking.kind, data, booking, now);
    if (dates.recommended || dates.hard || dates.opensOn) bookingActBy[booking.id] = { recommended: dates.recommended, hard: dates.hard, opensOn: dates.opensOn };
  }
  return { ...templateConfig(plan), actBy: kindDates, bookingActBy, holidayPeriod: holiday !== null };
}

/**
 * Reads a plan for the heads-up rules.
 *
 *   const facts = planFacts(await loadPlanData(user, plan.id), { now, viewer: user, airports: airportByIata });
 *   facts.readiness.thingsLeft   // the same sentences the plan's hub shows
 *   facts.travelDays             // the days people are on the move
 *
 * Pure, and it never throws on a plan with gaps: no dates, no destination, no bookings all
 * give facts with empty lists.
 */
export function planFacts(data: PlanData, options: PlanFactsOptions): PlanFacts {
  const { now } = options;
  const { plan } = data;
  const airports = options.airports ?? NO_AIRPORTS;
  const wording = { style: options.viewer?.timeStyle, militaryStyle: options.viewer?.militaryStyle };
  const today = localDateOf(now, plan.tz);
  const holiday = planHoliday(data);

  const timeline = deriveItinerary(data, { airportCity: (iata) => airports(iata)?.city || null });
  const conflicts = detectConflicts(timeline, data, { now, wording, airportCountry: (iata) => airports(iata)?.country });
  const board = resolveArrivals(data, now, { wording });

  const actBy = new Map<string, ActByDates>();
  for (const booking of data.bookings) {
    if (counts(booking)) actBy.set(booking.id, actByFor(booking.kind, data, booking, now));
  }
  const config = readinessConfigFor(data, now, holiday);
  const readiness = computeReadiness(data, config, now, { wording });

  const flights = flightLegs(data, airports);
  const end = plan.endDate ?? plan.startDate;
  return {
    now,
    today,
    data,
    plan,
    phase: phaseOf(data, today),
    daysToStart: plan.startDate ? diffDays(today, plan.startDate) : null,
    daysAfterEnd: end ? diffDays(end, today) : null,
    timeline,
    conflicts,
    readiness,
    board,
    actBy,
    shipments: shipmentFacts(data, now),
    flights,
    travelDays: travelDaysOf(data, flights, { arrivals: board.arrivals.rows, departures: board.departures.rows }, airports),
    holiday,
    wording,
    units: options.viewer?.units ?? "imperial",
    airports,
  };
}

/**
 * Whether a flight is the organizer's own: they are ticked on it, or the plan names no organizer
 * and the flight names nobody (a trip for one). Check-in and leave-by only speak for these: the
 * organizer cannot check anyone else in.
 */
export function isOrganizersFlight(leg: Pick<FlightLeg, "personIds">, data: Pick<PlanData, "people">): boolean {
  const organizers = data.people.filter((person) => person.role === "organizer").map((person) => person.id);
  if (organizers.length === 0) return leg.personIds.length === 0 || data.people.length <= 1;
  return leg.personIds.some((id) => organizers.includes(id));
}

/** The first names behind a list of person ids, as words: "Dana and Chris". Ids that name nobody are skipped. */
export function namesOf(facts: Pick<PlanFacts, "data">, personIds: readonly string[]): string {
  const byId = new Map(facts.data.people.map((person) => [person.id, person]));
  return listOf(firstNames(personIds.map((id) => byId.get(id)).filter((person): person is NonNullable<typeof person> => person !== undefined)));
}

// Which live signals a plan needs right now, and for which places (product spec 10.2, step 1,
// and the horizon matrix of 10.3). Pure: it only reads the plan. ../gather does the fetching.
//
// The point is to ask for as little as possible. A forecast only once the plan is within its
// reach; official alerts only in the last week; airport status only for a flight that leaves
// within a day; news only in the last month. Places close to each other share one request.

import { distanceKm } from "@/lib/places/distance";
import { addDays, compareDates, diffDays, localDateOf, toEpochMs, type LocalDate } from "@/lib/time";
import type { PlaceRole } from "../briefing-types";
import { flightsInAirportWindow } from "./airports";
import { isUnitedStates, planPlace } from "./context";
import type { PlanFacts } from "./types";
import { FORECAST_REACH_DAYS } from "./weather";

/** A place a signal is wanted for. */
export type PlaceNeed = {
  /** Names the place among a plan's needs, and in the subjects of the items about it. */
  key: string;
  /** The place as people call it: "Orlando", "DEN". */
  label: string;
  role: PlaceRole;
  airport: string | null;
  lat: number;
  lon: number;
  tz: string;
  countryCode: string | null;
  /** The local days the plan cares about there. */
  dates: { from: LocalDate; to: LocalDate };
};

export type SignalNeeds = {
  /** Places to fetch a daily forecast for. */
  forecasts: PlaceNeed[];
  /** Typical weather for the plan's dates, when they are beyond the forecast. */
  typicalWeather: { place: PlaceNeed; startDate: LocalDate; endDate: LocalDate } | null;
  /** US places to fetch official weather alerts for. */
  weatherAlerts: PlaceNeed[];
  /** Airports to ask the FAA about. Empty unless a flight leaves within a day. */
  airports: { iata: string; countryCode?: string }[];
  /** Countries (ISO alpha-2) to fetch a travel advisory for. */
  advisoryCountries: string[];
  /** Countries and dates to fetch public holidays for. */
  holidays: { countryCode: string; startDate: LocalDate; endDate: LocalDate }[];
  /** Whether to read the headlines at all. */
  news: boolean;
};

const NOTHING: SignalNeeds = { forecasts: [], typicalWeather: null, weatherAlerts: [], airports: [], advisoryCountries: [], holidays: [], news: false };

/** Places this close together share one forecast and one set of alerts. */
const SAME_PLACE_KM = 40;

function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return distanceKm(a.lat, a.lon, b.lat, b.lon);
}

const keyOf = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

/** When two needs are for the same place, the one that says more about why it matters keeps its name. */
const ROLE_RANK: Record<PlaceRole, number> = { destination: 5, stop: 4, connection_airport: 3, departure_airport: 2, arrival_airport: 1 };

/** Adds a need, or widens the dates of one already there for (nearly) the same place. */
function add(list: PlaceNeed[], need: PlaceNeed): void {
  const near = list.find((other) => kmBetween(other, need) <= SAME_PLACE_KM);
  if (!near) {
    list.push(need);
    return;
  }
  if (ROLE_RANK[need.role] > ROLE_RANK[near.role]) {
    near.role = need.role;
    near.label = need.label;
    near.airport = need.airport;
  }
  if (compareDates(need.dates.from, near.dates.from) < 0) near.dates = { ...near.dates, from: need.dates.from };
  if (compareDates(need.dates.to, near.dates.to) > 0) near.dates = { ...near.dates, to: need.dates.to };
}

/**
 * The signals worth fetching for a plan at this moment.
 *
 *   const needs = signalNeeds(planFacts(data, { now, airports: airportByIata }));
 *   needs.forecasts   // [] three weeks out; the destination from 15 days out; airports too in the last week
 *   needs.airports    // [] until a flight leaves within 24 hours
 *
 * A plan that is over, archived or has no dates needs nothing.
 */
export function signalNeeds(facts: PlanFacts): SignalNeeds {
  const { plan, data, now, today } = facts;
  if (!plan.startDate || facts.daysToStart === null || (facts.phase !== "upcoming" && facts.phase !== "during")) return NOTHING;
  const start = plan.startDate;
  const end = plan.endDate ?? start;
  const during = facts.phase === "during";
  const needs: SignalNeeds = { forecasts: [], typicalWeather: null, weatherAlerts: [], airports: [], advisoryCountries: [], holidays: [], news: during || facts.daysToStart <= 30 };

  // --- the plan's own place ---
  const there = planPlace(data);
  const destination =
    there && there.lat !== undefined && there.lon !== undefined
      ? ({
          key: keyOf(there.lat, there.lon),
          label: plan.destination?.name ?? there.name,
          role: "destination",
          airport: null,
          lat: there.lat,
          lon: there.lon,
          tz: there.tz,
          countryCode: there.countryCode ?? plan.destination?.countryCode ?? null,
          dates: { from: during ? today : start, to: end },
        } satisfies PlaceNeed)
      : null;
  if (destination) {
    if (during || facts.daysToStart <= FORECAST_REACH_DAYS) needs.forecasts.push(destination);
    else needs.typicalWeather = { place: destination, startDate: start, endDate: end };
    if ((during || facts.daysToStart <= 7) && isUnitedStates(destination)) needs.weatherAlerts.push({ ...destination });
  }

  // --- extra stops ---
  for (const stop of plan.stops) {
    const { place } = stop;
    if (place.lat === undefined || place.lon === undefined || compareDates(stop.leaveOn, today) < 0) continue;
    const away = diffDays(today, stop.arriveOn);
    const need: PlaceNeed = {
      key: keyOf(place.lat, place.lon),
      label: place.name,
      role: "stop",
      airport: null,
      lat: place.lat,
      lon: place.lon,
      tz: place.tz,
      countryCode: place.countryCode ?? null,
      dates: { from: away < 0 ? today : stop.arriveOn, to: stop.leaveOn },
    };
    if (away <= FORECAST_REACH_DAYS) add(needs.forecasts, need);
    if (away <= 7 && isUnitedStates(place)) add(needs.weatherAlerts, { ...need });
  }

  // --- the airports of flights that are close ---
  for (const leg of facts.flights) {
    if (toEpochMs(leg.arrives.at) <= now.getTime()) continue;
    const ends: { iata: string; role: PlaceRole; date: LocalDate; tz: string }[] = [
      { iata: leg.originIata, role: leg.isConnection ? "connection_airport" : "departure_airport", date: leg.departDate, tz: leg.departs.tz },
      { iata: leg.destinationIata, role: "arrival_airport", date: leg.arriveDate, tz: leg.arrives.tz },
    ];
    for (const point of ends) {
      const airport = facts.airports(point.iata);
      if (!airport) continue;
      const away = diffDays(localDateOf(now, point.tz), point.date);
      if (away < 0 || away > 7) continue;
      const need: PlaceNeed = {
        key: keyOf(airport.lat, airport.lon),
        label: point.iata,
        role: point.role,
        airport: point.iata,
        lat: airport.lat,
        lon: airport.lon,
        tz: airport.timeZone,
        countryCode: airport.country,
        dates: { from: point.date, to: point.date },
      };
      add(needs.forecasts, need);
      if (away <= 2 && isUnitedStates({ countryCode: airport.country })) add(needs.weatherAlerts, { ...need });
    }
  }
  for (const leg of flightsInAirportWindow(facts.flights, now)) {
    for (const iata of [leg.originIata, leg.destinationIata]) {
      if (needs.airports.some((airport) => airport.iata === iata)) continue;
      const country = facts.airports(iata)?.country;
      needs.airports.push(country ? { iata, countryCode: country } : { iata });
    }
  }

  // --- countries ---
  const countries = [plan.destination?.countryCode, ...plan.stops.map((stop) => stop.place.countryCode)]
    .filter((code): code is string => typeof code === "string" && code.length === 2)
    .map((code) => code.toUpperCase());
  needs.advisoryCountries = [...new Set(countries.filter((code) => !isUnitedStates({ countryCode: code })))];

  // Holidays at the destination, from 30 days out. A US destination has a built-in calendar and needs no request.
  const country = plan.destination?.countryCode?.toUpperCase();
  if (country && !isUnitedStates({ countryCode: country }) && (during || facts.daysToStart <= 30)) {
    needs.holidays.push({ countryCode: country, startDate: start, endDate: end.localeCompare(addDays(start, 60)) > 0 ? addDays(start, 60) : end });
  }

  return needs;
}

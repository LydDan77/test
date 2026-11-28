// Test helper for the heads-up rules. Import only from *.test.ts files.
//
// A few airports with real coordinates, and small builders for signals, so a rule can be
// driven with hand-built inputs and no network or database.

import type { AirportInfo, AirportLookup, PlaceRole, PlaceSignal } from "../briefing-types";
import type { DailyForecast, ForecastSignal, SourceFailure, SourceResult } from "../signals";
import { describeWeatherCode } from "../signals";

const AIRPORTS: Record<string, AirportInfo> = {
  SEA: { iata: "SEA", name: "Seattle-Tacoma International Airport", city: "Seattle", country: "US", lat: 47.449, lon: -122.3093, timeZone: "America/Los_Angeles" },
  PDX: { iata: "PDX", name: "Portland International Airport", city: "Portland", country: "US", lat: 45.5887, lon: -122.5975, timeZone: "America/Los_Angeles" },
  DEN: { iata: "DEN", name: "Denver International Airport", city: "Denver", country: "US", lat: 39.8617, lon: -104.6731, timeZone: "America/Denver" },
  MSP: { iata: "MSP", name: "Minneapolis-St. Paul International Airport", city: "Minneapolis", country: "US", lat: 44.882, lon: -93.2218, timeZone: "America/Chicago" },
  ORD: { iata: "ORD", name: "O'Hare International Airport", city: "Chicago", country: "US", lat: 41.9742, lon: -87.9073, timeZone: "America/Chicago" },
  MCO: { iata: "MCO", name: "Orlando International Airport", city: "Orlando", country: "US", lat: 28.4294, lon: -81.309, timeZone: "America/New_York" },
  JFK: { iata: "JFK", name: "John F. Kennedy International Airport", city: "New York", country: "US", lat: 40.6413, lon: -73.7781, timeZone: "America/New_York" },
  ATL: { iata: "ATL", name: "Hartsfield-Jackson Atlanta International Airport", city: "Atlanta", country: "US", lat: 33.6407, lon: -84.4277, timeZone: "America/New_York" },
  LHR: { iata: "LHR", name: "Heathrow Airport", city: "London", country: "GB", lat: 51.47, lon: -0.4543, timeZone: "Europe/London" },
  CDG: { iata: "CDG", name: "Charles de Gaulle Airport", city: "Paris", country: "FR", lat: 49.0097, lon: 2.5479, timeZone: "Europe/Paris" },
  YYZ: { iata: "YYZ", name: "Toronto Pearson International Airport", city: "Toronto", country: "CA", lat: 43.6777, lon: -79.6248, timeZone: "America/Toronto" },
};

/** An airport lookup for tests: a dozen real airports. */
export const testAirports: AirportLookup = (iata) => AIRPORTS[iata.trim().toUpperCase()] ?? null;

/** A good answer from a source. */
export function answered<T>(data: T, fetchedAt: Date, stale = false): SourceResult<T> {
  return { ok: true, data, fetchedAt, stale };
}

/** A source that could not answer. */
export function unanswered(reason: SourceFailure["reason"] = "unavailable", lastGoodAt: Date | null = null): SourceFailure {
  return { ok: false, reason, detail: "test failure", lastGoodAt };
}

/** One forecast day in imperial units. Anything left out is an ordinary dry day at 72 / 55. */
export function forecastDay(date: string, over: Partial<Omit<DailyForecast, "date" | "condition">> & { code?: number } = {}): DailyForecast {
  const { code, ...rest } = over;
  return { date, condition: describeWeatherCode(code ?? 2), high: 72, low: 55, precipitationChance: 10, precipitation: 0, snowfall: 0, windGust: 12, ...rest };
}

/** A forecast signal for a place of a plan. */
export function forecastFor(
  place: { key?: string; label: string; role?: PlaceRole; airport?: string | null; tz: string; dates: { from: string; to: string } },
  days: DailyForecast[],
  fetchedAt: Date,
  over: Partial<ForecastSignal> & { stale?: boolean } = {},
): PlaceSignal<ForecastSignal> {
  const { stale, ...signal } = over;
  return {
    key: place.key ?? place.label.toLowerCase(),
    label: place.label,
    role: place.role ?? "destination",
    airport: place.airport ?? null,
    tz: place.tz,
    dates: place.dates,
    result: answered({ tz: place.tz, units: "imperial", source: "open-meteo", days, ...signal }, fetchedAt, stale ?? false),
  };
}

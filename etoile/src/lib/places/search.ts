import "server-only";

import { z } from "zod";
import { cached } from "@/lib/cache";
import { placeRefSchema, type PlaceRef } from "@/lib/domain";
import { isIanaTimeZone } from "@/lib/time";
import { airportByIata, airportPlace } from "./airports";

// Place search through Open-Meteo's free geocoding service (GeoNames data, CC BY; city level,
// no street addresses; research/live-data.md section 2). Every answer goes through the shared
// cache for a day, so a typeahead never asks the service the same thing twice, and a service
// that is down still answers with what it said last time.

const ENDPOINT = "https://geocoding-api.open-meteo.com/v1/search";
const CACHE_MS = 24 * 60 * 60_000;
/** v2: answers no longer hold dams, ponds and the like (see DESTINATION_FEATURES). */
const CACHE_PREFIX = "places:v2:";
const TIMEOUT_MS = 8_000;
const RESULT_COUNT = 10;

export const PLACE_QUERY_MIN = 2;
export const PLACE_QUERY_MAX = 80;

/** Credit to show beside results (the data licence asks for it). */
export const placesSource = "Location data based on GeoNames, via Open-Meteo";

export type PlaceSearchResult =
  | {
      ok: true;
      /** Best match first. Empty means the service knows no such place. */
      places: PlaceRef[];
      /** True when the service could not be reached and these are an earlier answer. */
      stale: boolean;
    }
  | {
      /** The service failed and there is no earlier answer. Not the same as "no such place". */
      ok: false;
      places: [];
      /** For logs. Not wording for people. */
      reason: string;
    };

// One result as the service sends it. Only `id`, `name`, the coordinates and the zone are always
// there: "empty fields are not returned".
const resultSchema = z.object({
  id: z.number(),
  name: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timezone: z.string().optional(),
  feature_code: z.string().optional(),
  country_code: z.string().optional(),
  country: z.string().optional(),
  admin1: z.string().optional(),
  population: z.number().optional(),
});

// No match is HTTP 200 with no `results` key at all, not an empty list.
const responseSchema = z.object({ results: z.array(z.unknown()).optional() });

type StoredPlace = { place: PlaceRef; population: number; populated: boolean };

/**
 * Kinds of place that are not a city or town and can still be where a plan happens: parks,
 * islands, lakes, mountains, beaches, resorts, regions and countries, a stadium or a museum.
 * Everything else the service knows by a name (a dam, a pond, a school, a church, a mine) is
 * left out: "Duluth" must not offer "Duluth Snowden Pond Dam" (finding F24).
 */
const DESTINATION_FEATURES: ReadonlySet<string> = new Set([
  "PRK", "RESN", "RESW", "RESF", "FRST", "AMUS", "ZOO", "GDN",
  "ISL", "ISLS", "ISLET", "ATOL", "PEN", "CAPE", "BAY", "BCH", "CST",
  "LK", "LKS", "FLLS", "CNYN", "VAL", "DSRT", "GLCR",
  "MT", "MTS", "PK", "PKS", "VLC",
  "RSRT", "CSNO", "HTL", "STDM", "MUS", "MNMT", "CSTL", "HSTS", "UNIV", "CTRCM", "MALL", "PIER", "MAR",
  "ADM1", "ADM2", "ADM3", "ADMD", "RGN", "PCL", "PCLI", "PCLD", "PCLS", "TERR", "CONT",
]);
/** With this many towns by the name, places that only start with it and are not towns are noise. */
const ENOUGH_TOWNS = 5;

/** What people write short. Each is also asked spelled out, because the service only matches what it is given. */
const SHORT_WORDS: [RegExp, string][] = [
  [/\bst\.?(?=\s|,|$)/g, "saint"],
  [/\bft\.?(?=\s|,|$)/g, "fort"],
  [/\bmt\.?(?=\s|,|$)/g, "mount"],
];

/**
 * The ways to ask the service for what was typed: as typed, and with "st", "ft" and "mt"
 * spelled out. "st. paul" alone finds St Paul's in England and nothing in Minnesota; "saint
 * paul" finds the city of 300,000 (finding F24).
 */
export function placeQuerySpellings(normalized: string): string[] {
  const out = new Set([normalized]);
  let spelled = normalized;
  for (const [short, long] of SHORT_WORDS) spelled = spelled.replace(short, long);
  out.add(spelled);
  return [...out];
}

/** A name for comparing: no accents, capitals, punctuation or hyphens, and the short words spelled out. */
function canon(name: string): string {
  let text = fold(name).replace(/[’']/g, "");
  for (const [short, long] of SHORT_WORDS) text = text.replace(short, long);
  return text.replace(/[^a-z0-9]+/g, " ").trim();
}

/** A name that is exactly what was typed counts as a place this many times its size. */
const EXACT_NAME_WEIGHT = 100;
/** And as at least this many people, so a village of unknown size still leads the towns that only start with its name. */
const EXACT_NAME_FLOOR = 1000;

/**
 * Towns before everything else; then the bigger place, where a name that is exactly what was
 * typed counts for a hundred times its size. So "Paris" is Paris and not Parish, and "Lond",
 * typed on the way to London, is London and not the village of Lond (finding D24). Stable.
 */
function rank(places: StoredPlace[], typed: string): StoredPlace[] {
  const wanted = canon(typed.split(",")[0]);
  const weight = (p: StoredPlace) => (canon(p.place.name) === wanted ? Math.max(p.population, EXACT_NAME_FLOOR) * EXACT_NAME_WEIGHT : p.population);
  return [...places].sort((a, b) => Number(b.populated) - Number(a.populated) || weight(b) - weight(a));
}

/** Lower-case, single spaces, no space before a comma: the form used as the cache key. */
export function normalizePlaceQuery(query: string): string {
  return query.normalize("NFC").trim().replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").toLowerCase();
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

function toPlace(raw: unknown): StoredPlace | null {
  const parsed = resultSchema.safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data;
  // A place without a zone is no use here: the app never asks a person for one.
  if (!isIanaTimeZone(r.timezone)) return null;
  const code = r.feature_code ?? "";
  // Airports come from our own table, which has their codes.
  if (code === "AIRP") return null;
  const populated = code.startsWith("PPL");
  // Not a town, and not a kind of place anyone plans a trip to. (No code at all is let through.)
  if (!populated && code !== "" && !DESTINATION_FEATURES.has(code)) return null;
  const place = placeRefSchema.safeParse({
    kind: populated ? "city" : "venue",
    name: r.name,
    ...(r.admin1 && r.admin1 !== r.name ? { region: r.admin1 } : {}),
    ...(r.country_code && /^[A-Z]{2}$/.test(r.country_code) ? { countryCode: r.country_code } : {}),
    lat: r.latitude,
    lon: r.longitude,
    tz: r.timezone,
  });
  if (!place.success) return null;
  return { place: place.data, population: r.population ?? 0, populated };
}

async function fetchPlaces(query: string): Promise<StoredPlace[]> {
  const url = new URL(ENDPOINT);
  url.searchParams.set("name", query);
  url.searchParams.set("count", String(RESULT_COUNT));
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");

  // Nothing about the person or the plan goes along: only the words typed into the search box.
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Place search answered ${response.status}`);
  if (!(response.headers.get("content-type") ?? "").includes("json")) {
    throw new Error("Place search did not answer with JSON");
  }
  const body = responseSchema.safeParse(await response.json());
  if (!body.success) throw new Error("Place search answered in an unexpected shape");

  const found = (body.data.results ?? []).map(toPlace).filter((p): p is StoredPlace => p !== null);
  // With plenty of towns by the name, a park or a lake that merely starts with it is noise
  // ("Duluth Playground" under five Duluths); one that is called exactly that stays.
  const wanted = canon(query.split(",")[0]);
  const towns = found.filter((p) => p.populated).length;
  const places = towns >= ENOUGH_TOWNS ? found.filter((p) => p.populated || canon(p.place.name) === wanted) : found;
  // The service does not order by size. Cities and towns before parks and lakes; a name that is
  // exactly what was typed before a longer one; then the bigger place. The sort is stable, so
  // ties keep the service's order.
  return rank(places, query);
}

/**
 * Places matching what a person typed: a city or town ("lisbon"), a name with one qualifier
 * after a comma ("Springfield, IL", "Paris, France"), or a postal code. An airport code
 * ("MCO") gives that airport first. Each result is a PlaceRef with name, region, country code,
 * coordinates and time zone, ready to store; show it with placeLabel() so that two
 * Springfields can be told apart.
 *
 * Never throws. `{ ok: true, places: [] }` means there is no such place; `{ ok: false }` means
 * the service could not be asked, which is a different sentence on the screen.
 */
export async function searchPlaces(query: string): Promise<PlaceSearchResult> {
  const normalized = normalizePlaceQuery(query).slice(0, PLACE_QUERY_MAX);
  if (normalized.length < PLACE_QUERY_MIN) return { ok: true, places: [], stale: false };

  // "Airport codes work": three letters that are a code put that airport first.
  const airport = /^[a-z]{3}$/.test(normalized) ? airportByIata(normalized) : undefined;
  const leading = airport ? [airportPlace(airport)] : [];

  // As typed, and with "st", "ft" and "mt" spelled out: each asked (and remembered) by itself.
  const asked = await Promise.all(placeQuerySpellings(normalized).map((spelling) => cached<StoredPlace[]>(`${CACHE_PREFIX}${spelling}`, CACHE_MS, () => fetchPlaces(spelling))));
  const answered = asked.filter((result) => result.ok);
  if (answered.length === 0) {
    // Our own table still knows the airport, whatever happened to the service.
    if (leading.length > 0) return { ok: true, places: leading, stale: true };
    const failed = asked[0];
    return { ok: false, places: [], reason: failed.ok ? "unavailable" : failed.reason };
  }
  // One list: the same place found under both spellings appears once.
  const seen = new Set<string>();
  const merged: StoredPlace[] = [];
  for (const result of answered) {
    for (const entry of result.data) {
      const key = `${canon(entry.place.name)}|${entry.place.lat?.toFixed(3)}|${entry.place.lon?.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(entry);
    }
  }
  const places = answered.length > 1 ? rank(merged, normalized) : merged;
  return { ok: true, places: [...leading, ...places.slice(0, RESULT_COUNT).map((entry) => entry.place)], stale: answered.some((result) => result.stale) || answered.length < asked.length };
}

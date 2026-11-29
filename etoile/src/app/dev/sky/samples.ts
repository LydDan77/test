// Sample content for the sky gallery (/dev/sky): the plans, places and moments the drawn
// screens use (design-final/data.js and build.js). Not for use in the app.

import type { Route } from "next";
import { type ConstellationStar, type StarMagnitude, type StarState } from "@/lib/constellation";
import type { CurrentConditionsSignal, SkyKind, SourceResult } from "@/lib/intel/signals";
import type { SkyPlace } from "@/lib/sky";

/** The moment every drawn screen is pinned to: Thu Nov 26, 2026, 2:41 PM in Minneapolis. */
export const NOW = "2026-11-26T20:41:00Z";
export const HOME_TZ = "America/Chicago";

export const PLACES = {
  minneapolis: { name: "Minneapolis", lat: 44.98, lon: -93.27, tz: "America/Chicago", kind: "pines", seed: 4 },
  orlando: { name: "Orlando", lat: 28.54, lon: -81.38, tz: "America/New_York", kind: "palms", seed: 7 },
  london: { name: "London", lat: 51.51, lon: -0.13, tz: "Europe/London", kind: "city", seed: 12, extras: { landmark: "london" } },
  tokyo: { name: "Tokyo", lat: 35.68, lon: 139.69, tz: "Asia/Tokyo", kind: "city", seed: 21, extras: { landmark: "tokyo" } },
  austin: { name: "Austin", lat: 30.27, lon: -97.74, tz: "America/Chicago", kind: "city", seed: 33, extras: { landmark: "austin" } },
} as const satisfies Record<string, SkyPlace>;

/** A plate's moment: the first night there, just as the stars come out. */
export const WHEN = {
  christmasFirstNight: "2026-12-19T23:12:00Z", // Sat Dec 19, 6:12 PM in Orlando
  christmasEve: "2026-12-24T23:14:00Z", // Thu Dec 24, 6:14 PM: Christmas Eve dinner
  christmasNoon: "2026-12-20T17:24:00Z", // solar noon on the first full day
  kickoffFirstNight: "2027-01-13T00:31:00Z", // Tue Jan 12, 6:31 PM in Austin
  firstRunTonight: "2026-11-27T00:10:00Z",
} as const;

const L = "lit" as const;
const D = "hollow" as const;
const N = "next" as const;

const star = (id: string, name: string, state: StarState, href: string, mag: StarMagnitude): ConstellationStar => ({ id, name, state, href, mag });

const XMAS_MAGS: StarMagnitude[] = [1, 2, 2, 2, 2, 3, 2, 2, 3, 3];
const XMAS_THINGS: [string, string, string][] = [
  ["flights", "Flights", "#flights"],
  ["stay", "Stay", "#stay"],
  ["car", "Car", "#car"],
  ["rides", "Rides", "#rides"],
  ["food", "Food", "#food"],
  ["groceries", "Groceries", "#food"],
  ["send", "Send ahead", "#send"],
  ["who", "Who’s coming", "#who"],
  ["schedule", "Schedule", "#schedule"],
  ["page", "Share page", "#page"],
];
/** Hartley Family Christmas, seed 26: ten things. `states` says which are lit, hollow or next. */
export const christmasThings = (states: StarState[] = [L, L, N, L, L, D, L, D, L, L]): ConstellationStar[] => XMAS_THINGS.map(([id, name, href], i) => star(id, name, states[i], href, XMAS_MAGS[i]));

export const NAMES = ["Lydia", "Nora", "Elsie", "June", "Ruth", "Dale", "Megan", "Tom", "Ben", "Priya", "Marcus", "Dana", "Owen", "Aisha", "Kenji", "Sofia", "Will", "Grace", "Ravi", "Hannah", "Luis", "Mei", "Anna", "Carol", "Pete", "Iris", "Hugo", "Zoe", "Theo", "Ada", "Max", "Eve", "Sam", "Kit", "Lou", "Ned", "Uma", "Vic", "Wes", "Yara"];
export const THINGS = ["Flights", "Stay", "Car", "Rides", "Food", "Groceries", "Send ahead", "Who’s coming", "Schedule", "Share page", "Park tickets", "Dog sitter", "Passports", "Travel insurance", "Airport parking", "Gifts", "Beach gear", "Dinner Friday", "Dinner Saturday", "Boat rental", "Photos", "House keys", "Car seats", "Stroller", "Snacks", "Playlist", "Thank-yous", "Laundry", "Mail hold", "Plants"];

/** The same plan's nine people: seven coming; Tom (the one looking, when `viewer` is "tom") and Ben have not replied. */
export function christmasPeople(options: { viewer?: string; tom?: StarState; ben?: StarState } = {}): ConstellationStar[] {
  return NAMES.slice(0, 9).map((name, i) => {
    const id = name.toLowerCase();
    const you = options.viewer === id;
    const state: StarState = id === "tom" ? (options.tom ?? (you ? N : D)) : id === "ben" ? (options.ben ?? D) : L;
    return { id, name, state, mag: XMAS_MAGS[i], ...(you ? { you: true } : {}) };
  });
}

export const SEEDS = { christmas: 26, kickoff: 7 };

/** Q1 Sales Kickoff, seed 7: eight things, two left. Car is not needed, so it has no star. */
export const kickoffThings = (): ConstellationStar[] => {
  const mags: StarMagnitude[] = [1, 2, 2, 2, 2, 3, 2, 3];
  const rows: [string, string, StarState][] = [
    ["flights", "Flights", N],
    ["stay", "Stay", L],
    ["rides", "Rides", L],
    ["dinner", "Team dinner", D],
    ["schedule", "Schedule", L],
    ["send", "Send ahead", L],
    ["who", "Who’s coming", L],
    ["page", "Share page", L],
  ];
  return rows.map(([id, name, state], i) => star(id, name, state, `#${id}`, mags[i]));
};

const sampleMag = (n: number, seed: number): StarMagnitude[] => Array.from({ length: n }, (_, i) => (i === 0 ? 1 : i >= 12 || (i * 5 + seed) % 3 === 0 ? 3 : 2));
const allLit = (n: number, seed: number): ConstellationStar[] => sampleMag(n, seed).map((mag, i) => ({ id: `s${i}`, state: L, mag }));

/** Trips already in her sky, newest first. What is kept is the figure with everything lit. */
export const KEPT = [
  { id: "duluth", seed: 9, name: "Duluth, July Fourth", when: "July 2026", who: "Six of us", stars: allLit(6, 9) },
  { id: "moms70", seed: 3, name: "Mom’s 70th", when: "May 2026", who: "Twenty-two of us", stars: allLit(22, 3) },
  { id: "springbreak", seed: 6, name: "Spring break", when: "March 2026", stars: allLit(8, 6) },
  { id: "chicago", seed: 2, name: "Chicago for work", when: "March 2026", stars: allLit(3, 2) },
  { id: "nashville", seed: 8, name: "Nashville girls’ trip", when: "October 2025", who: "Five of us", stars: allLit(5, 8) },
  { id: "cabin", seed: 10, name: "Cabin week", when: "August 2025", who: "Four of us", stars: allLit(4, 10) },
].map((trip) => ({ ...trip, href: `#${trip.id}` as Route }));

/* ---------- plans made up for the proof sheets, as the design's own proofs make them ---------- */

const proofMag = (i: number, seed: number): StarMagnitude => (i === 0 ? 1 : i >= 12 ? 3 : (i * 5 + seed) % 4 === 0 ? 3 : 2);

/** `n` things, `left` of them still to do, spread through the plan; the first of them is the one that needs you. */
export function proofThings(seed: number, n: number, left: number, options: { names?: string[]; gone?: number } = {}): ConstellationStar[] {
  const states: Record<number, StarState> = {};
  for (let i = 0; i < left; i++) states[Math.min(n - 1, 2 + Math.floor((i * (n - 2)) / Math.max(1, left)) + (i ? 1 : 0))] = i === 0 ? N : D;
  return Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: (options.names ?? THINGS)[i], state: options.gone === i ? "gone" : (states[i] ?? L), mag: proofMag(i, seed), href: `#t${i}` }));
}

/** `n` people, the last `wait` of them not replied, and person `you` looking. */
export function proofPeople(seed: number, n: number, wait: number, you: number, options: { names?: string[] } = {}): ConstellationStar[] {
  const stars: ConstellationStar[] = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: (options.names ?? NAMES)[i], state: i >= n - wait ? D : L, mag: proofMag(i, seed) }));
  if (n > 1) stars[you] = { ...stars[you], you: true, state: N };
  return stars;
}

/* ---------- weather, as a source would report it ---------- */

const SKY_OF: Record<string, [number, SkyKind]> = {
  Clear: [0, "clear"],
  "A few clouds": [2, "partly_cloudy"],
  Overcast: [3, "cloudy"],
  Fog: [45, "fog"],
  "Light rain": [61, "rain"],
  "Light snow": [71, "snow"],
};

/** A reading of the sky, as getCurrentConditions() returns one: "Light snow", 27 degrees, taken `minutesAgo` before `at`. */
export function reading(words: keyof typeof SKY_OF | string, temperature: number, at: string = NOW, minutesAgo = 6): SourceResult<CurrentConditionsSignal> {
  const [code, sky] = SKY_OF[words] ?? [0, "clear"];
  const fetchedAt = new Date(Date.parse(at) - minutesAgo * 60_000);
  return {
    ok: true,
    stale: false,
    fetchedAt,
    data: { tz: "UTC", units: "imperial", source: "open-meteo", observedAt: fetchedAt.toISOString(), condition: { code, label: words, sky }, isDay: true, temperature, feelsLike: null, cloudCover: null, precipitation: null, windSpeed: null },
  };
}

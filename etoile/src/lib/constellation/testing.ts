// Helpers for the constellation tests: the sample plans the design's own robustness check
// draws (design-final/robust.js), and a small hash. Not for use in the app.

import type { ConstellationStar, StarMagnitude } from "./layout";

export const THINGS = ["Flights", "Stay", "Car", "Rides", "Food", "Groceries", "Send ahead", "Who’s coming", "Schedule", "Share page", "Park tickets", "Dog sitter", "Passports", "Travel insurance", "Airport parking", "Gifts", "Beach gear", "Dinner Friday", "Dinner Saturday", "Boat rental", "Photos", "House keys", "Car seats", "Stroller", "Snacks", "Playlist", "Thank-yous", "Laundry", "Mail hold", "Plants"];
export const NAMES = ["Lydia", "Nora", "Elsie", "June", "Ruth", "Dale", "Megan", "Tom", "Ben", "Priya", "Marcus", "Dana", "Owen", "Aisha", "Kenji", "Sofia", "Will", "Grace", "Ravi", "Hannah", "Luis", "Mei", "Anna", "Carol", "Pete", "Iris", "Hugo", "Zoe", "Theo", "Ada", "Max", "Eve", "Sam", "Kit", "Lou", "Ned", "Uma", "Vic", "Wes", "Yara"];

/** FNV-1a over a string, as eight hex digits. */
export function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export const sampleMag = (i: number, seed: number): StarMagnitude => (i === 0 ? 1 : i >= 12 || (i * 5 + seed) % 3 === 0 ? 3 : 2);

const LEFT = [
  [2, 5, 7],
  [0, 3, 8],
  [1, 4, 6],
];

/** Things: three are left (or all but one, if fewer), a different three for each `v`; the first of them is the one that needs you. */
export function sampleThings(seed: number, n: number, v: number): ConstellationStar[] {
  const left = LEFT[v]
    .map((i) => i % n)
    .filter((x, i, a) => a.indexOf(x) === i)
    .slice(0, Math.max(1, Math.min(3, n - 1)));
  return Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: THINGS[i], mag: sampleMag(i, seed), href: "#", state: i === left[0] ? "next" : left.includes(i) ? "hollow" : "lit" }));
}

/** People: a different guest is looking for each `v`; they and one other have not replied. */
export function samplePeople(seed: number, n: number, v: number): ConstellationStar[] {
  const you = (v * 3 + n - 2) % n;
  const other = (you + 1 + v) % n;
  return Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: NAMES[i], mag: sampleMag(i, seed), state: i === you ? "next" : i === other && n > 1 ? "hollow" : "lit", you: i === you }));
}

/** People, kept: every name, nobody looking. */
export function sampleKept(seed: number, n: number): ConstellationStar[] {
  return samplePeople(seed, n, 0).map((s) => ({ ...s, state: "lit" as const, you: false }));
}

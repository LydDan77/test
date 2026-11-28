// Where the sun is, and what the moon is doing. Pure arithmetic: no network, no data.
//
// Sunrise, sunset and solar noon live in @/lib/time (sunTimes); use those for times of day.
// What that module does not give is the sun's height above the horizon at an instant, which is
// what a sky is coloured by. That, and the moon's phase, are here.

import { localDateOf, sunTimes, toEpochMs, utcToZoned, type InstantInput } from "@/lib/time";

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

export type SunPosition = {
  /** Height above the horizon in degrees: 90 overhead, 0 on the horizon, negative below it. */
  alt: number;
  /** Direction in degrees from south, west positive: negative in the morning, positive after solar noon. */
  az: number;
};

/**
 * The sun's position seen from a place at an instant. Good to a fraction of a degree anywhere
 * on Earth, the poles and both sides of the date line included.
 *
 *   sunPosition("2026-12-19T23:12:00Z", 28.54, -81.38)   // Orlando, 6:12 PM: { alt: -8.6, az: 66 }
 */
export function sunPosition(at: InstantInput, lat: number, lon: number): SunPosition {
  const d = toEpochMs(at) / DAY_MS - 0.5 + 2440588 - 2451545;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const e = RAD * 23.4397;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const phi = RAD * lat;
  const H = RAD * (280.16 + 360.9856235 * d) + RAD * lon - ra;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { alt: alt / RAD, az: az / RAD };
}

/** The moon's age as a share of its cycle: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
export function moonPhase(at: InstantInput): number {
  const days = (toEpochMs(at) - Date.UTC(2000, 0, 6, 18, 14)) / DAY_MS;
  const p = (days % 29.530588853) / 29.530588853;
  return p < 0 ? p + 1 : p;
}

/** How much of the moon's face is lit, 0 to 1, for a phase from moonPhase(). */
export function moonIllumination(phase: number): number {
  return (1 - Math.cos(phase * 2 * Math.PI)) / 2;
}

export type MoonName = "new moon" | "crescent moon" | "half moon" | "nearly full moon" | "full moon";

/** A plain name for the moon on a night: "a full moon on Christmas Eve". Full within a day and a half of full. */
export function moonName(phase: number): MoonName {
  const fromFull = Math.abs(phase - 0.5) * 29.530588853;
  const fromNew = Math.min(phase, 1 - phase) * 29.530588853;
  if (fromFull <= 1.5) return "full moon";
  if (fromNew <= 1.5) return "new moon";
  const lit = moonIllumination(phase);
  if (lit >= 0.85) return "nearly full moon";
  if (lit >= 0.35 && lit <= 0.65) return "half moon";
  return lit > 0.65 ? "nearly full moon" : "crescent moon";
}

/** A plain word for the sky by the sun's height, for the label a screen reader reads. */
export function phaseWord(alt: number, morning: boolean): string {
  if (alt < -12) return "night";
  if (alt < -6) return morning ? "first light" : "dusk";
  if (alt < -0.8) return morning ? "dawn" : "dusk";
  if (alt < 3) return morning ? "sunrise" : "sunset";
  if (alt < 10) return morning ? "early morning" : "golden hour";
  return morning ? "daytime" : "afternoon";
}

/**
 * The sun for a place known only by its time zone: there are no coordinates to work from, so
 * it goes by the clock there, as a place at a middling latitude on an ordinary day would have
 * it (up at six, highest at noon, down at six). Enough to colour a clock truthfully as day,
 * dusk or night; never used when coordinates are known.
 */
export function sunByClock(at: InstantInput, tz: string): SunPosition {
  const z = utcToZoned(at, tz);
  const hours = z.hour + z.minute / 60;
  // A cosine through the day: +50 degrees at noon, -50 at midnight, on the horizon at 6 and 18.
  const alt = 50 * Math.cos(((hours - 12) / 12) * Math.PI);
  return { alt, az: hours < 12 ? -60 : 60 };
}

export type SunAt = SunPosition & {
  /** True before solar noon: the morning colours are used. */
  morning: boolean;
  /** False when the place has no coordinates and the sun was taken from the clock. */
  exact: boolean;
};

/** The sun over a place at an instant, from its coordinates when it has them and from its clock when it has not. */
export function sunOver(place: { lat?: number; lon?: number; tz: string }, at: InstantInput): SunAt {
  const { lat, lon } = place;
  if (typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon)) {
    const pos = sunPosition(at, lat, lon);
    return { ...pos, morning: pos.az < 0, exact: true };
  }
  const pos = sunByClock(at, place.tz);
  return { ...pos, morning: pos.az < 0, exact: false };
}

/**
 * The instant, on the evening of a local date, when the sun is `below` degrees under the
 * horizon at a place: the moment a plate is drawn for (8.6 degrees: a deep top with a band of
 * ember at the horizon, the stars just out).
 *
 * It starts from that day's sunset (sunTimes) and follows the sun down, so it is right for the
 * place and the season. Where the sun does not get that low that evening (a far-north summer)
 * it gives the moment the sun is lowest; where the sun does not rise at all (polar night) it
 * gives solar noon, when the sky is at its brightest.
 */
export function eveningAt(lat: number, lon: number, date: string, tz: string, below = 8.6): Date {
  const sun = sunTimes(lat, lon, date, tz);
  const noon = sun.solarNoon.getTime();
  const altAt = (ms: number) => sunPosition(ms, lat, lon).alt;
  // The sun is lowest half a day after solar noon.
  const midnight = noon + DAY_MS / 2;
  if (altAt(noon) <= -below) return new Date(noon);
  if (altAt(midnight) >= -below) return new Date(midnight);
  // Between solar noon and the following solar midnight the sun only goes down: bisect.
  let lo = sun.sunset ? sun.sunset.getTime() : noon;
  let hi = midnight;
  if (altAt(lo) < -below) lo = noon;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (altAt(mid) > -below) lo = mid;
    else hi = mid;
  }
  // To the minute: a plate's moment is a time people could read off a clock (the first whole minute the sun is that low).
  return new Date(Math.ceil(hi / 60_000) * 60_000);
}

/** Solar noon on a local date at a place: the moment a place picture is drawn for. */
export function solarNoonAt(lat: number, lon: number, date: string, tz: string): Date {
  return sunTimes(lat, lon, date, tz).solarNoon;
}

/** Today's local date at a place: for a plate drawn before its plan has dates. */
export function todayAt(now: InstantInput, tz: string): string {
  return localDateOf(now, tz);
}

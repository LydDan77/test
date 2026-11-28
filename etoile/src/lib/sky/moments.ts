// The moment each kind of sky is drawn for (DESIGN.md section 1, rule 2, and section 8.2).
//
//   a plate           the first night you will have there, when the sun is 8 to 9 degrees
//                     below the horizon: a deep top with a band of ember at the horizon, in the
//                     colours of that place and season. Before a plan has dates: this evening.
//   an invitation     the same moment on the evening of the main event.
//   a place picture   solar noon on the first full day.
//   a clock           now, with whatever a weather source last said.
//
// Pure. Sunset and solar noon come from sunTimes() in @/lib/time; the sun's height from ./sun.

import type { ClockSky } from "@/lib/intel/signals";
import { addDays, localDateOf, zonedToUtc, type InstantInput, type LocalDate } from "@/lib/time";
import type { SkyDrawOptions } from "./draw";
import type { SkyPlace } from "./place";
import { PLATE_SUN_BELOW, clockSettings } from "./presets";
import { eveningAt, solarNoonAt } from "./sun";
import { weatherOf } from "./weather";

export type MomentPlace = { lat?: number; lon?: number; tz: string };

const hasCoordinates = (place: MomentPlace): place is MomentPlace & { lat: number; lon: number } =>
  typeof place.lat === "number" && typeof place.lon === "number" && Number.isFinite(place.lat) && Number.isFinite(place.lon);

/**
 * The instant a plate's sky is drawn for: the evening of `date` at the place, just after
 * sunset, when the stars come out.
 *
 *   firstNightAt(orlando, "2026-12-19", now)   // 2026-12-19T23:12Z: Sat Dec 19, 6:12 PM in Orlando
 *
 * `date` is the trip's first day (for an invitation or a keepsake, the day of the main event).
 * With no date yet, it is this evening there (`now` says which day that is). A place with no
 * coordinates has no sunset to work from: the answer is 6:40 in the evening on its own clock.
 */
export function firstNightAt(place: MomentPlace, date: LocalDate | null | undefined, now: InstantInput): Date {
  const day = date ?? localDateOf(now, place.tz);
  if (!hasCoordinates(place)) return zonedToUtc(`${day}T18:40`, place.tz);
  return eveningAt(place.lat, place.lon, day, place.tz, PLATE_SUN_BELOW);
}

/**
 * The instant a place picture is drawn for: solar noon on the first full day (the day after
 * the trip starts). With no date yet, tomorrow. With no coordinates, 12:30 on its own clock.
 */
export function placePictureAt(place: MomentPlace, startDate: LocalDate | null | undefined, now: InstantInput): Date {
  const day = addDays(startDate ?? localDateOf(now, place.tz), 1);
  if (!hasCoordinates(place)) return zonedToUtc(`${day}T12:30`, place.tz);
  return solarNoonAt(place.lat, place.lon, day, place.tz);
}

/** What a sky needs to know about where it is: pass it to drawSky() with a moment and a preset. */
export function placeOptions(place: SkyPlace): Pick<SkyDrawOptions, "name" | "lat" | "lon" | "tz" | "kind" | "extras" | "seed"> {
  return { name: place.name, lat: place.lat, lon: place.lon, tz: place.tz, kind: place.kind, extras: place.extras, seed: place.seed };
}

/**
 * Everything a clock's sky is drawn from, but for its box: the place, this minute, and the
 * weather clockSky() (in @/lib/intel/signals) says to draw. With no reading the sky is drawn
 * from the sun alone.
 *
 *   const sky = clockSky(reading, clock.place, now);
 *   drawSky({ id, width, height, ...clockSkyOptions(place, now, sky), ...horizonUnderWords(bottom, height) });
 */
export function clockSkyOptions(place: SkyPlace, at: InstantInput, sky: Pick<ClockSky, "basis" | "conditions"> | null): Omit<SkyDrawOptions, "id" | "width" | "height"> {
  return {
    ...clockSettings(place.kind),
    ...placeOptions(place),
    at,
    weather: sky && sky.basis !== "estimated" ? weatherOf(sky.conditions) : "clear",
  };
}

// The settings each component passes to the sky (DESIGN.md section 7, "Sky settings per
// component"), and the five kinds of sky they belong to (section 1, rule 2):
//
//   a clock          that place's sky this minute, with its weather       no gold, no lines
//   a plate          the first night you will have there; always clear    a constellation is drawn on it
//   a place picture  the place by day: solar noon on the first full day   always clear: no clouds, no sun, no moon
//   a small sky      the sky at the moment a note is about (44px)         weather only as the grey of the sky
//   Your sky         the sky over home, deep night                        always clear
//
// One table, so no screen invents its own.
//
// `twinkle` is how many of a sky's stars may twinkle (at most eight). It is shared out by what
// a page usually holds: a plate six, each clock three, and a picture drawn once on the server
// (a thumbnail, a small sky, the strip, the after-card, the keepsake) none.

import type { SkyDrawOptions } from "./draw";
import type { HorizonKind } from "./horizons";

type Settings = Partial<Omit<SkyDrawOptions, "id" | "width" | "height">>;

/**
 * How far below the horizon the sun is when a plate is drawn: just after sunset on the first
 * night, the stars coming out (DESIGN.md: "8 to 9 degrees"). 8.6 gives the very minutes the
 * drawn screens use for Christmas in Orlando: 6:12 PM on Dec 19 and 6:14 PM on Christmas Eve.
 */
export const PLATE_SUN_BELOW = 8.6;
/** Your sky: the sky over home at deep night. */
export const DEEP_NIGHT_ALT = -30;

/** A plate is always clear, with no moon. */
const PLATE: Settings = { weather: "clear", clouds: 0, moon: false };

export const SKY_PRESETS = {
  /** Home's plate, the after-card, "Leave home by", the first-run plate: upper sky only. */
  plate: { ...PLATE, kind: "none", horizon: 1, deep: 0.7, field: 0.3, sunX: 0.5, twinkle: 6 },
  /** The after-card in a flow: a little quieter. */
  after: { ...PLATE, kind: "none", horizon: 1, deep: 0.7, field: 0.2, sunX: 0.5, twinkle: 0 },
  /** A trip's cover. The horizon is measured from the countdown that stands on the land (see `coverLand`). */
  cover: { ...PLATE, unit: 0.4, lift: 34, deep: 0.76, field: 0.3, sunX: 0.3, safe: 0.5, twinkle: 6 },
  /** An invitation: the evening of the main event. The ground is measured from the moon line (see `invitationGround`). */
  invitation: { ...PLATE, unit: 0.4, deep: 0.74, field: 0.3, sunX: 0.26, safe: 0, twinkle: 6 },
  /** The keepsake card: the real moon of the big night. */
  keepsake: { weather: "clear", clouds: 0, horizon: 0.86, unit: 0.48, lift: 30, safe: 0, deep: 0.76, sunX: 0.3, field: 0.34, moonX: 0.87, moonY: 0.13, moonScale: 1.5, twinkle: 0 },
  /** A clock: now, with weather. The horizon is measured from the words (16px under them). */
  clock: { horizon: 0.8, unit: 0.72, safe: 0.62, clouds: 2, cloudBand: [0.5, 1.05, 0.8, 0.94], words: 0.92, moonX: 0.86, field: 0.8, twinkle: 3 },
  /** "Right now in Orlando" on an invitation: the horizon sits 18px under the time. */
  now: { horizon: 0.84, unit: 0.5, safe: 0.56, clouds: 2, cloudBand: [0.6, 1, 0.45, 0.8], words: 0.93, sunX: 0.62, field: 1, twinkle: 4 },
  /** The 92px thumbnail of a plan. */
  thumbnail: { ...PLATE, horizon: 0.74, unit: 0.95, safe: 0, deep: 0.6, field: 0.2, twinkle: 0 },
  /** The 112 by 152 thumbnail on the family's page card. */
  pageThumbnail: { ...PLATE, horizon: 0.8, unit: 0.6, safe: 0, deep: 0.7, sunX: 0.3, field: 0.3, twinkle: 0 },
  /** A place picture: the place by day. */
  placePicture: { weather: "clear", horizon: 0.58, unit: 0.82, safe: 0, clouds: 0, sun: false, moon: false },
  /** A small sky behind an icon: nothing falls, and nothing but the colour of the sky is drawn. */
  small: { kind: "none", horizon: 1, deep: 1, clouds: 0, moon: false, sun: false, fall: false, twinkle: 0 },
  /** Your sky: the page. The horizon starts 224px up from the bottom, with 88px of flat ground for the last line. */
  yourSky: { ...PLATE, alt: DEEP_NIGHT_ALT, unit: 0.7, lift: 88, safe: 0, field: 0.3 },
  /** Your sky before the first trip is over. */
  yourSkyEmpty: { ...PLATE, alt: DEEP_NIGHT_ALT, horizon: 0.72, unit: 0.7, safe: 0, field: 0.3 },
  /** The Your sky strip on Home. */
  skyStrip: { ...PLATE, alt: DEEP_NIGHT_ALT, horizon: 0.86, unit: 0.5, safe: 0, field: 0.5, twinkle: 0 },
} as const satisfies Record<string, Settings>;

export type SkyPresetName = keyof typeof SKY_PRESETS;

/** A clock on a warm coast keeps its sun and moon in the middle, between the palms. */
export function clockSettings(kind: HorizonKind): Settings {
  return kind === "palms" ? { ...SKY_PRESETS.clock, sunX: 0.5, moonX: 0.5 } : SKY_PRESETS.clock;
}

/** A cover's skyline needs more room than a shore does: a city is drawn larger and its horizon sits higher above the countdown. */
export function coverSettings(kind: HorizonKind): Settings & { landPad: number } {
  return kind === "city" ? { ...SKY_PRESETS.cover, unit: 0.62, sunX: 0.24, landPad: 26 } : { ...SKY_PRESETS.cover, landPad: 8 };
}

/** Sizes the horizons of the drawn screens are measured with, in px. */
export const SKY_MEASURES = {
  /** A clock's horizon sits this far under its words. */
  clockGap: 16,
  /** "Right now in …": this far under the time. */
  nowGap: 18,
  /** An invitation's horizon is this far above the flat ground the moon line stands on, and the ground is the moon line plus this pad. */
  invitationLandAbove: 79,
  invitationLiftPad: 11,
  /** Your sky: the horizon starts this far up from the bottom. */
  yourSkyLand: 224,
} as const;

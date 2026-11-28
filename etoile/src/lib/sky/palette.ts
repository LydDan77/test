// The sky's colours, by the sun's height (DESIGN.md section 8.2).
//
// The sky is blended between seven key skies per half day (night, deep dusk, dusk, sunset,
// golden hour, low sun, day), with separate sets for morning and evening. Stars appear as it
// darkens. Weather greys the colours toward slate, hides the sun or moon under heavy cloud and
// (for rain and snow) says that something is falling.
//
// Pure. The numbers are the reference generator's (design-final/sky.js), unchanged.

import { mix } from "./colour";

export type SkyPalette = {
  /** The sun's height in degrees this palette is for. */
  alt: number;
  /** The sky from overhead down to the horizon. */
  top: string;
  mid: string;
  low: string;
  hor: string;
  /** The light around the sun, and how strong it is (0 to 1). */
  glow: string;
  ga: number;
  /** Cloud colour and strength. */
  cloud: string;
  ca: number;
  /** The nearest land (far land fades toward `hor`). */
  land: string;
  /** How visible the stars are, 0 (day) to 1 (night). */
  stars: number;
  /** How much window light there is, 0 (day) to 1 (night). */
  lights: number;
};

const NIGHT: SkyPalette = { alt: -18, top: "#050919", mid: "#0A1130", low: "#15214F", hor: "#28387A", glow: "#2B3A78", ga: 0, cloud: "#26315F", ca: 0.38, land: "#040616", stars: 1, lights: 1 };
const DAY: SkyPalette = { alt: 34, top: "#1557B8", mid: "#2877D2", low: "#7DBAEE", hor: "#D3EAFA", glow: "#FFFFFF", ga: 0.38, cloud: "#FFFFFF", ca: 0.92, land: "#1B4648", stars: 0, lights: 0 };

/** The key skies, darkest first, for the evening half of the day and for the morning half. */
export const SKY_KEYS: { readonly pm: readonly SkyPalette[]; readonly am: readonly SkyPalette[] } = {
  pm: [
    NIGHT,
    { alt: -9, top: "#090E2C", mid: "#151B4E", low: "#3A2A69", hor: "#8F4763", glow: "#D9654F", ga: 0.38, cloud: "#43366F", ca: 0.5, land: "#06081E", stars: 0.8, lights: 1 },
    { alt: -4, top: "#151F5A", mid: "#39327F", low: "#A04F78", hor: "#F0874F", glow: "#FF9650", ga: 0.6, cloud: "#B9627E", ca: 0.7, land: "#0C0D2A", stars: 0.32, lights: 0.95 },
    { alt: 0, top: "#213C89", mid: "#5754A0", low: "#D77877", hor: "#FFB562", glow: "#FFC670", ga: 0.85, cloud: "#F09B86", ca: 0.82, land: "#141333", stars: 0.05, lights: 0.65 },
    { alt: 6, top: "#2052A6", mid: "#5786C8", low: "#ECB088", hor: "#FFD79C", glow: "#FFE0A4", ga: 0.8, cloud: "#FFD5B4", ca: 0.86, land: "#1C2444", stars: 0, lights: 0.2 },
    { alt: 15, top: "#1A5AB6", mid: "#377DD0", low: "#A3CAEE", hor: "#F2E2C6", glow: "#FFF0CC", ga: 0.6, cloud: "#FFFFFF", ca: 0.88, land: "#1C3A4E", stars: 0, lights: 0 },
    DAY,
  ],
  am: [
    NIGHT,
    { alt: -9, top: "#080D2A", mid: "#12194A", low: "#2A2C6C", hor: "#6A4A8A", glow: "#C0789E", ga: 0.34, cloud: "#3A3874", ca: 0.5, land: "#05081C", stars: 0.82, lights: 1 },
    { alt: -4, top: "#182764", mid: "#414593", low: "#B777A4", hor: "#F6A78A", glow: "#FFB29C", ga: 0.6, cloud: "#D189A4", ca: 0.72, land: "#0D0F2E", stars: 0.3, lights: 0.9 },
    { alt: 0, top: "#274896", mid: "#6878BC", low: "#EA9E9E", hor: "#FFC98C", glow: "#FFD79C", ga: 0.85, cloud: "#F6B3A6", ca: 0.82, land: "#17183A", stars: 0.04, lights: 0.5 },
    { alt: 6, top: "#215AAE", mid: "#5387CC", low: "#F0C8A6", hor: "#FFE4BC", glow: "#FFEBC4", ga: 0.78, cloud: "#FFE4D0", ca: 0.86, land: "#1E2E4C", stars: 0, lights: 0.1 },
    { alt: 15, top: "#1A5AB6", mid: "#377DD0", low: "#A6CEF0", hor: "#ECEFE2", glow: "#FFF4D8", ga: 0.55, cloud: "#FFFFFF", ca: 0.88, land: "#1C3C4E", stars: 0, lights: 0 },
    DAY,
  ],
};

const COLOURS = ["top", "mid", "low", "hor", "glow", "cloud", "land"] as const;
const NUMBERS = ["ga", "ca", "stars", "lights"] as const;

/**
 * The clear sky for a sun `alt` degrees above the horizon, in the morning or the evening.
 * At or below -18 degrees it is full night; at or above 34 it is full day.
 */
export function palette(alt: number, morning: boolean): SkyPalette {
  const keys = SKY_KEYS[morning ? "am" : "pm"];
  if (alt <= keys[0].alt) return keys[0];
  if (alt >= keys[keys.length - 1].alt) return keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (alt >= a.alt && alt <= b.alt) {
      const t = (alt - a.alt) / (b.alt - a.alt);
      const p = { alt } as SkyPalette;
      for (const k of COLOURS) p[k] = mix(a[k], b[k], t);
      for (const k of NUMBERS) p[k] = a[k] + (b[k] - a[k]) * t;
      return p;
    }
  }
  return keys[0];
}

/* ---------- weather ---------- */

/** The five kinds of weather a sky is drawn in. */
export type SkyWeather = "clear" | "partly" | "overcast" | "rain" | "snow";
export const SKY_WEATHERS: readonly SkyWeather[] = ["clear", "partly", "overcast", "rain", "snow"];

export type WeatherLook = {
  /** How much of the sky is cloud, 0 to 1. */
  cover: number;
  /** How far the colours move toward slate, 0 to 1. */
  grey: number;
  /** How much of the sun's disc shows, 0 to 1. */
  sun: number;
  /** Bands of cloud the weather itself lays down (before the width of the picture is counted). */
  bands: number | null;
  /** What is falling. */
  fall?: "rain" | "snow";
};

export const WEATHER: Readonly<Record<SkyWeather, WeatherLook>> = {
  clear: { cover: 0, grey: 0, sun: 1, bands: null },
  partly: { cover: 0.45, grey: 0.22, sun: 0.9, bands: 5 },
  overcast: { cover: 1, grey: 0.82, sun: 0, bands: 9 },
  rain: { cover: 1, grey: 0.9, sun: 0, bands: 9, fall: "rain" },
  snow: { cover: 0.95, grey: 0.8, sun: 0, bands: 8, fall: "snow" },
};

const SLATE = {
  day: { top: "#465470", mid: "#5C6984", low: "#8894AB", hor: "#B4BECE", cloud: "#C9D1DE", land: "#27344A" },
  night: { top: "#0A0E20", mid: "#141A32", low: "#222A46", hor: "#333C5C", cloud: "#2C3554", land: "#060814" },
} as const;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** A clear palette as it looks under this weather, with the sun `alt` degrees up. */
export function weathered(p: SkyPalette, wx: WeatherLook, alt: number): SkyPalette {
  if (!wx.grey) return p;
  const d = clamp((alt + 6) / 14, 0, 1);
  const q: SkyPalette = { ...p };
  for (const c of ["top", "mid", "low", "hor", "land"] as const) q[c] = mix(p[c], mix(SLATE.night[c], SLATE.day[c], d), wx.grey * (c === "land" ? 0.5 : 1));
  q.cloud = mix(p.cloud, mix(SLATE.night.cloud, SLATE.day.cloud, d), wx.grey);
  q.glow = mix(p.glow, q.hor, wx.grey * 0.7);
  q.ga = p.ga * (1 - wx.grey * 0.7);
  q.stars = p.stars * (1 - wx.cover);
  q.ca = Math.max(p.ca, 0.55);
  return q;
}

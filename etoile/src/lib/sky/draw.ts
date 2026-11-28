// Draws a real sky for any place and moment as SVG markup (DESIGN.md section 8.2).
// No images, no network, no canvas. Colour comes from the sun's height above the horizon;
// weather (clear, partly cloudy, overcast, rain, snow) greys it, covers the sun and adds what
// is falling.
//
//   const sky = drawSky({ id, width: 173, height: 172, lat, lon, at: now, kind: "pines", weather: "snow", ...SKY_PRESETS.clock });
//   sky.svg       one <svg>: put it behind the words
//   sky.falling   for rain and snow: one small tile of flakes or streaks, to stack twice in a layer that slides
//   sky.label     "The sky over Minneapolis, dusk"
//   sky.state     the facts it was drawn from (sun, moon, palette, the word band), for words and for tests
//
// Rules it keeps:
//  - The word line. Wherever `words` is set, the sky behind the words is never lighter than a
//    luminance of 0.112 before a quiet shade is laid over it; the bright band is squeezed into
//    the strip above the horizon. That is what keeps white words legible at every hour and in
//    every weather.
//  - Cost. One static SVG. At most eight stars twinkle. The falling layer is one small tile.
//
// Pure and deterministic: the same options give the same markup on a server and in a browser.
// The place's name is escaped. This is a port of render() in the reference generator
// (design-final/sky.js); draw.test.ts holds it to that file's own output.

import { rng } from "@/lib/constellation/rng";
import type { InstantInput } from "@/lib/time";
import { WORD_LUMINANCE, capLuminance, mix } from "./colour";
import { HORIZONS, house, type HorizonContext, type HorizonKind, type SkyExtras } from "./horizons";
import { WEATHER, palette, weathered, type SkyPalette, type SkyWeather, type WeatherLook } from "./palette";
import { moonIllumination, moonPhase, phaseWord, sunByClock, sunPosition } from "./sun";

export type SkyDrawOptions = {
  /** Unique within the page: gradients, masks and filters are named after it. */
  id: string;
  /** The box, in px. */
  width: number;
  height: number;

  /* ---- when and where: an instant at a place, or the sun's height given directly ---- */
  /** The moment. Needed for the moon's phase, and for the sun unless `alt` is given. */
  at?: InstantInput;
  lat?: number;
  lon?: number;
  /** For a place with no coordinates: the sun is taken from the clock in this zone. */
  tz?: string;
  /** The sun's height in degrees, given directly instead of working it out (Your sky: -30). */
  alt?: number;
  /** With `alt`: morning colours instead of evening ones. */
  morning?: boolean;
  /** The place's name, for the label a screen reader reads. */
  name?: string;

  /* ---- what is there ---- */
  /** The horizon. Default "lake". */
  kind?: HorizonKind;
  extras?: SkyExtras;
  /** Default "clear". Clocks only: plates, place pictures and Your sky are always clear. */
  weather?: SkyWeather;
  /** False to leave out what is falling (small skies). */
  fall?: boolean;
  /** Fixes the clouds, stars and skyline: the place's own number. */
  seed?: number;

  /* ---- where things sit ---- */
  /** Where the horizon sits, 0 to 1 of the height above `lift`. Default 0.74. */
  horizon?: number;
  /** How big the land is drawn. Default 0.62. */
  unit?: number;
  /** px of flat ground under the picture. */
  lift?: number;
  /** The top share of the sky that white words sit on (0.92 on a clock). Turns on the word line. */
  words?: number;
  /** The top share of a plate that is held at its deepest colour (0.7 to 0.76). */
  deep?: number;
  /** Strength of the quiet shade behind words. Default 0.2. */
  shade?: number;
  /** Share of the width, from the left, kept quiet for words. Default 0.6. */
  safe?: number;
  /** Where the sun sits across the picture, 0 to 1. */
  sunX?: number;
  /** The highest the sun rides, as a share of the horizon's height. Default 0.4. */
  ceiling?: number;
  moonX?: number;
  moonY?: number;
  moonScale?: number;
  /** [x0, x1, y0, y1] as shares of the width and of the horizon's height: where decorative cloud may sit. */
  cloudBand?: readonly [number, number, number, number];
  /** False to leave out the sun's disc and its glow. */
  sun?: boolean;
  /** False to leave out the moon. */
  moon?: boolean;
  /** How many decorative bands of cloud (0 on everything but a clock). Default 3. */
  clouds?: number;
  /** How many stars: 0.3 on plates (so the constellation is the brightest thing), 0.8 on clocks. Default 1. */
  field?: number;
  /**
   * How many of the stars may twinkle, 0 to 8. Default 8. A page with several skies shares the
   * cost: clocks take three each, and a picture that is drawn once and never looked after (a
   * thumbnail, a small sky, the keepsake) takes none. The picture is the same whatever this is.
   */
  twinkle?: number;
};

export type SkyState = {
  /** The sun's height in degrees and its direction (from south, west positive). */
  alt: number;
  az: number;
  morning: boolean;
  /** "night", "dusk", "sunset", "golden hour", "afternoon" … */
  phase: string;
  weather: SkyWeather;
  look: WeatherLook;
  /** The colours in force, weather included. */
  palette: SkyPalette;
  /** The sky's gradient, top to horizon, as [offset, colour]. */
  stops: [number, string][];
  /** Where the horizon is, in px from the top. */
  horizonY: number;
  /** The word band: the top share of the sky kept dark for white words, or null when there is none. */
  wordBand: { share: number; maxLuminance: number; shade: { colour: string; opacity: number } } | null;
  /** The box the sky was drawn for, in px. */
  width: number;
  height: number;
  /**
   * The sun's disc: where it is, and whether it shows (above the horizon, not under heavy cloud,
   * not turned off). `glow` is the light around it as it is drawn: its strength at the centre
   * and at 35% of its radius (0 when the glow is left out), where its centre is, and how far it reaches.
   */
  sun: { x: number; y: number; r: number; colour: string; visible: boolean; glow: { centre: number; mid: number; x: number; y: number; radius: number } };
  /** The moon: its real phase, and whether it shows (properly dark, not under heavy cloud, not turned off). */
  moon: { x: number; y: number; r: number; phase: number; illuminated: number; visible: boolean };
  /** How visible the stars are, 0 to 1, and how many are drawn. */
  stars: { visibility: number; count: number };
  /** Bands of cloud drawn. */
  clouds: number;
  /** What is falling, if anything is drawn falling. */
  falling: "rain" | "snow" | null;
};

export type SkyDrawing = {
  svg: string;
  /** One tile of rain or snow, the size of the picture. Stack it twice in a layer twice as tall and slide that layer down by half its height. */
  falling: { kind: "rain" | "snow"; tile: string } | null;
  label: string;
  state: SkyState;
};

const f = (n: number): number => Math.round(n * 10) / 10;
const f2 = (n: number): number => Math.round(n * 100) / 100;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The sun for these options: given directly, from coordinates, or (with no coordinates) from the clock. */
function sunFor(o: Pick<SkyDrawOptions, "alt" | "morning" | "at" | "lat" | "lon" | "tz">): { alt: number; az: number; morning: boolean } {
  if (o.alt != null) return { alt: o.alt, az: o.morning ? -60 : 60, morning: !!o.morning };
  if (o.at == null) throw new RangeError("drawSky: give `at` (with `lat` and `lon`, or `tz`), or `alt`");
  if (typeof o.lat === "number" && typeof o.lon === "number") {
    const pos = sunPosition(o.at, o.lat, o.lon);
    return { ...pos, morning: pos.az < 0 };
  }
  if (!o.tz) throw new RangeError("drawSky: a place needs coordinates or a time zone");
  const pos = sunByClock(o.at, o.tz);
  return { ...pos, morning: pos.az < 0 };
}

/** The gradient of the sky from the top of the picture down to the horizon. */
export function skyStops(p: SkyPalette, o: Pick<SkyDrawOptions, "words" | "deep">): [number, string][] {
  // `words`: white words sit in this top share of the sky, so it stays deep there and the
  // bright band is kept to the strip just above the horizon (which is how a real horizon looks)
  const deep = o.words || o.deep || 0;
  const wl = o.words ? WORD_LUMINANCE : 1;
  return deep
    ? [
        [0, capLuminance(p.top, wl)],
        [deep * 0.6, capLuminance(p.mid, wl)],
        [deep, capLuminance(mix(p.mid, p.low, 0.05), wl)],
        [deep + (1 - deep) * 0.4, mix(p.mid, p.low, 0.55)],
        [deep + (1 - deep) * 0.75, p.low],
        [1, p.hor],
      ]
    : [
        [0, p.top],
        [0.46, p.mid],
        [0.82, p.low],
        [1, p.hor],
      ];
}

/** Draws the sky. See the top of this file. */
export function drawSky(o: SkyDrawOptions): SkyDrawing {
  const w = o.width;
  const H = o.height;
  const seed = o.seed || 1;
  const r = rng(seed * 7919 + 13);
  const pos = sunFor(o);
  const morning = pos.morning;
  const weather: SkyWeather = o.weather && WEATHER[o.weather] ? o.weather : "clear";
  const wx = WEATHER[weather];
  const p = weathered(palette(pos.alt, morning), wx, pos.alt);
  const lift = o.lift || 0;
  const h = H - lift;
  const hy = h * (o.horizon || 0.74);
  const u = ((o.unit || 0.62) * Math.min(w, h * 1.25)) / 100;
  const id = o.id;
  const safe = o.safe == null ? 0.6 : o.safe; // fraction of width, from the left, kept quiet for words
  const label = "The sky over " + (o.name || "this place") + ", " + phaseWord(pos.alt, morning);
  let s = '<svg viewBox="0 0 ' + w + " " + H + '" width="100%" height="100%" preserveAspectRatio="xMidYMax slice" role="img" aria-label="' + esc(label) + '">';
  const stops = skyStops(p, o);
  s +=
    '<defs><linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1">' +
    stops.map((q) => '<stop offset="' + f2(q[0]) + '" stop-color="' + q[1] + '"/>').join("") +
    "</linearGradient>";
  // where the sun sits in the picture: always in the right-hand part, so words on the left stay clear
  let sunX = w * (0.76 + 0.1 * clamp(pos.az / 100, -1, 1));
  if (o.sunX != null) sunX = w * o.sunX;
  const ceil = hy * (o.ceiling == null ? 0.4 : o.ceiling);
  const sunY = hy - (clamp(pos.alt, -8, 50) / 50) * (hy - ceil);
  const gy = Math.min(sunY, hy + h * 0.02);
  s +=
    '<radialGradient id="' + id + 'r" gradientUnits="userSpaceOnUse" cx="' + f(sunX) + '" cy="' + f(gy) + '" r="' + f(Math.max(w, h) * 0.62) + '">' +
    '<stop offset="0" stop-color="' + p.glow + '" stop-opacity="' + f(p.ga) + '"/><stop offset="0.35" stop-color="' + p.glow + '" stop-opacity="' + f(p.ga * 0.42) + '"/><stop offset="1" stop-color="' + p.glow + '" stop-opacity="0"/></radialGradient>';
  s += '<filter id="' + id + 'b" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="' + f(u * 1.1) + '"/></filter>';
  s += '<clipPath id="' + id + 'c"><rect width="' + w + '" height="' + f(hy + 2) + '"/></clipPath></defs>';
  s += '<rect width="' + w + '" height="' + f(hy + 4) + '" fill="url(#' + id + 'g)"/>';

  // stars
  let starCount = 0;
  if (p.stars > 0.02) {
    const n = Math.round(((w * hy) / 300) * (o.field == null ? 1 : o.field));
    starCount = n;
    const twinkles = o.twinkle == null ? 8 : clamp(Math.round(o.twinkle), 0, 8);
    let st = "";
    for (let i = 0; i < n; i++) {
      const sx = r() * w;
      const sy = Math.pow(r(), 1.25) * hy * 0.9;
      const sr = 0.45 + r() * r() * 1.1;
      const so = (0.35 + r() * 0.65) * p.stars * (1 - (sy / hy) * 0.55);
      // every fifth of the first forty may twinkle. Its delay is drawn from the same run of
      // numbers whether or not it does, so turning twinkles down never changes the picture.
      const delay = i % 5 === 0 && i < 40 ? f(r() * 4) : null;
      st +=
        "<circle" + (delay !== null && i < 5 * twinkles ? ' class="twinkle" style="animation-delay:' + delay + 's"' : "") +
        ' cx="' + f(sx) + '" cy="' + f(sy) + '" r="' + f(sr * (0.7 + u * 0.22)) + '" opacity="' + f(so) + '"/>';
    }
    s += '<g fill="#FFFFFF">' + st + "</g>";
  }

  // the sun's light, and the sun
  const sunOn = o.sun !== false;
  if (sunOn) {
    if (o.words) {
      s +=
        '<defs><linearGradient id="' + id + 'q" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.12"/><stop offset="' + f2(o.words * 0.86) + '" stop-color="#fff" stop-opacity="0.16"/><stop offset="' + f2(Math.min(1, o.words + 0.06)) + '" stop-color="#fff" stop-opacity="1"/></linearGradient>' +
        '<mask id="' + id + 'w"><rect width="' + w + '" height="' + f(hy + 4) + '" fill="url(#' + id + 'q)"/></mask></defs>';
    }
    s += '<rect width="' + w + '" height="' + f(hy + 4) + '" fill="url(#' + id + 'r)"' + (o.words ? ' mask="url(#' + id + 'w)"' : "") + "/>";
  }
  const disc = Math.max(4.5, u * 3.3) * (pos.alt > 20 ? 0.82 : 1);
  const sunCol = pos.alt < 3 ? "#FFE3A8" : pos.alt < 12 ? "#FFF1CC" : "#FFFBEA";
  const sunVisible = pos.alt > -1.5 && sunOn && wx.sun > 0;
  if (sunVisible) {
    s +=
      '<g clip-path="url(#' + id + 'c)"><circle cx="' + f(sunX) + '" cy="' + f(sunY) + '" r="' + f(disc * 2.6) + '" fill="' + sunCol + '" opacity="0.2"/><circle cx="' + f(sunX) + '" cy="' + f(sunY) + '" r="' + f(disc * 1.6) + '" fill="' + sunCol + '" opacity="0.28"/>' +
      '<circle cx="' + f(sunX) + '" cy="' + f(sunY) + '" r="' + f(disc) + '" fill="' + sunCol + '"/></g>';
  }
  // the moon, in its real phase, once it is properly dark
  const mx = w * (o.moonX == null ? 0.8 : o.moonX);
  const my = hy * (o.moonY == null ? 0.44 : o.moonY);
  const mr = Math.max(4.6, u * 3.2) * (o.moonScale || 1);
  const ph = o.at == null ? 0.5 : moonPhase(o.at);
  const lit = moonIllumination(ph);
  const moonVisible = p.stars > 0.55 && o.moon !== false && wx.cover < 0.7 && o.at != null;
  if (moonVisible) {
    const off = (ph < 0.5 ? -1 : 1) * mr * 2 * lit;
    s +=
      '<circle cx="' + f(mx) + '" cy="' + f(my) + '" r="' + f(mr * 2.6) + '" fill="#C7D2FF" opacity="' + f(0.1 * p.stars) + '"/>' +
      '<g opacity="' + f(o.moonScale ? 1 : clamp((p.stars - 0.55) * 3, 0, 1)) + '"><mask id="' + id + 'm"><rect x="' + f(mx - mr * 2) + '" y="' + f(my - mr * 2) + '" width="' + f(mr * 4) + '" height="' + f(mr * 4) + '" fill="#fff"/>' +
      '<circle cx="' + f(mx + off) + '" cy="' + f(my - mr * 0.12) + '" r="' + f(mr * 1.02) + '" fill="' + (lit > 0.96 ? "#fff" : "#000") + '"/></mask>' +
      '<circle cx="' + f(mx) + '" cy="' + f(my) + '" r="' + f(mr) + '" fill="#F4F1E4" mask="url(#' + id + 'm)"/></g>';
  }

  // clouds: long soft bands, kept to the right and low so words stay readable
  let cn = o.clouds == null ? 3 : o.clouds;
  let cl = "";
  if (wx.bands) cn = Math.max(cn, Math.round(wx.bands * clamp(w / 180, 0.8, 2.2)));
  for (let k = 0; k < cn; k++) {
    let cx = w * lerp(safe + 0.05, 1.02, r());
    let cy = hy * lerp(0.42, 0.9, r());
    let cw = u * lerp(9, 22, r());
    let ch = u * lerp(1.1, 2.3, r());
    if (o.cloudBand) {
      cx = w * lerp(o.cloudBand[0], o.cloudBand[1], r());
      cy = hy * lerp(o.cloudBand[2], o.cloudBand[3], r());
    }
    // weather's own cloud stays in the band just above the horizon, below the words
    const lane = Math.max(0.9, (o.words || 0) + 0.015);
    if (wx.cover >= 0.9) {
      cx = w * lerp(-0.05, 1.05, r());
      cy = hy * lerp(lane, 1.01, r());
      cw = u * lerp(16, 34, r());
      ch = u * lerp(1.2, 2.2, r());
    } else if (wx.bands) {
      cx = w * lerp(0.4, 1.05, r());
      cy = hy * lerp(lane, 0.99, r());
      cw = u * lerp(10, 20, r());
      ch = u * lerp(1.1, 2, r());
    }
    cl +=
      '<ellipse cx="' + f(cx) + '" cy="' + f(cy) + '" rx="' + f(cw) + '" ry="' + f(ch) + '"/>' +
      '<ellipse cx="' + f(cx + cw * 0.3) + '" cy="' + f(cy - ch * 0.8) + '" rx="' + f(cw * 0.55) + '" ry="' + f(ch * 0.9) + '"/>' +
      '<ellipse cx="' + f(cx - cw * 0.35) + '" cy="' + f(cy + ch * 0.7) + '" rx="' + f(cw * 0.6) + '" ry="' + f(ch * 0.7) + '"/>';
  }
  if (cl) s += '<g fill="' + p.cloud + '" opacity="' + f(p.ca * (wx.cover >= 0.9 ? 0.5 : 0.8)) + '" filter="url(#' + id + 'b)" clip-path="url(#' + id + 'c)">' + cl + "</g>";
  // heavy cloud has dark undersides high up: texture that can only help white words
  if (wx.cover >= 0.9) {
    let dk = "";
    for (let j = 0; j < 4; j++) dk += '<ellipse cx="' + f(w * lerp(0, 1, r())) + '" cy="' + f(hy * lerp(0.08, 0.62, r())) + '" rx="' + f(w * lerp(0.3, 0.6, r())) + '" ry="' + f(hy * lerp(0.05, 0.11, r())) + '"/>';
    s += '<g fill="' + mix(p.top, "#05081A", 0.5) + '" opacity="0.3" filter="url(#' + id + 'b)">' + dk + "</g>";
  }
  // under heavy cloud the far shore fades into the air
  if (wx.cover >= 0.9) s += '<rect x="0" y="' + f(hy - u * 5.5) + '" width="' + w + '" height="' + f(u * 11.5) + '" fill="' + mix(p.hor, "#FFFFFF", pos.alt > 0 ? 0.35 : 0.05) + '" opacity="' + (wx.fall === "snow" ? 0.5 : 0.34) + '" filter="url(#' + id + 'b)"/>';

  // a quiet shade behind words
  const shade = o.shade || 0.2;
  if (o.words) {
    const shadeEnd = Math.min(1, o.words + 0.13);
    s +=
      '<defs><linearGradient id="' + id + 'k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#060A1E" stop-opacity="' + shade + '"/><stop offset="' + f2(o.words / shadeEnd) + '" stop-color="#060A1E" stop-opacity="' + shade + '"/><stop offset="1" stop-color="#060A1E" stop-opacity="0"/></linearGradient></defs>' +
      '<rect width="' + w + '" height="' + f(hy * shadeEnd) + '" fill="url(#' + id + 'k)"/>';
  }
  // the land
  const kind: HorizonKind = o.kind && HORIZONS[o.kind] ? o.kind : "lake";
  const ctx: HorizonContext = {
    id,
    w,
    h,
    hy,
    u,
    r,
    p,
    seed,
    alt: pos.alt,
    sunX,
    extras: o.extras,
    far: mix(p.land, mix(p.hor, p.low, 0.3), wx.fall === "snow" ? 0.78 : 0.6),
    mid: mix(p.land, p.hor, wx.fall === "snow" ? 0.46 : 0.3),
    near: p.land,
  };
  s += HORIZONS[kind](ctx);
  // A house for a get-together stands on the near bank of a warm coast (the horizon draws it there, between the palms).
  // On any other land it stands on the ground at the foot of the picture. (Not in the reference, which only drew the coast.)
  if (o.extras && o.extras.house && kind !== "palms" && kind !== "none" && kind !== "city") {
    s += house(ctx, w * (o.extras.houseX || 0.62), h - (lift ? 0 : u * 1.5), u * 1.7 * (o.extras.house === true ? 1 : o.extras.house));
  }
  if (lift) s += '<rect x="0" y="' + f(h - 0.5) + '" width="' + w + '" height="' + f(lift + 1) + '" fill="' + (kind === "city" ? mix(mix(p.mid, p.top, 0.4), p.land, 0.35) : p.land) + '"/>';
  s += "</svg>";

  const falling = fallingTile(o, wx, w, H, seed);
  return {
    svg: s,
    falling,
    label,
    state: {
      alt: pos.alt,
      az: pos.az,
      morning,
      phase: phaseWord(pos.alt, morning),
      weather,
      look: wx,
      palette: p,
      stops,
      horizonY: hy,
      wordBand: o.words ? { share: o.words, maxLuminance: WORD_LUMINANCE, shade: { colour: "#060A1E", opacity: shade } } : null,
      width: w,
      height: H,
      sun: { x: sunX, y: sunY, r: disc, colour: sunCol, visible: sunVisible, glow: { centre: sunOn ? f(p.ga) : 0, mid: sunOn ? f(p.ga * 0.42) : 0, x: sunX, y: gy, radius: Math.max(w, h) * 0.62 } },
      moon: { x: mx, y: my, r: mr, phase: ph, illuminated: lit, visible: moonVisible },
      stars: { visibility: p.stars, count: starCount },
      clouds: cn,
      falling: falling ? falling.kind : null,
    },
  };
}

/* what is falling: one small tile of flakes or streaks, stacked twice in a layer that slides down by its own height.
   Only the layer's transform animates, so the browser moves a picture it has already painted.
   It is drawn at part strength over the words (the top of the pane) and at full strength over the land. */
function fallingTile(o: SkyDrawOptions, wx: WeatherLook, w: number, h: number, seed: number): SkyDrawing["falling"] {
  if (!wx.fall || o.fall === false) return null;
  const r = rng(seed * 4409 + 31);
  const n = Math.round((w * h) / (wx.fall === "snow" ? 620 : 420));
  let d = "";
  for (let i = 0; i < n; i++) {
    const x = r() * w;
    const y = r() * h;
    if (wx.fall === "snow") d += '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(0.6 + r() * r() * 1.5) + '" opacity="' + f2(0.45 + r() * 0.5) + '"/>';
    else {
      const len = 7 + r() * 8;
      d += '<path d="M' + f(x) + "," + f(y) + "l" + f(-len * 0.2) + "," + f(len) + '" opacity="' + f2(0.25 + r() * 0.3) + '"/>';
    }
  }
  const tile =
    '<svg viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" aria-hidden="true"><g ' +
    (wx.fall === "snow" ? 'fill="#FFFFFF"' : 'fill="none" stroke="#DCE6F5" stroke-width="1" stroke-linecap="round"') + ">" + d + "</g></svg>";
  return { kind: wx.fall, tile };
}

/**
 * On a clock the horizon is measured from the words, not from the box: it sits `gap` px (16)
 * below the last line of the words, and the sun and moon ride in that strip, so neither can
 * ever sit behind a word however tall the clock grows (a long city name, a tag that drops to
 * its own line, larger text).
 *
 * `wordsBottom` is where the words end, in px from the top of the sky; `height` is the sky's.
 */
export function horizonUnderWords(wordsBottom: number, height: number, options: { gap?: number; lift?: number } = {}): { horizon: number; ceiling: number; moonY: number } {
  const hy = wordsBottom + (options.gap == null ? 16 : options.gap);
  return { horizon: Math.min(0.94, hy / Math.max(1, height - (options.lift || 0))), ceiling: (hy - 12) / hy, moonY: (hy - 9) / hy };
}

/**
 * A cover is a flow of words over a picture, so its ground is measured from the words that
 * stand on it, in px up from the bottom edge: `land` is how much of the picture lies below the
 * horizon; `lift` the flat ground at the very bottom. Returns the `horizon` to draw with.
 */
export function horizonFromLand(height: number, land: number, lift = 0): number {
  return Math.max(0.3, (height - land) / Math.max(1, height - lift));
}

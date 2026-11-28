// Horizons: what stands at and below the horizon of a sky, by kind of place
// (DESIGN.md section 8.2). Plain silhouettes, drawn as SVG markup. No images.
//
//   palms      a warm coast: a lake or bay, a far shore, palms on the near bank
//   pines      a northern lake with pine shores
//   lake       a plain lake: far trees, reeds
//   city       a city seen across the water: far towers, nearer towers, lit windows after dark
//   mountains  mountains with snow on top
//   desert     mesas and a saguaro
//   snow       white hills, blue shadows, a few pines
//   plains     open country: long low swells, a windbreak, one tree            (added in the app)
//   none       upper sky only (plates that carry a figure, small skies)
//
// Each takes a context and returns markup for everything at and below the horizon. Pure: the
// same context draws the same land. The first eight are a port of the reference generator
// (design-final/sky.js); draw.test.ts holds them to its output.

import { mix } from "./colour";
import type { SkyPalette } from "./palette";
import { rng } from "@/lib/constellation/rng";

export const HORIZON_KINDS = ["none", "palms", "pines", "lake", "city", "mountains", "desert", "snow", "plains"] as const;
export type HorizonKind = (typeof HORIZON_KINDS)[number];

/** A skyline drawn by name. */
export type Landmark = "london" | "tokyo" | "austin";

export type SkyExtras = {
  /** A known skyline (cities only). */
  landmark?: Landmark;
  /** A house on the near bank: true, or a size multiplier. For a get-together, and for a stay that is a house. */
  house?: boolean | number;
  /** Where the house stands, 0 to 1 across the picture. */
  houseX?: number;
  /** String lights between the palms. */
  lights?: boolean;
};

export type HorizonContext = {
  /** Unique within the page: gradients are named after it. */
  id: string;
  w: number;
  /** Height above the flat ground (`lift`). */
  h: number;
  /** The horizon's y. */
  hy: number;
  /** The unit everything on the land is sized by. */
  u: number;
  /** The sky's own run of random numbers: every draw takes the next ones. */
  r: () => number;
  p: SkyPalette;
  seed: number;
  alt: number;
  sunX: number;
  extras?: SkyExtras;
  /** Far land, middle land and the nearest land. */
  far: string;
  mid: string;
  near: string;
  /** Set by the city: where the waterfront is. */
  quay?: number;
};

const RAD = Math.PI / 180;
const f = (n: number): number => Math.round(n * 10) / 10;
const f2 = (n: number): number => Math.round(n * 100) / 100;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/* ---------- small drawing kit ---------- */

/** A soft rolling line of land, closed down to `bottom`. */
function ridge(r: () => number, w: number, y: number, amp: number, bottom: number, waves?: number): string {
  const a = r() * 6.28;
  const b = r() * 6.28;
  const c = r() * 6.28;
  const k = waves || 1;
  let d = "M0," + f(bottom);
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const v = Math.sin(a + t * 3.1 * k) * 0.55 + Math.sin(b + t * 7.3 * k) * 0.3 + Math.sin(c + t * 13.7 * k) * 0.15;
    d += "L" + f(t * w) + "," + f(y - amp * (0.5 + 0.5 * v));
  }
  return d + "L" + f(w) + "," + f(bottom) + "Z";
}

/** The same rolling line as a function of x, for standing things on it. */
function ridgeY(r: () => number, w: number, y: number, amp: number, waves?: number): (x: number) => number {
  const a = r() * 6.28;
  const b = r() * 6.28;
  const c = r() * 6.28;
  const k = waves || 1;
  return (x) => {
    const t = x / w;
    const v = Math.sin(a + t * 3.1 * k) * 0.55 + Math.sin(b + t * 7.3 * k) * 0.3 + Math.sin(c + t * 13.7 * k) * 0.15;
    return y - amp * (0.5 + 0.5 * v);
  };
}

function pine(x: number, base: number, h: number): string {
  const wd = h * 0.46;
  return (
    "M" + f(x) + "," + f(base - h) +
    "L" + f(x + wd * 0.24) + "," + f(base - h * 0.62) + "L" + f(x + wd * 0.13) + "," + f(base - h * 0.62) +
    "L" + f(x + wd * 0.38) + "," + f(base - h * 0.3) + "L" + f(x + wd * 0.2) + "," + f(base - h * 0.3) +
    "L" + f(x + wd * 0.5) + "," + f(base + 1) + "L" + f(x - wd * 0.5) + "," + f(base + 1) +
    "L" + f(x - wd * 0.2) + "," + f(base - h * 0.3) + "L" + f(x - wd * 0.38) + "," + f(base - h * 0.3) +
    "L" + f(x - wd * 0.13) + "," + f(base - h * 0.62) + "L" + f(x - wd * 0.24) + "," + f(base - h * 0.62) + "Z"
  );
}

function pines(r: () => number, x0: number, x1: number, yAt: (x: number) => number, hMin: number, hMax: number, gap: number): string {
  let d = "";
  let x = x0;
  while (x < x1) {
    const h = lerp(hMin, hMax, r());
    d += pine(x, yAt(x) + 1, h);
    x += gap * (0.55 + r() * 0.9);
  }
  return d;
}

function palm(x: number, base: number, h: number, lean: number, fill: string): string {
  const cx = x + lean;
  const cy = base - h;
  const tw = Math.max(1.3, h * 0.05);
  const s =
    '<path d="M' + f(x) + "," + f(base + 2) + "Q" + f(x + lean * 0.15) + "," + f(base - h * 0.55) + " " + f(cx) + "," + f(cy) +
    '" fill="none" stroke="' + fill + '" stroke-width="' + f(tw) + '" stroke-linecap="round"/>';
  const L = h * 0.5;
  let d = "";
  const fronds: [number, number][] = [[-176, 1], [-152, 1.05], [-128, 0.95], [-104, 0.8], [-76, 0.82], [-52, 0.98], [-28, 1.05], [-4, 1], [24, 0.7], [156, 0.7]];
  for (const fr of fronds) {
    const a = fr[0] * RAD;
    const len = L * fr[1];
    const droop = len * 0.5 * Math.pow(Math.abs(Math.cos(a)), 1.6);
    const tx = cx + Math.cos(a) * len;
    const ty = cy + Math.sin(a) * len * 0.75 + droop;
    const mx = cx + Math.cos(a) * len * 0.52;
    const my = cy + Math.sin(a) * len * 0.62 - len * 0.2;
    d +=
      "M" + f(cx) + "," + f(cy) + "Q" + f(mx) + "," + f(my) + " " + f(tx) + "," + f(ty) +
      "Q" + f(mx + Math.cos(a) * len * 0.04) + "," + f(my + len * 0.26) + " " + f(cx) + "," + f(cy + len * 0.07) + "Z";
  }
  return s + '<path d="' + d + '" fill="' + fill + '"/>';
}

type Block = [number, number, number, number];

/** A row of plain buildings. */
function blocks(r: () => number, x0: number, x1: number, base: number, hMin: number, hMax: number, wMin: number, wMax: number, gapChance?: number): { d: string; list: Block[] } {
  let d = "";
  const list: Block[] = [];
  let x = x0;
  while (x < x1) {
    const bw = lerp(wMin, wMax, r());
    const bh = lerp(hMin, hMax, Math.pow(r(), 1.5));
    if (r() < (gapChance || 0)) {
      x += bw * 0.5;
      continue;
    }
    d += "M" + f(x) + "," + f(base + 2) + "V" + f(base - bh) + "H" + f(x + bw) + "V" + f(base + 2) + "Z";
    if (r() < 0.3) {
      // a setback on top
      const sw = bw * 0.55;
      const sh = bh * 0.14;
      d += "M" + f(x + (bw - sw) / 2) + "," + f(base - bh) + "v" + f(-sh) + "h" + f(sw) + "v" + f(sh) + "Z";
      if (r() < 0.5) d += "M" + f(x + bw / 2 - 0.4) + "," + f(base - bh - sh) + "v" + f(-bh * 0.18) + "h0.8v" + f(bh * 0.18) + "Z";
    }
    list.push([x, base - bh, bw, bh]);
    x += bw + (r() < 0.25 ? r() * wMin * 0.6 : 0);
  }
  return { d, list };
}

function windows(r: () => number, list: Block[], u: number, colour: string, strength: number): string {
  if (strength <= 0.05) return "";
  let d = "";
  const step = Math.max(2.4, u * 2.6);
  const sz = Math.max(0.9, u * 0.95);
  for (const b of list) {
    for (let y = b[1] + step * 0.8; y < b[1] + b[3] - step * 0.5; y += step) {
      for (let x = b[0] + step * 0.55; x < b[0] + b[2] - sz; x += step) {
        if (r() < 0.42) d += "M" + f(x) + "," + f(y) + "h" + f(sz) + "v" + f(sz * 1.15) + "h" + f(-sz) + "Z";
      }
    }
  }
  return '<path d="' + d + '" fill="' + colour + '" opacity="' + f(strength * 0.9) + '"/>';
}

/* ---------- water ---------- */

function water(c: HorizonContext, y: number, opts?: { glintX?: number; ripples?: number; lights?: number[] }): string {
  const p = c.p;
  const o = opts || {};
  const id = c.id + "a";
  const top = mix(mix(p.hor, p.low, 0.35), p.land, 0.1);
  const bot = mix(mix(p.mid, p.top, 0.4), p.land, 0.35);
  let s = '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + top + '"/><stop offset="1" stop-color="' + bot + '"/></linearGradient></defs>';
  s += '<rect x="0" y="' + f(y) + '" width="' + c.w + '" height="' + f(c.h - y) + '" fill="url(#' + id + ')"/>';
  // the sun or moon laid down on the water
  const gl = p.stars > 0.6 ? "#C9D4FF" : p.glow;
  const ga = p.stars > 0.6 ? 0.2 : clamp(p.ga + 0.1, 0, 0.9) * (c.alt > 22 ? 0.5 : 1) * clamp(1 + c.alt / 9, 0.3, 1);
  const gx = o.glintX == null ? c.sunX : o.glintX;
  let d = "";
  const rows = Math.max(5, Math.round((c.h - y) / (c.u * 2.1)));
  for (let i = 0; i < rows; i++) {
    const t = Math.pow((i + 0.5) / rows, 1.3);
    const yy = y + (c.h - y) * (0.03 + t * 0.94);
    const ww = c.u * (1.4 + t * 11) * (0.5 + c.r() * 0.9);
    const hh = Math.max(0.7, c.u * (0.2 + t * 0.34));
    const xx = gx + (c.r() - 0.5) * c.u * (0.5 + t * 10) - ww / 2;
    d += "M" + f(xx) + "," + f(yy) + "h" + f(ww) + "a" + f(hh / 2) + "," + f(hh / 2) + " 0 0 1 0," + f(hh) + "h" + f(-ww) + "a" + f(hh / 2) + "," + f(hh / 2) + " 0 0 1 0," + f(-hh) + "Z";
  }
  s += '<path d="' + d + '" fill="' + gl + '" opacity="' + f2(ga * 0.72) + '"/>';
  // lit windows laid down on the water
  if (o.lights && p.lights > 0.2) {
    let ld = "";
    for (const lx of o.lights) {
      const len = c.u * (3 + c.r() * 7);
      const lw = Math.max(0.8, c.u * 0.5);
      ld += "M" + f(lx) + "," + f(y + c.u * 0.3) + "v" + f(len) + "a" + f(lw / 2) + "," + f(lw / 2) + " 0 0 0 " + f(lw) + ",0v" + f(-len) + "Z";
    }
    s += '<path d="' + ld + '" fill="#FFD58A" opacity="' + f2(p.lights * 0.34) + '"/>';
  }
  // quiet ripples
  let rp = "";
  const n = o.ripples == null ? 7 : o.ripples;
  for (let j = 0; j < n; j++) {
    const ry = y + (c.h - y) * (0.12 + c.r() * 0.8);
    const rw = c.u * (4 + c.r() * 10);
    const rx = c.r() * c.w;
    rp += "M" + f(rx) + "," + f(ry) + "h" + f(rw);
  }
  s += '<path d="' + rp + '" stroke="' + mix(p.hor, "#FFFFFF", 0.3) + '" stroke-width="' + f(Math.max(0.6, c.u * 0.18)) + '" stroke-linecap="round" opacity="0.28" fill="none"/>';
  return s;
}

/* ---------- landmarks, kept to plain shapes ---------- */

function fuji(c: HorizonContext): string {
  const u = c.u;
  const x = c.w * 0.3;
  const y = c.hy + u * 2;
  const w = u * 36;
  const h = u * 15.5;
  const body = mix(c.far, c.p.low, 0.35);
  const d =
    "M" + f(x - w / 2) + "," + f(y) + "Q" + f(x - w * 0.2) + "," + f(y - h * 0.5) + " " + f(x - w * 0.07) + "," + f(y - h) + "H" + f(x + w * 0.07) +
    "Q" + f(x + w * 0.2) + "," + f(y - h * 0.5) + " " + f(x + w / 2) + "," + f(y) + "Z";
  const capY = y - h * 0.66;
  const cap =
    "M" + f(x - w * 0.07) + "," + f(y - h) + "H" + f(x + w * 0.07) + "L" + f(x + w * 0.165) + "," + f(capY) +
    "l" + f(-w * 0.05) + "," + f(-u * 1.2) + "l" + f(-w * 0.055) + "," + f(u * 1.6) + "l" + f(-w * 0.06) + "," + f(-u * 1.9) +
    "l" + f(-w * 0.055) + "," + f(u * 1.7) + "l" + f(-w * 0.05) + "," + f(-u * 1.4) + "L" + f(x - w * 0.165) + "," + f(capY) + "Z";
  return '<path d="' + d + '" fill="' + body + '"/><path d="' + cap + '" fill="' + mix(body, "#FFFFFF", 0.7) + '"/>';
}

function tokyoTower(c: HorizonContext): string {
  const u = c.u;
  const x = c.w * 0.66;
  const base = c.quay as number;
  const h = u * 22;
  const w = u * 5.8;
  let d =
    "M" + f(x - w / 2) + "," + f(base) + "Q" + f(x - w * 0.14) + "," + f(base - h * 0.4) + " " + f(x - w * 0.045) + "," + f(base - h * 0.84) + "V" + f(base - h) + "h" + f(w * 0.09) + "V" + f(base - h * 0.84) +
    "Q" + f(x + w * 0.14) + "," + f(base - h * 0.4) + " " + f(x + w / 2) + "," + f(base) + "H" + f(x + w * 0.24) + "Q" + f(x) + "," + f(base - h * 0.2) + " " + f(x - w * 0.24) + "," + f(base) + "Z";
  d += "M" + f(x - w * 0.24) + "," + f(base - h * 0.34) + "h" + f(w * 0.48) + "v" + f(u * 1.3) + "h" + f(-w * 0.48) + "Z";
  d += "M" + f(x - w * 0.12) + "," + f(base - h * 0.63) + "h" + f(w * 0.24) + "v" + f(u * 0.9) + "h" + f(-w * 0.24) + "Z";
  const lit = c.p.lights > 0.3;
  const col = lit ? mix(c.near, "#FF8A4C", 0.6) : mix(c.near, "#E0593A", 0.38);
  return '<path d="' + d + '" fill="' + col + '"/>' + (lit ? '<circle cx="' + f(x) + '" cy="' + f(base - h) + '" r="' + f(u * 0.5) + '" fill="#FFD9A0"/>' : "");
}

function london(c: HorizonContext): string {
  const u = c.u;
  const base = c.quay as number;
  let s = "";
  const col = c.near;
  // the clock tower
  const x = c.w * 0.3;
  const tw = u * 2.6;
  const th = u * 17;
  const d =
    "M" + f(x - tw / 2) + "," + f(base + 2) + "V" + f(base - th) + "h" + f(-u * 0.35) + "v" + f(-u * 3.6) + "h" + f(u * 0.35) +
    "L" + f(x) + "," + f(base - th - u * 8.5) + "L" + f(x + tw / 2) + "," + f(base - th - u * 3.6) + "h" + f(u * 0.35) + "v" + f(u * 3.6) + "h" + f(-u * 0.35) + "V" + f(base + 2) + "Z";
  s += '<path d="' + d + '" fill="' + col + '"/><circle cx="' + f(x) + '" cy="' + f(base - th - u * 1.8) + '" r="' + f(u * 1.05) + '" fill="' + (c.p.lights > 0.3 ? "#FFE6AE" : mix(col, c.p.hor, 0.6)) + '"/>';
  // the long hall beside it
  s += '<path d="M' + f(x + tw / 2) + "," + f(base + 2) + "v" + f(-u * 5.5) + "h" + f(u * 15) + "v" + f(-u * 4.5) + "l" + f(u * 1.1) + "," + f(-u * 2) + "l" + f(u * 1.1) + "," + f(u * 2) + "v" + f(u * 10) + 'Z" fill="' + col + '"/>';
  // the dome
  const dx = c.w * 0.74;
  const dr = u * 3.8;
  s +=
    '<path d="M' + f(dx - dr * 1.3) + "," + f(base + 2) + "v" + f(-u * 6) + "h" + f(dr * 0.3) + "a" + f(dr) + "," + f(dr * 1.12) + " 0 0 1 " + f(dr * 2) + ",0h" + f(dr * 0.3) + "v" + f(u * 6) +
    "Z M" + f(dx - u * 0.45) + "," + f(base - u * 6 - dr * 1.1) + "v" + f(-u * 2.8) + "h" + f(u * 0.9) + "v" + f(u * 2.8) + 'Z" fill="' + col + '"/>';
  // the wheel
  const ex = c.w * 0.54;
  const er = u * 5.6;
  const ey = base - er - u * 0.8;
  let sp = "";
  for (let i = 0; i < 12; i++) {
    const a = i * 30 * RAD;
    sp += "M" + f(ex) + "," + f(ey) + "L" + f(ex + Math.cos(a) * er) + "," + f(ey + Math.sin(a) * er);
  }
  s +=
    '<g fill="none" stroke="' + col + '" stroke-linecap="round"><circle cx="' + f(ex) + '" cy="' + f(ey) + '" r="' + f(er) + '" stroke-width="' + f(Math.max(0.9, u * 0.42)) + '"/><path d="' + sp + '" stroke-width="' + f(Math.max(0.4, u * 0.14)) + '"/>' +
    '<path d="M' + f(ex) + "," + f(ey) + "L" + f(ex - u * 2.4) + "," + f(base + 2) + "M" + f(ex) + "," + f(ey) + "L" + f(ex + u * 2.4) + "," + f(base + 2) + '" stroke-width="' + f(Math.max(0.8, u * 0.36)) + '"/></g>';
  return s;
}

function austin(c: HorizonContext): string {
  const u = c.u;
  const base = c.quay as number;
  const col = c.near;
  let s = "";
  // the capitol dome
  const x = c.w * 0.3;
  const r = u * 2.6;
  s +=
    '<path d="M' + f(x - r * 3) + "," + f(base + 2) + "v" + f(-u * 4.2) + "h" + f(r * 1.7) + "v" + f(-u * 3) + "h" + f(r * 0.3) + "a" + f(r) + "," + f(r * 1.25) + " 0 0 1 " + f(r * 2) + ",0h" + f(r * 0.3) + "v" + f(u * 3) + "h" + f(r * 1.7) + "v" + f(u * 4.2) +
    "Z M" + f(x - u * 0.4) + "," + f(base - u * 7.2 - r * 1.25) + "v" + f(-u * 2.6) + "h" + f(u * 0.8) + "v" + f(u * 2.6) + 'Z" fill="' + col + '"/>';
  // a tall tower with a pointed crown
  const tx = c.w * 0.66;
  const tw = u * 4.4;
  const th = u * 19;
  s +=
    '<path d="M' + f(tx - tw / 2) + "," + f(base + 2) + "V" + f(base - th) + "L" + f(tx - tw * 0.25) + "," + f(base - th - u * 3.2) + "L" + f(tx) + "," + f(base - th - u * 1.4) + "L" + f(tx + tw * 0.25) + "," + f(base - th - u * 3.2) +
    "L" + f(tx + tw / 2) + "," + f(base - th) + "V" + f(base + 2) + 'Z" fill="' + col + '"/>';
  s += windows(c.r, [[tx - tw / 2, base - th + u, tw, th]], u * 0.85, "#FFDFA0", c.p.lights);
  return s;
}

/** A plain house with lit windows after dark, standing on `base`. `s` is its unit. */
export function house(c: HorizonContext, x: number, base: number, s: number): string {
  const u = s;
  const col = c.near;
  const glow = c.p.lights > 0.25 ? "#FFD68A" : mix(c.near, c.p.hor, 0.5);
  let out =
    '<path d="M' + f(x - u * 7) + "," + f(base) + "v" + f(-u * 5) + "l" + f(u * 4.2) + "," + f(-u * 3.4) + "l" + f(u * 4.2) + "," + f(u * 3.4) + "h" + f(u * 6.4) + "v" + f(u * 5) +
    "Z M" + f(x + u * 0.4) + "," + f(base - u * 5) + "l" + f(u * 0.8) + "," + f(-u * 1.6) + "h" + f(u * 6.2) + "l" + f(u * 0.9) + "," + f(u * 1.6) +
    "Z M" + f(x + u * 4.6) + "," + f(base - u * 6.4) + "v" + f(-u * 1.8) + "h" + f(u * 1.2) + "v" + f(u * 1.8) + 'Z" fill="' + col + '"/>';
  let wn = "";
  const panes: [number, number, number, number][] = [[-5.1, -3.6, 1.5, 1.9], [-2.3, -3.6, 1.5, 1.9], [2.2, -3.4, 1.6, 1.7], [5, -3.4, 1.6, 1.7]];
  for (const q of panes) wn += "M" + f(x + u * q[0]) + "," + f(base + u * q[1]) + "h" + f(u * q[2]) + "v" + f(u * q[3]) + "h" + f(-u * q[2]) + "Z";
  out += '<path d="' + wn + '" fill="' + glow + '"/>';
  return out;
}

function stringLights(c: HorizonContext, x0: number, y0: number, x1: number, y1: number): string {
  const u = c.u;
  const sag = u * 7;
  const n = 11;
  let s = "";
  const d = "M" + f(x0) + "," + f(y0) + "Q" + f((x0 + x1) / 2) + "," + f((y0 + y1) / 2 + sag * 2) + " " + f(x1) + "," + f(y1);
  s += '<path d="' + d + '" fill="none" stroke="' + c.near + '" stroke-width="' + f(Math.max(0.5, u * 0.18)) + '"/>';
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const mt = 1 - t;
    const bx = mt * mt * x0 + 2 * mt * t * ((x0 + x1) / 2) + t * t * x1;
    const by = mt * mt * y0 + 2 * mt * t * ((y0 + y1) / 2 + sag * 2) + t * t * y1;
    s +=
      '<circle cx="' + f(bx) + '" cy="' + f(by + u * 0.5) + '" r="' + f(u * 1.5) + '" fill="#FFD27A" opacity="0.22"/><circle cx="' + f(bx) + '" cy="' + f(by + u * 0.5) + '" r="' + f(Math.max(0.9, u * 0.5)) + '" fill="#FFE9B8"/>';
  }
  return s;
}

/* ---------- the horizons ---------- */

export const HORIZONS: Readonly<Record<HorizonKind, (c: HorizonContext) => string>> = {
  /* only sky, for small tiles */
  none: () => "",

  /* Florida: a lake, a far shore, palms on the near bank */
  palms: (c) => {
    const u = c.u;
    let s = "";
    s += '<path d="' + ridge(c.r, c.w, c.hy, u * 2.2, c.hy + u * 2, 1.4) + '" fill="' + c.far + '"/>';
    s += water(c, c.hy + u * 0.6);
    // near bank rises on the right
    const bankY = (x: number) => {
      const t = x / c.w;
      return c.h - u * (1.5 + 10 * Math.pow(clamp((t - 0.38) / 0.62, 0, 1), 1.5)) - u * 0.8 * Math.sin(t * 9);
    };
    let d = "M0," + c.h;
    for (let i = 0; i <= 30; i++) {
      const x = (i / 30) * c.w;
      d += "L" + f(x) + "," + f(bankY(x));
    }
    d += "L" + c.w + "," + c.h + "Z";
    let trees = "";
    const palms: [number, number, number][] = [[0.64, 30, -5], [0.76, 40, 5], [0.9, 27, 7], [0.99, 36, -3]];
    for (const t of palms) trees += palm(c.w * t[0], bankY(c.w * t[0]), u * t[1] * (0.92 + c.r() * 0.16), u * t[2], c.near);
    if (c.extras && c.extras.house) {
      const hx = c.w * (c.extras.houseX || 0.5);
      s += house(c, hx, bankY(hx) + u * 0.6, u * 1.7 * (c.extras.house === true ? 1 : c.extras.house));
    }
    s += trees + '<path d="' + d + '" fill="' + c.near + '"/>';
    // grass tufts
    let g = "";
    for (let k = 0; k < 16; k++) {
      const gx = c.w * (0.62 + c.r() * 0.38);
      const gy = bankY(gx) + 1;
      g += "M" + f(gx) + "," + f(gy) + "l" + f((c.r() - 0.5) * u * 1.6) + "," + f(-u * (1.2 + c.r() * 1.8));
    }
    s += '<path d="' + g + '" stroke="' + c.near + '" stroke-width="' + f(Math.max(0.8, u * 0.28)) + '" stroke-linecap="round" fill="none"/>';
    if (c.extras && c.extras.lights) s += stringLights(c, c.w * 0.64 - u * 5, bankY(c.w * 0.64) - u * 27.5, c.w * 0.76 + u * 5, bankY(c.w * 0.76) - u * 38);
    return s;
  },

  /* Minnesota: a lake with pine shores */
  pines: (c) => {
    const u = c.u;
    let s = "";
    s += '<path d="' + ridge(c.r, c.w, c.hy, u * 5, c.h, 1) + '" fill="' + c.far + '"/>';
    const y1 = ridgeY(c.r, c.w, c.hy + u * 1.2, u * 2.4, 1.3);
    s += '<path d="' + pines(c.r, -u, c.w + u, y1, u * 3, u * 8.5, u * 3.1) + '" fill="' + c.mid + '"/>';
    s += '<path d="' + ridge(rng(c.seed + 5), c.w, c.hy + u * 1.4, u * 2.4, c.h, 1.3) + '" fill="' + c.mid + '"/>';
    s += water(c, c.hy + u * 2.6, { ripples: 5 });
    const y2 = (x: number) => {
      const t = x / c.w;
      return c.h - u * (1 + 9 * Math.pow(clamp((0.5 - t) / 0.5, 0, 1), 1.4));
    };
    let d = "M0," + c.h;
    for (let i = 0; i <= 24; i++) {
      const x = (i / 24) * c.w;
      d += "L" + f(x) + "," + f(y2(x));
    }
    d += "L" + c.w + "," + c.h + "Z";
    s += '<path d="' + pines(c.r, -u * 2, c.w * 0.44, y2, u * 13, u * 27, u * 6.2) + '" fill="' + c.near + '"/><path d="' + d + '" fill="' + c.near + '"/>';
    return s;
  },

  /* a plain lake: far trees, reeds */
  lake: (c) => {
    const u = c.u;
    let s = "";
    s += '<path d="' + ridge(c.r, c.w, c.hy, u * 3.2, c.hy + u * 2, 1.2) + '" fill="' + c.far + '"/>';
    s += '<path d="' + ridge(c.r, c.w, c.hy + u * 0.6, u * 1.6, c.hy + u * 2, 2.2) + '" fill="' + c.mid + '"/>';
    s += water(c, c.hy + u * 0.9);
    let g = "";
    for (let k = 0; k < 26; k++) {
      const gx = c.w * (c.r() < 0.5 ? c.r() * 0.3 : 0.74 + c.r() * 0.26);
      g += "M" + f(gx) + "," + c.h + "q" + f((c.r() - 0.5) * u * 2) + "," + f(-u * 4) + " " + f((c.r() - 0.5) * u * 4) + "," + f(-u * (5 + c.r() * 8));
    }
    s += '<path d="' + g + '" stroke="' + c.near + '" stroke-width="' + f(Math.max(0.9, u * 0.34)) + '" stroke-linecap="round" fill="none"/>';
    return s;
  },

  /* a city seen across the water: far towers, nearer towers, lit windows after dark */
  city: (c) => {
    const u = c.u;
    const p = c.p;
    let s = "";
    const mark = (c.extras && c.extras.landmark) || "";
    const quay = (c.quay = c.hy + u * 2.4);
    if (mark === "tokyo") s += fuji(c);
    const farB = blocks(c.r, -u, c.w + u, quay, u * 4, u * 11, u * 2.8, u * 5.8, 0.18);
    s += '<path d="' + farB.d + '" fill="' + c.far + '"/>';
    const midB = blocks(c.r, -u, c.w + u, quay, u * 3, u * (mark ? 9.5 : 16), u * 3.2, u * 6.8, 0.08);
    const body = mix(c.mid, c.near, 0.45);
    s += '<path d="' + midB.d + '" fill="' + body + '"/>';
    s += windows(c.r, midB.list, u, "#FFD58A", p.lights * 0.85);
    if (mark === "london") s += london(c);
    if (mark === "tokyo") s += tokyoTower(c);
    if (mark === "austin") s += austin(c);
    const lights: number[] = [];
    for (let i = 0; i < Math.round(c.w / (u * 9)); i++) lights.push(c.r() * c.w);
    s += water(c, quay, { ripples: 6, lights });
    s += '<rect x="0" y="' + f(quay - u * 0.5) + '" width="' + c.w + '" height="' + f(u * 1.1) + '" fill="' + c.near + '"/>';
    return s;
  },

  /* mountains with snow on top */
  mountains: (c) => {
    const u = c.u;
    let s = "";
    const range = (y: number, amp: number, fill: string, snow: string | null): string => {
      const pts: [number, number][] = [];
      let x = -u * 4;
      while (x < c.w + u * 8) {
        const ph = amp * (0.5 + c.r() * 0.5);
        pts.push([x, y - ph]);
        x += amp * (0.5 + c.r() * 0.6);
        pts.push([x, y - ph * (0.25 + c.r() * 0.3)]);
        x += amp * (0.35 + c.r() * 0.5);
      }
      let d = "M" + f(-u * 6) + "," + c.h;
      for (const q of pts) d += "L" + f(q[0]) + "," + f(q[1]);
      d += "L" + f(c.w + u * 10) + "," + c.h + "Z";
      let out = '<path d="' + d + '" fill="' + fill + '" stroke="' + fill + '" stroke-width="' + f(u * 0.6) + '" stroke-linejoin="round"/>';
      if (snow) {
        let sd = "";
        for (let i = 0; i < pts.length; i += 2) {
          const q = pts[i];
          const a = pts[i - 1] || [q[0] - amp * 0.6, y];
          const b = pts[i + 1] || [q[0] + amp * 0.6, y];
          const k = 0.34;
          const lx = lerp(q[0], a[0], k);
          const ly = lerp(q[1], a[1], k);
          const rx = lerp(q[0], b[0], k);
          const ry = lerp(q[1], b[1], k);
          sd +=
            "M" + f(q[0]) + "," + f(q[1]) + "L" + f(rx) + "," + f(ry) + "L" + f(lerp(q[0], rx, 0.55)) + "," + f(ry - u * 0.7) + "L" + f(q[0] + u * 0.3) + "," + f(lerp(ly, ry, 0.5) + u * 0.8) +
            "L" + f(lerp(q[0], lx, 0.5)) + "," + f(ly - u * 0.9) + "L" + f(lx) + "," + f(ly) + "Z";
        }
        out += '<path d="' + sd + '" fill="' + snow + '" stroke="' + snow + '" stroke-width="' + f(u * 0.5) + '" stroke-linejoin="round"/>';
      }
      return out;
    };
    s += range(c.hy + u * 5, u * 24, c.far, mix(c.far, "#FFFFFF", 0.72));
    s += range(c.hy + u * 9, u * 15, c.mid, null);
    const y3 = ridgeY(c.r, c.w, c.h - u * 2, u * 5, 1.2);
    s += '<path d="' + pines(c.r, -u, c.w + u, y3, u * 5, u * 10, u * 3) + '" fill="' + c.near + '"/>';
    s += '<path d="' + ridge(rng(c.seed + 9), c.w, c.h - u * 2, u * 5, c.h, 1.2) + '" fill="' + c.near + '"/>';
    return s;
  },

  /* desert: mesas and a saguaro */
  desert: (c) => {
    const u = c.u;
    let s = "";
    const mesa = (x: number, y: number, w: number, h: number, fill: string): string =>
      '<path d="M' + f(x - w * 0.7) + "," + f(y) + "L" + f(x - w * 0.52) + "," + f(y - h * 0.3) + "L" + f(x - w * 0.46) + "," + f(y - h * 0.34) + "L" + f(x - w * 0.42) + "," + f(y - h) + "H" + f(x + w * 0.4) +
      "L" + f(x + w * 0.45) + "," + f(y - h * 0.4) + "L" + f(x + w * 0.56) + "," + f(y - h * 0.32) + "L" + f(x + w * 0.74) + "," + f(y) + 'Z" fill="' + fill + '"/>';
    s += mesa(c.w * 0.2, c.hy + u * 2, u * 20, u * 11, c.far) + mesa(c.w * 0.5, c.hy + u * 2, u * 7, u * 14, c.far) + mesa(c.w * 0.86, c.hy + u * 2, u * 26, u * 8, c.far);
    s += '<path d="' + ridge(c.r, c.w, c.hy + u * 2.5, u * 2, c.h, 0.8) + '" fill="' + c.mid + '"/>';
    s += '<path d="' + ridge(c.r, c.w, c.h - u * 3, u * 4, c.h, 0.9) + '" fill="' + c.near + '"/>';
    const saguaro = (x: number, base: number, h: number): string => {
      const t = h * 0.13;
      return (
        '<path d="M' + f(x) + "," + f(base) + "V" + f(base - h) + "M" + f(x) + "," + f(base - h * 0.42) + "h" + f(-h * 0.24) + "v" + f(-h * 0.26) + "M" + f(x) + "," + f(base - h * 0.56) + "h" + f(h * 0.22) + "v" + f(-h * 0.2) +
        '" fill="none" stroke="' + c.near + '" stroke-width="' + f(t) + '" stroke-linecap="round" stroke-linejoin="round"/>'
      );
    };
    s += saguaro(c.w * 0.72, c.h - u * 3, u * 15) + saguaro(c.w * 0.84, c.h - u * 2, u * 9);
    return s;
  },

  /* snow: white hills, blue shadows, a few pines */
  snow: (c) => {
    const u = c.u;
    const p = c.p;
    let s = "";
    let white = mix("#FFFFFF", p.hor, 0.22 + (1 - clamp((c.alt + 6) / 20, 0, 1)) * 0.45);
    white = mix(white, p.land, (1 - clamp((c.alt + 10) / 16, 0, 1)) * 0.62);
    const shade = mix(white, p.mid, 0.3);
    s += '<path d="' + ridge(c.r, c.w, c.hy, u * 7, c.h, 0.9) + '" fill="' + mix(shade, p.low, 0.4) + '"/>';
    const y1 = ridgeY(c.r, c.w, c.hy + u * 3, u * 4, 1.1);
    s += '<path d="' + pines(c.r, -u, c.w + u, y1, u * 5, u * 11, u * 3.6) + '" fill="' + c.mid + '"/>';
    s += '<path d="' + ridge(rng(c.seed + 3), c.w, c.hy + u * 3, u * 4, c.h, 1.1) + '" fill="' + shade + '"/>';
    const y2 = ridgeY(c.r, c.w, c.h - u * 3, u * 6, 0.8);
    s += '<path d="' + pines(c.r, c.w * 0.03, c.w * 0.42, y2, u * 14, u * 26, u * 7) + '" fill="' + c.near + '"/>';
    s += '<path d="' + ridge(rng(c.seed + 4), c.w, c.h - u * 3, u * 6, c.h, 0.8) + '" fill="' + white + '"/>';
    return s;
  },

  /* open country: long low swells, a far windbreak of round trees, one tree on the near field, grass.
     Not in the reference generator: drawn in the app with the same kit, for places that are none of the others. */
  plains: (c) => {
    const u = c.u;
    let s = "";
    // the far swell, low and long
    s += '<path d="' + ridge(c.r, c.w, c.hy, u * 2.6, c.h, 0.7) + '" fill="' + c.far + '"/>';
    // a windbreak along the middle swell: a short row of round crowns, left of centre
    const yMid = ridgeY(rng(c.seed + 6), c.w, c.hy + u * 2.4, u * 2.2, 1);
    let row = "";
    let x = c.w * (0.06 + c.r() * 0.06);
    const end = c.w * (0.3 + c.r() * 0.08);
    while (x < end) {
      const cr = u * (2 + c.r() * 1.6);
      row += '<circle cx="' + f(x) + '" cy="' + f(yMid(x) - cr * 0.7) + '" r="' + f(cr) + '"/>';
      x += cr * (1.1 + c.r() * 0.7);
    }
    s += '<g fill="' + c.mid + '">' + row + "</g>";
    s += '<path d="' + ridge(rng(c.seed + 6), c.w, c.hy + u * 2.4, u * 2.2, c.h, 1) + '" fill="' + c.mid + '"/>';
    // the near field, and one tree standing on it
    const yNear = ridgeY(rng(c.seed + 8), c.w, c.h - u * 3, u * 4, 0.6);
    const tx = c.w * (0.74 + c.r() * 0.08);
    const base = yNear(tx);
    const th = u * (17 + c.r() * 4);
    const tw = Math.max(1.2, th * 0.07);
    s += '<path d="M' + f(tx) + "," + f(base + 2) + "V" + f(base - th * 0.62) + "M" + f(tx) + "," + f(base - th * 0.42) + "l" + f(th * 0.14) + "," + f(-th * 0.16) + '" fill="none" stroke="' + c.near + '" stroke-width="' + f(tw) + '" stroke-linecap="round"/>';
    const crown = th * 0.3;
    s +=
      '<g fill="' + c.near + '"><circle cx="' + f(tx) + '" cy="' + f(base - th * 0.76) + '" r="' + f(crown) + '"/><circle cx="' + f(tx - crown * 0.8) + '" cy="' + f(base - th * 0.62) + '" r="' + f(crown * 0.72) + '"/>' +
      '<circle cx="' + f(tx + crown * 0.85) + '" cy="' + f(base - th * 0.64) + '" r="' + f(crown * 0.68) + '"/></g>';
    s += '<path d="' + ridge(rng(c.seed + 8), c.w, c.h - u * 3, u * 4, c.h, 0.6) + '" fill="' + c.near + '"/>';
    // grass along the near field
    let g = "";
    for (let k = 0; k < 22; k++) {
      const gx = c.r() * c.w;
      const gy = yNear(gx) + 1;
      g += "M" + f(gx) + "," + f(gy) + "l" + f((c.r() - 0.5) * u * 1.4) + "," + f(-u * (1 + c.r() * 1.6));
    }
    s += '<path d="' + g + '" stroke="' + c.near + '" stroke-width="' + f(Math.max(0.8, u * 0.26)) + '" stroke-linecap="round" fill="none"/>';
    return s;
  },
};

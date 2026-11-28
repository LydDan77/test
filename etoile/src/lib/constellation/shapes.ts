// How each piece of a constellation is drawn: sizes, paths and colours worked out from a
// layout. Shared by the React component and by the plain SVG writer (./svg), so the two can
// never drift apart. Pure.

import { f1, f2, sparkle } from "./geometry";
import type { ConstellationLayout, PlacedLine, PlacedName, PlacedStar } from "./layout";

/** The colours of the sky's own light. They are the same in the light and the dark theme: a plate is always night. */
export const STAR_COLOURS = {
  /** A lit star, and its heart. */
  lit: "#FFE3A0",
  heart: "#FFFDF2",
  flare: "#FFF4D6",
  /** The ring around the star that needs you, and the gold tag. */
  gold: "#F4B942",
  /** The outline of the ringed star itself. */
  ringed: "#FFD98A",
  /** A hollow star's outline, a name, a dotted line. */
  white: "#FFFFFF",
  /** The night inside a hollow star. */
  hollowFill: "rgba(10,16,48,0.55)",
  /** A gold line, and the glow under it. */
  line: "#F8CE78",
  lineGlow: "#FFC860",
  /** Words on the gold tag. */
  onGold: "#0E1730",
  /** A tag that cannot be pressed. */
  glass: "rgba(6,10,30,0.56)",
  /** The caption under a figure. */
  caption: "#C9D0EA",
} as const;

/** The three gradients a figure uses, as [offset, colour, opacity] stops. Give each a unique id. */
export const STAR_GRADIENTS = {
  /** The soft halo behind a lit star. */
  halo: [
    [0, "#FFE7A8", 0.62],
    [0.32, "#FFD98A", 0.2],
    [1, "#FFD98A", 0],
  ],
  /** The body of the brightest star: a white heart and gold tips. */
  body: [
    [0, "#FFFFFF", 1],
    [0.3, "#FFF6DC", 1],
    [0.72, "#FFDE8E", 1],
    [1, "#F4B942", 1],
  ],
  /** The wider glow behind the brightest star. */
  glow: [
    [0, "#FFF1C9", 0.7],
    [0.22, "#FFDB8E", 0.32],
    [0.6, "#FFD27A", 0.08],
    [1, "#FFD27A", 0],
  ],
} as const satisfies Record<string, readonly (readonly [number, string, number])[]>;

export type StarShape =
  | { kind: "gone"; cx: number; cy: number; r: number }
  | {
      kind: "lit";
      cx: number;
      cy: number;
      /** The brightest star of the figure: a white heart, gold tips and a fine four-way flare. */
      lead: boolean;
      haloR: number;
      /** The four-way flare (lead star only). */
      flare: string | null;
      body: string;
      /** The small bright heart (stars drawn large enough to show one, except the lead). */
      heartR: number | null;
    }
  | {
      kind: "hollow";
      cx: number;
      cy: number;
      /** The ring that breathes (the star that is next). */
      ring: { r: number; width: number; width2: number } | null;
      body: string;
      stroke: string;
      strokeWidth: number;
    };

/** The shape of one star. `size` is layout.size. */
export function starShape(star: PlacedStar, size: number): StarShape {
  const { x, y, r } = star;
  if (star.state === "gone") return { kind: "gone", cx: f1(x), cy: f1(y), r: f1(Math.max(1, 1.4 * size)) };
  if (star.state === "lit") {
    const lead = star.lead;
    return {
      kind: "lit",
      cx: f1(x),
      cy: f1(y),
      lead,
      haloR: f1(r * (lead ? 4.4 : 3)),
      flare: lead ? sparkle(x, y, r * 0.15, 20, 0.5) + sparkle(x, y, r * 2.6, 0.058, 0.5) : null,
      body: sparkle(x, y, r * (lead ? 1.12 : 1), 1.28, 0.15),
      heartR: size > 0.6 && !lead ? f1(r * 0.24) : null,
    };
  }
  return {
    kind: "hollow",
    cx: f1(x),
    cy: f1(y),
    ring: star.state === "next" ? { r: f1(r * 1.9), width: f1(Math.max(1.2, 1.7 * size)), width2: f1(Math.max(1, 1.2 * size)) } : null,
    body: sparkle(x, y, r, 1.28, 0.15),
    stroke: star.state === "next" ? STAR_COLOURS.ringed : STAR_COLOURS.white,
    strokeWidth: f1(Math.max(1.1, 1.6 * size)),
  };
}

/** The ring that bursts outward from a star that has only just been lit. */
export function burstShape(star: PlacedStar, size: number): { cx: number; cy: number; r: number; width: number } {
  return { cx: f1(star.x), cy: f1(star.y), r: f1(star.r * 5.5), width: f1(1.6 * size) };
}

/** Stroke widths for the lines of a figure: the line itself, its glow, and (on a full-size figure) the haze under that. */
export function lineStrokes(layout: Pick<ConstellationLayout, "size" | "lineWidth">): { line: number; glow: number | null; haze: number | null; dotted: number; dotGap: number } {
  const { size, lineWidth } = layout;
  return {
    line: f1(lineWidth),
    // two strokes, the wider one fainter, so the light falls away instead of ending at an edge
    glow: size > 0.5 ? f1(lineWidth * 2.5) : null,
    haze: size > 0.9 ? f1(lineWidth * 4.8) : null,
    dotted: f1(Math.max(1, 1.4 * size)),
    dotGap: f1(Math.max(3.6, 5 * size)),
  };
}

/** A dotted line is fainter when it runs to a thing that was deleted. */
export function dottedOpacity(line: PlacedLine): number {
  return line.faint ? 0.3 : 0.66;
}

/** Where a name's pieces go, rounded as they are written. */
export function nameShape(name: PlacedName): {
  rect: { x: number; y: number; width: number; height: number; rx: number } | null;
  text: { x: number; y: number; fontSize: number };
  arrow: string | null;
} {
  return {
    rect: name.pill ? { x: f1(name.x), y: f1(name.y), width: f1(name.width), height: f1(name.height), rx: f1(name.height / 2) } : null,
    text: { x: f1(name.textX), y: f1(name.baseline), fontSize: f2(name.fontSize) },
    arrow: name.arrow ? `M${f1(name.arrow.x)},${f1(name.arrow.y)}l${f1(name.arrow.size)},${f1(name.arrow.size)}l${f1(-name.arrow.size)},${f1(name.arrow.size)}` : null,
  };
}

/* ---------- the two small stars allowed outside a sky, and the brand's own ---------- */

/**
 * The only two stars that ever appear outside a sky (DESIGN.md section 1, rule 1), on a 24 by
 * 24 grid. "next": the ringed star, beside the words "needs you". "lit": a lit star in its own
 * small disc of night (a toast, the "You're coming" button).
 */
export const GLYPH = {
  next: { ring: { cx: 12, cy: 12, r: 10.6, width: 1.8 }, star: sparkle(12, 12, 6.4, 1.22, 0.17), strokeWidth: 1.8 },
  lit: { disc: { cx: 12, cy: 12, r: 12 }, star: sparkle(12, 12, 8.4, 1.22, 0.17) },
} as const;

/**
 * The brand's four-pointed star with its three small companions, joined: the first
 * constellation, the one a brand-new account sees before it has a plan. On a 38.5 by 30 grid.
 */
export const BRAND_MARK = (() => {
  const big: [number, number, number] = [12, 16.5, 9.6];
  const small: [number, number, number][] = [
    [26.4, 6.2, 3.3],
    [34.4, 14.6, 2.7],
    [27.6, 25, 2.2],
  ];
  const pts: [number, number, number][] = [[big[0], big[1], 6.4], ...small.map((s): [number, number, number] => [s[0], s[1], s[2] * 1.75])];
  let lines = "";
  for (const [a, b] of [
    [0, 1],
    [1, 2],
    [2, 3],
  ]) {
    const A = pts[a];
    const B = pts[b];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const ux = (B[0] - A[0]) / len;
    const uy = (B[1] - A[1]) / len;
    lines += `M${(A[0] + ux * A[2]).toFixed(2)},${(A[1] + uy * A[2]).toFixed(2)}L${(B[0] - ux * B[2]).toFixed(2)},${(B[1] - uy * B[2]).toFixed(2)}`;
  }
  return {
    viewBox: "0 0 38.5 30",
    /** The view the large, lit version is drawn in: room for the flare and the halos. */
    litViewBox: "-5 -8 48.5 46",
    big: { cx: big[0], cy: big[1], r: big[2], path: sparkle(big[0], big[1], big[2], 1.3, 0.14) },
    small: small.map((s) => ({ cx: s[0], cy: s[1], r: s[2], path: sparkle(s[0], s[1], s[2], 1.22, 0.15) })),
    /** All four stars as one path. */
    stars: sparkle(big[0], big[1], big[2], 1.3, 0.14) + small.map((s) => sparkle(s[0], s[1], s[2], 1.22, 0.15)).join(""),
    /** The three lines that join them, stopping short of each star. */
    lines,
    /** The fine four-way flare of the large lit star. */
    flare: sparkle(big[0], big[1], 1.3, 13, 0.5) + sparkle(big[0], big[1], 17, 0.045, 0.5),
    /** Halo radii of the large lit version: the big star, then each small one. */
    halos: [{ cx: big[0], cy: big[1], r: 19 }, ...small.map((s) => ({ cx: s[0], cy: s[1], r: s[2] * 2.6 }))],
  };
})();

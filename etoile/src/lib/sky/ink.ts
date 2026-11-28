// Words over a sky: which ink is legible, and how legible (DESIGN.md sections 5 and 8.2).
//
// Words on a sky are white. That only works because of the word line: wherever words sit, the
// sky is never allowed to be lighter than a luminance of 0.112 before a quiet shade is laid
// over it, and the bright band (and the sun's glow) is squeezed into the strip above the
// horizon. This file works out, from the same numbers the sky is drawn with, what colour is
// behind any point of the picture and how well white (or, on a bright sky with no word line,
// night ink) reads against it.
//
// It follows the drawing layer by layer: the gradient, the sun's glow as the word mask lets it
// through, and the quiet shade. It leaves out what is small or kept away from words by where
// it is placed: stars, the sun's disc and the moon (they ride in the strip under the words),
// and cloud (kept to the right of the words and low).
//
// Pure. A picture's real pixels can also be measured in a browser; this is the arithmetic that
// must hold before any pixel is drawn.

import { contrast, layer } from "./colour";
import type { SkyState } from "./draw";

export const INK_ON_SKY = "#FFFFFF";
export const INK_NIGHT = "#0E1730";

/** A part of the picture that words sit on, in px: [x0, y0, x1, y1]. */
export type WordRegion = readonly [number, number, number, number];

export type SkyInk = {
  /** The colour to write with over this sky: white wherever there is a word line. */
  ink: string;
  /** The lowest contrast of that ink against the sky behind the words. Text needs 4.5. */
  contrast: number;
};

/** A value along a run of [offset, value] stops, as an SVG gradient gives it. */
function along(stops: readonly (readonly [number, number])[], t: number): number {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, va] = stops[i];
    const [b, vb] = stops[i + 1];
    if (t <= b) return b === a ? vb : va + ((vb - va) * (t - a)) / (b - a);
  }
  return stops[stops.length - 1][1];
}

/** The colour of the sky at a point of the picture (px from its top left), above the horizon, once every layer is laid on. */
export function behindAt(state: SkyState, x: number, y: number): string {
  const hy = state.horizonY;
  // the gradient fills a box 4px taller than the horizon is high
  const t = Math.max(0, Math.min(1, y / (hy + 4)));
  const stops = state.stops;
  let colour = stops[stops.length - 1][1];
  if (t <= stops[0][0]) colour = stops[0][1];
  else {
    for (let i = 0; i < stops.length - 1; i++) {
      const [a, ca] = stops[i];
      const [b, cb] = stops[i + 1];
      if (t <= b) {
        colour = b === a ? cb : layer(ca, cb, (t - a) / (b - a));
        break;
      }
    }
  }
  const band = state.wordBand;
  const glow = state.sun.glow;
  if (glow.centre > 0) {
    const d = Math.hypot(x - glow.x, y - glow.y) / glow.radius;
    const strength = along(
      [
        [0, glow.centre],
        [0.35, glow.mid],
        [1, 0],
      ],
      d,
    );
    // inside the word band the glow is let through at 12% to 16%; it comes up to full strength only in the strip above the horizon
    const through = band
      ? along(
          [
            [0, 0.12],
            [Math.round(band.share * 0.86 * 100) / 100, 0.16],
            [Math.round(Math.min(1, band.share + 0.06) * 100) / 100, 1],
          ],
          t,
        )
      : 1;
    colour = layer(colour, state.palette.glow, strength * through);
  }
  if (band) {
    const end = Math.min(1, band.share + 0.13);
    const shade = along(
      [
        [0, band.shade.opacity],
        [Math.round((band.share / end) * 100) / 100, band.shade.opacity],
        [1, 0],
      ],
      y / (hy * end),
    );
    colour = layer(colour, band.shade.colour, shade);
  }
  return colour;
}

/** The lowest contrast of `ink` against the sky anywhere in the given regions (sampled every few px). */
export function worstContrast(state: SkyState, ink: string, regions: readonly WordRegion[], step = 4): number {
  let worst = 21;
  for (const [x0, y0, x1, y1] of regions) {
    for (let y = y0; y <= y1 + 1e-9; y += Math.max(1, Math.min(step, y1 - y0 || 1))) {
      for (let x = x0; x <= x1 + 1e-9; x += Math.max(1, Math.min(step * 3, x1 - x0 || 1))) {
        worst = Math.min(worst, contrast(ink, behindAt(state, x, Math.min(y, y1))));
      }
      // always the far corner of each row
      worst = Math.min(worst, contrast(ink, behindAt(state, x1, Math.min(y, y1))));
    }
    worst = Math.min(worst, contrast(ink, behindAt(state, x0, y1)), contrast(ink, behindAt(state, x1, y1)));
  }
  return worst;
}

/**
 * Where the words of a clock sit, for a clock `width` px wide whose words end `gap` px above
 * the horizon (16): the place, who is there and the time (with AM or PM) across the top, and
 * the 24-hour time, at the left, on the last line.
 */
export function clockWordRegions(state: SkyState, options: { gap?: number; big?: boolean } = {}): WordRegion[] {
  const w = state.width;
  const end = state.horizonY - (options.gap ?? 16);
  const lastLine = options.big ? 28 : 22;
  const inset = options.big ? 20 : 14;
  return [
    // the place, who is there, the big time and AM or PM: nearly the whole width
    [inset, 8, w - 8, end - lastLine],
    // the 24-hour time: four digits at the left
    [inset, end - lastLine, inset + (options.big ? 64 : 48), end],
  ];
}

/**
 * The ink for words over a sky, and its worst contrast behind them.
 *
 * Give the regions the words sit on; left out, it is the whole sky above the word band's foot
 * (or above the horizon, with no word band).
 */
export function inkFor(state: SkyState, regions?: readonly WordRegion[]): SkyInk {
  const where = regions ?? [[0, 0, state.width, state.horizonY * (state.wordBand ? Math.min(state.wordBand.share * 0.86, 0.9) : 1)] as WordRegion];
  const white = worstContrast(state, INK_ON_SKY, where);
  // Where there is a word line the words are white, always. Elsewhere, whichever reads better.
  if (state.wordBand) return { ink: INK_ON_SKY, contrast: white };
  const night = worstContrast(state, INK_NIGHT, where);
  return white >= night ? { ink: INK_ON_SKY, contrast: white } : { ink: INK_NIGHT, contrast: night };
}

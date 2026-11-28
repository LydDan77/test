// Colour arithmetic for the sky: mixing, luminance and contrast (WCAG 2). Pure.

export type Rgb = [number, number, number];

/** "#1557B8" to [21, 87, 184]. */
export function hexToRgb(colour: string): Rgb {
  return [parseInt(colour.slice(1, 3), 16), parseInt(colour.slice(3, 5), 16), parseInt(colour.slice(5, 7), 16)];
}

/** [21, 87, 184] to "#1557b8" (lower case). Channels are clamped and rounded. */
export function rgbToHex(rgb: readonly number[]): string {
  return (
    "#" +
    rgb
      .map((n) => {
        const s = Math.round(Math.max(0, Math.min(255, n))).toString(16);
        return s.length < 2 ? "0" + s : s;
      })
      .join("")
  );
}

/** A colour `t` of the way from `a` to `b` (0 gives a, 1 gives b). */
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

/** `over` laid on `under` at `opacity` (0 to 1): what the eye sees through a translucent layer. */
export function layer(under: string, over: string, opacity: number): string {
  return mix(under, over, Math.max(0, Math.min(1, opacity)));
}

/** Relative luminance, 0 (black) to 1 (white). */
export function luminance(colour: string): number {
  const v = hexToRgb(colour).map((n) => {
    const c = n / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

/** WCAG contrast ratio between two colours, 1 to 21. Text needs 4.5; large type and shapes need 3. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The night the word line is darkened toward. */
export const WORD_NIGHT = "#0A1030";

/**
 * The word line: where white words sit, the sky is never allowed to get lighter than this.
 * 0.112 keeps white text at 6.5 to 1 or better before the quiet shade is laid over it.
 */
export const WORD_LUMINANCE = 0.112;

/** Darkens a colour toward night until it is no lighter than `max`. */
export function capLuminance(colour: string, max: number): string {
  let c = colour;
  let n = 0;
  while (luminance(c) > max && n++ < 40) c = mix(c, WORD_NIGHT, 0.07);
  return c;
}

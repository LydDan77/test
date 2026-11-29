// The keepsake as one picture: what "Send it to the family" sends (DESIGN.md section 7, "Your
// sky"; drawn in keepsake.png). 1080 by 1350: the <KeepsakeCard> at two and a half times.
//
//   const svg = keepsakeSvg({ place, night, seed, stars, name, where, facts: ["Nine of us.", "A full moon on Christmas Eve."], fonts });
//   new Response(svg, { headers: { "content-type": "image/svg+xml" } })
//
// It is the same composition as the card, written as one self-contained SVG so that it can
// leave the app: the brand, the kept figure with every name (only what was lit), the trip's
// name in the moment face, italic 400, place and dates, and one line of facts, on that place's
// sky on the evening of the main event under that night's real moon.
//
// Pure: a string from its input. The three typefaces travel inside the picture as data
// addresses (`fonts`), because a picture that is sent has nothing else to load them from;
// without them the names fall back to the reader's own serif and sans.
// A messaging app wants a PNG: draw this SVG on a canvas in the browser, or rasterise it on
// the way out. (The app has no rasteriser of its own: there are no image dependencies.)

import { BRAND } from "@/lib/brand";
import { PRESETS, constellationSvg, escapeXml, layoutConstellation, textWidth, type ConstellationLayout, type ConstellationStar } from "@/lib/constellation";
import { SKY_PRESETS, drawSky, placeOptions, type SkyPlace } from "@/lib/sky";
import type { InstantInput } from "@/lib/time";

export const KEEPSAKE_SIZE = { width: 1080, height: 1350 } as const;
/** The card it is drawn from: 432 by 540. */
const CARD = { width: 432, height: 540 } as const;

export type KeepsakeFonts = {
  /** Figtree, variable: names, place and dates, the line of facts. A `data:font/woff2;base64,…` address. */
  text?: string;
  /** Fraunces, upright: the brand's name. */
  moment?: string;
  /** Fraunces italic: the trip's name. */
  momentItalic?: string;
};

export type KeepsakeImage = {
  place: SkyPlace;
  /** The evening of the main event: firstNightAt(place, date, now). */
  night: InstantInput;
  seed: number;
  /** In slot order. Only lit stars are drawn: what is kept is who came. */
  stars: readonly ConstellationStar[];
  /** The trip's name. */
  name: string;
  /** "Orlando, Florida · Dec 19–27, 2026" */
  where: string;
  /** One line of facts: who ("Nine of us."), then one true thing from that sky. A small moon stands between two. */
  facts?: readonly string[];
  fonts?: KeepsakeFonts;
};

// the brand mark, as src/components/brand/mark.tsx draws it (viewBox 0 0 38.5 30)
const MARK_STARS =
  "M12,4.02Q13.34,14.75 21.6,16.5Q13.34,18.25 12,28.98Q10.66,18.25 2.4,16.5Q10.66,14.75 12,4.02Z" +
  "M26.4,2.17Q26.9,5.6 29.7,6.2Q26.9,6.8 26.4,10.23Q25.9,6.8 23.1,6.2Q25.9,5.6 26.4,2.17Z" +
  "M34.4,11.31Q34.81,14.11 37.1,14.6Q34.81,15.09 34.4,17.89Q33.99,15.09 31.7,14.6Q33.99,14.11 34.4,11.31Z" +
  "M27.6,22.32Q27.93,24.6 29.8,25Q27.93,25.4 27.6,27.68Q27.27,25.4 25.4,25Q27.27,24.6 27.6,22.32Z";
const MARK_LINES = "M17.21,12.78L21.70,9.56M30.38,10.38L31.14,11.18M31.81,18.55L29.71,21.78";

const iso = (at: InstantInput) => new Date(at instanceof Date ? at.getTime() : at).toISOString();
const face = (family: string, src: string | undefined, style: string) => (src ? `@font-face{font-family:"${family}";font-style:${style};font-weight:100 900;src:url(${src}) format("woff2")}` : "");
/** Strips the outer size of a generated <svg> and places it in the card. */
const placed = (svg: string, x: number, y: number, w: number, h: number) =>
  svg.replace(/^<svg ([^>]*)>/, (_whole, attributes: string) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" ${attributes.replace(/(^| )(?:width|height)="[^"]*"/g, "$1").replace(/\s+/g, " ").trim()}>`);

/**
 * Which top corner the moon stands in. It is drawn top right; when a star of the figure (or a
 * name) would lie under it there, and the other corner is clearer, it stands top left instead.
 * A star is never drawn over the moon. Returns the moon's place across the card, 0 to 1;
 * `top` is how far down the card the figure's box begins.
 */
export function moonCorner(layout: Pick<ConstellationLayout, "stars" | "names">, top: number): number {
  const preset = SKY_PRESETS.keepsake;
  // where the sky puts the moon: a share of the height above the horizon (see drawSky)
  const y = (CARD.height - preset.lift) * preset.horizon * preset.moonY;
  /** The moon and its halo, in the card's px. */
  const reach = 34;
  const clearance = (x: number) => {
    let nearest = Number.POSITIVE_INFINITY;
    for (const star of layout.stars) if (star.visible) nearest = Math.min(nearest, Math.hypot(star.x - x, star.y + top - y) - star.r);
    for (const word of layout.names) {
      const dx = Math.max(word.x - x, 0, x - (word.x + word.width));
      const dy = Math.max(word.y + top - y, 0, y - (word.y + top + word.height));
      nearest = Math.min(nearest, Math.hypot(dx, dy));
    }
    return nearest;
  };
  const right = clearance(CARD.width * preset.moonX);
  return right >= reach || right >= clearance(CARD.width * (1 - preset.moonX)) ? preset.moonX : 1 - preset.moonX;
}

export function keepsakeSvg({ place, night, seed, stars, name, where, facts = [], fonts = {} }: KeepsakeImage): string {
  const W = CARD.width;
  const figure = PRESETS.keepsake;
  const layout = layoutConstellation({ ...figure.options, links: undefined, width: figure.width, height: figure.height, seed, stars });
  const drawing = constellationSvg(layout, { id: "kf", label: `${name}, kept` });

  // the card's own flow, in its own px: the brand (22 down, a line of 25.6), the figure (222), then the words
  const top = 22 + 25.6;
  const sky = drawSky({ ...placeOptions(place), ...SKY_PRESETS.keepsake, moonX: moonCorner(layout, top), at: iso(night), id: "ks", width: W, height: CARD.height }).svg;
  const below = top + figure.height;
  // a long name is set smaller rather than cut: the card is 432 wide and the name gets 400 of it
  const nameSize = Math.min(28, Math.floor((400 / Math.max(1, name.length)) / 0.47));
  const shown = facts.filter(Boolean).slice(0, 2);
  // the line of facts, centred, with the small moon between two. Widths from the table of
  // Figtree's letters (its regular weight runs a little narrower than the 600 the table holds).
  const wide = (text: string) => textWidth(text, 15, 600) * 0.955;
  const [first, second] = shown;
  const moonGap = 6 + 15 + 6;
  const firstWidth = first ? wide(first) : 0;
  const lineWidth = firstWidth + (second ? moonGap + wide(second) : 0);
  const startX = (W - lineWidth) / 2;
  const moonX = startX + firstWidth + 6 + 7.5;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${KEEPSAKE_SIZE.width}" height="${KEEPSAKE_SIZE.height}" viewBox="0 0 ${W} ${CARD.height}" role="img" aria-label="${escapeXml(`${name}. ${where}. ${shown.join(" ")}`)}">` +
    `<style>${face("Figtree", fonts.text, "normal")}${face("Fraunces", fonts.moment, "normal")}${face("Fraunces", fonts.momentItalic, "italic")}` +
    `text{font-family:"Figtree",system-ui,sans-serif}.m{font-family:"Fraunces",Georgia,serif;font-variation-settings:"SOFT" 100,"WONK" 0;letter-spacing:-0.012em}</style>` +
    `<rect width="${W}" height="${CARD.height}" fill="#0B1130"/>` +
    placed(sky, 0, 0, W, CARD.height) +
    // the brand: the mark (23 by 18) and the name
    `<g transform="translate(178 28) scale(${(23 / 38.5).toFixed(4)})" fill="#F4B942"><path d="${MARK_LINES}" fill="none" stroke="#F4B942" stroke-width="0.95" stroke-linecap="round" opacity="0.7"/><path d="${MARK_STARS}"/></g>` +
    `<text class="m" x="208" y="43" font-size="18" font-weight="600" fill="#FFFFFF">${escapeXml(BRAND.name)}</text>` +
    placed(drawing, 0, top, figure.width, figure.height) +
    `<text class="m" x="${W / 2}" y="${(below + 24.6).toFixed(1)}" text-anchor="middle" font-size="${nameSize}" font-style="italic" font-weight="400" fill="#FFFFFF">${escapeXml(name)}</text>` +
    `<text x="${W / 2}" y="${(below + 54.4).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="600" fill="#FFFFFF">${escapeXml(where)}</text>` +
    (first
      ? `<text x="${second ? startX.toFixed(1) : W / 2}" y="${(below + 88.4).toFixed(1)}"${second ? "" : ' text-anchor="middle"'} font-size="15" fill="#C9D0EA">${escapeXml(first)}</text>` +
        (second
          ? `<g transform="translate(${(moonX - 7.5).toFixed(1)} ${(below + 76.4).toFixed(1)}) scale(0.9375)"><circle cx="8" cy="8" r="7" fill="#F4F1E4"/><circle cx="5.6" cy="6" r="1.5" fill="#D9D5C4"/><circle cx="10" cy="10.4" r="1.9" fill="#D9D5C4"/></g>` +
            `<text x="${(startX + firstWidth + moonGap).toFixed(1)}" y="${(below + 88.4).toFixed(1)}" font-size="15" fill="#C9D0EA">${escapeXml(second)}</text>`
          : "")
      : "") +
    `</svg>`
  );
}

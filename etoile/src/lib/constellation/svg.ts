// A constellation as one SVG string, for places with no React: the keepsake picture that is
// sent to the family, an e-mail, a test. The React component (components/sky/constellation)
// draws the same layout with the same shapes.
//
// Every name is escaped, so the string is safe to put in a page as it is.
// The markup matches the reference generator (design-final/stars.js) element for element;
// layout.test.ts compares the two.

import { f1, f2 } from "./geometry";
import type { ConstellationLayout, PlacedName } from "./layout";
import { STAR_COLOURS, STAR_GRADIENTS, burstShape, dottedOpacity, lineStrokes, nameShape, starShape } from "./shapes";

export type SvgOptions = {
  /** Unique within the page: the gradients are named after it. */
  id: string;
  /** One sentence naming what is lit and what is not. See describeConstellation(). */
  label?: string;
  /** True when something in the picture can be pressed: the picture is then a group, not an image. */
  interactive?: boolean;
  /** The whole picture as one link, lying under the tag (Home: the trip). */
  href?: string;
  hrefLabel?: string;
  /** Add the class that makes the figure draw itself in. */
  draw?: boolean;
};

export function escapeXml(value: unknown): string {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const stops = (list: readonly (readonly [number, string, number])[]) =>
  list.map(([offset, colour, opacity]) => `<stop offset="${offset}" stop-color="${colour}"${opacity === 1 ? "" : ` stop-opacity="${opacity}"`}/>`).join("");

/** The whole picture as markup. */
export function constellationSvg(layout: ConstellationLayout, options: SvgOptions): string {
  const { width: w, height: h, size } = layout;
  const id = options.id;
  const strokes = lineStrokes(layout);
  const interactive = !!options.interactive || !!options.href;
  let s = `<svg class="cs${options.draw ? " cs-draw" : ""}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="${interactive ? "group" : "img"}" aria-label="${escapeXml(options.label || "")}">`;
  s +=
    `<defs><radialGradient id="${id}h">${stops(STAR_GRADIENTS.halo)}</radialGradient>` +
    `<radialGradient id="${id}b">${stops(STAR_GRADIENTS.body)}</radialGradient>` +
    `<radialGradient id="${id}g">${stops(STAR_GRADIENTS.glow)}</radialGradient></defs>`;

  /* lines: the glow is two wider strokes underneath, the outer one fainter: no filter, so it costs nothing to paint */
  let glow = "";
  let haze = "";
  let lines = "";
  for (const line of layout.lines) {
    if (line.lit) {
      const p = line.parts[0];
      const at = `x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}"`;
      const cls = `cs-line${line.fresh ? " is-fresh" : ""}`;
      const timing = ` style="--len:${line.length};--at:${line.order}" stroke-dasharray="${line.length}"`;
      if (strokes.glow != null) {
        glow += `<line class="${cls}" ${at}${timing} stroke-width="${strokes.glow}"/>`;
        if (strokes.haze != null) haze += `<line class="${cls}" ${at}${timing} stroke-width="${strokes.haze}"/>`;
      }
      lines += `<line class="${cls}" ${at}${timing} stroke-width="${strokes.line}"/>`;
    } else {
      for (const p of line.parts) {
        lines += `<line class="cs-gap" x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}" stroke="${STAR_COLOURS.white}" stroke-width="${strokes.dotted}" stroke-dasharray="0.1 ${strokes.dotGap}" opacity="${dottedOpacity(line)}"/>`;
      }
    }
  }
  s +=
    `<g fill="none" stroke-linecap="round" class="cs-lines">` +
    (haze ? `<g stroke="${STAR_COLOURS.lineGlow}" opacity="0.08">${haze}</g>` : "") +
    `<g stroke="${STAR_COLOURS.lineGlow}" opacity="0.17">${glow}</g><g stroke="${STAR_COLOURS.line}" opacity="0.92">${lines}</g></g>`;

  const nameOf = new Map<number, PlacedName>(layout.names.map((name) => [name.star, name]));
  const linkOf = new Map(layout.links.map((link) => [link.star, link]));
  let plain = "";
  let linked = "";
  for (const star of layout.stars) {
    if (!star.visible) continue;
    const shape = starShape(star, size);
    let g = `<g class="cs-star is-${star.state}${star.fresh ? " is-fresh" : ""}${star.you ? " is-you" : ""}" data-star="${escapeXml(star.id || star.index)}" style="--at:${star.order}">`;
    if (shape.kind === "gone") g += `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" fill="${STAR_COLOURS.white}" opacity="0.5"/>`;
    else if (shape.kind === "lit") {
      g += `<circle class="cs-halo" cx="${shape.cx}" cy="${shape.cy}" r="${shape.haloR}" fill="url(#${id}${shape.lead ? "g" : "h"})"/>`;
      if (shape.flare) g += `<path d="${shape.flare}" fill="${STAR_COLOURS.flare}" opacity="0.62"/>`;
      g += `<path class="cs-body" d="${shape.body}" fill="${shape.lead ? `url(#${id}b)` : STAR_COLOURS.lit}"/>`;
      if (shape.heartR != null) g += `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.heartR}" fill="${STAR_COLOURS.heart}"/>`;
    } else {
      if (shape.ring) {
        g +=
          `<circle class="cs-pulse" cx="${shape.cx}" cy="${shape.cy}" r="${shape.ring.r}" fill="none" stroke="${STAR_COLOURS.gold}" stroke-width="${shape.ring.width}"/>` +
          `<circle class="cs-pulse cs-pulse-2" cx="${shape.cx}" cy="${shape.cy}" r="${shape.ring.r}" fill="none" stroke="${STAR_COLOURS.gold}" stroke-width="${shape.ring.width2}"/>`;
      }
      g += `<path class="cs-body" d="${shape.body}" fill="${STAR_COLOURS.hollowFill}" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}" stroke-linejoin="round"/>`;
    }
    g += "</g>";
    if (star.fresh) {
      const burst = burstShape(star, size);
      g += `<circle class="cs-burst is-fresh" cx="${burst.cx}" cy="${burst.cy}" r="${burst.r}" fill="none" stroke="${STAR_COLOURS.lit}" stroke-width="${burst.width}"/>`;
    }
    const name = nameOf.get(star.index);
    const label = name ? nameSvg(name) : "";
    const link = linkOf.get(star.index);
    // a star you can press: the star and its name are one link
    if (link) {
      const targets = link.targets.map((t) => `<rect class="cs-hit" x="${t.x}" y="${t.y}" width="${t.width}" height="${t.height}" rx="12" fill="#fff" fill-opacity="0"/>`).join("");
      linked += `<a class="cs-link" href="${escapeXml(link.href)}" aria-label="${escapeXml(link.label)}">${targets}${g}${label}</a>`;
    } else plain += g + label;
  }
  if (layout.caption) {
    const c = layout.caption;
    plain += `<text class="cs-caption" x="${c.x}" y="${c.y}" text-anchor="middle" font-size="${f2(c.fontSize)}" font-weight="600" fill="${STAR_COLOURS.caption}">${escapeXml(c.text)}</text>`;
  }
  // the whole picture as one link (Home: it opens the trip). It lies over the drawing and under the tag.
  const all = options.href
    ? `<a class="cs-link cs-all" href="${escapeXml(options.href)}" aria-label="${escapeXml(options.hrefLabel || "Open")}"><rect class="cs-hit" x="0" y="0" width="${w}" height="${h}" rx="16" fill="#fff" fill-opacity="0"/></a>`
    : "";
  s += `<g font-family="Figtree, system-ui, sans-serif">${plain}${all}${linked}</g></svg>`;
  return s;
}

function nameSvg(name: PlacedName): string {
  const shape = nameShape(name);
  let out = "";
  if (name.leader) {
    const l = name.leader;
    out += `<line class="cs-leader" x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="${l.gold ? STAR_COLOURS.gold : STAR_COLOURS.white}" stroke-width="1.2" stroke-linecap="round" opacity="0.8"/>`;
  }
  if (shape.rect) {
    const r = shape.rect;
    out +=
      `<g class="cs-name is-tag ${name.gold ? "is-gold" : "is-glass"}${name.you ? " is-you" : ""}"><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.rx}" fill="${name.gold ? STAR_COLOURS.gold : STAR_COLOURS.glass}"/>` +
      `<text x="${shape.text.x}" y="${shape.text.y}" font-size="${shape.text.fontSize}" font-weight="700" fill="${name.gold ? STAR_COLOURS.onGold : STAR_COLOURS.white}">${escapeXml(name.text)}</text>` +
      (shape.arrow ? `<path d="${shape.arrow}" fill="none" stroke="${STAR_COLOURS.onGold}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` : "") +
      `</g>`;
  } else {
    out += `<text class="cs-name is-${name.state}" x="${f1(name.x)}" y="${shape.text.y}" font-size="${shape.text.fontSize}" font-weight="600" fill="${STAR_COLOURS.white}" style="--at:${name.order}">${escapeXml(name.text)}</text>`;
  }
  return out;
}

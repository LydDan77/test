// The layout of a constellation (DESIGN.md section 8.1): from a seed and an ordered list of
// stars to where everything sits in a box of a given size.
//
//   const layout = layoutConstellation({ width: 330, height: 188, seed, stars, labels: "next", links: "tag" });
//   layout.stars     where each star is, how big, lit or hollow or ringed
//   layout.lines     gold between two lit stars, dotted to a hollow one; they stop short of the stars
//   layout.names     each name's seat (a plain name, the gold tag, or a guest's glass "You")
//   layout.links     what can be pressed, with targets at least 44px that never overlap
//   layout.report    the measured guarantees, for tests
//
// The rules it keeps:
//  - The figure is fitted to its box once, from its frame, and stays there. It is never moved
//    or made smaller to make room for a name. Lighting a star changes that star and its lines
//    and nothing else. Only the tag moves.
//  - A name never lies across a gold line, a star, another name or the edge. It never sits
//    nearer to another star than to its own, never within 8px of another star and never within
//    14px of the ring. A name with no clean seat is left off the picture.
//  - The gold tag is seated first: beside its star; further out on a fine leader line; in the
//    lane along the bottom or another edge; then the same again carrying the name alone.
//  - No two targets overlap, and nothing you can see lies inside another one's target.
//
// Pure and deterministic. No DOM, no measuring: text widths come from a table (./metrics).
// This is a port of renderOnce() in the reference generator (design-final/stars.js), split so
// that it returns the layout as data; layout.test.ts holds it to that file's own output.

import { figure, type Frame } from "./figure";
import { bounds, boxDist, boxHit, clamp, crosses, dist, distSeg, f1, segBox, type Box, type Point } from "./geometry";
import { clipName, textWidth } from "./metrics";

/**
 * What a star is showing.
 *  - "lit": a yes. The thing is settled, or the person is coming.
 *  - "hollow": not yet.
 *  - "next": hollow, with the ring: the one that needs you (or, on a guest's page, the guest's own).
 *  - "gone": a thing that was deleted. A faint point; its slot is kept so nothing else moves.
 */
export type StarState = "lit" | "hollow" | "next" | "gone";

/** How large a star is drawn: 1 the brightest (one per figure, drawn as starlight), 2, or 3 small. */
export type StarMagnitude = 1 | 2 | 3;

/** Which side of its star a name would rather sit on. */
export type SeatSide = "E" | "W" | "N" | "S" | "NE" | "NW" | "SE" | "SW";

export type ConstellationStar = {
  /** Stable for the thing or the person. */
  id: string;
  /** The plain word beside the star: "Car", "Groceries", "Megan". */
  name?: string;
  state: StarState;
  /** Belongs to the slot, not to what sits in it. Left out: 2, or 3 past the twelfth slot. */
  mag?: StarMagnitude;
  /** Where pressing the star goes (the thing's tool). Only hollow and ringed stars are ever links. */
  href?: string;
  /** The viewer's own star, on a page a guest sees. */
  you?: boolean;
  /**
   * What the plain list under the picture says for this star, in place of the word its state
   * would get: a person's answer ("coming", "can’t make it", "maybe", "no reply yet").
   * planPeopleStars() fills it in; a thing's star has none. Never drawn.
   */
  said?: string;
  /** Name this star whatever the label mode says. */
  show?: boolean;
  /** A side the name would rather sit on. */
  at?: SeatSide;
};

/**
 * Which names are drawn.
 *  - "next": only the tag (Home).
 *  - "left": what is still to do (a trip's cover).
 *  - "all": every name (a guest list, a keepsake).
 *  - "auto": every name up to twelve stars, then only the tag or the viewer's own.
 *  - "none": no names (thumbnails).
 */
export type LabelMode = "auto" | "all" | "left" | "next" | "none";

/**
 * What can be pressed.
 *  - "tag": only the gold tag and its ringed star (Home).
 *  - "named": the tag, and every hollow star that carries its name (a trip's cover).
 * Left out: nothing (an invitation, anything kept). A lit star is never a link.
 */
export type LinkMode = "tag" | "named";

export type ConstellationOptions = {
  /** The box, in px. */
  width: number;
  height: number;
  /** The plan's own number: the same plan always draws the same figure. See seedFromId(). */
  seed: number;
  /** In slot order. A deleted thing stays in the list as "gone". */
  stars: readonly ConstellationStar[];
  /** As stored by figureFrame(); without it the figure is fitted to its own stars. */
  frame?: Frame;
  labels?: LabelMode;
  /** 13 or 15. */
  labelSize?: number;
  /** The person's text size as a multiple of 16px. Names, tags and the caption grow with it. */
  em?: number;
  /** The words after the name of the star that is next ("needs you"); false for none. */
  nextWord?: string | false;
  /** The word on the viewer's own star, on a page a guest sees ("You"), in place of their name. */
  youWord?: string;
  links?: LinkMode;
  /** px a target may reach past the top and bottom edges of the picture (a cover: 14). */
  bleed?: number;
  /** True for a trip that is over: only lit stars are drawn. Nothing is ever kept hollow. */
  kept?: boolean;
  /** Line weight multiplier. */
  line?: number;
  /** [top, right, bottom, left] kept clear around the figure. */
  pad?: readonly [number, number, number, number];
  /** Star size multiplier (1 = a full plate; 0.4 = a thumbnail). */
  size?: number;
  /** False to stop stars stepping down in size as a plan grows past twelve. */
  autoSize?: boolean;
  /** The longest a typical line may be, in px, so three stars never sprawl. */
  maxLine?: number;
  /** 0..1: where the figure sits inside the frame when it does not fill it. */
  alignX?: number;
  alignY?: number;
  /** Boxes names must stay out of (words laid over the plate). */
  keepOut?: readonly Box[];
  /** One quiet line of words in the lane along the bottom (leave pad[2] at least 30 for it). */
  caption?: string;
  /** The id of a star that has only just been lit: it blooms and its lines draw in. */
  fresh?: string | null;
  /** Names longer than this are cut with an ellipsis. Default 18. */
  maxChars?: number;
};

export type PlacedStar = {
  id: string;
  /** Slot number. */
  index: number;
  x: number;
  y: number;
  /** Radius of the star's points. */
  r: number;
  mag: StarMagnitude;
  state: StarState;
  you: boolean;
  /** Drawn at all (a kept figure leaves out what was never lit). */
  visible: boolean;
  /** The brightest star of the figure, drawn as starlight. */
  lead: boolean;
  /** The beat on which it comes on when the figure draws itself (lit stars, in slot order). */
  order: number;
  fresh: boolean;
  name: string | null;
};

export type LineSegment = { x1: number; y1: number; x2: number; y2: number };

export type PlacedLine = {
  /** Slot numbers of its two stars. */
  a: number;
  b: number;
  /** Gold, between two lit stars; otherwise dotted. */
  lit: boolean;
  /** What is drawn: one piece when lit; a dotted line may be cut where a name lies over it. */
  parts: LineSegment[];
  /** Length in px between the two gaps (drives the draw-in). */
  length: number;
  /** The beat on which it draws in. */
  order: number;
  fresh: boolean;
  /** A dotted line to a deleted thing is fainter. */
  faint: boolean;
};

export type PlacedName = {
  /** Slot number of its star. */
  star: number;
  starId: string;
  /** What is written, already cut to length: "Car · needs you", "Groceries", "You". */
  text: string;
  /** A pill (the gold tag, or a guest's glass tag) or plain words. */
  pill: boolean;
  /** Gold: the tag is a link to the thing that needs you. A tag that cannot be pressed is glass. */
  gold: boolean;
  you: boolean;
  state: StarState;
  /** The seat: left edge, top edge, width and height of the words (or of the pill). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Where the text is drawn. */
  textX: number;
  baseline: number;
  fontSize: number;
  weight: 600 | 700;
  order: number;
  /** A fine line from the star to a tag that sits away from it. */
  leader: (LineSegment & { gold: boolean }) | null;
  /** The chevron at the end of the gold tag. */
  arrow: { x: number; y: number; size: number } | null;
};

export type PlacedLink = {
  star: number;
  starId: string;
  href: string;
  /** "Car, needs you" / "Groceries, not yet". */
  label: string;
  /** One box around the star, one around its name. At least 44px where the picture has room. */
  targets: { x: number; y: number; width: number; height: number; kind: "star" | "name" }[];
};

/** The measured guarantees of one picture. Tests hold thousands of pictures to these. */
export type LayoutReport = {
  /** The highest seat cost accepted: 300 or more would mean something touches. */
  worst: number;
  /** Names left off the picture (a tag left off counts three). */
  dropped: number;
  /** The tag had no seat at all: the ring alone marks the star. */
  tagOff: boolean;
  /** Plain names nearer another star than their own (must be 0). */
  foreign: number;
  /** Pairs of targets sharing any area (must be 0). */
  overlaps: number;
  /** Links whose whole target is under 44px in one direction. */
  tight: number;
  smallest: number;
  /** Names whose own strip of their link is under 44px tall. */
  thin: number;
  thinnest: number;
  /** Something you can see lying inside another link's target (must be 0). */
  stolen: number;
};

export type ConstellationLayout = {
  width: number;
  height: number;
  em: number;
  /** The star size multiplier in force (it steps down as a plan grows past twelve). */
  size: number;
  /** Stroke width of a gold line. */
  lineWidth: number;
  /** The frame the figure was fitted to, in figure units. */
  frame: Frame;
  /** px per figure unit, and where the figure's origin lands. */
  scale: number;
  origin: Point;
  stars: PlacedStar[];
  lines: PlacedLine[];
  names: PlacedName[];
  caption: { text: string; x: number; y: number; fontSize: number } | null;
  links: PlacedLink[];
  report: LayoutReport;
};

type HitBox = number[] & { star?: boolean; vis: readonly number[]; core: readonly number[] };

type P = { x: number; y: number; r: number; mag: StarMagnitude; st: ConstellationStar; i: number };
type Seat = { cost: number; b: Box; x: number; y: number; lead: boolean; line: boolean; near: boolean; over: boolean };

const EMPTY_REPORT: LayoutReport = { worst: 0, dropped: 0, tagOff: false, foreign: 0, overlaps: 0, tight: 0, smallest: 99, thin: 0, thinnest: 99, stolen: 0 };

/**
 * The lines that join a kept figure across its gaps (DESIGN.md section 15, "a kept figure with
 * someone missing can come apart"; finding D19). A guest who could not come is left out of the
 * kept picture along with their lines; if they sat in the middle, their neighbours are joined
 * by one line, so what is kept is still one figure and nobody's star stands alone.
 *
 * For each run of missing stars, the stars around it that are no longer joined by any path are
 * joined again: the shortest line first, and a line that would cross another, or run through a
 * star, only when there is no other way. No star moves; only lines are added, and as few as
 * make the figure whole (one fewer than the pieces a gap leaves).
 */
export function bridgesAcrossGaps<T extends Point & { r?: number }>(
  edges: readonly (readonly [number, number])[],
  points: readonly T[],
  isShown: (point: T) => boolean,
  drawn: readonly (readonly [number, number])[],
): [number, number][] {
  const n = points.length;
  const shownAt = points.map((point) => isShown(point));
  const piece = Array.from({ length: n }, (_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (piece[root] !== root) root = piece[root];
    while (piece[index] !== root) [piece[index], index] = [root, piece[index]];
    return root;
  };
  for (const [a, b] of drawn) piece[find(a)] = find(b);
  const next: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) {
    if (a < n && b < n) {
      next[a].push(b);
      next[b].push(a);
    }
  }

  const lines: (readonly [number, number])[] = [...drawn];
  const added: [number, number][] = [];
  const seen = new Set<number>();
  for (let start = 0; start < n; start++) {
    if (shownAt[start] || seen.has(start)) continue;
    // one run of missing stars, and the stars that stand around it
    const around = new Set<number>();
    const stack = [start];
    seen.add(start);
    while (stack.length > 0) {
      const at = stack.pop() as number;
      for (const other of next[at]) {
        if (shownAt[other]) around.add(other);
        else if (!seen.has(other)) {
          seen.add(other);
          stack.push(other);
        }
      }
    }
    const border = [...around].sort((a, b) => a - b);
    const pairs: { a: number; b: number; length: number; messy: boolean }[] = [];
    for (let i = 0; i < border.length; i++) {
      for (let j = i + 1; j < border.length; j++) {
        const a = border[i];
        const b = border[j];
        const crossing = lines.some(([c, d]) => c !== a && c !== b && d !== a && d !== b && crosses(points[a], points[b], points[c], points[d]));
        const through = points.some((point, index) => shownAt[index] && index !== a && index !== b && distSeg(point, points[a], points[b]) < (point.r ?? 6) * 1.6 + 3);
        pairs.push({ a, b, length: dist(points[a], points[b]), messy: crossing || through });
      }
    }
    pairs.sort((first, second) => Number(first.messy) - Number(second.messy) || first.length - second.length || first.a - second.a || first.b - second.b);
    for (const pair of pairs) {
      if (find(pair.a) === find(pair.b)) continue;
      piece[find(pair.a)] = find(pair.b);
      added.push([pair.a, pair.b]);
      lines.push([pair.a, pair.b]);
    }
  }
  return added;
}

/** Where everything in the picture sits. See the top of this file. */
export function layoutConstellation(o: ConstellationOptions): ConstellationLayout {
  const w = o.width;
  const h = o.height;
  const stars = o.stars;
  const n = stars.length;
  const em = o.em || 1;
  // stars step down in size as a plan grows, so a rich figure stays delicate
  const size = (o.size || 1) * (o.autoSize === false ? 1 : n > 28 ? 0.62 : n > 20 ? 0.7 : n > 12 ? 0.82 : 1);
  const pad = o.pad || [14, 14, 14, 14];
  const lw = Math.max(1.1, 1.9 * size * (o.line || 1));
  if (n === 0) {
    return { width: w, height: h, em, size, lineWidth: lw, frame: o.frame ?? [0, 0, 0, 0], scale: 1, origin: { x: w / 2, y: h / 2 }, stars: [], lines: [], names: [], caption: null, links: [], report: { ...EMPTY_REPORT } };
  }

  let worst = 0;
  let dropped = 0;
  let tagOff = false;
  let foreign = 0;
  const fig = figure(o.seed, n);
  const bb = o.frame || bounds(fig.pts);
  const x0 = bb[0];
  const y0 = bb[1];
  const x1 = bb[2];
  const y1 = bb[3];
  let mean = 0;
  for (const e of fig.edges) mean += dist(fig.pts[e[0]], fig.pts[e[1]]);
  mean = mean / Math.max(1, fig.edges.length) || 1;
  const bw = Math.max(x1 - x0, 0.01);
  const bh = Math.max(y1 - y0, 0.01);
  const fw = Math.max(20, w - pad[1] - pad[3]);
  const fh = Math.max(20, h - pad[0] - pad[2]);
  let sc = Math.min(fw / bw, fh / bh);
  if (o.maxLine) sc = Math.min(sc, o.maxLine / mean);
  const alignX = o.alignX == null ? 0.5 : o.alignX;
  const alignY = o.alignY == null ? 0.5 : o.alignY;
  let ox = pad[3] + (fw - bw * sc) * alignX - x0 * sc;
  let oy = pad[0] + (fh - bh * sc) * alignY - y0 * sc;
  if (n === 1) {
    ox = pad[3] + fw * alignX;
    oy = pad[0] + fh * alignY;
  }
  const PP: P[] = fig.pts.map((p, i) => {
    const st = stars[i];
    const mag: StarMagnitude = st.mag || (i >= 12 ? 3 : 2);
    return { x: ox + p.x * sc, y: oy + p.y * sc, r: (mag === 1 ? 9 : mag === 2 ? 6.8 : 5) * size * (st.state === "lit" ? 1 : 0.94), mag, st, i };
  });
  let cx = 0;
  let cy = 0;
  for (const p of PP) {
    cx += p.x / n;
    cy += p.y / n;
  }
  const middle = { x: cx, y: cy };
  const lit = (p: P) => p.st.state === "lit";
  // a kept figure shows only what was lit; a deleted thing is a faint point everywhere else
  const here = (p: P) => p.st.state !== "gone" && !(o.kept && p.st.state !== "lit");
  const shown = (p: P) => here(p) || (!o.kept && p.st.state === "gone");

  // the order stars come on: the order they were grown, lit ones first
  let step = 0;
  const when: Record<number, number> = {};
  for (const p of PP) if (lit(p)) when[p.i] = step++;

  const linkTag = o.links === "tag" || o.links === "named";
  const linkNamed = o.links === "named";
  const drawn: (readonly [number, number])[] = fig.edges.filter((e) => shown(PP[e[0]]) && shown(PP[e[1]]));
  // A kept figure leaves out what was never lit, and its lines with it. Where that would leave
  // the figure in pieces, the neighbours across the gap are joined, so it stays one figure.
  if (o.kept) drawn.push(...bridgesAcrossGaps(fig.edges, PP, shown, drawn));

  /* a caption: one quiet line of words in the lane along the bottom of the picture. A tag that has no clean seat
     beside its star may take the lane instead, and then the caption is left out. */
  let capBox: Box | null = null;
  let capTaken = false;
  const capPx = 13 * em;
  if (o.caption) {
    const cw = textWidth(o.caption, capPx, 600);
    capBox = [w / 2 - cw / 2 - 8, h - capPx - 12, w / 2 + cw / 2 + 8, h - 1];
  }

  /* names are seated first (so a star and its name can share one link), drawn last */
  const names: PlacedName[] = [];
  const nameOf: Record<number, PlacedName> = {};
  const seats: Record<number, Box> = {};
  const cuts: Box[] = [];
  let want = o.labels || "none";
  const px = (o.labelSize || 13) * em;
  const maxChars = o.maxChars || 18;
  if (want === "auto") want = n <= 12 ? "all" : "next";
  const isLink = (p: P) => !!p.st.href && here(p) && ((p.st.state === "next" && linkTag) || (p.st.state !== "lit" && linkNamed && !!seats[p.i]));
  if (want !== "none") {
    const placed: (Box | readonly number[])[] = (o.keepOut || []).slice();
    const list = PP.filter((p) => {
      if (!p.st.name || !here(p)) return false;
      return want === "all" || (want === "left" && p.st.state !== "lit") || (want === "next" && p.st.state === "next") || p.st.you || p.st.show;
    });
    // the star that is next chooses first; then stars furthest from the middle, so names fall to the outside of the figure
    list.sort((a, b) => Number(b.st.state === "next") - Number(a.st.state === "next") || Number(!!b.st.you) - Number(!!a.st.you) || dist(b, middle) - dist(a, middle));
    // a star and its glow
    const starBoxes: Box[] = PP.map((p) => {
      const q = p.r * 1.6 + 3;
      return [p.x - q, p.y - q, p.x + q, p.y + q];
    });
    const laneBoxes: Box[] = PP.map((p) => {
      const q = p.r * 1.3 + 2;
      return [p.x - q, p.y - q, p.x + q, p.y + q];
    });
    const ring = PP.filter((p) => p.st.state === "next" && here(p))[0];
    for (const p of list) {
      const st = p.st;
      const next = st.state === "next";
      const mine = !!st.you && !!o.youWord;
      const words = mine ? (o.youWord as string) : next && o.nextWord !== false ? o.nextWord || "needs you" : "";
      const pill = next || mine;
      const must = pill;
      const weight = pill ? 700 : 600;
      const th = pill ? 28 * em : px + 5;
      let text = "";
      let tw = 0;
      let best: Seat | null = null;
      // the gold tag is a link to the thing that needs you. A guest's own tag only names them, so it is glass and cannot be pressed.
      const gold = next && !mine && linkTag && !!st.href;
      const arrow = gold ? 15 * em : 0;
      // seat(words, far, edge): try the seats around the star (far > 1 = further out, on a leader line),
      // or, with edge, the seats along the frame's own edges. Keeps the cleanest seat found so far.
      const seat = (str: string, farArg?: number, edge?: boolean, loose?: boolean) => {
        const width = textWidth(str, px, weight) + (pill ? 22 * em + arrow : 0);
        const far = farArg || 1;
        const gap = (p.r + (pill ? p.r * 1.1 + 6 : p.mag === 1 && st.state === "lit" ? p.r * 0.7 + 8 : 6)) * far;
        const lead = !loose && (far > 1 || !!edge);
        const ey = clamp(p.y - th / 2, 3, h - th - 3);
        const ex = clamp(p.x - width / 2, 4, w - width - 4);
        type Try = [string, number, number, number];
        const lane: Try[] = [];
        if (edge) {
          for (let e2 = 0; e2 < 9; e2++) {
            // along the bottom and the top, nearest its own star first
            const lx = 4 + ((w - width - 8) * e2) / 8;
            if (w - width - 8 > 0) lane.push(["S", lx, h - th - 3, 36 + Math.abs(lx - ex) / 14], ["N", lx, 3, 38 + Math.abs(lx - ex) / 14]);
          }
        }
        const tries: Try[] = edge
          ? ([
              ["W", 4, ey, 30],
              ["E", w - width - 4, ey, 30],
              ["N", ex, 3, 34],
              ["S", ex, h - th - 3, 34],
              ["W", 4, clamp(ey - th * 1.3, 3, h - th - 3), 42],
              ["W", 4, clamp(ey + th * 1.3, 3, h - th - 3), 42],
              ["E", w - width - 4, clamp(ey - th * 1.3, 3, h - th - 3), 42],
              ["E", w - width - 4, clamp(ey + th * 1.3, 3, h - th - 3), 42],
            ] as Try[]).concat(lane)
          : [
              ["E", p.x + gap, p.y - th / 2, 0],
              ["W", p.x - gap - width, p.y - th / 2, 1.5],
              ["S", p.x - width / 2, p.y + gap - 1, 2.5],
              ["N", p.x - width / 2, p.y - gap - th + 1, 2.5],
              ["SE", p.x + gap * 0.62, p.y + gap * 0.62 - 2, 4],
              ["NE", p.x + gap * 0.62, p.y - gap * 0.62 - th + 2, 4],
              ["SW", p.x - gap * 0.62 - width, p.y + gap * 0.62 - 2, 4.5],
              ["NW", p.x - gap * 0.62 - width, p.y - gap * 0.62 - th + 2, 4.5],
              ["E", p.x + gap, p.y - th * 1.05, 6],
              ["E", p.x + gap, p.y + th * 0.05, 6],
              ["W", p.x - gap - width, p.y - th * 1.05, 6.5],
              ["W", p.x - gap - width, p.y + th * 0.05, 6.5],
              ["S", p.x - width * 0.2, p.y + gap - 1, 7],
              ["S", p.x - width * 0.8, p.y + gap - 1, 7],
              ["N", p.x - width * 0.2, p.y - gap - th + 1, 7],
              ["N", p.x - width * 0.8, p.y - gap - th + 1, 7],
            ];
        for (const q of tries) {
          const bx0: Box = [q[1] - 2, q[2] - 1, q[1] + width + 2, q[2] + th + 1];
          // a seat beside the star always beats a leader line, and a leader line beats the edge
          let cost = q[3] + (edge ? 124 : lead ? 110 + 10 * far : loose ? 12 : 0);
          if (st.at && st.at !== q[0]) cost += 60;
          cost += 400 * (Math.max(0, 3 - bx0[0]) + Math.max(0, bx0[2] - (w - 3)) + Math.max(0, 2 - bx0[1]) + Math.max(0, bx0[3] - (h - 2)));
          for (const k of placed) {
            if (boxHit(bx0, k)) cost += 600;
            else if (boxHit([bx0[0] - 6, bx0[1] - 5, bx0[2] + 6, bx0[3] + 5], k)) cost += 30;
          }
          // along the edge a tag may come closer to a star than a name beside one may: the lane is its own row
          (edge ? laneBoxes : starBoxes).forEach((k, j) => {
            if (j !== p.i && here(PP[j]) && boxHit(bx0, k)) cost += 350;
          });
          if (edge && boxHit(bx0, laneBoxes[p.i])) cost += 350;
          if (capBox && boxHit(bx0, capBox)) cost += must ? 40 : 400; // only a tag may take the caption's lane
          // a name never lies across a gold line. Across a dotted one only when there is no other seat (the dots then stop under it);
          // a tag is solid, so it may cover a dotted line before it is sent out on a leader line.
          let over = false;
          for (const e of drawn) {
            if (segBox(PP[e[0]], PP[e[1]], bx0)) {
              const dots = !(lit(PP[e[0]]) && lit(PP[e[1]]));
              cost += dots ? (pill ? 105 : 170) : 320;
              if (dots) over = true;
            }
          }
          // a plain name never sits nearer to another star than to its own, and never closer to one than 8px (14px from the ring).
          // (A tag is exempt: it is solid, it is gold, and it touches its own ring, so nobody reads it as another star's.)
          const own = boxDist(bx0, p);
          let near = false;
          if (!lead && !pill) {
            for (const o2 of PP) {
              if (o2.i === p.i || !here(o2)) continue;
              const d2 = boxDist(bx0, o2) - (o2.st.state === "next" ? o2.r * 1.9 + 3 : o2.r); // the ringed star is as big as its ring
              const keep = Math.max(own - p.r + 3, o2.st.state === "next" ? 14 : 8);
              if (d2 < keep) {
                near = true;
                cost += o2.st.state === "next" ? 420 : 320;
              } else if (d2 < keep + 8) cost += 40;
            }
          }
          // and a plain name keeps to the side away from the ringed star and its tag, so nobody reads it as the ringed star's name
          if (ring && ring.i !== p.i && !lead) {
            const rx = ring.x - p.x;
            const ry = ring.y - p.y;
            const rd = Math.sqrt(rx * rx + ry * ry);
            if (rd < 150 && ((bx0[0] + bx0[2]) / 2 - p.x) * rx + ((bx0[1] + bx0[3]) / 2 - p.y) * ry > 0) cost += 34;
          }
          let messy = 0;
          if (lead) {
            // a leader line should cross as little of the figure as it can, and stay short
            const tx = clamp(p.x, q[1] + 8, q[1] + width - 8);
            const ty0 = q[2] + th / 2 > p.y ? q[2] : q[2] + th;
            const tip = { x: tx, y: ty0 };
            for (const e of drawn) if (e[0] !== p.i && e[1] !== p.i && crosses(p, tip, PP[e[0]], PP[e[1]])) messy += 60;
            for (const o2 of PP) if (o2.i !== p.i && here(o2) && distSeg(o2, p, tip) < o2.r * 1.6 + 2) messy += 120;
            // along the edge, a tag whose line would cut through the figure goes without one: there is only one ring and one tag, and they are the same gold
            cost += dist(p, tip) / 12 + (edge && pill ? Math.min(messy, 40) : messy);
          }
          const mx = (bx0[0] + bx0[2]) / 2 - p.x; // gently prefer the side away from the middle
          const my = (bx0[1] + bx0[3]) / 2 - p.y;
          cost += mx * (cx - p.x) + my * (cy - p.y) > 0 ? 3 : 0;
          if (!best || cost < best.cost) {
            best = { cost, b: bx0, x: q[1], y: q[2], lead, line: lead && !messy, near, over };
            text = str;
            tw = width;
          }
        }
      };
      const name = clipName(st.name as string, maxChars);
      const long = mine ? words : name + (words ? " · " + words : "");
      const cost = () => (best as unknown as Seat).cost;
      let far: number;
      best = null;
      seat(long);
      if (cost() >= 300 && !must) seat(long, 1.7, false, true); // a plain name may sit a little further out, still without a line, if that is the only clean seat
      // the star that is next, and a guest's own star, always keep their name:
      // it moves further out on a fine leader line, or to the edge of the picture
      if (cost() >= 300 && must) {
        for (far = 1.8; far <= 3.2 && cost() >= 300; far += 0.7) seat(long, far);
      }
      if (cost() >= 300 && must) seat(long, 1, true);
      if (cost() >= 300 && words && !mine) {
        // still no clean seat: the tag carries the name alone
        seat(name);
        for (far = 1.8; far <= 4.6 && cost() >= 300; far += 0.7) seat(name, far);
        if (cost() >= 300) seat(name, 1, true);
        if (cost() < 300) (best as unknown as Seat).cost = Math.max(cost(), 240);
      }
      const got = best as unknown as Seat;
      // a name that cannot sit cleanly is left off the picture (it is always in the list underneath, and the ring still marks the star).
      // Only a guest's own tag is drawn regardless.
      if (got.cost >= 300 && !mine) {
        dropped += must ? 3 : 1;
        if (must) tagOff = true;
        continue;
      }
      placed.push(got.b);
      worst = Math.max(worst, got.cost);
      if (got.near && !got.lead && !pill) foreign++;
      if (capBox && boxHit(got.b, capBox)) capTaken = true;
      seats[p.i] = [got.x, got.y, got.x + tw, got.y + th];
      if (got.over && !pill) cuts.push(seats[p.i]);
      const ty = got.y + th / 2 + px * 0.35;
      let leader: PlacedName["leader"] = null;
      if (got.line) {
        const tx = clamp(p.x, got.x + 8, got.x + tw - 8);
        const tyy = got.y + th / 2 > p.y ? got.y : got.y + th;
        const dd = Math.hypot(tx - p.x, tyy - p.y) || 1;
        const g0 = p.r * 2.1 + 3;
        leader = { x1: f1(p.x + ((tx - p.x) / dd) * g0), y1: f1(p.y + ((tyy - p.y) / dd) * g0), x2: f1(tx), y2: f1(tyy), gold };
      }
      const placedName: PlacedName = {
        star: p.i,
        starId: st.id,
        text,
        pill,
        gold,
        you: mine,
        state: st.state,
        x: got.x,
        y: got.y,
        width: tw,
        height: th,
        textX: pill ? got.x + 11 * em : got.x,
        baseline: ty,
        fontSize: px,
        weight,
        order: when[p.i] || 0,
        leader,
        arrow: arrow ? { x: got.x + tw - 17 * em, y: got.y + th / 2 - 4 * em, size: 4 * em } : null,
      };
      names.push(placedName);
      nameOf[p.i] = placedName;
    }
  }

  /* what can be pressed: each link gets a target at least 44px in both directions around its star, and 44px tall around its name.
     Targets are kept inside the picture. Where two would overlap, the line between them is drawn halfway between the two
     things you can see (so a name or a star is never inside another one's target), and each target then slides back out
     to keep its size while the picture has room behind it. */
  const hits: { i: number; b: HitBox }[] = [];
  const y0h = -(o.bleed || 0); // `bleed`: how far a target may reach past the top and bottom of the picture (a cover has only words there)
  const y1h = h + (o.bleed || 0);
  for (const p of PP) {
    if (!isLink(p)) continue;
    // what you can see of the star: its ring, or its points (vis); and the square that fits inside that round or pointed shape (core)
    const rv = p.st.state === "next" ? p.r * 1.9 + 2 : p.r * 1.3 + 1;
    const rc = p.st.state === "next" ? p.r * 1.34 : p.r * 0.8;
    const starBox = [p.x - 22, p.y - 22, p.x + 22, p.y + 22] as HitBox;
    starBox.star = true;
    starBox.vis = [p.x - rv, p.y - rv, p.x + rv, p.y + rv];
    starBox.core = [p.x - rc, p.y - rc, p.x + rc, p.y + rc];
    const hs: HitBox[] = [starBox];
    if (seats[p.i]) {
      const b = seats[p.i];
      const m = (b[1] + b[3]) / 2;
      const hh = Math.max(22, (b[3] - b[1]) / 2 + 2);
      const nb = [b[0] - 4, m - hh, b[2] + 4, m + hh] as HitBox;
      nb.vis = b;
      nb.core = b;
      hs.push(nb);
    }
    for (const b of hs) {
      // a target that would cross the edge of the picture slides back inside it, keeping its size
      const dx = b[0] < 0 ? -b[0] : b[2] > w ? w - b[2] : 0;
      const dy = b[1] < y0h ? y0h - b[1] : b[3] > y1h ? y1h - b[3] : 0;
      b[0] = Math.max(0, b[0] + dx);
      b[2] = Math.min(w, b[2] + dx);
      b[1] = Math.max(y0h, b[1] + dy);
      b[3] = Math.min(y1h, b[3] + dy);
      hits.push({ i: p.i, b });
    }
  }
  let overlaps = 0;
  for (let pass = 0; pass < 7; pass++) {
    for (let a1 = 0; a1 < hits.length; a1++) {
      for (let b1 = a1 + 1; b1 < hits.length; b1++) {
        const A = hits[a1].b;
        const B = hits[b1].b;
        if (hits[a1].i === hits[b1].i || !boxHit(A, B)) continue;
        // the axis along which the two things you can see stand furthest apart; failing that, the one the targets overlap least along
        const gx = Math.max(B.vis[0] - A.vis[2], A.vis[0] - B.vis[2]);
        const gy = Math.max(B.vis[1] - A.vis[3], A.vis[1] - B.vis[3]);
        const ax = gx > 0 || gy > 0 ? (gx >= gy ? 0 : 1) : Math.min(A[2], B[2]) - Math.max(A[0], B[0]) <= Math.min(A[3], B[3]) - Math.max(A[1], B[1]) ? 0 : 1;
        const lo = A.vis[ax] + A.vis[ax + 2] < B.vis[ax] + B.vis[ax + 2] ? A : B;
        const hi = lo === A ? B : A;
        const edge0 = ax ? y0h : 0;
        const edge = ax ? y1h : w;
        const from = Math.min(hi[ax], lo[ax + 2]);
        const to = Math.max(hi[ax], lo[ax + 2]);
        // between two of a kind the line falls halfway between them; a star's square keeps all it can, up to the edge of the other one's name
        const line = !!lo.star === !!hi.star ? (lo.vis[ax + 2] + hi.vis[ax]) / 2 : lo.star ? hi.vis[ax] - 1 : lo.vis[ax + 2] + 1;
        const mid = clamp(line, from, to);
        const cutL = Math.max(0, lo[ax + 2] - mid + 0.25);
        const cutH = Math.max(0, mid - hi[ax] + 0.25);
        lo[ax + 2] -= cutL;
        hi[ax] += cutH;
        if (pass < 3) {
          lo[ax] -= Math.min(cutL, lo[ax] - edge0);
          hi[ax + 2] += Math.min(cutH, edge - hi[ax + 2]);
        }
      }
    }
  }
  let tight = 0;
  const seen: Record<number, number[]> = {};
  let smallest = 99;
  let thin = 0;
  let thinnest = 99;
  let stolen = 0;
  for (const k of hits) {
    // a name's or a tag's own strip of its link's target
    if (k.b.star) continue;
    const t = k.b[3] - k.b[1];
    thinnest = Math.min(thinnest, t);
    if (t < 43.5) thin++;
  }
  for (const k of hits) {
    const u = seen[k.i] || (seen[k.i] = [1e9, 1e9, -1e9, -1e9]);
    u[0] = Math.min(u[0], k.b[0]);
    u[1] = Math.min(u[1], k.b[1]);
    u[2] = Math.max(u[2], k.b[2]);
    u[3] = Math.max(u[3], k.b[3]);
  }
  for (const key in seen) {
    const least = Math.min(seen[key][2] - seen[key][0], seen[key][3] - seen[key][1]);
    smallest = Math.min(smallest, least);
    if (least < 43.5) tight++;
  }
  for (let a1 = 0; a1 < hits.length; a1++) {
    for (let b1 = 0; b1 < hits.length; b1++) {
      if (hits[a1].i === hits[b1].i) continue;
      if (b1 > a1 && boxHit(hits[a1].b, hits[b1].b)) overlaps++;
      // something you can see must never lie inside another link's target (1px of grace for rounding)
      const T = hits[a1].b;
      const V = hits[b1].b.core;
      if (Math.min(T[2], V[2]) - Math.max(T[0], V[0]) > 1 && Math.min(T[3], V[3]) - Math.max(T[1], V[1]) > 1) stolen++;
    }
  }

  /* lines: gold between two lit stars, a faint dotted line where a star is still dark.
     Lines stop short of the stars, as they do in a star atlas; that is what keeps this from reading as a diagram. */
  const lines: PlacedLine[] = [];
  for (const e of drawn) {
    const a = PP[e[0]];
    const b = PP[e[1]];
    const d = dist(a, b);
    const on = lit(a) && lit(b);
    let ga = a.r * 1.75 + 1.5 * size;
    let gb = b.r * 1.75 + 1.5 * size;
    if (!here(a)) ga = 3 * size;
    if (!here(b)) gb = 3 * size;
    if (d < ga + gb + 3) continue;
    const ux = (b.x - a.x) / d;
    const uy = (b.y - a.y) / d;
    const len = d - ga - gb;
    const seg = (t0: number, t1: number): LineSegment => ({
      x1: f1(a.x + ux * (ga + len * t0)),
      y1: f1(a.y + uy * (ga + len * t0)),
      x2: f1(a.x + ux * (ga + len * t1)),
      y2: f1(a.y + uy * (ga + len * t1)),
    });
    const fresh = !!o.fresh && (a.st.id === o.fresh || b.st.id === o.fresh) && on;
    const order = Math.max(when[a.i] || 0, when[b.i] || 0);
    if (on) {
      lines.push({ a: a.i, b: b.i, lit: true, parts: [seg(0, 1)], length: f1(len), order, fresh, faint: false });
    } else {
      // a dotted line stops where a name lies over it, and picks up again on the other side
      let parts: [number, number][] = [[0, 1]];
      const A = { x: a.x + ux * ga, y: a.y + uy * ga };
      const dx = ux * len;
      const dy = uy * len;
      for (const c of cuts) {
        let t0 = 0;
        let t1 = 1;
        let ok = true;
        const sides: [number, number][] = [
          [-dx, A.x - (c[0] - 3)],
          [dx, c[2] + 3 - A.x],
          [-dy, A.y - (c[1] - 2)],
          [dy, c[3] + 2 - A.y],
        ];
        for (const k of sides) {
          if (k[0] === 0) {
            if (k[1] < 0) ok = false;
          } else {
            const t = k[1] / k[0];
            if (k[0] < 0) t0 = Math.max(t0, t);
            else t1 = Math.min(t1, t);
          }
        }
        if (!ok || t0 >= t1) continue;
        const nextParts: [number, number][] = [];
        for (const q of parts) {
          if (t1 <= q[0] || t0 >= q[1]) nextParts.push(q);
          else {
            if (t0 - q[0] > 0.04) nextParts.push([q[0], t0]);
            if (q[1] - t1 > 0.04) nextParts.push([t1, q[1]]);
          }
        }
        parts = nextParts;
      }
      lines.push({ a: a.i, b: b.i, lit: false, parts: parts.map((q) => seg(q[0], q[1])), length: f1(len), order, fresh: false, faint: !(here(a) && here(b)) });
    }
  }

  const placedStars: PlacedStar[] = PP.map((p) => ({
    id: p.st.id,
    index: p.i,
    x: p.x,
    y: p.y,
    r: p.r,
    mag: p.mag,
    state: p.st.state,
    you: !!p.st.you,
    visible: shown(p),
    lead: p.st.state === "lit" && p.mag === 1 && size > 0.55,
    order: when[p.i] || 0,
    fresh: !!o.fresh && o.fresh === p.st.id,
    name: p.st.name ?? null,
  }));

  const links: PlacedLink[] = [];
  for (const p of PP) {
    if (!isLink(p) || !shown(p)) continue;
    links.push({
      star: p.i,
      starId: p.st.id,
      href: p.st.href as string,
      label: `${p.st.name ?? ""}${p.st.state === "next" ? ", needs you" : ", not yet"}`,
      targets: hits
        .filter((k) => k.i === p.i)
        .map((k) => ({ x: f1(k.b[0]), y: f1(k.b[1]), width: f1(Math.max(0, k.b[2] - k.b[0])), height: f1(Math.max(0, k.b[3] - k.b[1])), kind: k.b.star ? ("star" as const) : ("name" as const) })),
    });
  }

  return {
    width: w,
    height: h,
    em,
    size,
    lineWidth: lw,
    frame: [x0, y0, x1, y1],
    scale: sc,
    origin: { x: ox, y: oy },
    stars: placedStars,
    lines,
    names,
    caption: capBox && !capTaken && o.caption ? { text: o.caption, x: f1(w / 2), y: f1(h - 9 * em), fontSize: capPx } : null,
    links,
    report: { worst, dropped, tagOff, foreign, overlaps, tight, smallest, thin, thinnest, stolen },
  };
}

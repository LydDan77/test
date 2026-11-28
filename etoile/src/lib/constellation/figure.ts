// The shape of a constellation (DESIGN.md section 8.1).
//
//   figure(seed, n)       -> { pts, edges }     the shape, in its own units (1 = a typical line)
//   figureFrame(seed, n)  -> { slots, frame }   what a plan stores so its figure never reshapes
//
// A constellation reads as a drawing, not a chart, when it follows the habits of the real ones:
//   · a spine that wanders with gentle turns (never a straight line, never a ring, never a grid)
//   · one small closed body (a four-star "bowl" or a triangle)
//   · a few short twigs, never a hub with many spokes (no star has more than three lines)
//   · lines that never cross, and stars that keep their distance from each other and from lines
//   · uneven segment lengths
// Every star is chosen from a handful of candidate positions by a score that keeps the whole
// figure balanced and a little wider than tall.
//
// Stars are grown one at a time and a star never moves once it is placed, so the figure for n
// stars is always the figure for n - 1 stars plus one more. That is what lets one plan be read
// by its ten things or by its nine people and stay one shape.
//
// Pure and deterministic: the same seed and count give the same shape on a server and in a
// browser. This is a line-for-line port of the reference generator (design-final/stars.js);
// figure.test.ts holds it to that file's own output.

import { RAD, angleBetween, bounds, crosses, dist, distSeg, f2, lerp, type Box, type Point } from "./geometry";
import { rng } from "./rng";

/** Wider than tall. */
export const ASPECT = 1.55;
/** Stars keep this far apart (1 = a typical line). */
export const MIN_GAP = 0.62;
/** And this far from a line that is not theirs. */
export const MIN_CLEAR = 0.4;
/** Two lines at one star are at least this far apart. */
export const MIN_ANGLE = 34 * RAD;
/** No star has more lines than this. */
export const MAX_LINES_PER_STAR = 3;

export type Edge = readonly [number, number];
export type Figure = {
  /** One point per star, in the order the stars were grown (slot order). */
  readonly pts: readonly Point[];
  /** Lines between stars, as pairs of slot numbers. A line always joins a star to an earlier one. */
  readonly edges: readonly Edge[];
};

type Kind = "spine" | "body" | "limb" | "twig";
type Move = {
  parent: number;
  base: number;
  kind: Kind;
  len: [number, number];
  /** Either a fixed turn with a spread … */
  fixed?: number;
  spread?: number;
  /** … or a turn drawn from a range, on one side (`sign`) or either. */
  sign?: number;
  turn?: [number, number];
  /** The turn the score prefers. */
  want?: number;
  bias?: number;
  /** A second star this one also joins (it closes the body). */
  extra?: number;
  /** Aim near this point instead of stepping out from the parent. */
  target?: Point;
  limb?: number;
  root?: number;
};
type Best = { s?: number; p: Point; a: number; m: Move };

const cache = new Map<string, Figure>();

/**
 * The shape for `n` stars of the plan with this seed.
 *
 *   figure(26, 10).pts[0]   // { x: 0, y: 0 }: the first star is always the origin
 *   figure(26, 11)          // the same ten points, plus one
 */
export function figure(seed: number, n: number): Figure {
  const key = `${seed}:${n}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const R0 = rng(seed * 9973 + 7);
  const S = {
    handle: 1 + Math.floor(R0() * 3), // the body starts at star 1, 2 or 3
    quad: R0() < 0.7, // a four-star body, or a triangle
    hand: R0() < 0.5 ? 1 : -1, // which way the body turns
    head: (R0() - 0.5) * 56 * RAD, // the first line's direction
    zig: R0() < 0.6, // a zigzag spine, or a slow arc
  };
  const A = S.handle;
  const bodyEnd = A + (S.quad ? 3 : 2);
  const pts: Point[] = [];
  const edges: [number, number][] = [];
  const deg: number[] = [];
  const kind: Kind[] = [];
  const heading: number[] = [];
  let limbs: { tip: number; heading: number; len: number }[] = [];
  const rooted: Record<number, 1> = {};
  const twigs: Record<number, 1> = {};

  function ok(p: Point, parent: number, extra: number | undefined): boolean {
    for (let i = 0; i < pts.length; i++) if (dist(p, pts[i]) < MIN_GAP) return false;
    const parents = extra == null ? [parent] : [parent, extra];
    for (let k = 0; k < parents.length; k++) {
      const q = pts[parents[k]];
      for (let e = 0; e < edges.length; e++) {
        const a = pts[edges[e][0]];
        const b = pts[edges[e][1]];
        const shares = edges[e][0] === parents[k] || edges[e][1] === parents[k];
        if (!shares && crosses(q, p, a, b)) return false;
        if (!shares && distSeg(p, a, b) < MIN_CLEAR) return false;
        if (shares) {
          // keep lines at one star well apart
          const other = pts[edges[e][0] === parents[k] ? edges[e][1] : edges[e][0]];
          if (angleBetween(Math.atan2(p.y - q.y, p.x - q.x), Math.atan2(other.y - q.y, other.x - q.x)) < MIN_ANGLE) return false;
        }
      }
      for (let i = 0; i < pts.length; i++) {
        if (i !== parents[k] && parents.indexOf(i) < 0 && distSeg(pts[i], q, p) < MIN_CLEAR) return false;
      }
    }
    return true;
  }

  function box(extra?: Point) {
    let x0 = 1e9;
    let x1 = -1e9;
    let y0 = 1e9;
    let y1 = -1e9;
    let sx = 0;
    let sy = 0;
    let c = 0;
    const all = extra ? pts.concat([extra]) : pts;
    for (const p of all) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
      sx += p.x;
      sy += p.y;
      c++;
    }
    return { w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, mx: sx / c, my: sy / c };
  }

  function score(p: Point, turn: number, wantTurn: number | undefined): number {
    const b = box(p);
    let near = 1e9;
    let crowd = 0;
    const all = pts.concat([p]);
    const c = all.length;
    for (const q of pts) {
      const d = dist(p, q);
      near = Math.min(near, d);
      if (d < 1.05) crowd++;
    }
    const w = Math.max(b.w, 1);
    const h = Math.max(b.h, 0.8);
    const diag = Math.sqrt(w * w + h * h);
    let s = -1.7 * Math.abs(Math.log(w / h / ASPECT)); // stay a little wider than tall
    s -= (1.05 * diag) / Math.sqrt(c + 2); // stay compact: fill in before spreading out
    s -= (1.1 * Math.sqrt(Math.pow(b.mx - b.cx, 2) + Math.pow(b.my - b.cy, 2))) / diag; // stay balanced
    s += 0.34 * Math.min(near, 1.3); // breathe
    s -= 0.3 * Math.max(0, crowd - 1); // and never bunch up
    if (c > 5) {
      // never a streak: the figure must have a body in both directions
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      for (const q of all) {
        const dx = q.x - b.mx;
        const dy = q.y - b.my;
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
      }
      const tr = sxx + syy;
      const det = sxx * syy - sxy * sxy;
      const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
      const stretch = Math.sqrt((tr / 2 + disc) / Math.max(0.05, tr / 2 - disc));
      s -= 0.7 * Math.max(0, stretch - 1.9);
    }
    if (wantTurn != null) s -= 0.55 * Math.pow((Math.abs(turn) - wantTurn) / (40 * RAD), 2);
    return s;
  }

  function place(i: number, moves: Move[]): Best {
    const R = rng(seed * 7919 + i * 104729 + 11);
    let best: Best | null = null;
    for (let relax = 0; relax < 4 && !best; relax++) {
      for (const m of moves) {
        for (let k = 0; k < 18; k++) {
          const turn =
            m.fixed != null
              ? m.fixed + (R() - 0.5) * (m.spread as number) * (1 + relax)
              : (m.sign || (R() < 0.5 ? 1 : -1)) * lerp((m.turn as [number, number])[0], (m.turn as [number, number])[1] * (1 + relax * 0.4), R());
          const len = lerp(m.len[0], m.len[1] * (1 + relax * 0.25), R());
          let a = m.base + turn;
          const q = pts[m.parent];
          let p: Point = { x: q.x + Math.cos(a) * len, y: q.y + Math.sin(a) * len };
          if (m.target) {
            p = { x: m.target.x + (R() - 0.5) * 0.5 * (1 + relax), y: m.target.y + (R() - 0.5) * 0.5 * (1 + relax) };
            a = Math.atan2(p.y - q.y, p.x - q.x);
          }
          if (!ok(p, m.parent, m.extra)) continue;
          const s = score(p, turn, m.want) + (m.bias || 0) + R() * 0.25;
          if (!best || s > (best.s as number)) best = { s, p, a, m };
        }
      }
    }
    if (!best) {
      // last resort: step out from the star with the most room
      const b = box();
      let far = 0;
      const mid = { x: b.cx, y: b.cy };
      pts.forEach((q, j) => {
        if (deg[j] < 3 && dist(q, mid) > dist(pts[far], mid)) far = j;
      });
      const ang = Math.atan2(pts[far].y - b.cy, pts[far].x - b.cx);
      best = {
        p: { x: pts[far].x + Math.cos(ang), y: pts[far].y + Math.sin(ang) },
        a: ang,
        m: { parent: far, kind: "twig", base: ang, len: [1, 1] },
      };
    }
    pts.push(best.p);
    deg.push(0);
    kind.push(best.m.kind);
    heading.push(best.a);
    edges.push([best.m.parent, i]);
    deg[best.m.parent]++;
    deg[i]++;
    if (best.m.extra != null) {
      edges.push([i, best.m.extra]);
      deg[best.m.extra]++;
      deg[i]++;
    }
    return best;
  }

  for (let i = 0; i < n; i++) {
    if (i === 0) {
      pts.push({ x: 0, y: 0 });
      deg.push(0);
      kind.push("spine");
      heading.push(S.head + Math.PI);
      continue;
    }
    const Ri = rng(seed * 31337 + i * 7907 + 3);
    if (i <= A + 1) {
      // the handle, and the first side of the body
      const prev = i === 1 ? S.head : heading[i - 1];
      const sign = S.zig ? (i % 2 ? 1 : -1) * S.hand : -S.hand;
      place(i, [
        i === 1
          ? { parent: 0, base: S.head, fixed: 0, spread: 0.2, len: [0.95, 1.35], kind: "spine" }
          : { parent: i - 1, base: prev, sign, turn: [24 * RAD, 62 * RAD], len: [0.8, 1.45], want: 40 * RAD, kind: "spine" },
      ]);
    } else if (i === A + 2) {
      // the body turns the corner
      const ab = heading[A + 1];
      if (S.quad) {
        place(i, [{ parent: A + 1, base: ab, fixed: S.hand * 86 * RAD, spread: 36 * RAD, len: [0.7, 1.15], kind: "body" }]);
      } else {
        const pa = pts[A];
        const pb = pts[A + 1];
        const mx = (pa.x + pb.x) / 2;
        const my = (pa.y + pb.y) / 2;
        const l = dist(pa, pb);
        const nx = (-(pb.y - pa.y) / l) * S.hand;
        const ny = ((pb.x - pa.x) / l) * S.hand;
        const hgt = Math.max(0.78, l * lerp(0.7, 0.95, Ri()));
        place(i, [
          {
            parent: A + 1,
            extra: A,
            base: 0,
            turn: [0, 0],
            len: [1, 1],
            target: { x: mx + nx * hgt + (pb.x - pa.x) * 0.12, y: my + ny * hgt + (pb.y - pa.y) * 0.12 },
            kind: "body",
          },
        ]);
      }
      if (!S.quad) {
        limbs = [
          { tip: i, heading: Math.atan2(pts[i].y - (pts[A].y + pts[A + 1].y) / 2, pts[i].x - (pts[A].x + pts[A + 1].x) / 2), len: 0 },
          { tip: 0, heading: S.head + Math.PI, len: A },
        ];
      }
    } else if (S.quad && i === A + 3) {
      // and closes: a bowl that is nearly, but never exactly, a parallelogram
      const a0 = pts[A];
      const b0 = pts[A + 1];
      const c1 = pts[A + 2];
      const k = lerp(0.72, 1.12, Ri());
      place(i, [
        {
          parent: A + 2,
          extra: A,
          base: 0,
          turn: [0, 0],
          len: [1, 1],
          target: { x: a0.x + (c1.x - b0.x) * k, y: a0.y + (c1.y - b0.y) * k },
          kind: "body",
        },
      ]);
      // the tail leaves from the far corner, away from the body
      const bx = (a0.x + b0.x + c1.x + pts[i].x) / 4;
      const by = (a0.y + b0.y + c1.y + pts[i].y) / 4;
      limbs = [
        { tip: A + 2, heading: Math.atan2(c1.y - by, c1.x - bx), len: 0 },
        { tip: 0, heading: S.head + Math.PI, len: A },
      ];
    } else {
      // everything after the body: limbs that wander out from its corners, and a few short twigs
      const moves: Move[] = [];
      const early = i <= bodyEnd + 2;
      const bodyIdx = S.quad ? [A, A + 1, A + 2, A + 3] : [A, A + 1, A + 2];
      let bcx = 0;
      let bcy = 0;
      for (const j of bodyIdx) {
        bcx += pts[j].x / bodyIdx.length;
        bcy += pts[j].y / bodyIdx.length;
      }
      limbs.forEach((L, li) => {
        if (deg[L.tip] >= 3) return;
        moves.push({
          parent: L.tip,
          base: L.heading,
          turn: [14 * RAD, 60 * RAD],
          len: [0.8, 1.4],
          want: 34 * RAD,
          bias: (early && li === 0 ? 1.2 : 0.3) - 0.16 * L.len,
          limb: li,
          kind: "limb",
        });
      });
      if (i > bodyEnd + 2) {
        for (const j of bodyIdx) {
          // a new limb from a free corner of the body
          if (deg[j] !== 2 || rooted[j]) continue;
          moves.push({ parent: j, base: Math.atan2(pts[j].y - bcy, pts[j].x - bcx), fixed: 0, spread: 60 * RAD, len: [0.8, 1.3], bias: 0.15, root: j, kind: "limb" });
        }
      }
      if (i > bodyEnd + 3) {
        kind.forEach((kd, j) => {
          // a short twig out of a bend
          if ((kd !== "spine" && kd !== "limb") || deg[j] !== 2 || twigs[j] || bodyIdx.indexOf(j) >= 0) return;
          const e = edges.filter((ed) => ed[0] === j || ed[1] === j);
          const o1 = pts[e[0][0] === j ? e[0][1] : e[0][0]];
          const o2 = pts[e[1][0] === j ? e[1][1] : e[1][0]];
          const a1 = Math.atan2(o1.y - pts[j].y, o1.x - pts[j].x);
          const a2 = Math.atan2(o2.y - pts[j].y, o2.x - pts[j].x);
          const mid = Math.atan2(Math.sin(a1) + Math.sin(a2), Math.cos(a1) + Math.cos(a2)) + Math.PI; // points out of the bend
          moves.push({ parent: j, base: mid, fixed: 0, spread: 50 * RAD, len: [0.6, 0.95], bias: -0.05, kind: "twig" });
        });
      }
      const got = place(i, moves);
      const m = got.m;
      if (m.kind === "limb" && m.limb != null) {
        limbs[m.limb].tip = i;
        limbs[m.limb].heading = got.a;
        limbs[m.limb].len++;
      } else if (m.kind === "limb") {
        rooted[m.root as number] = 1;
        limbs.push({ tip: i, heading: got.a, len: 1 });
      } else if (m.kind === "twig") {
        twigs[m.parent] = 1;
      }
    }
  }

  const out: Figure = { pts, edges };
  if (cache.size > 4000) cache.clear();
  cache.set(key, out);
  return out;
}

/** [x0, y0, x1, y1] in the figure's own units. */
export type Frame = Box;

/**
 * What a plan stores the day a thing is added: how many slots it has used, and the frame the
 * figure is fitted to. A thing keeps its slot for good, so deleting or reordering things never
 * moves a name to another star.
 */
export function figureFrame(seed: number, n: number): { slots: number; frame: Frame } {
  const b = bounds(figure(seed, n).pts);
  return { slots: n, frame: [f2(b[0]), f2(b[1]), f2(b[2]), f2(b[3])] };
}

/** Forget every cached figure (tests use this to show a figure comes out the same from scratch). */
export function clearFigureCache(): void {
  cache.clear();
}

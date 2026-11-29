// The shape of a constellation, held to its guarantees over thousands of seeded plans
// (DESIGN.md section 8.1) and to the reference generator's own output.

import { beforeAll, describe, expect, it, vi } from "vitest";
import reference from "./__fixtures__/reference.json";
import { MAX_LINES_PER_STAR, MIN_ANGLE, MIN_CLEAR, MIN_GAP, clearFigureCache, figure, figureFrame, type Figure } from "./figure";
import { angleBetween, bounds, crosses, dist, distSeg } from "./geometry";
import { seedFromId } from "./rng";
import { fnv } from "./testing";

const SIZES = [1, 3, 10, 14, 30, 40];
const PLANS = 1000;
/** Rounding slack for comparisons the generator itself made with the same numbers. */
const EPS = 1e-9;

// A thousand plans at six sizes is about 100,000 stars placed, each chosen from dozens of
// candidates: some twenty seconds of arithmetic. It is done once, here, and every test reads it.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });
const drawn = new Map<string, Figure>();
/** figure(), kept for the whole file whatever the generator's own cache does. */
function shape(seed: number, n: number): Figure {
  const key = `${seed}:${n}`;
  let f = drawn.get(key);
  if (!f) {
    f = figure(seed, n);
    drawn.set(key, f);
  }
  return f;
}
beforeAll(() => {
  for (let seed = 1; seed <= PLANS; seed++) for (const n of SIZES) shape(seed, n);
});

/** True when `small` is exactly the first stars and the first lines of `big`. */
function isPrefixOf(small: Figure, big: Figure): boolean {
  for (let i = 0; i < small.pts.length; i++) if (big.pts[i].x !== small.pts[i].x || big.pts[i].y !== small.pts[i].y) return false;
  for (let e = 0; e < small.edges.length; e++) if (big.edges[e][0] !== small.edges[e][0] || big.edges[e][1] !== small.edges[e][1]) return false;
  return true;
}

describe("a figure grows one star at a time", () => {
  it("the figure for n stars is the figure for n - 1 plus one: no star moves and no star changes neighbours", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      let previous = figure(seed, 1);
      for (let n = 2; n <= 40; n++) {
        const next = figure(seed, n);
        // every earlier star is exactly where it was, and every earlier line is still there, in the same order
        if (!isPrefixOf(previous, next)) problems.push(`seed ${seed}: ${n} stars is not ${n - 1} stars plus one`);
        // each new line touches the new star: one line, or two when it closes the body
        const added = next.edges.slice(previous.edges.length);
        if (added.length < 1 || added.length > 2 || added.some(([a, b]) => a !== n - 1 && b !== n - 1)) problems.push(`seed ${seed}: star ${n} joined wrongly`);
        previous = next;
      }
    }
    expect(problems).toEqual([]);
  });

  it("holds over a thousand plans at the sizes that matter: 1, 3, 10, 14 and 30 stars are the start of the same 40", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      const forty = shape(seed, 40);
      for (const n of SIZES) if (!isPrefixOf(shape(seed, n), forty)) problems.push(`seed ${seed}, ${n} stars`);
    }
    expect(problems).toEqual([]);
  });

  it("is one connected drawing: every star is joined to the rest", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      for (const n of SIZES) {
        const { edges } = shape(seed, n);
        const reached = new Set([0]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const [a, b] of edges) {
            if (reached.has(a) !== reached.has(b)) {
              reached.add(a);
              reached.add(b);
              grew = true;
            }
          }
        }
        if (reached.size !== n) problems.push(`seed ${seed}, ${n} stars`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("the habits of a real constellation", () => {
  it("lines never cross", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      for (const n of SIZES) {
        const { pts, edges } = shape(seed, n);
        for (let i = 0; i < edges.length; i++) {
          for (let j = i + 1; j < edges.length; j++) {
            const [a, b] = edges[i];
            const [c, d] = edges[j];
            if (a === c || a === d || b === c || b === d) continue;
            if (crosses(pts[a], pts[b], pts[c], pts[d])) problems.push(`seed ${seed}, ${n} stars: line ${a}-${b} crosses ${c}-${d}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("no star has more than three lines", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      for (const n of SIZES) {
        const degree = new Array<number>(n).fill(0);
        for (const [a, b] of shape(seed, n).edges) {
          degree[a]++;
          degree[b]++;
        }
        if (Math.max(...degree) > MAX_LINES_PER_STAR) problems.push(`seed ${seed}, ${n} stars`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("stars keep their distance from each other, and from lines that are not theirs", () => {
    let fallbacks = 0;
    let figures = 0;
    for (let seed = 1; seed <= PLANS; seed++) {
      for (const n of SIZES) {
        const { pts, edges } = shape(seed, n);
        figures++;
        let clean = true;
        for (let i = 0; i < n && clean; i++) {
          for (let j = i + 1; j < n; j++) if (dist(pts[i], pts[j]) < MIN_GAP - EPS) clean = false;
          for (const [a, b] of edges) if (a !== i && b !== i && distSeg(pts[i], pts[a], pts[b]) < MIN_CLEAR - EPS) clean = false;
        }
        // The generator's last resort (no candidate fits) may place one star closer than this. It is rare; count it.
        if (!clean) fallbacks++;
      }
    }
    expect(fallbacks / figures).toBeLessThan(0.005);
  });

  it("two lines at one star are at least 34 degrees apart", () => {
    let tight = 0;
    let figures = 0;
    for (let seed = 1; seed <= PLANS; seed++) {
      for (const n of SIZES) {
        const { pts, edges } = shape(seed, n);
        figures++;
        let clean = true;
        for (let i = 0; i < n; i++) {
          const mine = edges.filter(([a, b]) => a === i || b === i).map(([a, b]) => pts[a === i ? b : a]);
          for (let x = 0; x < mine.length; x++) {
            for (let y = x + 1; y < mine.length; y++) {
              const ax = Math.atan2(mine[x].y - pts[i].y, mine[x].x - pts[i].x);
              const ay = Math.atan2(mine[y].y - pts[i].y, mine[y].x - pts[i].x);
              if (angleBetween(ax, ay) < MIN_ANGLE - 1e-6) clean = false;
            }
          }
        }
        if (!clean) tight++;
      }
    }
    expect(tight / figures).toBeLessThan(0.005);
  });

  it("is a figure, not a streak: wider than tall, and never a thin line", () => {
    const ratios: number[] = [];
    const thin: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      for (const n of [10, 14, 30, 40]) {
        const b = bounds(shape(seed, n).pts);
        const w = b[2] - b[0];
        const h = b[3] - b[1];
        if (w <= 0.5 || h <= 0.5) thin.push(`seed ${seed}, ${n} stars`);
        ratios.push(w / h);
      }
    }
    expect(thin).toEqual([]);
    ratios.sort((a, b) => a - b);
    const median = ratios[Math.floor(ratios.length / 2)];
    // Scored toward one and a half times wider than tall.
    expect(median).toBeGreaterThan(1.25);
    expect(median).toBeLessThan(1.85);
    // Nine in ten are between square and two and a half times wider than tall.
    expect(ratios[Math.floor(ratios.length * 0.05)]).toBeGreaterThan(0.85);
    expect(ratios[Math.floor(ratios.length * 0.95)]).toBeLessThan(2.6);
  });
});

describe("sensible figures at every size", () => {
  it("one star is a single point at the origin, with no lines", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const one = shape(seed, 1);
      expect(one.pts).toEqual([{ x: 0, y: 0 }]);
      expect(one.edges).toEqual([]);
    }
  });

  it("three stars are two lines, and the line lengths are those of a drawing, not a sprawl", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      if (shape(seed, 3).edges.length < 2) problems.push(`seed ${seed}: three stars, fewer than two lines`);
      for (const n of SIZES) {
        if (n === 1) continue;
        const { pts, edges } = shape(seed, n);
        for (const [a, b] of edges) {
          const length = dist(pts[a], pts[b]);
          if (length <= 0.45 || length >= 3.2) problems.push(`seed ${seed}, ${n} stars: a line ${length.toFixed(2)} long`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("has one small closed body: at ten stars and beyond there is exactly one more line than a tree would have", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      for (const n of [10, 14, 30, 40]) {
        // a tree has n - 1 lines; the body (a bowl or a triangle) closes once
        if (shape(seed, n).edges.length !== n) problems.push(`seed ${seed}, ${n} stars`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("stays compact as it grows: forty stars fit in a frame only a few lines across", () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= PLANS; seed++) {
      const b = bounds(shape(seed, 40).pts);
      if (b[2] - b[0] >= 16 || b[3] - b[1] >= 12) problems.push(`seed ${seed}: ${(b[2] - b[0]).toFixed(1)} by ${(b[3] - b[1]).toFixed(1)}`);
    }
    expect(problems).toEqual([]);
  });
});

describe("the same input always gives the same picture", () => {
  it("draws the same figure again from scratch", () => {
    const before = [1, 7, 26, 123456].map((seed) => JSON.stringify(figure(seed, 30)));
    clearFigureCache();
    const after = [1, 7, 26, 123456].map((seed) => JSON.stringify(figure(seed, 30)));
    expect(after).toEqual(before);
  });

  it("gives a plan a seed from its id, the same every time", () => {
    expect(seedFromId("hartley")).toBe(seedFromId("hartley"));
    expect(seedFromId("hartley")).not.toBe(seedFromId("hartley2"));
    for (const id of ["", "a", "0123456789ab", "zzzzzzzzzzzz", "hartley"]) {
      const seed = seedFromId(id);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      // seed * 104729 must still be an exact whole number for the generator's arithmetic
      expect(Number.isSafeInteger(seed * 9973 + 40 * 104729 + 11)).toBe(true);
    }
  });

  it("stores a frame that holds every star", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { slots, frame } = figureFrame(seed, 10);
      expect(slots).toBe(10);
      for (const p of shape(seed, 10).pts) {
        expect(p.x).toBeGreaterThanOrEqual(frame[0] - 0.006);
        expect(p.x).toBeLessThanOrEqual(frame[2] + 0.006);
        expect(p.y).toBeGreaterThanOrEqual(frame[1] - 0.006);
        expect(p.y).toBeLessThanOrEqual(frame[3] + 0.006);
      }
    }
  });
});

describe("the reference generator (design-final/stars.js)", () => {
  it("draws Hartley Family Christmas (seed 26, ten stars) exactly as the reference does", () => {
    const mine = figure(26, 10);
    expect(mine.pts).toEqual(reference.samples.figure26x10.pts);
    expect(mine.edges).toEqual(reference.samples.figure26x10.edges);
    expect(figureFrame(26, 10).frame).toEqual(reference.samples.frame26x10);
  });

  it.each(Object.entries(reference.figures))("matches it for %s stars, over every seed it was run with", (n, expected) => {
    const hashes: string[] = [];
    for (let seed = 1; seed <= reference.plans; seed++) {
      const f = shape(seed, Number(n));
      hashes.push(fnv(JSON.stringify({ pts: f.pts, edges: f.edges })));
    }
    expect(fnv(hashes.join(""))).toBe(expected);
  });
});

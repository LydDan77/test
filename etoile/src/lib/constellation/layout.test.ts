// The layout of a constellation, held to its guarantees over thousands of seeded plans
// (DESIGN.md section 8.1), and to the reference generator's own output, picture for picture.

import { describe, expect, it, vi } from "vitest";
import reference from "./__fixtures__/reference.json";
import { figure, figureFrame } from "./figure";
import { boxHit, crosses, segBox, type Box } from "./geometry";
import { bridgesAcrossGaps, layoutConstellation, type ConstellationLayout, type ConstellationOptions, type ConstellationStar, type StarState } from "./layout";
import { PRESETS } from "./presets";
import { GLYPH } from "./shapes";
import { constellationSvg } from "./svg";
import { NAMES, THINGS, fnv, sampleKept, samplePeople, sampleThings } from "./testing";

vi.setConfig({ testTimeout: 180_000 });

type Row = (typeof reference.rows)[number];
type RefOptions = Row["opts"] & { em?: number; labelSize?: number; links?: string; bleed?: number; caption?: string; youWord?: string; kept?: boolean; line?: number; maxLine?: number; labels?: string };

const MAKE: Record<string, (seed: number, n: number, v: number) => ConstellationStar[]> = { things: sampleThings, people: samplePeople, kept: sampleKept };

function optionsOf(row: Row, seed: number, stars: ConstellationStar[]): ConstellationOptions {
  const o = row.opts as RefOptions;
  return {
    width: o.w,
    height: o.h,
    seed,
    stars,
    labels: o.labels as ConstellationOptions["labels"],
    labelSize: o.labelSize,
    links: o.links as ConstellationOptions["links"],
    bleed: o.bleed,
    caption: o.caption,
    youWord: o.youWord,
    kept: o.kept,
    line: o.line,
    maxLine: o.maxLine,
    em: o.em,
    pad: o.pad as [number, number, number, number],
    size: o.size,
  };
}

const svgOf = (layout: ConstellationLayout, interactive: boolean, extra: Partial<Parameters<typeof constellationSvg>[1]> = {}) => constellationSvg(layout, { id: "cX", interactive, ...extra });

/* ---------- checks made from the layout itself, not from its own report ---------- */

/** Everything that would be wrong with one picture, as sentences. An empty list means the picture keeps every rule. */
function problemsOf(layout: ConstellationLayout, o: ConstellationOptions, where: string): string[] {
  const out: string[] = [];
  const say = (text: string) => out.push(`${where}: ${text}`);
  const present = layout.stars.filter((s) => s.visible && s.state !== "gone");
  const seatOf = (name: (typeof layout.names)[number]): Box => [name.x, name.y, name.x + name.width, name.y + name.height];

  // the figure is inside its box
  for (const s of present) {
    if (s.x < 0 || s.x > layout.width || s.y < 0 || s.y > layout.height) say(`star ${s.id} is outside the picture`);
  }

  for (const name of layout.names) {
    const box = seatOf(name);
    const own = layout.stars[name.star];
    // a name never lies over the edge
    if (box[0] < 0 || box[1] < 0 || box[2] > layout.width || box[3] > layout.height) say(`"${name.text}" lies over the edge`);
    // a name never lies over another name
    for (const other of layout.names) {
      if (other === name) continue;
      if (boxHit(box, seatOf(other))) say(`"${name.text}" lies over "${other.text}"`);
    }
    // a name never lies over a star (the points of the star, a little inside its glow)
    for (const s of present) {
      if (s.index === name.star) continue;
      const q = s.r;
      if (boxHit(box, [s.x - q, s.y - q, s.x + q, s.y + q])) say(`"${name.text}" lies over the star ${s.id}`);
    }
    // a name never lies across a gold line
    for (const line of layout.lines) {
      if (!line.lit) continue;
      if (segBox(layout.stars[line.a], layout.stars[line.b], box)) say(`"${name.text}" lies across the gold line ${line.a}-${line.b}`);
    }
    // a plain name beside its star is never nearer to another star than to its own
    if (!name.pill && !name.leader) {
      const distanceTo = (s: { x: number; y: number }) => Math.hypot(Math.max(box[0] - s.x, 0, s.x - box[2]), Math.max(box[1] - s.y, 0, s.y - box[3]));
      const mine = distanceTo(own);
      for (const s of present) {
        if (s.index === name.star) continue;
        if (distanceTo(s) - s.r < mine - own.r) say(`"${name.text}" sits nearer the star ${s.id} than its own`);
      }
    }
    // names are written with what was given: cut at 18 letters, never changed
    if (!name.pill && name.text.replace(/…$/, "").length > 18) say(`"${name.text}" is longer than 18 letters`);
  }

  // a dotted line stops under a name that lies over it
  for (const line of layout.lines) {
    if (line.lit) continue;
    for (const part of line.parts) {
      for (const name of layout.names) {
        if (name.pill) continue;
        const b = seatOf(name);
        const mx = (part.x1 + part.x2) / 2;
        const my = (part.y1 + part.y2) / 2;
        if (mx > b[0] + 1 && mx < b[2] - 1 && my > b[1] + 1 && my < b[3] - 1) say(`dots run under "${name.text}"`);
      }
    }
  }

  // what can be pressed: targets never overlap, and stay inside the picture (but for the bleed a cover allows)
  const bleed = o.bleed ?? 0;
  const targets = layout.links.flatMap((link) => link.targets.map((t) => ({ link, t })));
  for (let i = 0; i < targets.length; i++) {
    const a = targets[i].t;
    if (a.x < -0.05 || a.y < -bleed - 0.05 || a.x + a.width > layout.width + 0.05 || a.y + a.height > layout.height + bleed + 0.05) say(`a target of ${targets[i].link.starId} leaves the picture`);
    for (let j = i + 1; j < targets.length; j++) {
      if (targets[i].link === targets[j].link) continue;
      const b = targets[j].t;
      // rounded to a tenth of a pixel when written, so allow that much
      if (a.x < b.x + b.width - 0.11 && a.x + a.width > b.x + 0.11 && a.y < b.y + b.height - 0.11 && a.y + a.height > b.y + 0.11) say(`targets of ${targets[i].link.starId} and ${targets[j].link.starId} overlap`);
    }
  }
  // a lit star is never pressable; only what has an address is
  for (const link of layout.links) {
    const s = layout.stars[link.star];
    if (s.state === "lit" || s.state === "gone") say(`the ${s.state} star ${s.id} can be pressed`);
    if (!link.href) say(`${s.id} is a link with nowhere to go`);
    if (link.targets.length === 0) say(`${s.id} is a link with no target`);
  }
  // exactly one gold tag at most, and it belongs to the ringed star
  const tags = layout.names.filter((name) => name.pill && name.gold);
  if (tags.length > 1) say("more than one gold tag");
  for (const tag of tags) if (layout.stars[tag.star].state !== "next") say("the gold tag is on a star that is not next");

  return out;
}

/* ---------- the reference, picture for picture ---------- */

describe("the reference generator (design-final/stars.js)", () => {
  it.each(reference.rows.map((row) => [`${row.label}, ${row.n} stars`, row] as const))("draws %s exactly as the reference does, over every plan it was run with", (_label, row) => {
    const hashes: string[] = [];
    const stats = { dropped: 0, tagOff: 0, touching: 0, foreign: 0, overlaps: 0, tight: 0, smallest: 99, thin: 0, thinnest: 99, stolen: 0, leaders: 0 };
    const problems: string[] = [];
    for (let seed = 1; seed <= reference.plans; seed++) {
      for (let v = 0; v < 3; v++) {
        const stars = MAKE[row.make](seed, row.n, v);
        const options = optionsOf(row, seed, stars);
        const layout = layoutConstellation(options);
        hashes.push(fnv(svgOf(layout, !!options.links)));
        const r = layout.report;
        stats.dropped += r.dropped;
        if (r.tagOff) stats.tagOff++;
        if (r.worst >= 300) stats.touching++;
        stats.foreign += r.foreign;
        stats.overlaps += r.overlaps;
        stats.tight += r.tight;
        stats.smallest = Math.min(stats.smallest, r.smallest);
        stats.thin += r.thin;
        stats.thinnest = Math.min(stats.thinnest, r.thinnest);
        stats.stolen += r.stolen;
        if (layout.names.some((name) => name.leader)) stats.leaders++;
        if (problems.length < 5) problems.push(...problemsOf(layout, options, `seed ${seed}, state ${v}`));
      }
    }
    // the same measured guarantees
    expect(stats).toEqual(row.stats);
    // the same markup, for every one of the pictures
    expect(hashes.slice(0, 6)).toEqual(row.first);
    expect(fnv(hashes.join(""))).toBe(row.hash);
    // and each picture keeps the rules when checked from its own geometry
    expect(problems).toEqual([]);
    // the guarantees that must be zero in every picture
    expect(stats.touching).toBe(0);
    expect(stats.foreign).toBe(0);
    expect(stats.overlaps).toBe(0);
    expect(stats.stolen).toBe(0);
    expect(stats.tagOff).toBe(0);
  });

  const L = "lit" as const;
  const D = "hollow" as const;
  const N = "next" as const;
  const MAGS = [1, 2, 2, 2, 2, 3, 2, 2, 3, 3] as const;
  const xmas = (states: StarState[]): ConstellationStar[] => states.map((state, i) => ({ id: `s${i}`, name: THINGS[i], state, mag: MAGS[i], href: `#t${i}` }));

  it("draws Home's plate for Hartley Family Christmas as the reference does", () => {
    const layout = layoutConstellation({ width: 330, height: 188, seed: 26, stars: xmas([L, L, N, L, L, D, L, D, L, L]), caption: "Each thing you book lights a star.", ...PRESETS.home.options });
    expect(svgOf(layout, true, { href: "trip.html", hrefLabel: "Open Hartley Family Christmas", draw: true, label: "Your Christmas trip" })).toBe(reference.samples.home);
  });

  it("draws a trip's cover, with a star that has just been lit, as the reference does", () => {
    const layout = layoutConstellation({ width: 390, height: 228, seed: 26, stars: xmas([L, L, N, L, L, D, L, D, L, L]), fresh: "s1", ...PRESETS.cover.options });
    expect(svgOf(layout, true, { label: "The trip" })).toBe(reference.samples.cover);
  });

  it("draws an invitation, with the guest's own star ringed, as the reference does", () => {
    const stars: ConstellationStar[] = ([L, L, L, L, L, L, L, N, D] as StarState[]).map((state, i) => ({ id: NAMES[i].toLowerCase(), name: NAMES[i], state, mag: MAGS[i], you: i === 7 }));
    const layout = layoutConstellation({ width: 358, height: 196, seed: 26, stars, ...PRESETS.invitation.options, labels: "all" });
    expect(svgOf(layout, false)).toBe(reference.samples.invitation);
  });

  it("draws a deleted thing as a faint point, in the stored frame, as the reference does", () => {
    const layout = layoutConstellation({ width: 390, height: 208, seed: 26, stars: xmas([L, L, N, "gone", L, D, L, D, L, L]), frame: figureFrame(26, 10).frame, labels: "all", labelSize: 13, pad: [18, 56, 20, 56], maxLine: 74, size: 1.08 });
    expect(svgOf(layout, false)).toBe(reference.samples.gone);
  });

  it("draws hard names (long, with an ampersand, with angle brackets) as the reference does", () => {
    const names = ["International travel insurance", "Rental car with three child seats", "Tom & Jerry’s <b>bar</b>", "Stay", "Groceries", "Dinner at Mom & Dad’s"];
    const stars: ConstellationStar[] = names.map((name, i) => ({ id: `s${i}`, name, state: i === 2 ? N : i === 5 ? D : L, mag: i === 0 ? 1 : 2, href: `#t${i}` }));
    const layout = layoutConstellation({ width: 390, height: 208, seed: 9, stars, labels: "all", labelSize: 13, links: "named", bleed: 14, pad: [18, 60, 20, 60], maxLine: 74, size: 1.08 });
    const svg = svgOf(layout, true);
    expect(svg).toBe(reference.samples.hard);
    // every name is escaped: an angle bracket is just text
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("Tom &amp; Jerry’s &lt;b&gt;…");
  });

  it("draws one person as a single star, as the reference does", () => {
    const layout = layoutConstellation({ width: 358, height: 196, seed: 20, stars: [{ id: "p0", name: "Lydia", state: "next", mag: 1, you: true }], ...PRESETS.invitation.options, labels: "all" });
    expect(svgOf(layout, false)).toBe(reference.samples.one);
  });

  it("draws the two small stars that may leave the sky with the reference's own paths", () => {
    expect(reference.glyphs.next).toContain(`d="${GLYPH.next.star}"`);
    expect(reference.glyphs.lit).toContain(`d="${GLYPH.lit.star}"`);
  });
});

/* ---------- the guarantees, over plans the reference was never run with ---------- */

describe("thousands of other plans", () => {
  const SEEDS = Array.from({ length: 340 }, (_, i) => 5000 + i * 7919);

  it.each([
    ["Home", PRESETS.home, [1, 3, 10, 14, 30], sampleThings, { caption: "Each thing you book lights a star." }],
    ["a cover", PRESETS.cover, [1, 3, 10, 14, 30], sampleThings, {}],
    ["an invitation", PRESETS.invitation, [1, 3, 10, 14, 30, 40], samplePeople, {}],
    ["a kept figure", PRESETS.kept, [1, 3, 10, 14, 30, 40], sampleKept, {}],
  ] as const)("on %s: names never collide, nothing is nearer another star than its own, targets never overlap", (_label, preset, sizes, make, extra) => {
    const problems: string[] = [];
    let pictures = 0;
    for (const seed of SEEDS) {
      for (const n of sizes) {
        for (let v = 0; v < 2; v++) {
          const options: ConstellationOptions = { width: preset.width, height: preset.height, seed, stars: make(seed, n, v), ...preset.options, ...extra };
          const layout = layoutConstellation(options);
          pictures++;
          const r = layout.report;
          if (r.worst >= 300) problems.push(`seed ${seed}, ${n} stars: a seat was taken that touches something`);
          if (r.foreign || r.overlaps || r.stolen) problems.push(`seed ${seed}, ${n} stars: foreign ${r.foreign}, overlaps ${r.overlaps}, stolen ${r.stolen}`);
          if (problems.length < 8) problems.push(...problemsOf(layout, options, `seed ${seed}, ${n} stars, state ${v}`));
        }
      }
    }
    expect(problems).toEqual([]);
    expect(pictures).toBeGreaterThan(3000);
  });

  it("a figure never moves: lighting a star, or ringing a different one, changes that star and its lines and nothing else", () => {
    const problems: string[] = [];
    for (const seed of SEEDS.slice(0, 150)) {
      for (const preset of [PRESETS.home, PRESETS.cover]) {
        const base = { width: preset.width, height: preset.height, seed, ...preset.options };
        const before = layoutConstellation({ ...base, stars: sampleThings(seed, 10, 0) });
        const after = layoutConstellation({ ...base, stars: sampleThings(seed, 10, 1) });
        const allLit = layoutConstellation({ ...base, stars: sampleThings(seed, 10, 0).map((s) => ({ ...s, state: "lit" as const })) });
        for (let i = 0; i < 10; i++) {
          for (const other of [after, allLit]) {
            if (other.stars[i].x !== before.stars[i].x || other.stars[i].y !== before.stars[i].y) problems.push(`seed ${seed}: star ${i} moved`);
          }
        }
        if (after.scale !== before.scale || allLit.scale !== before.scale) problems.push(`seed ${seed}: the figure was rescaled`);
        // lines only ever join the pairs the shape joins, whatever is lit
        // (a line between two stars that stand very close is too short to draw between their gaps, and is left out)
        const shapeJoins = new Set(figure(seed, 10).edges.map(([a, b]) => `${a}-${b}`));
        for (const l of [before, after, allLit]) for (const line of l.lines) if (!shapeJoins.has(`${line.a}-${line.b}`)) problems.push(`seed ${seed}: a line the shape does not have`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("gives the same layout for the same input, every time", () => {
    for (const seed of SEEDS.slice(0, 40)) {
      const options: ConstellationOptions = { width: 390, height: 228, seed, stars: sampleThings(seed, 12, 0), ...PRESETS.cover.options };
      expect(JSON.stringify(layoutConstellation(options))).toBe(JSON.stringify(layoutConstellation({ ...options, stars: sampleThings(seed, 12, 0) })));
    }
  });
});

/* ---------- particular rules ---------- */

describe("what is drawn", () => {
  const base = { width: 390, height: 228, seed: 26 };

  it("draws lines that never cross, between stars that are both shown", () => {
    for (const n of [3, 10, 14, 30, 40]) {
      const layout = layoutConstellation({ ...base, stars: sampleThings(26, Math.min(n, 30), 0).concat(n > 30 ? sampleKept(26, n).slice(30) : []) });
      for (let i = 0; i < layout.lines.length; i++) {
        for (let j = i + 1; j < layout.lines.length; j++) {
          const a = layout.lines[i];
          const b = layout.lines[j];
          if (a.a === b.a || a.a === b.b || a.b === b.a || a.b === b.b) continue;
          expect(crosses(layout.stars[a.a], layout.stars[a.b], layout.stars[b.a], layout.stars[b.b])).toBe(false);
        }
      }
    }
  });

  it("stops every line short of its stars", () => {
    const layout = layoutConstellation({ ...base, stars: sampleKept(26, 10), ...PRESETS.cover.options });
    for (const line of layout.lines) {
      const a = layout.stars[line.a];
      const b = layout.stars[line.b];
      const part = line.parts[0];
      expect(Math.hypot(part.x1 - a.x, part.y1 - a.y)).toBeGreaterThan(a.r * 1.5);
      expect(Math.hypot(part.x2 - b.x, part.y2 - b.y)).toBeGreaterThan(b.r * 1.5);
    }
  });

  it("makes a line gold only between two lit stars, and dotted to a hollow one", () => {
    const stars = sampleThings(26, 10, 0);
    const layout = layoutConstellation({ ...base, stars, ...PRESETS.cover.options });
    for (const line of layout.lines) expect(line.lit).toBe(stars[line.a].state === "lit" && stars[line.b].state === "lit");
    expect(layout.lines.some((line) => line.lit)).toBe(true);
    expect(layout.lines.some((line) => !line.lit)).toBe(true);
  });

  it("draws one star as the brand's north star: the brightest, in the middle of its box, with nothing joined to it", () => {
    const layout = layoutConstellation({ width: 358, height: 196, seed: 20, stars: [{ id: "you", name: "Lydia", state: "lit", mag: 1 }], ...PRESETS.invitation.options });
    expect(layout.stars).toHaveLength(1);
    expect(layout.lines).toEqual([]);
    expect(layout.stars[0].lead).toBe(true);
    // centred in the room the padding leaves
    expect(layout.stars[0].x).toBeCloseTo(66 + (358 - 132) / 2, 6);
    expect(layout.stars[0].y).toBeCloseTo(22 + (196 - 46) / 2, 6);
    expect(layout.names.map((name) => name.text)).toEqual(["Lydia"]);
  });

  it("has exactly one brightest star in a figure, and only when it is lit", () => {
    const stars = sampleKept(7, 14);
    expect(layoutConstellation({ ...base, seed: 7, stars }).stars.filter((s) => s.lead)).toHaveLength(1);
    const dark = stars.map((s, i) => (i === 0 ? { ...s, state: "hollow" as const } : s));
    expect(layoutConstellation({ ...base, seed: 7, stars: dark }).stars.filter((s) => s.lead)).toHaveLength(0);
  });

  it("draws stars smaller as a plan grows past twelve, twenty and twenty-eight", () => {
    const size = (n: number) => layoutConstellation({ ...base, stars: sampleKept(26, n) }).size;
    expect(size(12)).toBe(1);
    expect(size(13)).toBe(0.82);
    expect(size(21)).toBe(0.7);
    expect(size(29)).toBe(0.62);
  });

  it("names every star up to twelve, then only the tag", () => {
    const named = (n: number) => layoutConstellation({ ...base, stars: sampleThings(26, n, 0), labels: "auto", links: "tag" });
    const twelve = named(12);
    expect(twelve.names.length + twelve.report.dropped).toBe(12);
    const thirteen = named(13);
    expect(thirteen.names).toHaveLength(1);
    expect(thirteen.names[0].pill).toBe(true);
  });

  it("makes the tag gold only where it can be pressed; a tag that cannot be pressed is glass", () => {
    const stars = sampleThings(26, 10, 0);
    const pressable = layoutConstellation({ ...base, stars, ...PRESETS.home.options });
    const tag = pressable.names.find((name) => name.pill)!;
    expect(tag.gold).toBe(true);
    expect(tag.text).toBe("Car · needs you");
    expect(tag.arrow).not.toBeNull();
    expect(pressable.links.map((link) => link.label)).toEqual(["Car, needs you"]);

    const still = layoutConstellation({ ...base, stars, ...PRESETS.home.options, links: undefined });
    const glass = still.names.find((name) => name.pill)!;
    expect(glass.gold).toBe(false);
    expect(glass.arrow).toBeNull();
    expect(still.links).toEqual([]);
  });

  it("on a cover, lets the tag and each named hollow star be pressed, and never a lit one", () => {
    const stars = sampleThings(26, 10, 0);
    const layout = layoutConstellation({ ...base, stars, ...PRESETS.cover.options });
    const pressed = layout.links.map((link) => link.starId).sort();
    const named = layout.names.map((name) => name.starId).sort();
    expect(pressed).toEqual(named);
    for (const link of layout.links) expect(stars[link.star].state).not.toBe("lit");
    for (const link of layout.links) for (const t of link.targets) expect(Math.min(t.width, t.height)).toBeGreaterThanOrEqual(43.9);
  });

  it("names a guest's own star \"You\" in glass, always, and lets nothing in a guest's picture be pressed", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const stars = samplePeople(seed, 9, seed % 3);
      const layout = layoutConstellation({ width: 358, height: 196, seed, stars, ...PRESETS.invitation.options });
      const you = layout.names.filter((name) => name.you);
      expect(you, `seed ${seed}`).toHaveLength(1);
      expect(you[0].text).toBe("You");
      expect(you[0].pill).toBe(true);
      expect(you[0].gold).toBe(false);
      expect(layout.links).toEqual([]);
    }
  });

  it("keeps only what was lit: a kept figure leaves out a guest who could not come, with their lines", () => {
    const stars = sampleKept(26, 9).map((s, i) => (i === 8 ? { ...s, state: "hollow" as const } : s));
    const layout = layoutConstellation({ width: 358, height: 272, seed: 26, stars, ...PRESETS.kept.options });
    expect(layout.stars[8].visible).toBe(false);
    expect(layout.lines.some((line) => line.a === 8 || line.b === 8)).toBe(false);
    expect(layout.names.some((name) => name.star === 8)).toBe(false);
    expect(layout.lines.every((line) => line.lit)).toBe(true);
    // and nobody else has moved
    const everyone = layoutConstellation({ width: 358, height: 272, seed: 26, stars: sampleKept(26, 9), ...PRESETS.kept.options });
    for (let i = 0; i < 8; i++) expect([layout.stars[i].x, layout.stars[i].y]).toEqual([everyone.stars[i].x, everyone.stars[i].y]);
  });

  it("a kept figure stays whole: when someone in the middle could not come, their neighbours are joined (finding D19)", () => {
    type Pair = readonly [number, number];
    /** How many pieces these lines leave these stars in. */
    const piecesOf = (stars: readonly number[], lines: readonly Pair[]) => {
      const piece = new Map(stars.map((index) => [index, index]));
      const find = (index: number): number => (piece.get(index) === index ? index : find(piece.get(index) as number));
      for (const [a, b] of lines) piece.set(find(a), find(b));
      return new Set(stars.map(find)).size;
    };
    const same = (line: { a: number; b: number }, [a, b]: Pair) => (line.a === a && line.b === b) || (line.a === b && line.b === a);
    let gaps = 0;
    let drawn = 0;
    for (let seed = 1; seed <= 150; seed++) {
      for (const n of [5, 7, 9, 12]) {
        const everyone = layoutConstellation({ width: 358, height: 272, seed, stars: sampleKept(seed, n), ...PRESETS.kept.options });
        // two people in the middle of the list did not come (slot 0 is the organizer's own star)
        const away = new Set([1 + (seed % (n - 2)), 1 + ((seed * 7) % (n - 2))]);
        const stars = sampleKept(seed, n).map((star, index) => (away.has(index) ? { ...star, state: "hollow" as const } : star));
        const layout = layoutConstellation({ width: 358, height: 272, seed, stars, ...PRESETS.kept.options });
        const where = `seed ${seed}, ${n} stars, without ${[...away].join(" and ")}`;
        const here = layout.stars.filter((star) => star.visible).map((star) => star.index);
        const edges = figure(seed, n).edges;
        const kept = edges.filter(([a, b]) => !away.has(a) && !away.has(b));
        const bridges = bridgesAcrossGaps(edges, layout.stars, (star) => star.visible, kept);

        // one figure, whoever is missing, with only as many lines added as there were pieces to join
        const pieces = piecesOf(here, kept);
        expect(piecesOf(here, [...kept, ...bridges]), where).toBe(1);
        expect(bridges, where).toHaveLength(pieces - 1);
        // nobody has moved, and nothing that is drawn touches the missing
        for (const star of layout.stars) expect([star.x, star.y], where).toEqual([everyone.stars[star.index].x, everyone.stars[star.index].y]);
        expect(layout.lines.some((line) => away.has(line.a) || away.has(line.b)), where).toBe(false);
        // what the picture draws is the figure's own lines and those joins, in gold, and nothing else
        for (const line of layout.lines) {
          expect(line.lit, where).toBe(true);
          expect(kept.some((edge) => same(line, edge)) || bridges.some((edge) => same(line, edge)), where).toBe(true);
        }
        // a join is drawn like any other line (one too short to see between two stars that all but touch is left out, as ever)
        for (const [a, b] of bridges) {
          const far = Math.hypot(layout.stars[a].x - layout.stars[b].x, layout.stars[a].y - layout.stars[b].y) > (layout.stars[a].r + layout.stars[b].r) * 1.75 + 3 * layout.size + 3;
          expect(layout.lines.some((line) => same(line, [a, b])), where).toBe(far);
          if (far) drawn++;
        }
        if (pieces > 1) gaps++;
      }
    }
    // The test means something: in most of these figures the missing stars did cut it apart.
    expect(gaps).toBeGreaterThan(200);
    expect(drawn).toBeGreaterThan(200);
  });

  it("joins nothing in a figure that is whole, and nothing in a picture that is not kept", () => {
    const whole = layoutConstellation({ width: 358, height: 272, seed: 26, stars: sampleKept(26, 9), ...PRESETS.kept.options });
    expect(whole.lines).toHaveLength(figure(26, 9).edges.length);
    // Before the trip a hollow star keeps its dotted lines: nothing is bridged.
    const stars = sampleKept(26, 9).map((star, index) => (index === 3 ? { ...star, state: "hollow" as const } : star));
    const before = layoutConstellation({ width: 358, height: 272, seed: 26, stars, labels: "all" });
    expect(before.lines).toHaveLength(figure(26, 9).edges.length);
  });

  it("keeps a deleted thing's slot: with the stored frame, no other star moves", () => {
    const frame = figureFrame(26, 10).frame;
    const options = { width: 390, height: 208, seed: 26, frame, ...PRESETS.cover.options };
    const whole = layoutConstellation({ ...options, stars: sampleThings(26, 10, 0) });
    const without = layoutConstellation({ ...options, stars: sampleThings(26, 10, 0).map((s, i) => (i === 3 ? { ...s, state: "gone" as const } : s)) });
    for (let i = 0; i < 10; i++) expect([without.stars[i].x, without.stars[i].y]).toEqual([whole.stars[i].x, whole.stars[i].y]);
    expect(without.stars[3].visible).toBe(true);
    expect(without.names.some((name) => name.star === 3)).toBe(false);
    expect(without.links.some((link) => link.star === 3)).toBe(false);
  });

  it("adding a thing keeps every star with its neighbours (the frame may make the whole figure a little smaller)", () => {
    const ten = figure(26, 10);
    const eleven = figure(26, 11);
    expect(eleven.pts.slice(0, 10)).toEqual(ten.pts);
    const a = layoutConstellation({ ...base, stars: sampleKept(26, 10) });
    const b = layoutConstellation({ ...base, stars: sampleKept(26, 11) });
    expect(b.scale).toBeLessThanOrEqual(a.scale);
    // every pair that was joined is still joined
    const joins = (l: ConstellationLayout) => new Set(l.lines.map((line) => `${line.a}-${line.b}`));
    for (const join of joins(a)) expect(joins(b).has(join)).toBe(true);
  });

  it("grows names with the person's text size, and leaves off the ones that no longer fit", () => {
    const stars = sampleThings(26, 10, 0);
    const usual = layoutConstellation({ ...base, stars, ...PRESETS.cover.options });
    const large = layoutConstellation({ ...base, height: 296, stars, ...PRESETS.cover.options, em: 1.3 });
    expect(large.names[0].fontSize).toBeCloseTo(usual.names[0].fontSize * 1.3, 6);
    const huge = layoutConstellation({ ...base, stars, ...PRESETS.cover.options, em: 2 });
    expect(huge.report.worst).toBeLessThan(300);
    expect(huge.names.length).toBeLessThanOrEqual(usual.names.length);
  });

  it("gives the caption's lane to a tag that has no clean seat beside its star", () => {
    let taken = 0;
    let kept = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const layout = layoutConstellation({ width: 330, height: 188, seed, stars: sampleThings(seed, 10, 0), caption: "Each thing you book lights a star.", ...PRESETS.home.options });
      if (layout.caption) kept++;
      else taken++;
      // never both in the same place
      const tag = layout.names.find((name) => name.pill);
      if (layout.caption && tag) expect(tag.y + tag.height).toBeLessThanOrEqual(188 - 13 - 12 + 0.001);
    }
    expect(kept).toBeGreaterThan(0);
    expect(taken).toBeGreaterThan(0);
  });

  it("draws nothing, and does not fail, for a plan with no stars yet", () => {
    const layout = layoutConstellation({ width: 330, height: 188, seed: 1, stars: [] });
    expect(layout.stars).toEqual([]);
    expect(layout.lines).toEqual([]);
    expect(constellationSvg(layout, { id: "c" })).toContain("<svg");
  });
});

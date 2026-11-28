// The small geometry kit the constellation layout is built from. Pure.

export type Point = { x: number; y: number };
/** [x0, y0, x1, y1]. */
export type Box = [number, number, number, number];

export const RAD = Math.PI / 180;

/** One decimal place: what coordinates are written with. */
export const f1 = (n: number): number => Math.round(n * 10) / 10;
/** Two decimal places. */
export const f2 = (n: number): number => Math.round(n * 100) / 100;
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function orient(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** True when segment a-b properly crosses segment c-d. */
export function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = orient(c, d, a);
  const d2 = orient(c, d, b);
  const d3 = orient(a, b, c);
  const d4 = orient(a, b, d);
  return d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0;
}

/** Distance from point p to segment a-b. */
export function distSeg(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len = vx * vx + vy * vy;
  const t = len ? clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / len, 0, 1) : 0;
  const dx = a.x + vx * t - p.x;
  const dy = a.y + vy * t - p.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function dist(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** The smaller angle between two directions, in radians. */
export function angleBetween(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}

export function boxHit(a: Box | readonly number[], b: Box | readonly number[]): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

/** True when segment p-q touches box b. */
export function segBox(p: Point, q: Point, b: Box | readonly number[]): boolean {
  if (Math.max(p.x, q.x) < b[0] || Math.min(p.x, q.x) > b[2] || Math.max(p.y, q.y) < b[1] || Math.min(p.y, q.y) > b[3]) return false;
  if (p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3]) return true;
  if (q.x > b[0] && q.x < b[2] && q.y > b[1] && q.y < b[3]) return true;
  const c: Point[] = [
    { x: b[0], y: b[1] },
    { x: b[2], y: b[1] },
    { x: b[2], y: b[3] },
    { x: b[0], y: b[3] },
  ];
  for (let i = 0; i < 4; i++) if (crosses(p, q, c[i], c[(i + 1) % 4])) return true;
  return false;
}

/** Distance from a box to a point (0 when the point is inside). */
export function boxDist(b: Box | readonly number[], p: Point): number {
  const dx = Math.max(b[0] - p.x, 0, p.x - b[2]);
  const dy = Math.max(b[1] - p.y, 0, p.y - b[3]);
  return Math.sqrt(dx * dx + dy * dy);
}

/** The box around a set of points. */
export function bounds(pts: readonly Point[]): Box {
  let x0 = 1e9;
  let x1 = -1e9;
  let y0 = 1e9;
  let y1 = -1e9;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return [x0, y0, x1, y1];
}

/**
 * The outline of a four-pointed star: the shape every star in the product is drawn with.
 * `tall` stretches it upward (1.28 for a star, 20 for the fine flare of the brightest one);
 * `k` is how thick its waist is.
 */
export function sparkle(x: number, y: number, r: number, tall = 1, k = 0.14): string {
  const ry = r * (tall || 1);
  const a = k * r;
  const b = k * ry;
  return (
    `M${f2(x)},${f2(y - ry)}Q${f2(x + a)},${f2(y - b)} ${f2(x + r)},${f2(y)}` +
    `Q${f2(x + a)},${f2(y + b)} ${f2(x)},${f2(y + ry)}Q${f2(x - a)},${f2(y + b)} ${f2(x - r)},${f2(y)}` +
    `Q${f2(x - a)},${f2(y - b)} ${f2(x)},${f2(y - ry)}Z`
  );
}

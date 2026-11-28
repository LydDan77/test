// A small seeded random number generator (mulberry32). The same seed always gives the same
// run of numbers, on a server and in a browser, which is what lets a plan's constellation be
// drawn anywhere and come out the same. Pure.

/** Returns a function that gives the next number in [0, 1) each time it is called. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A plan's seed: a whole number made once from the plan's id (FNV-1a, 32 bits). The same id
 * always gives the same seed, so the same plan always draws the same figure.
 *
 *   seedFromId(plan.id)   // 2166136261-ish, stable for that id
 */
export function seedFromId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Keep it comfortably inside the range where seed * 104729 is still an exact whole number.
  return (h >>> 0) % 1_000_000_007;
}

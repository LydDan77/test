import "server-only";

import { cached, invalidateCached, isStampedAhead, peekCached } from "@/lib/cache";

// Leaving a source alone for a while.
//
// A source that answers 429 has said "not now", and one that has just timed out is unlikely to
// be back a second later. Either way the right thing is to stop asking it for a while and, where
// there is another source, to ask that one instead. The pause is kept in the shared cache table,
// so every server instance honours it, and each source has its own: pausing one never holds
// back another.
//
// Without the table (it cannot be reached) nothing is remembered: every call asks the source
// and simply reports what happens.

/**
 * Why a source is being left alone.
 *  - "rate_limited": it said we have asked too often. Nothing is wrong; wait until its
 *    allowance can have started again.
 *  - "failing": it did not answer, or answered with an error of its own. A short wait.
 */
export type PauseKind = "rate_limited" | "failing";

export type SourcePause = {
  kind: PauseKind;
  /** The source is not asked again before this. */
  until: Date;
  /** What it said, for logs. Not wording for people. */
  detail: string;
};

type StoredPause = { since: string; reason: string; kind?: PauseKind };

/** The names are part of the stored keys: never rename one. */
export type PausableSource = "open-meteo:forecast" | "open-meteo:archive" | "met-norway";

const pauseKey = (source: PausableSource) => `v1:${source}:paused`;

/** The pause a source is under at `now`, or null when it may be asked. Never throws. */
export async function sourcePause(source: PausableSource, now: Date): Promise<SourcePause | null> {
  try {
    const row = await peekCached<StoredPause>(pauseKey(source));
    if (!row || !row.ok || row.data === null || row.expiresAt.getTime() <= now.getTime()) return null;
    // A pause noted by a clock that was ahead (a development server looking at another day)
    // would hold the source back until that day really came (finding P20).
    if (isStampedAhead(row.fetchedAt, now)) return null;
    // A pause stored before kinds existed was always a rate limit.
    return { kind: row.data.kind === "failing" ? "failing" : "rate_limited", until: row.expiresAt, detail: row.data.reason };
  } catch {
    // The cache table cannot be read: carry on as if there were no pause.
    return null;
  }
}

/**
 * Leaves `source` alone for `pauseMs` from `now`. Never throws.
 *
 * A pause already in force is kept as it is (when two requests are refused at the same moment,
 * the first one's pause stands), with one exception: a rate limit replaces a short "failing"
 * pause, because it lasts longer and says more.
 */
export async function pauseSource(source: PausableSource, kind: PauseKind, pauseMs: number, detail: string, now: Date): Promise<void> {
  const key = pauseKey(source);
  try {
    const current = await sourcePause(source, now);
    if (current && current.kind === "failing" && kind === "rate_limited") await invalidateCached(key);
  } catch {
    // Nothing to replace, or no table: cached() below copes with both.
  }
  await cached<StoredPause>(key, pauseMs, async () => ({ since: now.toISOString(), reason: detail, kind }), { now });
}

import "server-only";

import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { newId } from "@/lib/ids";
import { isValidSlug } from "@/lib/slugs";

// An address a page has given up, kept out of anybody else's reach for a while (finding S17).
//
// When a page's address is changed (or its account goes), the old address is still out there:
// posted in a group chat, printed under a scan code. If another account could take it the next
// minute, those links would open a stranger's page, reply form and all. So a released address
// is held for 90 days: nobody but the account that had it can take it.
//
//   holdAddress(slug, ownerId)       remember that `ownerId` has just given `slug` up
//   addressIsHeld(slug, askingId)    true while somebody else's hold on it stands
//
// WHERE IT IS KEPT. The schema is frozen and has no table for this, so a hold is one row in
// signal_cache (a key, a time to forget it, a small payload), under a key no feed uses:
// "held-address:<slug>". The cache's own housekeeping removes it a month after it ends. It is a
// stopgap that fits in the tables there are: when the schema next opens, give holds a table of
// their own (slug, owner, until) and keep these two functions.

const HOLD_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const keyOf = (slug: string) => `held-address:${slug}`;

/** Remembers that the account `ownerId` has just given up the address `slug`. Never throws: a hold that cannot be written must not undo the change that caused it. */
export async function holdAddress(slug: string, ownerId: string, now = new Date()): Promise<void> {
  if (!isValidSlug(slug)) return;
  const until = new Date(now.getTime() + HOLD_DAYS * DAY_MS);
  const t = schema.signalCache;
  try {
    const db = await getDb();
    await db
      .insert(t)
      .values({ id: newId(), key: keyOf(slug), ok: true, payload: { ownerId }, fetchedAt: now, expiresAt: until })
      .onConflictDoUpdate({ target: t.key, set: { ok: true, payload: { ownerId }, fetchedAt: now, expiresAt: until, updatedAt: sql`now()` } });
  } catch (error) {
    console.error("[share page] could not hold a released address:", error instanceof Error ? error.message : error);
  }
}

/**
 * True while `slug` was given up in the last 90 days by an account other than `askingId`.
 * The account that had it may always take it back.
 */
export async function addressIsHeld(slug: string, askingId: string, now = new Date()): Promise<boolean> {
  if (!isValidSlug(slug)) return false;
  const db = await getDb();
  const [row] = await db.select({ payload: schema.signalCache.payload, expiresAt: schema.signalCache.expiresAt }).from(schema.signalCache).where(eq(schema.signalCache.key, keyOf(slug))).limit(1);
  if (!row || row.expiresAt.getTime() <= now.getTime()) return false;
  const holder = row.payload && typeof row.payload === "object" ? (row.payload as { ownerId?: unknown }).ownerId : null;
  return holder !== askingId;
}

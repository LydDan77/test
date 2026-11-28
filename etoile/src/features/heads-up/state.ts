import "server-only";

import { and, eq, lt } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { BriefingState } from "@/lib/domain";
import { isId } from "@/lib/ids";
import { BRIEFING_CATEGORIES, parseMuteKey, type BriefingCategory, type BriefingStateInput } from "@/lib/intel/briefing-types";

// What a person did with Heads up items: the briefing_states table.
//
// Items are worked out fresh on every read and never stored. A row here says "this person
// marked this item done (or dismissed it) while it was in this value band", which is what lets
// the item stay away until it gets worse. "Mute this kind for this plan" is stored in the same
// table under a key no item can have (muteKey). Every statement is scoped to the user id.
//
// Not actions: nothing here checks who is asking. ./actions and ./queries do.

/** The longest an item key can be. Real keys are a plan id, a rule's subject and at most a link hash. */
export const MAX_ITEM_KEY_LENGTH = 300;
/** Marks older than this are forgotten: whatever they were about is long gone. */
const FORGET_AFTER_DAYS = 180;

/** The plan id a key begins with, or null when it is not an item key at all. Mute keys carry theirs second. */
export function planIdOfKey(itemKey: string): string | null {
  const mute = parseMuteKey(itemKey);
  if (mute) return isId(mute.planId) ? mute.planId : null;
  const planId = itemKey.split(":", 1)[0];
  return isId(planId) && itemKey.length > planId.length + 1 && itemKey[planId.length] === ":" ? planId : null;
}

/** A value band as it is stored: a rank, a colon, and a few words ("2:past the best day"). */
export function isBucket(value: string): boolean {
  return /^\d{1,5}:[^\u0000-\u001f]{0,120}$/.test(value);
}

/** Every mark the person has, for buildBriefing's `states`. One query. */
export async function readHeadsUpStates(userId: string): Promise<BriefingStateInput[]> {
  const db = await getDb();
  return db
    .select({ itemKey: schema.briefingStates.itemKey, state: schema.briefingStates.state, bucket: schema.briefingStates.bucket })
    .from(schema.briefingStates)
    .where(eq(schema.briefingStates.userId, userId));
}

/** Records (or replaces) the person's mark on one item. */
export async function writeHeadsUpState(userId: string, mark: { itemKey: string; planId: string; state: BriefingState; bucket: string }, now: Date = new Date()): Promise<void> {
  const db = await getDb();
  await db
    .insert(schema.briefingStates)
    .values({ userId, itemKey: mark.itemKey, planId: mark.planId, state: mark.state, bucket: mark.bucket })
    .onConflictDoUpdate({
      target: [schema.briefingStates.userId, schema.briefingStates.itemKey],
      set: { state: mark.state, bucket: mark.bucket, planId: mark.planId, updatedAt: now },
    });
  // Housekeeping: a mark nobody has touched in half a year is about something long past.
  const cutoff = new Date(now.getTime() - FORGET_AFTER_DAYS * 86_400_000);
  await db.delete(schema.briefingStates).where(and(eq(schema.briefingStates.userId, userId), lt(schema.briefingStates.updatedAt, cutoff)));
}

/** Removes the person's mark on one item, so it shows again. True when there was one. */
export async function clearHeadsUpState(userId: string, itemKey: string): Promise<boolean> {
  const db = await getDb();
  const removed = await db
    .delete(schema.briefingStates)
    .where(and(eq(schema.briefingStates.userId, userId), eq(schema.briefingStates.itemKey, itemKey)))
    .returning({ id: schema.briefingStates.id });
  return removed.length > 0;
}

/** The kinds a person has muted for one plan, in the fixed order of BRIEFING_CATEGORIES. */
export function mutedKinds(states: readonly BriefingStateInput[], planId: string): BriefingCategory[] {
  const muted = new Set<BriefingCategory>();
  for (const row of states) {
    const mute = parseMuteKey(row.itemKey);
    if (mute && mute.planId === planId) muted.add(mute.category);
  }
  return BRIEFING_CATEGORIES.filter((category) => muted.has(category));
}

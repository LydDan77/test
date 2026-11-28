"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, formText, invalid, ok, type ActionResult } from "@/lib/action";
import { findOwnedPlan, requireUser } from "@/lib/auth";
import type { BriefingState } from "@/lib/domain";
import { isId } from "@/lib/ids";
import { BRIEFING_CATEGORIES, muteKey, parseMuteKey } from "@/lib/intel/briefing-types";
import { MAX_ITEM_KEY_LENGTH, clearHeadsUpState, isBucket, planIdOfKey, writeHeadsUpState } from "./state";

// What a person can do with a Heads up item: mark it done, dismiss it, bring it back, and mute
// (or unmute) a whole kind for one plan. Every action checks who is asking and that the plan
// the item belongs to is theirs, and only ever writes rows with their own user id.
//
// A form for an item sends two hidden fields, both straight from the item:
//
//   <input type="hidden" name="key" value={item.key} />
//   <input type="hidden" name="bucket" value={item.bucket} />
//
// The bucket is the value band the item was in when the person acted. It is what lets the item
// stay away until things get worse, so send the one the person was looking at.

export type HeadsUpResult = ActionResult<{ key: string }>;

const GONE = "That is no longer on your list.";

const markSchema = z.object({
  key: z.string().min(3, GONE).max(MAX_ITEM_KEY_LENGTH, GONE),
  bucket: z.string().refine(isBucket, GONE),
});

async function mark(state: BriefingState, formData: FormData): Promise<HeadsUpResult> {
  // 1. Who is asking.
  const user = await requireUser();
  // 2. What was sent.
  const parsed = markSchema.safeParse({ key: formText(formData, "key"), bucket: formText(formData, "bucket") });
  if (!parsed.success) return invalid(parsed.error);
  const { key, bucket } = parsed.data;
  // A mute has its own actions; an item key begins with the id of the plan it belongs to.
  const planId = parseMuteKey(key) ? null : planIdOfKey(key);
  if (!planId) return fail(GONE);
  // 3. The plan, only if this person owns it. Someone else's plan and no plan are the same answer.
  const plan = await findOwnedPlan(user.id, planId);
  if (!plan) return fail(GONE);
  // 4. Write.
  await writeHeadsUpState(user.id, { itemKey: key, planId: plan.id, state, bucket });
  refresh();
  return ok({ key });
}

/**
 * Marks a Heads up item as done. Fields: `key` and `bucket`, both from the item.
 * The item leaves the list and stays away unless it gets worse (a deadline crossed, a delay
 * growing). Works with useActionState, or as `<form action={markHeadsUpDone.bind(null, null)}>`.
 */
export async function markHeadsUpDone(_prev: HeadsUpResult | null, formData: FormData): Promise<HeadsUpResult> {
  return mark("done", formData);
}

/**
 * Dismisses a Heads up item. Fields: `key` and `bucket`, both from the item.
 * Like "done", it stays away unless it gets worse. The two are kept apart so a screen can say
 * "Done" or "Dismissed" in the list of things put away.
 */
export async function dismissHeadsUp(_prev: HeadsUpResult | null, formData: FormData): Promise<HeadsUpResult> {
  return mark("dismissed", formData);
}

/**
 * Brings back an item the person marked done or dismissed (the "undo"). Field: `key`.
 * Succeeds quietly when there was nothing to undo.
 */
export async function restoreHeadsUp(_prev: HeadsUpResult | null, formData: FormData): Promise<HeadsUpResult> {
  const user = await requireUser();
  const key = formText(formData, "key");
  if (key.length < 3 || key.length > MAX_ITEM_KEY_LENGTH || parseMuteKey(key)) return fail(GONE);
  // The row is found by the person's own id and the key together, so nobody else's mark can be reached.
  await clearHeadsUpState(user.id, key);
  refresh();
  return ok({ key });
}

export type MuteResult = ActionResult<{ planId: string; category: string }>;

const muteSchema = z.object({
  planId: z.string().refine(isId, "That plan is no longer there."),
  category: z.enum(BRIEFING_CATEGORIES, "Choose what to mute."),
});

async function setMute(muted: boolean, formData: FormData): Promise<MuteResult> {
  const user = await requireUser();
  const parsed = muteSchema.safeParse({ planId: formText(formData, "planId"), category: formText(formData, "category") });
  if (!parsed.success) return invalid(parsed.error);
  const plan = await findOwnedPlan(user.id, parsed.data.planId);
  if (!plan) return fail("That plan is no longer there.");
  const key = muteKey(plan.id, parsed.data.category);
  if (muted) await writeHeadsUpState(user.id, { itemKey: key, planId: plan.id, state: "dismissed", bucket: "0:muted" });
  else await clearHeadsUpState(user.id, key);
  refresh();
  return ok({ planId: plan.id, category: parsed.data.category });
}

/**
 * "Mute this kind for this plan". Fields: `planId`, and `category` (an item's `category`:
 * "weather", "roads", "news" …). Every item of that kind leaves that plan's list, except an
 * "important" one from an official source, which is never muted.
 */
export async function muteHeadsUpKind(_prev: MuteResult | null, formData: FormData): Promise<MuteResult> {
  return setMute(true, formData);
}

/** Undoes muteHeadsUpKind. Fields: `planId`, `category`. */
export async function unmuteHeadsUpKind(_prev: MuteResult | null, formData: FormData): Promise<MuteResult> {
  return setMute(false, formData);
}

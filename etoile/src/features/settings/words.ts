// Small rules and words the settings screens and their actions share. Pure: no database, no
// React, nothing server-only, so a Client Component may import it.

import type { PlaceRef } from "@/lib/domain";
import type { NewsSourceKind } from "@/lib/intel/signals";

/** The word a person types before their account is deleted. Shown as it is; any capitals are accepted. */
export const DELETE_WORD = "delete";

/**
 * Her phone number, or null when she has not added one. It is kept with her home place
 * (`users.home.phone`): the users table has no column of its own for it. updatePhone() in
 * ./actions writes it; a share page never shows a place's phone.
 */
export function userPhone(user: { home: Pick<PlaceRef, "phone"> }): string | null {
  return user.home.phone?.trim() || null;
}

/**
 * What is wrong with a phone number as typed, as a sentence that says what to do, or null when
 * it will do. Kept as she wrote it: any of the ways people write a number (spaces, dashes,
 * brackets, a leading plus, an extension), as long as it has 7 to 15 digits.
 */
export function phoneProblem(phone: string): string | null {
  const text = phone.trim();
  if (text.length > 40) return "That is too long for a phone number. Leave out anything but the number.";
  if (!/^[+(]?[\d\s().\-]+(?:\s?(?:x|ext\.?)\s?\d{1,6})?$/i.test(text)) return "Use digits, like 612 555 0142. A plus sign at the start is fine.";
  const digits = text.replace(/(?:x|ext\.?)\s?\d{1,6}$/i, "").replace(/\D/g, "").length;
  if (digits < 7) return "That looks too short. Add the area code too, like 612 555 0142.";
  if (digits > 15) return "That looks too long for a phone number. Check it and try again.";
  return null;
}

/** What a news source is for, in a few plain words, under its name. */
export function newsSourceWords(kind: NewsSourceKind): string {
  switch (kind) {
    case "general":
      return "The day’s news, for anything that touches a trip";
    case "travel":
      return "News about airlines, airports and hotels";
    case "official":
      return "Health notices for the places you’re going";
  }
}

/** "1 place", "3 places". */
export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * What goes when the account is deleted, as one sentence part for the sheet that asks first:
 * "your 2 plans with everyone and everything in them, the 1 page you shared and your 4 clocks".
 */
export function accountLosing(contents: { plans: number; pages: number; clocks: number }): string {
  const parts: string[] = [];
  if (contents.plans > 0) parts.push(`your ${countOf(contents.plans, "plan")} with everyone and everything in ${contents.plans === 1 ? "it" : "them"}`);
  if (contents.pages > 0) parts.push(`the ${countOf(contents.pages, "page")} you made to share, which ${contents.pages === 1 ? "stops" : "stop"} working for the people you sent ${contents.pages === 1 ? "it" : "them"} to`);
  parts.push(contents.clocks > 0 ? `your ${countOf(contents.clocks, "clock")}` : "your clocks");
  parts.push("everything kept in your sky");
  const last = parts.pop() as string;
  return `${parts.join(", ")} and ${last}`;
}

// Small helpers for the words the booking screens show. Pure, and safe on both sides.

/**
 * Straight apostrophes become the typographic one the drawn screens use ("we’ll", "Who’s
 * flying"). The booking logic writes its sentences with straight ones; every sentence of its
 * that reaches a screen goes through this. Never a value to copy: that is pasted as it is.
 */
export function curly(text: string): string {
  return text.replace(/'/g, "’");
}

export function curlyOrNot<T extends string | undefined | null>(text: T): T {
  return (typeof text === "string" ? curly(text) : text) as T;
}

/**
 * The booking logic says "household" for people who travel together. A trip says "group" and
 * work says "team": its sentences take the plan's own word here ("everyone in your group").
 */
export function inPlanWords(text: string, words: { party: string; parties: string }): string {
  if (words.party === "household") return text;
  return text.replace(/\bhouseholds\b/g, words.parties).replace(/\bhousehold\b/g, words.party);
}

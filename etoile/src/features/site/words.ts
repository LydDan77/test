// The words of the Share page tool that more than one of its files needs. Pure: a client
// component may import it (the address field says what is wrong as she types).

import { pageAddress } from "@/lib/guest/address";
import type { RsvpQuestion } from "@/lib/domain";
import { SLUG_MAX_LENGTH, SLUG_MIN_LENGTH, type SlugProblem } from "@/lib/slugs";

/** The questions the page can ask with a reply, each answered on a small screen of its own. */
export const BUILT_IN_QUESTIONS: readonly { field: "diet" | "arrival" | "ride"; builtIn: NonNullable<RsvpQuestion["builtIn"]>; label: string; type: RsvpQuestion["type"]; ask: string; sub: string }[] = [
  { field: "diet", builtIn: "dietary", label: "Any dietary needs?", type: "text", ask: "What they can’t eat", sub: "Allergies and the rest, in their own words" },
  { field: "arrival", builtIn: "arrival", label: "How are you getting here, and when?", type: "text", ask: "How they’re getting there", sub: "A flight number and a time, or “driving, about 4 PM”" },
  { field: "ride", builtIn: "needs_ride", label: "Do you need a ride when you arrive?", type: "yes_no", ask: "Whether they need a ride", sub: "Yes or no, with how they’re arriving" },
];

/**
 * Why an address cannot be the page's, as a sentence that says what to do. `slug` is the
 * address form of what she typed ("Hartley Xmas!" becomes "hartley-xmas"); `origin` is where
 * the app is really being served from, so the address is written as it would really read.
 */
export function addressSentence(problem: SlugProblem | "taken", slug: string, origin: string): string {
  switch (problem) {
    case "empty":
      return "Type a few letters or numbers for the address.";
    case "too_short":
      return `That’s too short. Use at least ${SLUG_MIN_LENGTH} letters or numbers.`;
    case "too_long":
      return `That’s too long. Keep it to ${SLUG_MAX_LENGTH} letters or fewer.`;
    case "characters":
      return "Use only letters, numbers and hyphens.";
    case "reserved":
      return `“${slug}” is a word the app keeps for itself. Add something to it, like “${slug}-2026”.`;
    case "taken":
      return `Someone already has ${pageAddress(origin, slug).shown}. Try adding a year or a place.`;
  }
}

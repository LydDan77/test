// The words that stand for a constellation when it cannot be seen: one sentence naming what is
// lit and what is not, and the same thing as a plain list (DESIGN.md sections 8.1 and 13).
// Pure.

import type { ConstellationStar } from "./layout";

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/**
 * A count as a word: "Seven", "Twelve"; past twelve the digits, "13". For the few places that
 * spell numbers out: Home's sentence ("Two things need you"), a keepsake's line ("Nine of
 * us."), a figure's caption. Everywhere else numbers are digits. This is the one countWord:
 * src/components/ui/text.ts hands it on.
 */
export function countWord(n: number): string {
  return Number.isInteger(n) && n >= 0 && n < WORDS.length ? WORDS[n] : String(n);
}

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const star = (n: number) => (n === 1 ? "star is" : "stars are");

export type DescribeOptions = {
  /** What the picture is of: "The trip as a constellation", "Who's coming, as a constellation". */
  subject?: string;
  /** True for a kept figure: only what was lit is named. */
  kept?: boolean;
  /** The word for a guest's own star ("Yours"), when the viewer is a guest. */
  yours?: string;
};

/**
 * One sentence for a screen reader:
 * "The trip as a constellation. Seven stars are lit: Flights, Stay, Rides, Food, Send ahead,
 * Schedule and Share page. Three are still dark: Car, Who's coming and Groceries."
 */
export function describeConstellation(stars: readonly ConstellationStar[], options: DescribeOptions = {}): string {
  const present = stars.filter((s) => s.state !== "gone");
  const lit = present.filter((s) => s.state === "lit");
  const dark = options.kept ? [] : present.filter((s) => s.state !== "lit");
  const nameOf = (s: ConstellationStar) => (s.you && options.yours ? options.yours : s.name);
  const named = (list: readonly ConstellationStar[]) => {
    const names = list.map(nameOf).filter((name): name is string => !!name);
    // Past twelve the picture stops naming, and so does the sentence: the list underneath does that.
    if (names.length === 0 || names.length > 12) return "";
    // A star with no name in the picture (a to-do) is counted, not named: "Car, Food and 2 more".
    const unnamed = list.length - names.length;
    return `: ${listOf(unnamed > 0 ? [...names, `${unnamed} more`] : names)}`;
  };
  const parts: string[] = [];
  if (options.subject) parts.push(`${options.subject}.`);
  if (present.length === 0) {
    parts.push("No stars yet.");
    return parts.join(" ");
  }
  if (dark.length === 0) {
    parts.push(lit.length === 1 ? `One star, lit${named(lit)}.` : `${countWord(lit.length)} stars, all lit${named(lit)}.`);
    return parts.join(" ");
  }
  if (lit.length === 0) parts.push("No stars are lit yet.");
  else parts.push(`${countWord(lit.length)} ${star(lit.length)} lit${named(lit)}.`);
  parts.push(`${countWord(dark.length)} ${dark.length === 1 ? "is" : "are"} still dark${named(dark)}.`);
  return parts.join(" ");
}

export type StarListItem = { id: string; name: string; state: "lit" | "hollow" | "next"; words: string; href?: string };

/**
 * The same picture as a plain list, in slot order: every named star with where it stands, in
 * plain words. Put it where a screen reader can reach it.
 *
 * The words are a status, never the picture's own ("lit", "dark": finding A22):
 *   a thing     "done", "needs you", "not done yet"
 *   a person    what they answered, from the star's `said` (planPeopleStars() fills it in):
 *               "coming", "can’t make it", "maybe", "no reply yet"
 * A guest's own star that carries no answer reads "coming" when lit and "no reply yet"
 * otherwise; one who said no or maybe hears that, never "not replied yet" (finding F43).
 */
export function constellationList(stars: readonly ConstellationStar[], options: { kept?: boolean; yours?: string } = {}): StarListItem[] {
  const out: StarListItem[] = [];
  for (const s of stars) {
    if (s.state === "gone" || !s.name) continue;
    if (options.kept && s.state !== "lit") continue;
    const mine = !!s.you && !!options.yours;
    const person = mine || !!s.said;
    // A lit star is a yes whatever was noted beside it: the word and the picture never disagree.
    const words = person ? (s.state === "lit" ? "coming" : s.said?.trim() || "no reply yet") : s.state === "lit" ? "done" : s.state === "next" ? "needs you" : "not done yet";
    out.push({ id: s.id, name: mine ? (options.yours as string) : s.name, state: s.state, words, href: s.href });
  }
  return out;
}

/**
 * The one pair of lines on an after-card, the same on every tool (decision 5, finding D14):
 *
 *   afterCardLines("Car", 8)        // { title: "This lights the car's star.", sub: "8 things left after that." }
 *   afterCardLines("Who's coming", 0)   // { title: "This lights the star for Who's coming.", sub: "Nothing left after that." }
 *
 * `tool` is the tool's name as its tile has it; `leftAfter` is how many things the plan will
 * still have once this one is settled. Show the card only on the step where she is about to
 * act, never on a list she opens every day.
 */
export function afterCardLines(tool: string, leftAfter: number): { title: string; sub: string } {
  // One plain word takes the possessive ("the car's star"); a name of several words, or one
  // that is already plural or possessive, reads better after "for".
  const word = tool.trim();
  const simple = /^[A-Za-z]+$/.test(word) && !/s$/i.test(word);
  const title = simple ? `This lights the ${word.toLowerCase()}'s star.` : `This lights the star for ${word}.`;
  const left = Math.max(0, Math.floor(leftAfter));
  return { title, sub: left === 0 ? "Nothing left after that." : `${left} ${left === 1 ? "thing" : "things"} left after that.` };
}

/**
 * The quiet line under Home's figure. For a person's first few trips it explains the idea;
 * after that it counts: "Seven stars lit. Three to go." (DESIGN.md section 12).
 */
export function starCaption(stars: readonly ConstellationStar[], options: { explain?: boolean } = {}): string {
  const present = stars.filter((s) => s.state !== "gone");
  const lit = present.filter((s) => s.state === "lit").length;
  const left = present.length - lit;
  if (present.length > 0 && left === 0) return "Every star is lit.";
  if (options.explain) return "Each thing you book lights a star.";
  if (lit === 0) return `${countWord(left)} to go.`;
  return `${countWord(lit)} ${lit === 1 ? "star" : "stars"} lit. ${countWord(left)} to go.`;
}

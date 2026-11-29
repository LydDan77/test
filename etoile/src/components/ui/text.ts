import { Children, cloneElement, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";

// Small helpers for words people see.

const NBSP = " ";
const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|January|February|March|April|June|July|August|September|October|November|December";
const MONTH_DAY = new RegExp(`\\b(${MONTHS}) (\\d)`, "g");
// "Sat Dec 19": the weekday stays with its date as well (a date is written one way, with no comma).
const WEEKDAY_MONTH = new RegExp(`\\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (?=(?:${MONTHS}) \\d)`, "g");
const TIME_PERIOD = /(\d) (AM|PM)\b/g;

/**
 * Dates and times never break across a line (DESIGN.md section 4): "Dec 5" and "10 AM" are
 * joined with a non-breaking space. Run sentences that are built from data through this.
 *
 *   keepTogether("Book by Dec 5. Leave before 10 AM.")   // "Book by Dec 5. Leave before 10 AM."
 */
export function keepTogether(text: string): string {
  return text.replace(WEEKDAY_MONTH, `$1${NBSP}`).replace(MONTH_DAY, `$1${NBSP}$2`).replace(TIME_PERIOD, `$1${NBSP}$2`);
}

/**
 * The same for anything a component is given to show: strings are joined up, and so are the
 * strings inside plain elements (<strong>, <b>, <span>, a fragment). Every component of the
 * system that shows a sentence runs it through this, so "Dec 5" and "10 AM" stay whole without
 * anyone having to remember. Other components inside are left alone.
 */
export function tidy(node: ReactNode): ReactNode {
  if (typeof node === "string") return keepTogether(node);
  if (Array.isArray(node)) return Children.map(node, tidy);
  if (isValidElement(node) && (typeof node.type === "string" || node.type === Fragment)) {
    const element = node as ReactElement<{ children?: ReactNode }>;
    if (element.props.children === undefined || element.props.children === null) return node;
    return cloneElement(element, undefined, tidy(element.props.children));
  }
  return node;
}

/**
 * A count as a word, for the two places that spell numbers out: Home's sentence ("Two things
 * need you") and a keepsake's line ("Nine of us."). Everywhere else numbers are digits. Past
 * twelve it gives the digits. (One function for the whole system: it lives with the words that
 * stand for a constellation.)
 */
export { countWord } from "@/lib/constellation/describe";

/** "1 thing left", "3 things left". */
export function thingsLeft(count: number): string {
  return `${count} ${count === 1 ? "thing" : "things"} left`;
}

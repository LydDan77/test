// The words a plan's own screens say (Trips, the trip, its settings). Pure: no database, no
// React, no clock of its own. Everything here turns facts the plan view already holds into the
// few phrases the screens need, so the screens themselves only lay things out.
//
// A plan's template changes the words: nothing here says "family" for a work trip.

import { countWord } from "@/lib/constellation/describe";
import type { PlanStatus, PlanTemplate, RsvpStatus, WorkMode } from "@/lib/domain";
import type { ToolTone } from "@/lib/readiness";
import type { TemplateWords } from "@/lib/templates";
import { countNoun } from "@/lib/templates";
import { diffDays, formatDate, type LocalDate } from "@/lib/time/dates";

type Kind = { template: PlanTemplate; workMode: WorkMode | null };

/** "No dates yet", held together so that it never breaks across two lines. */
export const NO_DATES = "No\u00A0dates\u00A0yet";

/** Straight apostrophes become the typographic one the drawn screens use: "Who’s coming". */
export function curly(text: string): string {
  return text.replace(/'/g, "’");
}

/**
 * The star she has just lit, as an address carries it back to the trip or to Home
 * (`?lit=car`, `?lit=food:abc123`): a star's id, and nothing else a browser might send.
 */
export function litStar(value: string | string[] | undefined): string | null {
  const one = Array.isArray(value) ? value[0] : value;
  return one && /^[a-z0-9][a-z0-9:_-]{0,60}$/i.test(one) ? one : null;
}

// --- what a plan is called --------------------------------------------------------------------

/** "the get-together", "the trip", "the event": the plan in a sentence, when its own name is too long to say. */
export function planNoun(plan: Kind): string {
  if (plan.template === "family_event") return "the get-together";
  if (plan.template === "work" && plan.workMode === "event") return "the event";
  return "the trip";
}

/** The longest name that still reads well inside a sentence ("Do these and Christmas is all set."). */
const SAYABLE = 18;

/** The plan's own name when it is short enough to say, otherwise what kind of plan it is. */
export function sayName(plan: Kind & { title: string }): string {
  const title = plan.title.trim();
  return title.length > 0 && title.length <= SAYABLE ? title : planNoun(plan);
}

/** The same, to start a sentence: "The get-together is all set." */
export function sayNameFirst(plan: Kind & { title: string }): string {
  const name = sayName(plan);
  return name[0].toUpperCase() + name.slice(1);
}

/** What each kind of plan is called on the screens that choose or change it. */
export const KIND_CHOICES = [
  { value: "trip", template: "trip", workMode: null, title: "A trip", sub: "Flights, a place to stay, a car" },
  { value: "family_event", template: "family_event", workMode: null, title: "A family get-together", sub: "A page to share, who’s coming, what to bring" },
  { value: "work_travel", template: "work", workMode: "travel", title: "Work travel", sub: "Your own trip for work" },
  { value: "work_event", template: "work", workMode: "event", title: "A work event", sub: "An offsite, a kickoff or a conference you run" },
] as const satisfies readonly { value: string; template: PlanTemplate; workMode: WorkMode | null; title: string; sub: string }[];

export type KindValue = (typeof KIND_CHOICES)[number]["value"];

export function kindValue(plan: Kind): KindValue {
  if (plan.template === "work") return plan.workMode === "event" ? "work_event" : "work_travel";
  return plan.template;
}

export function kindChoice(value: string): (typeof KIND_CHOICES)[number] | null {
  return KIND_CHOICES.find((choice) => choice.value === value) ?? null;
}

/** "A family get-together", "A trip", "Work travel", "A work event". */
export function kindTitle(plan: Kind): string {
  return kindChoice(kindValue(plan))!.title;
}

/** The share page in a heading: the family's, the team's, the trip's. */
export function pageName(plan: Kind): string {
  if (plan.template === "family_event") return "The family’s page";
  if (plan.template === "work") return plan.workMode === "event" ? "The team’s page" : "The trip’s page";
  return "The trip’s page";
}

// --- the cover --------------------------------------------------------------------------------

type Dated = { status: PlanStatus; startDate: LocalDate | null; endDate: LocalDate | null; daysToGo: number | null };

/**
 * The countdown that stands on a cover's land: a large figure and a few small words.
 *
 *   coming up      23 days to go · Tomorrow
 *   under way      Day 3 of 9 · Today (a plan of one day)
 *   over           Finished Dec 27
 *   no dates       No dates yet
 *   put away       Put away
 */
export function coverCount(plan: Dated): { figure: string; words: string } {
  if (plan.status === "archived") return { figure: "Put away", words: "" };
  if (plan.status === "draft" || !plan.startDate || plan.daysToGo === null) return { figure: NO_DATES, words: "" };
  const last = plan.endDate ?? plan.startDate;
  if (plan.status === "past") return { figure: "Finished", words: formatDate(last) };
  if (plan.status === "in_progress") {
    const days = diffDays(plan.startDate, last) + 1;
    if (days <= 1) return { figure: "Today", words: "" };
    const day = Math.min(days, Math.max(1, 1 - plan.daysToGo));
    return { figure: `Day ${day}`, words: `of ${days}` };
  }
  if (plan.daysToGo === 1) return { figure: "Tomorrow", words: "" };
  return { figure: String(plan.daysToGo), words: "days to go" };
}

/**
 * The line under a cover's name: "Orlando, Florida · Dec 19–27". An event at work adds how many
 * are coming, once ("· 14 attendees"); a plan without dates says so.
 */
export function coverWhere(
  plan: Kind & { placeText: string | null; datesText: string | null; people: number },
  words: Pick<TemplateWords, "person" | "people">,
): string {
  const parts = [plan.placeText, plan.datesText ?? NO_DATES];
  if (plan.template === "work" && plan.workMode === "event" && plan.people > 1) parts.push(countNoun(plan.people, words.person, words.people));
  return parts.filter(Boolean).join(" · ");
}

/** Place and dates for a row in a list: "Orlando, Florida · Dec 19–27"; "No dates yet" when it has none. */
export function rowWhere(plan: { placeText: string | null; datesText: string | null }): string {
  return [plan.placeText, plan.datesText ?? NO_DATES].filter(Boolean).join(" · ");
}

// --- what is left -----------------------------------------------------------------------------

/**
 * The one quiet sentence under "3 things left".
 *
 *   something needs her      Do these and Christmas is all set.
 *   everything only waits    Nothing needs you right now. These are on their way.
 */
export function leftSentence(plan: Kind & { title: string }, left: { count: number; needsYouNow: number }): string {
  if (left.count === 0) return `Nothing left to do. ${sayNameFirst(plan)} is all set.`;
  if (left.needsYouNow === 0) return left.count === 1 ? "Nothing needs you right now. This one is on its way." : "Nothing needs you right now. These are on their way.";
  // "Do these" counts only what she can do now: what is waiting on a date is listed under its own line.
  return `${left.needsYouNow === 1 ? "Do this" : "Do these"} and ${sayName(plan)} is all set.`;
}

/**
 * The one sentence under "Today" on a trip that is under way: "Day 4 of 9. Today: A day at the
 * parks." It names the day's key moment, or failing one its first thing; a day with nothing on
 * it says so.
 */
export function todaySentence(count: { figure: string; words: string }, entries: readonly { title: string; key: boolean }[]): string {
  const day = count.figure === "Today" ? "" : `${[count.figure, count.words].filter(Boolean).join(" ")}. `;
  const main = entries.find((entry) => entry.key) ?? entries[0];
  if (!main) return `${day}Nothing is planned for today.`;
  const title = curly(main.title.trim().replace(/[.!?]+$/, ""));
  return `${day}Today: ${title}.`;
}

/** How many of a long list show before "See all". A list of four or fewer is shown whole. */
export function shownFirst(count: number, first = 3): number {
  return count <= first + 1 ? count : first;
}

// --- tiles ------------------------------------------------------------------------------------

export type TileMark = "done" | "going" | "wait" | "none" | "plain" | "next";

/**
 * A tile's mark: the ringed star only for the plan's one next thing (DESIGN.md section 1).
 * Money is a running total, not a yes: it shows a figure and no shape.
 */
export function tileMark(tool: { tool?: string; tone: ToolTone; isNext: boolean }): TileMark {
  if (tool.isNext) return "next";
  if (tool.tool === "money") return "plain";
  switch (tool.tone) {
    case "done":
      return "done";
    case "underway":
    case "waiting":
      return "going";
    case "off":
      return "none";
    case "needs_you":
      return "wait";
  }
}

/**
 * A tile's words. The tool that holds the plan's next thing says "Needs you" (after what is
 * already done in it, when there is something: "11 of 14 booked. Needs you"); a second tool
 * that has not been started says "Not started", because only one thing needs her at a time.
 */
export function tileWords(tool: { tool?: string; state: string; note: string | null; tone: ToolTone; isNext: boolean }): string {
  const state = curly(tool.state);
  if (tool.isNext) return tool.tone === "needs_you" || /needs you/i.test(state) ? "Needs you" : `${state}. Needs you`;
  if (tool.tone === "needs_you" && /^needs you$/i.test(state)) return "Not started";
  const note = tool.note ? curly(tool.note) : null;
  if (!note) return oneFact(state);
  // Who's coming says its count as the drawn tile does: "7 of 9 have replied".
  const replies = /^(\d+) of (\d+)$/.exec(state);
  if (replies && /have not replied|has not replied/.test(note)) return `${state} have replied`;
  const both = `${state}, ${note}`;
  if (both.length <= TILE_WORDS) return both;
  // One fact per tile (finding D34). Money's is the total; a schedule's is what it still needs;
  // anything else says where it stands, and its own screen says the rest.
  if (tool.tool === "schedule") return oneFact(note.replace(/ or place$/, ""));
  return oneFact(state);
}

/** The most a tile's status says before it stops being one fact: two short lines on a phone. */
const TILE_WORDS = 26;

/** A status cut back to its first clause when it runs long: "1 box on its way, arrives Dec 21" is "1 box on its way". */
function oneFact(words: string): string {
  if (words.length <= TILE_WORDS) return words;
  const first = words.split(/, /)[0];
  return first.length >= 8 ? first : words;
}

// --- people -----------------------------------------------------------------------------------

export type PersonMark = { kind: "done" | "going" | "wait" | "none"; words: string; coming: boolean };

/** How a person's reply reads under their name. Words for everyone; never "RSVP". */
export function replyMark(status: RsvpStatus): PersonMark {
  switch (status) {
    case "yes":
      return { kind: "done", words: "Coming", coming: true };
    case "no":
      return { kind: "none", words: "Can’t make it", coming: false };
    case "maybe":
      return { kind: "going", words: "Maybe", coming: false };
    case "invited":
      return { kind: "wait", words: "No reply yet", coming: false };
    case "not_invited":
      // Short enough for three to stand side by side under their initials (finding D29).
      return { kind: "wait", words: "Not asked", coming: false };
  }
}

/** The same for a work plan, where what matters is whether each person can get there. */
export function travelMark(person: { reply: RsvpStatus; arrivalMissing: boolean; byAir: boolean; arrivalLabel: string }): PersonMark {
  if (person.reply === "no") return { kind: "none", words: "Not coming", coming: false };
  if (person.arrivalMissing) return { kind: "wait", words: "Needs a flight", coming: person.reply === "yes" };
  return { kind: "done", words: person.byAir ? "Flight booked" : curly(person.arrivalLabel), coming: person.reply === "yes" };
}

// --- Trips ------------------------------------------------------------------------------------

/** Trips' one sentence: "Two coming up. Six in your sky." */
export function tripsSentence(comingUp: number, kept: number): string {
  const first = comingUp === 0 ? "Nothing coming up." : `${countWord(comingUp)} coming up.`;
  return kept > 0 ? `${first} ${countWord(kept)} in your sky.` : first;
}

// --- settings ---------------------------------------------------------------------------------

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const some = (count: number, one: string, many: string) => (count > 0 ? [`${count} ${count === 1 ? one : many}`] : []);

export type PlanContents = {
  /** Everyone on the list, the organizer included. */
  people: number;
  /** Bookings that were planned or made (not the empty "Needs you" ones a plan starts with). */
  bookings: number;
  /** Things added to the schedule by hand. */
  scheduled: number;
  toDos: number;
  /** Costs and payments recorded under Money. */
  costs: number;
  /** "etoile.app/hartley-christmas", or null when the plan has no page. */
  pageAddress: string | null;
};

/**
 * Exactly what deleting a plan removes, for the sheet that asks: "9 guests and their replies,
 * 7 bookings, 5 things on the schedule, 6 to-dos, 12 costs and its page at etoile.app/…".
 */
export function losingSentence(contents: PlanContents, words: Pick<TemplateWords, "person" | "people">): string {
  const parts = [
    ...(contents.people > 1 ? [`${countNoun(contents.people, words.person, words.people)} and their replies`] : []),
    ...some(contents.bookings, "booking", "bookings"),
    ...some(contents.scheduled, "thing on the schedule", "things on the schedule"),
    ...some(contents.toDos, "to-do", "to-dos"),
    ...some(contents.costs, "cost", "costs"),
    ...(contents.pageAddress ? [`its page at ${contents.pageAddress}`] : []),
  ];
  return parts.length === 0 ? "the plan" : `the plan with ${listOf(parts)}`;
}

/** What stays where it is when a plan's dates change, as one sentence; null when there is nothing booked or scheduled yet. */
export function keepsItsDates(contents: Pick<PlanContents, "bookings" | "scheduled">): string | null {
  const parts = [...some(contents.bookings, "booking", "bookings"), ...some(contents.scheduled, "thing on the schedule", "things on the schedule")];
  if (parts.length === 0) return null;
  const many = contents.bookings + contents.scheduled > 1;
  return `${listOf(parts)[0].toUpperCase()}${listOf(parts).slice(1)} ${many ? "keep the dates they have" : "keeps the date it has"}. Change ${many ? "those" : "that"} in ${many ? "their own tools" : "its own tool"}.`;
}

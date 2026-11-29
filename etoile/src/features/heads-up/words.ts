// The words the Heads up screen says around its notes. Pure: no database, no React, no clock
// of its own. The notes themselves arrive as finished sentences (src/lib/intel); this turns the
// few facts around them (how many, where from, how long ago, what was put away) into the
// phrases the screen needs, so the screen only lays things out.
//
// Safe to import anywhere, client components included.

import { countWord } from "@/lib/constellation/describe";
import type { BriefingCategory, BriefingItem, BriefingRead, BriefingSection, BriefingSource } from "@/lib/intel/briefing-types";
import { TOOLS, type ToolMeta } from "@/components/ui/tools";
import { listOf } from "@/lib/people/text";
import { diffDays, formatDate, localDateOf, toEpochMs, utcToZoned } from "@/lib/time";

// --- the groups on the screen --------------------------------------------------------------------

/**
 * The groups the screen shows, in this order (findings D8 and P7):
 *
 *   Today            what is happening today, on a travel day or during the trip: her flight,
 *                    her airports, the roads, the weather; and an official weather alert in
 *                    force where she is going. It comes before everything else.
 *   Needs you        each plan's one next thing: the set Home's sentence and the tab count.
 *   Also left to do  the other things left in her plans that have come close to their day.
 *                    They ask something of her, so they are not waved away as "good to know";
 *                    on a day that has a Today group they wait behind one pill.
 *   Good to know     notes that ask nothing of her.
 *   In the news      at most three headlines.
 */
export type HeadsUpGroupKey = "today" | "needs_you" | "left" | "good_to_know" | "in_the_news";

export const GROUP_TITLES: Record<HeadsUpGroupKey, string> = {
  today: "Today",
  needs_you: "Needs you",
  left: "Also left to do",
  good_to_know: "Good to know",
  in_the_news: "In the news",
};

export type HeadsUpGroup = {
  key: HeadsUpGroupKey;
  title: string;
  /** Most pressing first. Never empty: a group with nothing in it is left out. */
  items: BriefingItem[];
  /** How many show before the pill. */
  shown: number;
};

/** "Also left to do" shows this many before its pill on an ordinary day. */
export const LEFT_SHOWS = 3;

/** One note behind a pill is more to press than to read: show it. */
const neverOneBehind = (shown: number, total: number) => (total - shown === 1 ? total : Math.min(shown, total));

/**
 * The list's three stored groups (Needs you, Good to know, In the news) as the screen lays
 * them out. Nothing is dropped and nothing is said twice: every note is in exactly one group.
 * The made-up example's things are never "left to do": they stay good to know (decision 1).
 */
export function groupsOf(sections: readonly BriefingSection[]): HeadsUpGroup[] {
  const of = (key: BriefingSection["key"]) => sections.find((section) => section.key === key);
  const needs = of("needs_you");
  const other = of("good_to_know")?.items ?? [];
  const news = of("in_the_news")?.items ?? [];

  // A made-up trip is never "today" (decision 1).
  const today = other.filter((item) => item.today && !item.chore && !item.example);
  const left = other.filter((item) => item.chore && !item.today && !item.example);
  const good = other.filter((item) => !today.includes(item) && !left.includes(item));
  const live = today.length > 0;

  const serious = good.filter((item) => item.severity !== "info").length;
  const groups: HeadsUpGroup[] = [
    { key: "today", title: GROUP_TITLES.today, items: today, shown: today.length },
    { key: "needs_you", title: GROUP_TITLES.needs_you, items: needs?.items ?? [], shown: Math.min(needs?.items.length ?? 0, Math.max(1, needs?.showFirst ?? 7)) },
    // On a day she is travelling, what is left to arrange waits behind its pill.
    { key: "left", title: GROUP_TITLES.left, items: left, shown: neverOneBehind(live ? 0 : LEFT_SHOWS, left.length) },
    // Nothing that is more than good to know is folded away.
    { key: "good_to_know", title: GROUP_TITLES.good_to_know, items: good, shown: neverOneBehind(Math.max(FOLDED_SHOWS, serious), good.length) },
    { key: "in_the_news", title: GROUP_TITLES.in_the_news, items: news, shown: news.length },
  ];
  return groups.filter((group) => group.items.length > 0);
}

/** True when a pill is hiding part of a group: then the screen does not close with "That's everything." */
export function somethingIsFolded(groups: readonly Pick<HeadsUpGroup, "items" | "shown">[]): boolean {
  return groups.some((group) => group.items.length > group.shown);
}

/** The words on a group's pill: "See 5 more", or "See these 4" when none of them shows. */
export function foldWords(group: Pick<HeadsUpGroup, "items" | "shown">): string {
  const behind = group.items.length - group.shown;
  return group.shown === 0 ? `See these ${behind}` : `See ${behind} more`;
}

// --- the one sentence under the title ---------------------------------------------------------

/**
 * Heads up's one sentence: what comes first, how many things need her, and what the rest is.
 * It counts what the list shows under each heading, and never calls a thing she still has to
 * do "just good to know" (findings D8 and P7).
 *
 *   "Two things need you. The rest is just good to know."
 *   "Just one thing needs you."
 *   "Just one thing needs you first. 3 more are left to do, and the rest is just good to know."
 *   "Today comes first. After that, just one thing needs you."
 *   "Nothing needs you right now. Here's what is good to know."
 *   "Nothing of your own needs you yet. This is what Heads up says about the example trip."
 */
export function leadSentence(counts: {
  /** Cards under "Needs you": one per plan with a next thing. */
  needsYou: number;
  /** Cards under "Today". */
  today?: number;
  /** Cards under "Also left to do". */
  left?: number;
  /** Everything else: Good to know and In the news. */
  notes?: number;
  /** True when every note belongs to the made-up example. */
  exampleOnly?: boolean;
}): string {
  const { needsYou, today = 0, left = 0, notes = 0 } = counts;
  if (counts.exampleOnly && needsYou <= 0) return "Nothing of your own needs you yet. This is what Heads up says about the example trip.";
  const things = (count: number) => (count === 1 ? "just one thing needs you" : `${countWord(count).toLowerCase()} things need you`);
  const upper = (words: string) => words[0].toUpperCase() + words.slice(1);
  const more = left > 0 ? `${left} more ${left === 1 ? "is" : "are"} left to do` : null;

  if (today > 0) {
    if (needsYou <= 0) return "Today comes first. Nothing else needs you right now.";
    return `Today comes first. After that, ${things(needsYou)}${more ? `, and ${more}` : ""}.`;
  }
  if (needsYou <= 0) return left + notes > 0 ? "Nothing needs you right now. Here’s what is good to know." : "Nothing needs you right now.";
  if (more) return `${upper(things(needsYou))} first. ${upper(more)}${notes > 0 ? ", and the rest is just good to know" : ""}.`;
  return notes > 0 ? `${upper(things(needsYou))}. The rest is just good to know.` : `${upper(things(needsYou))}.`;
}

/**
 * Why she is seeing a note, as its card says it. The note's own words, and after them the
 * trip's name when they do not say it and she could not tell otherwise (several trips in the
 * list, or the made-up example: decision 1, "each row naming the trip"). A note that came back
 * after she had put it away says so.
 */
export function whyWords(item: Pick<BriefingItem, "why" | "planTitle" | "example" | "reopened">, severalPlans: boolean): string {
  const names = item.why.includes(item.planTitle);
  let words = item.why;
  if (item.example) words = names ? item.why.replace(item.planTitle, `the example, ${item.planTitle}`) : `${item.why} · the example, ${item.planTitle}`;
  else if (severalPlans && !names) words = `${item.why} · ${item.planTitle}`;
  return item.reopened ? `${words} · back again` : words;
}

// --- where a note came from, and when ----------------------------------------------------------

/** Names that read better with "the" in front: "From the FAA". */
const WITH_THE = /^(FAA|NWS|National Weather Service|State Department|US federal holiday calendar|CDC)$/;

function named(name: string): string {
  return WITH_THE.test(name) ? `the ${name}` : name;
}

/** How long ago a story came out, the way a person would say it: "2 hours ago", "this morning", "yesterday". */
export function ageWords(at: string | Date, now: Date, tz: string): string {
  const minutes = Math.floor((now.getTime() - toEpochMs(at)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 6) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const then = utcToZoned(at, tz);
  const days = diffDays(then.date, localDateOf(now, tz));
  if (days <= 0) return then.hour < 12 ? "this morning" : then.hour < 17 ? "this afternoon" : "this evening";
  if (days === 1) return "yesterday";
  return days < 7 ? `${days} days ago` : formatDate(then.date);
}

/**
 * The line that says where a note's facts came from and when they were read (DESIGN.md
 * section 12: "checked 8:05 AM", never "last updated"). Null for what comes from her own plan:
 * the line above it has already said which plan (finding D15).
 *
 *   null                                                        the plan's own dates
 *   { text: "From the FAA, checked", at: "…Z" }                 read today: the screen writes the time after it
 *   { text: "From Open-Meteo, as of", at: "…Z" }                the last good answer of a source that is down
 *   { text: "From Open-Meteo, checked yesterday", at: null }
 *   { text: "From holiday travel in past years, last revised Nov 26", at: null }
 *                                                               a table inside the app: nothing was checked today (finding P30)
 *   { text: "NPR, 2 hours ago", at: null }                      a headline: the publisher and its age
 *
 * `tz` is the person's own zone: "today" and the time are read there.
 */
export function sourceWords(item: { source: BriefingSource; category: BriefingCategory }, now: Date, tz: string): { text: string; at: string | null } | null {
  const { source } = item;
  if (source.name === "Your plan") return null;
  if (item.category === "news") return { text: `${source.name.replace(/'/g, "’")}, ${ageWords(source.asOf, now, tz)}`, at: null };
  const read = localDateOf(source.asOf, tz);
  const today = localDateOf(now, tz);
  const day = formatDate(read, { year: read.slice(0, 4) !== today.slice(0, 4) });
  if (source.revised) {
    // "Holiday travel patterns" is the app's own table; anything else is a published forecast it holds a copy of.
    return source.name === "Holiday travel patterns" ? { text: `From holiday travel in past years, last revised ${day}`, at: null } : { text: `From the ${source.name}, as read ${day}`, at: null };
  }
  const verb = source.stale ? "as of" : "checked";
  const from = `From ${named(source.name)}, ${verb}`;
  const days = diffDays(read, today);
  if (days <= 0) return { text: from, at: source.asOf };
  if (days === 1) return { text: `${from} yesterday`, at: null };
  return { text: `${from} ${day}`, at: null };
}

// --- what was read, at the foot --------------------------------------------------------------------

/** A publisher in a sentence: "the CDC" for its travel-health notices. */
function publisherWords(name: string): string {
  return /^CDC\b/.test(name) ? "the CDC" : name.replace(/'/g, "’");
}

/** One sentence of the foot. `at` is a time the screen writes between the two halves, in her own style. */
export type ReadLine = { before: string; at: string | null; after: string };

/**
 * The honest lines at the foot of Heads up (decision 15, findings P6 and P9): what was read
 * and when, and what Heads up cannot see. She asked to "know what is current in the news and
 * travel delays, holiday traffic"; this says how much of that there is.
 *
 *   "Nothing in today's headlines names Orlando, your airports or your airlines (BBC News, Skift and the CDC, read 8:02 PM)."
 *   "From the day before you fly we check the FAA for delays at your US airports. It sees airports, not single flights, and nothing outside the US: your airline has the last word."
 *   "Holiday traffic is what is usual for the day, not live."
 *
 * Empty when there is nothing of hers to watch at all.
 */
export function readLines(read: BriefingRead | undefined | null): ReadLine[] {
  if (!read) return [];
  const lines: ReadLine[] = [];
  const news = read.headlines;
  if (news) {
    const from = listOf(news.publishers.map(publisherWords));
    if (news.found > 0) lines.push({ before: `The headlines are from ${from}, read `, at: news.at, after: ". Only one that names a place, an airport or an airline of yours is shown." });
    else {
      const where = news.places.length === 0 ? "your places" : news.places.length <= 2 ? news.places.join(" or ") : "your places";
      lines.push({ before: `Nothing in today’s headlines names ${where}, your airports or your airlines (${from}, read `, at: news.at, after: ")." });
    }
  } else if (!read.watchingNews && read.airports.state !== "no_flights") {
    lines.push({ before: "We start reading the headlines 30 days before a trip.", at: null, after: "" });
  }

  const limits = "It sees airports, not single flights, and nothing outside the US: your airline has the last word.";
  if (read.airports.state === "now") {
    const codes = read.airports.codes;
    lines.push({ before: `We check the FAA for delays at ${codes.length <= 4 ? listOf(codes) : "your airports"} until you land. ${limits}`, at: null, after: "" });
  } else if (read.airports.state === "later") {
    lines.push({ before: `From the day before you fly we check the FAA for delays at your US airports. ${limits}`, at: null, after: "" });
  } else if (news || read.watchingNews) {
    lines.push({ before: `Once a flight is saved, we check the FAA for delays at your US airports from the day before you fly. ${limits}`, at: null, after: "" });
  }
  if (lines.length > 0) lines.push({ before: "Holiday traffic is what is usual for the day, not live.", at: null, after: "" });
  return lines;
}

// --- which tool a note is about ------------------------------------------------------------------

/**
 * The tool a note's button opens, when it opens one: "car" for `/plans/<id>/car`. A booking
 * or a to-do is then shown with that tool's own icon (a car, a plane, people), so cards can be
 * told apart at a glance (DESIGN.md section 7, "the 'needs you' card"). Null for a note whose
 * button goes anywhere else, or that has none.
 */
export function toolOfNote(item: Pick<BriefingItem, "action" | "planId">): ToolMeta["key"] | null {
  const action = item.action;
  if (!action || action.external) return null;
  const prefix = `/plans/${item.planId}/`;
  if (!action.href.startsWith(prefix)) return null;
  const segment = action.href.slice(prefix.length).split(/[/?#]/, 1)[0];
  return TOOLS.find((tool) => tool.key === segment)?.key ?? null;
}

// --- kinds, for "stop these" -------------------------------------------------------------------

/** A kind of note in a sentence, lower case: "Stop weather notes", "Weather notes are off". */
export const KIND_NOTES: Record<BriefingCategory, string> = {
  weather: "weather notes",
  airport: "airport notes",
  roads: "road notes",
  holiday: "holiday notes",
  advisory: "travel advisories",
  news: "news",
  deadline: "booking and to-do notes",
  shipping: "Send ahead notes",
  people: "notes about who’s coming",
  conflict: "schedule notes",
};

/** "Weather notes", to start a line. */
export function kindNotesFirst(category: BriefingCategory): string {
  const words = KIND_NOTES[category];
  return words[0].toUpperCase() + words.slice(1);
}

/**
 * True when a note can be put away. A plan's next thing cannot: it stays under "Needs you"
 * until the thing itself is done, or Home and the tab would count something this list hides.
 */
export function canPutAway(item: Pick<BriefingItem, "section">): boolean {
  return item.section !== "needs_you";
}

/**
 * True when "stop this kind" would do something for this note. Nothing mutes a plan's next
 * thing, and nothing mutes what an official source calls important.
 */
export function canMute(item: Pick<BriefingItem, "section" | "severity" | "confidence">): boolean {
  return canPutAway(item) && !(item.severity === "alert" && item.confidence === "official");
}

/** What she did with a note, as the list of things put away says it. */
export function putAwayWord(state: BriefingItem["state"]): string {
  return state === "done" ? "Put away" : "Not for me";
}

// --- folding -----------------------------------------------------------------------------------

/** A group that starts folded shows this many notes; the rest wait behind one pill. */
export const FOLDED_SHOWS = 4;

/**
 * How many of a stored group's notes show before "See N more" (the loader's `showFirst` and
 * `startsFolded`, product spec 10.8). The screen itself goes by groupsOf(), which keeps the
 * same rules for the groups it lays out.
 *
 *  - "Needs you" shows `showFirst` (seven) and folds the rest.
 *  - A group that starts folded ("Good to know", "In the news") shows its first four.
 *  - Nothing that is more than good to know is ever folded away (they are sorted first).
 */
export function shownBeforeFold(section: Pick<BriefingSection, "items" | "showFirst" | "startsFolded">): number {
  const total = section.items.length;
  if (!section.startsFolded) return Math.min(total, Math.max(1, section.showFirst));
  const serious = section.items.filter((item) => item.severity !== "info").length;
  const shown = Math.min(total, Math.max(FOLDED_SHOWS, serious));
  // one note behind a pill is more to press than to read: show it
  return total - shown === 1 ? total : shown;
}

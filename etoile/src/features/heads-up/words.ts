// The words the Heads up screen says around its notes. Pure: no database, no React, no clock
// of its own. The notes themselves arrive as finished sentences (src/lib/intel); this turns the
// few facts around them (how many, where from, how long ago, what was put away) into the
// phrases the screen needs, so the screen only lays things out.
//
// Safe to import anywhere, client components included.

import { countWord } from "@/lib/constellation/describe";
import type { BriefingCategory, BriefingItem, BriefingSection, BriefingSource } from "@/lib/intel/briefing-types";
import { TOOLS, type ToolMeta } from "@/components/ui/tools";
import { diffDays, formatDate, localDateOf, toEpochMs, utcToZoned } from "@/lib/time";

// --- the one sentence under the title ---------------------------------------------------------

/**
 * Heads up's one sentence: how many things need her, then what the rest is.
 *
 *   "Two things need you. The rest is just good to know."
 *   "Just one thing needs you."
 *   "Nothing needs you right now. Here's what is good to know."
 *   "Nothing needs you right now."
 */
export function leadSentence(counts: { needsYou: number; open: number }): string {
  const { needsYou } = counts;
  const more = counts.open > needsYou;
  if (needsYou <= 0) return more ? "Nothing needs you right now. Here’s what is good to know." : "Nothing needs you right now.";
  const first = needsYou === 1 ? "Just one thing needs you." : `${countWord(needsYou)} things need you.`;
  return more ? `${first} The rest is just good to know.` : first;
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
 * section 12: "checked 8:05 AM", never "last updated").
 *
 *   { text: "From your plan", at: null }                        the plan's own dates
 *   { text: "From the FAA, checked", at: "…Z" }                 read today: the screen writes the time after it
 *   { text: "From Open-Meteo, as of", at: "…Z" }                the last good answer of a source that is down
 *   { text: "From Open-Meteo, checked yesterday", at: null }
 *   { text: "From Holiday travel patterns, checked Oct 1", at: null }
 *   { text: "NPR, 2 hours ago", at: null }                      a headline: the publisher and its age
 *
 * `tz` is the person's own zone: "today" and the time are read there.
 */
export function sourceWords(item: { source: BriefingSource; category: BriefingCategory }, now: Date, tz: string): { text: string; at: string | null } {
  const { source } = item;
  if (source.name === "Your plan") return { text: "From your plan", at: null };
  if (item.category === "news") return { text: `${source.name}, ${ageWords(source.asOf, now, tz)}`, at: null };
  const verb = source.stale ? "as of" : "checked";
  const from = `From ${named(source.name)}, ${verb}`;
  const read = localDateOf(source.asOf, tz);
  const today = localDateOf(now, tz);
  const days = diffDays(read, today);
  if (days <= 0) return { text: from, at: source.asOf };
  if (days === 1) return { text: `${from} yesterday`, at: null };
  return { text: `${from} ${formatDate(read, { year: read.slice(0, 4) !== today.slice(0, 4) })}`, at: null };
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
  return state === "done" ? "Done" : "Not for me";
}

// --- folding -----------------------------------------------------------------------------------

/** A group that starts folded shows this many notes; the rest wait behind one pill. */
export const FOLDED_SHOWS = 4;

/**
 * How many of a group's notes show before "See N more" (the loader's `showFirst` and
 * `startsFolded`, product spec 10.8).
 *
 *  - "Needs you" shows `showFirst` (seven) and folds the rest.
 *  - A group that starts folded ("Good to know", "In the news") shows its first four.
 *  - Nothing that is more than good to know is ever folded away: every "Important" and "Worth
 *    a look" note shows (they are sorted first).
 */
export function shownBeforeFold(section: Pick<BriefingSection, "items" | "showFirst" | "startsFolded">): number {
  const total = section.items.length;
  if (!section.startsFolded) return Math.min(total, Math.max(1, section.showFirst));
  const serious = section.items.filter((item) => item.severity !== "info").length;
  const shown = Math.min(total, Math.max(FOLDED_SHOWS, serious));
  // one note behind a pill is more to press than to read: show it
  return total - shown === 1 ? total : shown;
}

// Who's coming: the words, and the small readers of what a person typed. Pure: no database, no
// React, no server-only imports, so the screens, the client forms, the actions and the tests
// all use the same answers.
//
//   comingSentence(who, words)        "7 of 9 are coming." + "Dana and Chris haven’t replied."
//   replyWords(status)                "Coming" with a tick, "No reply yet" with a dashed circle …
//   splitPastedNames(text)            a pasted list, one name per line
//   householdNameFor(names, …)        "Hartley household", "Ruth and Walt"
//   readContact(text)                 a phone number or an email, whichever was typed
//   readDiet(text) / dietText(person) "nuts, vegetarian" to tags and back
//   readFlight(text)                  "AS 1054" to a carrier and a number
//   inviteMessage(…) / nudgeMessage(…) the words to send, already written
//   whatGoesWith(data, personIds)     what removing someone takes with them, said plainly

import type { Person } from "@/db/schema";
import type { DietaryTag, RsvpStatus } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import { addDays, compareDates, formatDate, formatDateRange } from "@/lib/time/dates";

// --- small text helpers (the same answers as "@/lib/people" gives, which is server-side) ------------

/** "Ruth", "Ruth and Dale", "Ruth, Dale and Ann". */
export function listNames(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Words that stand before a name without being it: "Grandma June" is called Grandma June, not Grandma. */
const NAME_TITLES = new Set(["grandma", "grandpa", "granny", "gran", "grandad", "granddad", "nana", "nanna", "papa", "aunt", "auntie", "uncle", "cousin", "mr", "mrs", "ms", "miss", "dr"]);

/** The words of a name that are words: an emoji, or a mark standing alone, is not one ("Grandma June 🎂"). */
function nameWords(name: string): string[] {
  return name
    .trim()
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
}

/** A name without the pictures typed after it: "Grandma June 🎂" is "Grandma June". */
export function plainName(name: string): string {
  return nameWords(name).join(" ") || name.trim();
}

/** What someone is called for short: the first word of the name, or a title with the word after it ("Grandma June"). */
export function firstName(name: string): string {
  const words = nameWords(name);
  if (words.length === 0) return name.trim();
  const title = NAME_TITLES.has(words[0].toLowerCase().replace(/\.$/, ""));
  return title && words.length > 1 ? `${words[0]} ${words[1]}` : words[0];
}

/** First names, or full names when two people share a first name. */
export function firstNamesOf(people: readonly { name: string }[]): string[] {
  const firsts = people.map((person) => firstName(person.name));
  return new Set(firsts).size !== firsts.length ? people.map((person) => plainName(person.name)) : firsts;
}

const lastWord = (name: string) => nameWords(name).pop() ?? name.trim();

// --- replies --------------------------------------------------------------------------------------

/** The shape that goes with a reply (the kinds of <Status>). */
export type ReplyShape = "done" | "going" | "wait" | "none";

/** Where a person stands, in a word and a shape. */
export function replyWords(status: RsvpStatus): { label: string; shape: ReplyShape; waiting: boolean } {
  switch (status) {
    case "yes":
      return { label: "Coming", shape: "done", waiting: false };
    case "no":
      return { label: "Can’t make it", shape: "none", waiting: false };
    case "maybe":
      return { label: "Maybe", shape: "going", waiting: false };
    case "invited":
      return { label: "No reply yet", shape: "wait", waiting: true };
    case "not_invited":
      // The same words the trip's own screen uses for someone who has not been sent the page (finding F31).
      return { label: "Not asked yet", shape: "wait", waiting: true };
  }
}

/** What the organizer may record for someone: yes, no, maybe, or back to no reply. */
export const REPLY_CHOICES = ["yes", "no", "maybe", "none"] as const;
export type ReplyChoice = (typeof REPLY_CHOICES)[number];

type SentencePerson = { name: string; reply: RsvpStatus };

/**
 * The one sentence the screen opens with, in two parts: the count, and who it is waiting on.
 *
 *   { title: "7 of 9 are coming.", lead: "Dana and Chris haven’t replied." }
 *
 * `people` is everyone on the list in the order the list shows them. `justOne` says the plan is
 * meant for one person, so a list of one is finished, not empty.
 */
export function comingSentence(people: readonly SentencePerson[], words: { people: string }, options: { justOne?: boolean } = {}): { title: string; lead: string } {
  const total = people.length;
  if (total === 0) return { title: "Nobody is on the list yet.", lead: `Add the ${words.people} coming. Names are enough.` };
  // A plan made for one: nothing to send, nobody to wait for.
  if (total === 1 && options.justOne) return { title: "It’s just you.", lead: "Nobody to invite and nobody to wait for. If that changes, add people here." };
  if (total === 1) return { title: "It’s just you so far.", lead: `Add the ${words.people} coming. Names are enough.` };

  const coming = people.filter((person) => person.reply === "yes").length;
  const title = coming === total ? (total === 2 ? "Both of you are coming." : `All ${total} are coming.`) : `${coming} of ${total} ${coming === 1 ? "is" : "are"} coming.`;

  const asked = people.filter((person) => person.reply === "invited");
  const notAsked = people.filter((person) => person.reply === "not_invited");
  const no = people.filter((person) => person.reply === "no");
  const maybe = people.filter((person) => person.reply === "maybe");
  const who = (list: readonly SentencePerson[]) => (list.length <= 3 ? listNames(firstNamesOf(list)) : `${list.length} people`);
  const have = (list: readonly SentencePerson[]) => (list.length === 1 ? "has" : "have");

  const parts: string[] = [];
  if (asked.length > 0) parts.push(`${who(asked)} ${have(asked)}n’t replied.`);
  if (notAsked.length > 0) {
    // Nobody else has been asked: say what to do, not who is missing.
    if (asked.length === 0 && notAsked.length === total - coming - no.length - maybe.length && notAsked.length > 3) parts.push("Nobody has their link yet.");
    else parts.push(`${who(notAsked)} ${have(notAsked)}n’t been sent the page yet.`);
  }
  if (maybe.length > 0) parts.push(`${who(maybe)} ${maybe.length === 1 ? "is a maybe" : "are maybes"}.`);
  if (no.length > 0) parts.push(`${who(no)} can’t make it.`);
  if (parts.length === 0) parts.push("Everyone has replied.");
  return { title, lead: parts.join(" ") };
}

// --- names ----------------------------------------------------------------------------------------

const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

/** What may follow a name after a comma and still be part of it: "John Smith, Jr." */
const NAME_SUFFIX = /^(jr|sr|ii|iii|iv|md|phd|esq|cpa|rn|dds)\.?$/i;

/**
 * Makes a pasted list one name per line, which is what parseNameLines() of the plans feature
 * reads. The field says "One name per line", and that is what it means: a line is one person,
 * whatever punctuation is in it (finding T10). What is understood inside a line:
 *
 *   Dana Hartley, dana@example.com   one person and their email (left for parseNameLines)
 *   John Smith, Jr.                  one person: "John Smith Jr."
 *   Hartley, Megan                   one person, turned round: "Megan Hartley". On a family
 *                                    get-together two single words are two people ("Ruth, Walt")
 *   Ruth, Walt, Dana                 three or more parts are a list of people
 *   Ruth and Walt Hartley            Ruth Hartley and Walt Hartley
 *   1. Ruth                          numbering is dropped
 *
 * A semicolon is never a separator.
 */
export function splitPastedNames(text: string, options: { family?: boolean } = {}): string {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim().replace(/^\d{1,3}[.)]\s+/, "");
    if (!line) continue;
    const hasEmail = /@/.test(line);
    const pieces = line
      .split(",")
      .map((piece) => piece.trim())
      .filter(Boolean);
    let parts: string[];
    if (hasEmail || pieces.length <= 1) parts = [line];
    else if (pieces.length === 2 && NAME_SUFFIX.test(pieces[1])) parts = [`${pieces[0]} ${pieces[1]}`];
    else if (pieces.length === 2) {
      const single = pieces.every((piece) => !piece.includes(" "));
      const full = pieces.every((piece) => piece.includes(" "));
      // Two whole names are two people. Two single words are two first names at a family
      // get-together, and a family name with a first name anywhere else.
      parts = full || (single && options.family) ? pieces : [`${pieces[1]} ${pieces[0]}`];
    } else parts = pieces;
    for (const part of parts) {
      const pair = hasEmail ? null : /^(\S+) (?:and|&) (\S+(?: \S+)+)$/i.exec(part) ?? /^(\S+(?: \S+)*) (?:and|&) (\S+(?: \S+)*)$/i.exec(part);
      if (!pair) {
        lines.push(part);
        continue;
      }
      const [, first, second] = pair;
      // "Ruth and Walt Hartley": Ruth takes the family name too.
      const shared = !first.includes(" ") && second.includes(" ") ? ` ${lastWord(second)}` : "";
      lines.push(`${first}${shared}`, second);
    }
  }
  return lines.join("\n");
}

/**
 * A name for a new household, group or team when the person gave none: the family name for a
 * family get-together ("Hartley household"), otherwise the people themselves ("Ruth and Walt",
 * "Ruth’s group").
 */
export function householdNameFor(names: readonly string[], options: { party: string; family: boolean }): string {
  // An emoji after a name is not a family name: "Grandma June 🎂" does not make a "🎂 household" (finding F30).
  const clean = names.map(plainName).filter(Boolean);
  if (clean.length === 0) return `New ${options.party}`;
  if (clean.length === 1) return clean[0];
  const surnames = new Set(clean.map((name) => lastWord(name).toLowerCase()));
  const everyoneHasTwo = clean.every((name) => name.split(/\s+/).length >= 2);
  if (options.family && everyoneHasTwo && surnames.size === 1) return `${lastWord(clean[0])} household`;
  const firsts = firstNamesOf(clean.map((name) => ({ name })));
  if (firsts.length <= 3) return listNames(firsts);
  return `${firsts[0]}’s ${options.party}`;
}

// --- a phone number or an email --------------------------------------------------------------------

export type Contact = { email: string | null; phone: string | null };

/** True for something a phone can dial: at least seven digits, and only digits, spaces and + - ( ) . */
export function looksLikePhone(text: string): boolean {
  return /^[+\d][\d\s().-]*$/.test(text) && text.replace(/\D/g, "").length >= 7 && text.replace(/\D/g, "").length <= 15;
}

export function looksLikeEmail(text: string): boolean {
  return EMAIL.test(text);
}

/**
 * Reads one field that takes either: "206-555-0113" or "ruth@example.com". Empty gives
 * neither; anything else gives "invalid".
 */
export function readContact(text: string): Contact | "invalid" {
  const value = text.trim();
  if (!value) return { email: null, phone: null };
  if (value.includes("@")) return looksLikeEmail(value) ? { email: value.toLowerCase(), phone: null } : "invalid";
  return looksLikePhone(value) ? { email: null, phone: value } : "invalid";
}

// --- what someone cannot eat -----------------------------------------------------------------------

const DIET_WORDS: Record<DietaryTag, string> = {
  vegetarian: "vegetarian",
  vegan: "vegan",
  gluten_free: "gluten-free",
  nut_allergy: "nut allergy",
  shellfish_allergy: "shellfish allergy",
  kosher: "kosher",
  halal: "halal",
  other: "other needs",
};

/** Allergies first, as the food tools list them. */
const DIET_ORDER: DietaryTag[] = ["nut_allergy", "shellfish_allergy", "gluten_free", "vegetarian", "vegan", "kosher", "halal", "other"];

const DIET_PATTERNS: [DietaryTag, RegExp][] = [
  ["nut_allergy", /\b(tree ?nuts?|peanuts?|nuts?)\b/gi],
  ["shellfish_allergy", /\b(shell ?fish|shrimps?|prawns?|crab|lobster)\b/gi],
  ["gluten_free", /\b(gluten|celiac|coeliac)\b/gi],
  ["vegan", /\bvegan\b/gi],
  ["vegetarian", /\b(vegetarian|veggie|no meat)\b/gi],
  ["kosher", /\bkosher\b/gi],
  ["halal", /\bhalal\b/gi],
];

/** Words that say nothing by themselves once the food has been recognised. */
const DIET_FILLER = /\b(allerg(y|ies|ic)|free|intoleran(t|ce)|no|not|and|or|to|is|a|an|the|can't|cannot|can’t|eat|eats)\b/gi;

/**
 * Reads "Anything they can't eat?": the needs the food tools know by name become tags, and
 * anything more is kept as a note in the person's own words.
 *
 *   readDiet("nuts, vegetarian")                  { tags: ["nut_allergy", "vegetarian"], note: null }
 *   readDiet("Tree nuts. Carries an EpiPen.")     { tags: ["nut_allergy"], note: "Tree nuts. Carries an EpiPen." }
 *   readDiet("No cilantro")                       { tags: ["other"], note: "No cilantro" }
 */
export function readDiet(text: string): { tags: DietaryTag[]; note: string | null } {
  const value = text.replace(/\s+/g, " ").trim();
  if (!value || /^(none|nothing|no|n\/a|nope)\.?$/i.test(value)) return { tags: [], note: null };
  const found = new Set<DietaryTag>();
  let rest = value;
  for (const [tag, pattern] of DIET_PATTERNS) {
    if (value.search(pattern) >= 0) found.add(tag);
    rest = rest.replace(pattern, " ");
  }
  rest = rest.replace(DIET_FILLER, " ").replace(/[\s,.;:/&+-]+/g, "");
  if (found.size === 0) return { tags: ["other"], note: value };
  return { tags: DIET_ORDER.filter((tag) => found.has(tag)), note: rest ? value : null };
}

/** "Nut allergy, vegetarian" for a list of tags. Empty when there are none. */
export function dietTagWords(tags: readonly DietaryTag[]): string {
  const words = DIET_ORDER.filter((tag) => tags.includes(tag) && tag !== "other").map((tag) => DIET_WORDS[tag]);
  if (words.length === 0) return tags.includes("other") ? "Other needs" : "";
  const joined = words.join(", ");
  return joined[0].toUpperCase() + joined.slice(1);
}

/**
 * What is known about what a person cannot eat, for a row: "Nut allergy" and, when they said
 * more, their own words under it. Null when nothing is on record.
 */
export function dietText(person: Pick<Person, "dietaryTags" | "dietaryNote">): { value: string; note: string | null } | null {
  const note = person.dietaryNote?.trim() || null;
  const words = dietTagWords(person.dietaryTags);
  if (!words && !note) return null;
  // A need the tools have no name for is all note.
  if (!words || (person.dietaryTags.length === 1 && person.dietaryTags[0] === "other" && note)) return { value: note ?? words, note: null };
  return { value: words, note };
}

/** The same, as the text the "Change" field starts with. */
export function dietFieldText(person: Pick<Person, "dietaryTags" | "dietaryNote">): string {
  const note = person.dietaryNote?.trim();
  if (note) return note;
  const words = dietTagWords(person.dietaryTags);
  return words === "Other needs" ? "" : words;
}

// --- a flight typed by hand ------------------------------------------------------------------------

/**
 * Splits what was typed for a flight into the airline and the number: "AS 1054", "as1054",
 * "Alaska 1054". Anything else is kept whole as the number.
 */
export function readFlight(text: string): { carrier: string | null; number: string | null } {
  const value = text.replace(/\s+/g, " ").trim();
  if (!value) return { carrier: null, number: null };
  const coded = /^([A-Za-z][A-Za-z0-9]|[0-9][A-Za-z])\s?(\d{1,4}[A-Za-z]?)$/.exec(value);
  if (coded) return { carrier: coded[1].toUpperCase(), number: coded[2].toUpperCase() };
  const named = /^(.*\D)\s+(\d{1,4}[A-Za-z]?)$/.exec(value);
  if (named) return { carrier: named[1].trim(), number: named[2].toUpperCase() };
  return { carrier: null, number: value };
}

// --- the day a household travels -------------------------------------------------------------------

/** How far from the plan's own days a household's travel day may be: people come early and leave late, but not by months. */
const ARRIVAL_DAYS_AROUND = 14;

type PlanDays = { startDate: string | null; endDate: string | null };

/** The earliest and latest day a household's travel may be on, for a plan with dates: what the day field offers. */
export function arrivalDayRange(plan: PlanDays): { min: string; max: string } | null {
  if (!plan.startDate) return null;
  return { min: addDays(plan.startDate, -ARRIVAL_DAYS_AROUND), max: addDays(plan.endDate ?? plan.startDate, ARRIVAL_DAYS_AROUND) };
}

/**
 * A sentence when `date` is too far from the plan's days to be meant (the wrong month, the
 * wrong year), or null. A household was once put on the list seven weeks before the trip, on a
 * day already past (finding F17).
 */
export function arrivalDayProblem(date: string, plan: PlanDays): string | null {
  const range = arrivalDayRange(plan);
  if (!date || !range || !plan.startDate) return null;
  if (compareDates(date, range.min) >= 0 && compareDates(date, range.max) <= 0) return null;
  return `That’s a long way from the trip (${formatDateRange(plan.startDate, plan.endDate ?? plan.startDate)}). Check the day.`;
}

// --- the words to send -----------------------------------------------------------------------------

export type MessageInput = {
  /** The plan's kind decides the wording: a family get-together, a trip, or work. */
  template: "family_event" | "trip" | "work";
  /** The plan's name. */
  title: string;
  /** The people in the household, as they are listed. */
  names: readonly string[];
  /** The household's own link, whole: https://…/hartley-christmas/g/… */
  url: string;
  /** The day replies are wanted by, when one is set. */
  replyBy?: string | null;
};

function greeting(names: readonly string[]): string {
  const firsts = firstNamesOf(names.map((name) => ({ name })));
  return firsts.length === 0 || firsts.length > 3 ? "Hi all" : `Hi ${listNames(firsts)}`;
}

/** The message that goes with a household's link the first time: "Here's our page for …". */
export function inviteMessage(input: MessageInput): string {
  const hi = greeting(input.names);
  const by = input.replyBy ? ` Please reply by ${formatDate(input.replyBy)}.` : "";
  switch (input.template) {
    case "family_event":
      return `${hi}, here’s our page for ${input.title}. It has the plan, and it’s where you tell us if you’re coming.${by} This link is just for you:\n${input.url}`;
    case "trip":
      return `${hi}, here’s the page for ${input.title}. It has the plan, and it’s where you say if you’re in.${by} This link is just for you:\n${input.url}`;
    case "work":
      return `${hi}, here’s the page for ${input.title}. It has the details, and it’s where you say if you’re coming.${by} This link is yours alone:\n${input.url}`;
  }
}

/** A short nudge for someone who has the link and has not replied. */
export function nudgeMessage(input: MessageInput): string {
  const hi = greeting(input.names);
  const by = input.replyBy ? ` by ${formatDate(input.replyBy)}` : "";
  return `${hi}, a quick nudge about ${input.title}. Can you let me know${by} if you’re coming? It takes a minute here:\n${input.url}`;
}

// --- what goes with someone ------------------------------------------------------------------------

export type GoesWith = {
  /** Set when they cannot be removed yet: money is recorded against them. A sentence for the organizer. */
  blocked: string | null;
  /** What removing them takes away, one plain sentence each. */
  lines: string[];
};

function inBooking(booking: PlanData["bookings"][number], ids: ReadonlySet<string>): boolean {
  if (booking.personIds.some((id) => ids.has(id))) return true;
  const details = booking.details;
  switch (details.kind) {
    case "flight":
      return details.segments.some((segment) => segment.seats && Object.keys(segment.seats).some((id) => ids.has(id)));
    case "lodging":
      return details.rooms.some((room) => room.personIds.some((id) => ids.has(id)));
    case "car":
      return (details.driverPersonIds ?? []).some((id) => ids.has(id));
    case "ride":
      return details.passengerIds.some((id) => ids.has(id)) || (details.driverPersonId !== undefined && ids.has(details.driverPersonId));
    case "meal":
    case "shipment":
      return false;
  }
}

/**
 * What removing these people takes with them, and whether it can be done at all. Pass
 * `household: true` when the whole household goes (its link and its arrivals go too).
 */
export function whatGoesWith(
  data: Pick<PlanData, "people" | "bookings" | "arrivals" | "tasks" | "expenses" | "settlements">,
  personIds: readonly string[],
  options: { household?: boolean } = {},
): GoesWith {
  const ids = new Set(personIds);
  const people = data.people.filter((person) => ids.has(person.id));
  const one = people.length === 1;
  const they = one ? firstName(people[0].name) : "They";

  const withMoney = people.filter(
    (person) =>
      data.settlements.some((row) => row.fromPersonId === person.id || row.toPersonId === person.id) ||
      data.expenses.some((expense) => expense.paidByPersonId === person.id || expense.split.parts.some((part) => part.personId === person.id)),
  );
  const blocked =
    withMoney.length > 0
      ? `${listNames(firstNamesOf(withMoney))} ${withMoney.length === 1 ? "has" : "have"} payments recorded in Money. Sort those out there first.`
      : null;

  const lines: string[] = [];
  if (options.household) lines.push(one ? "Their reply, their private link and how they arrive." : "Their replies, their private link and how they arrive.");
  else lines.push(one ? "Their reply and everything you noted about them." : "Their replies and everything you noted about them.");

  const bookings = data.bookings.filter((booking) => booking.status !== "cancelled" && inBooking(booking, ids)).length;
  if (bookings > 0) lines.push(`${they} ${one ? "comes" : "come"} off ${bookings} ${bookings === 1 ? "booking" : "bookings"}. The ${bookings === 1 ? "booking itself stays" : "bookings themselves stay"}.`);

  const todos = data.tasks.filter((task) => (task.assigneePersonId && ids.has(task.assigneePersonId)) || (task.claimedByPersonId && ids.has(task.claimedByPersonId))).length;
  if (todos > 0) lines.push(`${todos} ${todos === 1 ? "thing" : "things"} ${one ? `${they} was` : "they were"} doing or bringing ${todos === 1 ? "goes" : "go"} back to nobody.`);

  const pickups = data.arrivals.filter((arrival) => arrival.driverPersonId && ids.has(arrival.driverPersonId)).length;
  if (pickups > 0) lines.push(`${pickups} airport ${pickups === 1 ? "pickup loses its" : "pickups lose their"} driver.`);

  return { blocked, lines };
}

// People (product spec 10.5: D4, D11, P1, P2, P3): who has not replied, who has no way to get
// there, who needs a ride, and who has just landed.
//
// Like the deadlines, these read "things left", so the sentence and the button are the ones
// the plan's hub shows. This file decides when Heads up speaks:
//
//   replies missing              from 3 days before the reply deadline; "worth a look" once it has passed
//   nobody has said how they
//   are getting there            a note from 30 days out; "worth a look" from 14
//   someone lands with no ride   "worth a look" from 7 days out; "important" from 2
//   food about to be ordered and
//   some have not answered       a note, while the order is open
//   a guest has landed           a note, for two hours
//   someone can't make it        one note for the household: "worth a look" while a ride or a
//                                meal was counting on them, otherwise a note; for three days
//                                when nothing was (decision 9, finding F4)
//   what her guests told the     a reply typed under a name, to check ("worth a look"); a note
//   page (finding F44)           someone left her; the answers to a question of her own. Each
//                                stays until she puts it away, and comes back when there is more

import { hasReplied, isExpected } from "@/lib/people";
import { clockText, dayText, firstNames, listOf } from "@/lib/people/text";
import { whatDependedOnDeclined, type DeclinedDependency, type DeclinedParty } from "@/lib/readiness";
import { diffDays, toEpochMs } from "@/lib/time";
import { isMissingTravel, itemFromThing, severityForUrgency } from "./deadlines";
import { appAction, planHref, planSource, type PlanFacts, type RuleItem } from "./types";
import { clip } from "./words";

export type PeopleInput = Pick<PlanFacts, "plan" | "data" | "now" | "today" | "phase" | "daysToStart" | "readiness" | "board"> & Partial<Pick<PlanFacts, "wording">>;

const TWO_HOURS_MS = 2 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
/** With nothing counting on them, "Dan can't make it" is news for this many days after the reply. */
export const DECLINED_NEWS_DAYS = 3;

/**
 * The people items for one plan.
 *
 *   peopleRule(planFacts(data, { now }))
 *   // [{ ruleId: "D11", headline: "Chris and Dana have not replied.", detail: "Replies are due Nov 28.",
 *   //    action: { label: "Send a nudge", href: "/plans/<id>/people", … }, … }]
 */
export function peopleRule(facts: PeopleInput): RuleItem[] {
  const { plan, data, now, today } = facts;
  if (facts.phase === "draft" || facts.phase === "archived" || facts.phase === "after") return [];
  const items: RuleItem[] = [];
  const replyBy = data.site?.replyDeadline ?? plan.replyDeadline;

  for (const thing of facts.readiness.thingsLeft) {
    if (thing.waiting) continue;

    // D11: replies missing, from three days before the deadline.
    if (thing.key === "people:replies") {
      if (!replyBy || diffDays(today, replyBy) > 3) continue;
      const late = diffDays(today, replyBy) < 0;
      items.push(
        itemFromThing(thing, facts, {
          ruleId: "D11",
          category: "people",
          severity: late ? "caution" : "info",
          explain: late ? "The reply deadline has passed and some people have not answered." : "The reply deadline is within three days and some people have not answered.",
        }),
      );
      continue;
    }

    // P1: people who are coming with no travel on record.
    if (thing.kind === "flights" && isMissingTravel(thing)) {
      if (facts.daysToStart === null || facts.daysToStart > 30) continue;
      items.push(
        itemFromThing(thing, facts, {
          ruleId: "P1",
          category: "people",
          severity: facts.daysToStart <= 14 ? "caution" : "info",
          explain: "We don't know how some of the people coming are getting there, so nobody knows when to expect them.",
        }),
      );
      continue;
    }

    // D4: someone lands (or leaves) with no ride; and households nobody has asked yet.
    if (thing.kind === "rides" && !thing.target.bookingId) {
      const level = severityForUrgency(thing.urgency);
      // Rides come up a week before the arrival, not before (product spec 10.3).
      if (!level || level === "info") continue;
      const asked = thing.key.startsWith("rides:needs:");
      items.push(
        itemFromThing(thing, facts, {
          ruleId: "D4",
          category: "people",
          // Not knowing yet is never more than "worth a look"; a ride asked for and missing can be.
          severity: !asked && level === "alert" ? "caution" : level,
          explain: asked ? "Someone asked for a ride from the airport and nothing is arranged yet." : "Nobody has said yet whether these arrivals need a ride.",
        }),
      );
    }
  }

  // P2: an order is open and some people have not answered at all, so their needs are unknown.
  const stillAhead = (bookingId: string | undefined) => {
    const booking = data.bookings.find((candidate) => candidate.id === bookingId);
    return booking !== undefined && (!booking.startsAt || toEpochMs(booking.startsAt) > now.getTime());
  };
  const orderOpen = facts.readiness.thingsLeft.find((thing) => thing.kind === "food" && !thing.waiting && stillAhead(thing.target.bookingId) && severityForUrgency(thing.urgency));
  const silent = data.people.filter((person) => isExpected(person) && !hasReplied(person) && person.role !== "organizer" && person.dietaryTags.length === 0 && !person.dietaryNote?.trim());
  if (orderOpen && silent.length > 0) {
    const who = silent.length > 3 ? `${silent.length} people` : listOf(firstNames(silent));
    items.push({
      ruleId: "P2",
      subject: "diet-unknown",
      category: "people",
      severity: "info",
      bucket: { rank: 1, label: "an order is open and some have not answered" },
      headline: `${who} ${silent.length === 1 ? "has" : "have"} not said what they can eat.`,
      detail: "Worth asking before you place the food order.",
      explain: "A food order is open, and these people have not replied, so we don't know about any allergies or diets.",
      affects: { personIds: silent.map((person) => person.id), ...(orderOpen.target.bookingId ? { bookingId: orderOpen.target.bookingId } : {}) },
      when: orderOpen.dueBy ? new Date(Math.max(now.getTime(), Date.parse(`${orderOpen.dueBy}T12:00:00Z`))) : null,
      directness: "booking",
      confidence: "plan",
      action: appAction("See who's coming", planHref(plan.id, "people")),
      source: planSource(now),
    });
  }

  // P4: someone has said they can't make it. One note for the household, naming what was
  // counting on them. The things themselves are open again in "things left" and on the board.
  for (const party of whatDependedOnDeclined(data, now)) {
    const item = declinedItem(party, facts);
    if (item) items.push(item);
  }

  // P5 to P7: what her guests told the page (finding F44).
  items.push(...fromGuests(facts));

  // P3: a guest marked themselves as landed in the last two hours.
  for (const row of facts.board.arrivals.rows) {
    if (row.status.value !== "landed" || !row.status.at) continue;
    const age = now.getTime() - toEpochMs(row.status.at.at);
    if (age < 0 || age > TWO_HOURS_MS) continue;
    const names = row.firstNames.length > 0 && row.firstNames.length <= 3 ? listOf(row.firstNames) : row.partyName;
    items.push({
      ruleId: "P3",
      subject: `landed:${row.key}`,
      category: "people",
      severity: "info",
      bucket: { rank: 1, label: "landed" },
      headline: `${names} ${row.headCount === 1 ? "has" : "have"} landed${row.place.iata ? ` at ${row.place.iata}` : ""}.`,
      detail: row.ride.resolved ? `${upperFirst(row.ride.label)}.` : "No ride is arranged yet.",
      explain: "A guest marked themselves as landed. This note stays for two hours.",
      affects: { personIds: row.personIds, ...(row.place.iata ? { airport: row.place.iata } : {}), at: row.status.at },
      when: row.status.at.at,
      directness: "booking",
      confidence: "plan",
      action: appAction("Open arrivals", planHref(plan.id, "people")),
      source: planSource(now),
    });
  }

  return items;
}

/** A short stable name for a piece of text, so that a different note is a different item. */
function textId(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/** The most notes from guests Heads up lists one by one; Who's coming has them all. */
const GUEST_NOTES_SHOWN = 4;

/**
 * What her guests told the page, which she would otherwise have to go looking for (finding
 * F44): a reply somebody typed under a name without that person's own link (P5, hers to
 * check), a note a guest left her (P6), and the answers to a question of her own (P7). All
 * three are on Who's coming under "From your guests"; the button goes there.
 */
function fromGuests(facts: PeopleInput): RuleItem[] {
  const { plan, data, now } = facts;
  const guests = data.people.filter((person) => person.role !== "organizer");
  const href = planHref(plan.id, "people");
  const items: RuleItem[] = [];

  const unchecked = guests.filter((person) => person.needsHostConfirmation);
  if (unchecked.length > 0) {
    const one = unchecked.length === 1;
    items.push({
      ruleId: "P5",
      subject: "replies-to-check",
      category: "people",
      severity: "caution",
      // One more reply to check is worse: it comes back if she had put the note away.
      bucket: { rank: unchecked.length, label: "replies to check" },
      headline: one ? `${firstNames(unchecked)[0]}'s reply was typed on the page under their name.` : `${unchecked.length} replies were typed on the page under a name.`,
      detail: one ? "It did not come from their own link. Check with them before you count on it." : "They did not come from those people's own links. Check with them before you count on it.",
      explain: "Anyone who has the page's address can reply under a name on it. A reply that did not come from that person's own link waits for you to check it.",
      affects: { personIds: unchecked.map((person) => person.id) },
      when: null,
      directness: "place",
      confidence: "plan",
      action: appAction(one ? "Check the reply" : "Check the replies", href),
      source: planSource(now),
    });
  }

  // A household's note is stored on one of its people, so each is said once.
  for (const person of guests.filter((candidate) => candidate.messageToHost?.trim()).slice(0, GUEST_NOTES_SHOWN)) {
    const note = person.messageToHost!.trim();
    items.push({
      ruleId: "P6",
      subject: `guest-note:${person.id}:${textId(note)}`,
      category: "people",
      severity: "info",
      bucket: { rank: 1, label: "a note from a guest" },
      headline: `${firstNames([person])[0]} left you a note.`,
      detail: `“${clip(note, 160)}”`,
      explain: "A guest wrote this on the page when they replied. Only you see it.",
      affects: { personIds: [person.id] },
      when: null,
      directness: "place",
      confidence: "plan",
      action: appAction("See who's coming", href),
      source: planSource(now),
    });
  }

  for (const question of data.site?.rsvpQuestions ?? []) {
    if (question.builtIn) continue;
    // A household's answer is stored on each of its people: counted once for the household.
    const byParty = new Map<string, string>();
    for (const person of guests) {
      const answer = person.rsvpAnswers?.[question.id];
      if (answer === undefined || answer === null || answer === "") continue;
      const text = typeof answer === "boolean" ? (answer ? "Yes" : "No") : Array.isArray(answer) ? answer.join(", ") : String(answer);
      if (!text.trim() || byParty.has(person.partyId)) continue;
      byParty.set(person.partyId, `${firstNames([person])[0]}: ${clip(text, 60)}`);
    }
    const answers = [...byParty.values()];
    if (answers.length === 0) continue;
    const shown = answers.slice(0, 2).map((line) => (/[.?!…]$/.test(line) ? line : `${line}.`));
    items.push({
      ruleId: "P7",
      subject: `answers:${question.id}`,
      category: "people",
      severity: "info",
      // More answers bring the note back after she has put it away.
      bucket: { rank: answers.length, label: "answers to her own question" },
      headline: `${answers.length === 1 ? "1 household has" : `${answers.length} households have`} answered “${clip(question.label, 60)}”`,
      detail: [...shown, answers.length > shown.length ? `And ${answers.length - shown.length} more.` : null].filter(Boolean).join(" "),
      explain: "You asked this on the page. Each household's answer is listed on Who's coming.",
      affects: { personIds: guests.filter((person) => person.rsvpAnswers?.[question.id] !== undefined).map((person) => person.id) },
      when: null,
      directness: "place",
      confidence: "plan",
      action: appAction("See the answers", href),
      source: planSource(now),
      // The trip's three rows and Home are for what is pressing: this one lives on the Heads up tab.
      showOnHome: false,
    });
  }
  return items;
}

const upperFirst = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);
const lowerFirst = (text: string) => (text ? text[0].toLowerCase() + text.slice(1) : text);

/** One gap as a short sentence: "The ride on Mon Dec 21 at 5:15 PM needs a new driver." */
function gapWords(gap: DeclinedDependency, others: readonly DeclinedDependency[], facts: PeopleInput): string | null {
  const on = (date: string | null) => (date ? ` on ${dayText(date)}` : "");
  switch (gap.kind) {
    case "pickup":
      return gap.direction === "arrival" ? `${gap.who} ${/ and |,/.test(gap.who) ? "need" : "needs"} a new driver from the airport${on(gap.date)}.` : `${gap.who} ${/ and |,/.test(gap.who) ? "need" : "needs"} a new driver to the airport${on(gap.date)}.`;
    case "ride":
      return `The ride${on(gap.date)}${gap.at ? ` at ${clockText(gap.at.at, gap.at.tz, facts.wording)}` : ""} needs a new driver.`;
    case "meal":
      return `Nobody is bringing the food${on(gap.date)} now.`;
    case "bed":
      return `A bed at ${gap.placeName} is free.`;
    case "todo": {
      const all = others.filter((other) => other.kind === "todo");
      if (all[0] !== gap) return null; // said once, for all of them
      return all.length === 1 ? `One to-do is yours again: ${lowerFirst(gap.title)}.` : `${all.length} to-dos are yours again.`;
    }
    case "bring": {
      const all = others.filter((other) => other.kind === "bring");
      if (all[0] !== gap) return null;
      return all.length === 1 ? `Nobody is bringing the ${lowerFirst(gap.title)} now.` : `${all.length} things on the bring list are open again.`;
    }
  }
}

/** The one note for a household that has said no. Null when nothing depended on them and it is old news. */
function declinedItem(party: DeclinedParty, facts: PeopleInput): RuleItem | null {
  const { plan, now } = facts;
  const gaps = party.depends;
  const fresh = party.since !== null && now.getTime() - party.since.getTime() <= DECLINED_NEWS_DAYS * DAY_MS && now.getTime() >= party.since.getTime();
  if (gaps.length === 0 && !fresh) return null;

  const said = gaps.map((gap) => gapWords(gap, gaps, facts)).filter((line): line is string => line !== null);
  // Three lines at most; the trip's own list has the rest.
  const shown = said.slice(0, 3);
  const more = said.length - shown.length;
  const needsHer = gaps.some((gap) => gap.kind === "pickup" || gap.kind === "ride" || gap.kind === "meal");
  const first = gaps[0];
  const action =
    !first
      ? appAction("See who's coming", planHref(plan.id, "people"))
      : first.kind === "pickup" || first.kind === "ride"
        ? appAction("Pick a driver", planHref(plan.id, "rides"))
        : first.kind === "meal"
          ? appAction("Plan the food", planHref(plan.id, "food"))
          : first.kind === "bed"
            ? appAction("See who sleeps where", planHref(plan.id, "stay"))
            : appAction("Open the trip", planHref(plan.id));
  const firstTimed = gaps.find((gap): gap is Extract<DeclinedDependency, { at: unknown }> => "at" in gap && gap.at !== null);
  return {
    ruleId: "P4",
    subject: `declined:${party.partyId}`,
    category: "people",
    severity: needsHer ? "caution" : "info",
    // More counting on them is worse; a note with nothing behind it is the lowest band.
    bucket: { rank: gaps.length === 0 ? 1 : needsHer ? 3 : 2, label: gaps.length === 0 ? "said they can't make it" : needsHer ? "a ride or a meal was counting on them" : "something was counting on them" },
    headline: `${party.names} can't make it.`,
    detail: gaps.length === 0 ? "Nothing in the plan was counting on them." : [...shown, more > 0 ? `And ${more} more in the trip's list.` : null].filter(Boolean).join(" "),
    explain: "Someone said they can't make it. Anything in the plan that was counting on them is open again, and listed here once.",
    affects: { personIds: party.people.map((person) => person.id), ...(first && "bookingId" in first ? { bookingId: first.bookingId } : {}), ...(firstTimed?.at ? { at: firstTimed.at } : {}) },
    when: firstTimed?.at ? firstTimed.at.at : null,
    directness: gaps.some((gap) => gap.kind !== "todo" && gap.kind !== "bring") ? "booking" : "place",
    confidence: "plan",
    action,
    source: planSource(now),
    // The reopened ride and meal are said here, once: their own lines do not repeat it as separate notes.
    replaces: gaps.flatMap((gap) => (gap.kind === "ride" ? [`left:rides:${gap.bookingId}`] : gap.kind === "meal" ? [`left:food:${gap.bookingId}`] : [])),
  };
}

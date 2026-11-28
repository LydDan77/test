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

import { hasReplied, isExpected } from "@/lib/people";
import { firstNames, listOf } from "@/lib/people/text";
import { diffDays, toEpochMs } from "@/lib/time";
import { isMissingTravel, itemFromThing, severityForUrgency } from "./deadlines";
import { appAction, planHref, planSource, type PlanFacts, type RuleItem } from "./types";

export type PeopleInput = Pick<PlanFacts, "plan" | "data" | "now" | "today" | "phase" | "daysToStart" | "readiness" | "board">;

const TWO_HOURS_MS = 2 * 3_600_000;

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
          explain: "Some people who are coming have no flight or drive on record, so nobody knows when to expect them.",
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
      explain: "A food order is open, and these people have not replied, so any allergies or diets are not on record.",
      affects: { personIds: silent.map((person) => person.id), ...(orderOpen.target.bookingId ? { bookingId: orderOpen.target.bookingId } : {}) },
      when: orderOpen.dueBy ? new Date(Math.max(now.getTime(), Date.parse(`${orderOpen.dueBy}T12:00:00Z`))) : null,
      directness: "booking",
      confidence: "plan",
      action: appAction("See who's coming", planHref(plan.id, "people")),
      source: planSource(now),
    });
  }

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

const upperFirst = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);

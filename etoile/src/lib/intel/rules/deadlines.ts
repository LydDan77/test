// The plan's own deadlines (product spec 10.4 and the D rules of 10.5): book by, reserve by,
// order windows, to-dos, free-cancellation dates, the page, and wrapping up afterwards.
//
// These read "things left" (computeReadiness), so a heads-up item says exactly what the plan's
// hub says and carries the same button. What this file adds is WHEN to speak:
//
//   nothing            before the last week ahead of "best done by" (the hub shows it; Heads up stays quiet)
//   a note             in the 7 days before "best done by"
//   "worth a look"     once that day has passed
//   "important"        from the last possible day on (a booking; a to-do is never more than "worth a look")
//
// Send ahead has its own rule (./shipping); who has replied, who has no travel and who needs a
// ride are in ./people.

import type { Booking } from "@/db/schema";
import { isSiteLive, type BookingKind } from "@/lib/domain";
import { settleUpPlan } from "@/lib/money";
import { counts, isSettled } from "@/lib/people/shared";
import { clockText, dayText } from "@/lib/people/text";
import type { ThingLeft, ToolKey } from "@/lib/readiness";
import { addDays, diffDays, formatDate, localDateOf, toEpochMs, zonedToUtc, type LocalDate } from "@/lib/time";
import type { BriefingCategory, BriefingSeverity, RuleId } from "../briefing-types";
import { appAction, planHref, planSource, SEVERITY_RANK, type PlanFacts, type RuleItem } from "./types";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The level product spec 10.4 gives each stage of a deadline. Null: say nothing yet. */
export function severityForUrgency(urgency: ThingLeft["urgency"]): BriefingSeverity | null {
  if (urgency >= 3) return "alert";
  if (urgency >= 2) return "caution";
  return urgency > 1 ? "info" : null;
}

const BUCKET_LABELS: Record<BriefingSeverity, string> = {
  info: "the best day is within a week",
  caution: "past the best day",
  alert: "at or past the last day",
};

/** The end of a local day at the plan's place, or now when that has passed: the moment a dated thing is due. */
export function dueMoment(date: LocalDate | null | undefined, tz: string, now: Date): Date | null {
  if (!date) return null;
  const end = zonedToUtc(`${date}T23:59`, tz);
  return end.getTime() < now.getTime() ? now : end;
}

/** A thing left as a heads-up item, at the level its dates call for. */
export function itemFromThing(
  thing: ThingLeft,
  facts: Pick<PlanFacts, "plan" | "now">,
  fields: { ruleId: RuleId; category: BriefingCategory; severity: BriefingSeverity; explain: string; bookingId?: string; replaces?: string[] },
): RuleItem {
  return {
    ruleId: fields.ruleId,
    subject: `left:${thing.key}`,
    category: fields.category,
    severity: fields.severity,
    bucket: { rank: SEVERITY_RANK[fields.severity], label: BUCKET_LABELS[fields.severity] },
    headline: thing.sentence,
    detail: thing.detail,
    explain: fields.explain,
    affects: {
      ...(thing.target.bookingId ? { bookingId: thing.target.bookingId } : {}),
      ...(thing.target.taskId ? { taskId: thing.target.taskId } : {}),
      ...(thing.dueBy ? { date: thing.dueBy } : {}),
    },
    when: dueMoment(thing.dueBy, facts.plan.tz, facts.now),
    directness: thing.target.bookingId ? "booking" : "place",
    confidence: "plan",
    action: appAction(thing.actionLabel, thing.target.href),
    source: planSource(facts.now),
    ...(fields.replaces ? { replaces: fields.replaces } : {}),
  };
}

export type DeadlinesInput = Pick<PlanFacts, "plan" | "data" | "now" | "today" | "phase" | "daysToStart" | "daysAfterEnd" | "readiness" | "actBy" | "holiday" | "wording">;

/**
 * Deadline items for one plan: bookings past (or close to) their book-by day, rides to reserve,
 * food to order, essential to-dos, the page, a free-cancellation date about to pass, a search
 * left open, and the wrap-up after the plan.
 *
 *   deadlinesRule(planFacts(data, { now }))
 *   // [{ ruleId: "D1", headline: "Find the minivan.", detail: "Book by Dec 5. Holiday rentals sell out.",
 *   //    severity: "caution", action: { label: "Find a minivan", href: "/plans/<id>/car", … }, … }]
 */
export function deadlinesRule(facts: DeadlinesInput): RuleItem[] {
  const { plan, data, now, today } = facts;
  if (facts.phase === "draft" || facts.phase === "archived") return [];
  const items: RuleItem[] = [];
  const spoken = new Set<string>();

  if (facts.phase !== "after") {
    // Bookings before to-dos, so a to-do about a booking that already has an item can step aside.
    const things = [...facts.readiness.thingsLeft].sort((a, b) => Number(a.kind === "task") - Number(b.kind === "task"));
    for (const thing of things) {
      if (thing.waiting) continue;
      const level = severityForUrgency(thing.urgency);
      const bookingId = thing.target.bookingId;
      const dates = bookingId ? facts.actBy.get(bookingId) : undefined;
      // A ride or a delivery whose own time has come and gone is no longer something to chase.
      const booking = bookingId ? data.bookings.find((candidate) => candidate.id === bookingId) : undefined;
      if (booking?.startsAt && toEpochMs(booking.startsAt) < now.getTime()) continue;

      // Flights, stay, car: D1. A search left open reads "Did you book …?" and is the same item.
      if ((thing.kind === "flights" && !isMissingTravel(thing)) || thing.kind === "stay" || thing.kind === "car") {
        if (!level) continue;
        items.push(
          itemFromThing(thing, facts, {
            ruleId: "D1",
            category: "deadline",
            // Once the trip has begun, what was never booked is worth a look and no more: on
            // the day she flies it must not read "Important" beside her own flight (finding D8).
            severity: facts.phase === "during" && level === "alert" ? "caution" : level,
            explain: dates?.reason ?? "This is past, or close to, the day it is wise to have it booked by.",
            // The holiday is already the reason on this item: the general "your dates include …" note is not needed too.
            replaces: facts.holiday ? ["holiday-dates"] : undefined,
          }),
        );
        if (bookingId) spoken.add(bookingId);
        continue;
      }
      // A planned ride that still needs reserving or a driver: D3.
      if (thing.kind === "rides" && bookingId) {
        if (!level) continue;
        items.push(itemFromThing(thing, facts, { ruleId: "D3", category: "deadline", severity: level, explain: dates?.reason ?? "This ride is planned and not settled yet." }));
        spoken.add(bookingId);
        continue;
      }
      // Food with its order window open: D5, and D6 on the last day.
      if (thing.kind === "food") {
        if (!level) continue;
        items.push(
          itemFromThing(thing, facts, {
            ruleId: level === "alert" ? "D6" : "D5",
            category: "deadline",
            severity: level,
            explain: dates?.reason ?? "The order window for this is open, and the day before delivery is the last day to order.",
          }),
        );
        if (bookingId) spoken.add(bookingId);
        continue;
      }
      // A to-do that counts: within three days of its day, or past it (D14).
      if (thing.kind === "task") {
        if (!thing.dueBy) continue;
        const daysLeft = diffDays(today, thing.dueBy);
        if (daysLeft > 3) continue;
        // A to-do that belongs to a booking already spoken for would say the same thing twice.
        if (bookingId && spoken.has(bookingId)) continue;
        const late = daysLeft < 0;
        items.push(
          itemFromThing(thing, facts, {
            ruleId: "D14",
            category: "deadline",
            // A chore is worth a look, never "Important" (decision 4, finding D8): on the day
            // she flies, a to-do from last week must not stand above a delay at her airport.
            severity: "caution",
            explain: late ? "The day you gave this to-do has gone by." : "This to-do is due within three days.",
          }),
        );
        continue;
      }
      // People are being invited and the page is not published: D15. Never more than a note.
      if (thing.kind === "page") {
        const inviting = data.people.some((person) => person.rsvpStatus !== "not_invited" && person.role !== "organizer");
        if (!inviting) continue;
        items.push({ ...itemFromThing(thing, facts, { ruleId: "D15", category: "deadline", severity: "info", explain: "People are being invited and the page with the details is not published." }), bucket: { rank: 1, label: "page not published" } });
      }
    }

    // D2: a search that was opened a week ago with no word on how it went.
    for (const handoff of data.handoffs) {
      if (handoff.outcome || now.getTime() - toEpochMs(handoff.openedAt) < 7 * DAY_MS) continue;
      const booking = data.bookings.find((candidate) => candidate.id === handoff.bookingId);
      if (!booking || !counts(booking) || isSettled(booking) || spoken.has(booking.id)) continue;
      spoken.add(booking.id);
      // She looked from home: the day is the day it was there, not at the destination.
      const looked = formatDate(localDateOf(handoff.openedAt, plan.origin.tz));
      items.push({
        ruleId: "D2",
        subject: `left:${TOOL_OF_KIND[booking.kind]}:${booking.id}`,
        category: "deadline",
        severity: "info",
        bucket: { rank: 1, label: "a search with no answer for a week" },
        headline: `Did you book ${NOUN_OF_KIND[booking.kind]} you looked at on ${looked}?`,
        detail: "If you did, add the confirmation. If not, the search is still filled in.",
        explain: "You opened a search for this a week ago and have not said how it went.",
        affects: { bookingId: booking.id },
        when: null,
        directness: "booking",
        confidence: "plan",
        action: appAction("Add the booking", planHref(plan.id, TOOL_OF_KIND[booking.kind])),
        source: planSource(now),
      });
    }

    // D12: free cancellation ends within two days.
    for (const booking of data.bookings) {
      if (!booking.cancelBy || !isSettled(booking) || !counts(booking)) continue;
      const left = toEpochMs(booking.cancelBy) - now.getTime();
      if (left <= 0 || left > 2 * DAY_MS) continue;
      const tz = booking.startTz ?? plan.tz;
      const date = localDateOf(booking.cancelBy, tz);
      items.push({
        ruleId: "D12",
        subject: `cancel-by:${booking.id}`,
        category: "deadline",
        severity: "info",
        bucket: { rank: 1, label: "free cancellation ends within two days" },
        headline: `Free cancellation for ${titleOf(booking)} ends ${dayText(date)} at ${clockText(booking.cancelBy, tz, facts.wording)}.`,
        detail: "Nothing to do if your plans have not changed.",
        explain: "Free cancellation for this booking ends within two days.",
        affects: { bookingId: booking.id, date },
        when: booking.cancelBy,
        directness: "booking",
        confidence: "plan",
        action: appAction("Open the booking", planHref(plan.id, TOOL_OF_KIND[booking.kind])),
        source: planSource(now),
      });
    }
  }

  // D16: for a week after the plan, what is left to wrap up.
  if (facts.phase === "after" && facts.daysAfterEnd !== null && facts.daysAfterEnd <= 7) {
    // The plan's own way of settling (households for a family get-together): the payments the Money tool counts.
    const settle = settleUpPlan(data);
    // Up means up for a visitor: a page at or past its take-down day has already come down.
    const pageUp = data.site ? isSiteLive(data.site, facts.today) : false;
    const todo: string[] = [];
    if (!settle.settled) todo.push(settle.payments.length === 1 ? "1 payment would settle the money" : `${settle.payments.length} payments would settle the money`);
    if (pageUp) todo.push("the page is still up");
    if (todo.length > 0) {
      const end = plan.endDate ?? plan.startDate;
      items.push({
        ruleId: "D16",
        subject: "wrap-up",
        category: "deadline",
        severity: "info",
        bucket: { rank: 1, label: "the plan is over" },
        headline: `${plan.title} is over. ${upper(todo.join(", and "))}.`,
        detail: pageUp && data.site?.unpublishOn ? `The page comes down by itself on ${formatDate(data.site.unpublishOn)}.` : null,
        explain: "For a week after a plan ends, Heads up lists what is left to wrap up.",
        when: end ? zonedToUtc(`${addDays(end, 7)}T23:59`, plan.tz) : null,
        directness: "place",
        confidence: "plan",
        action: !settle.settled ? appAction("Settle up", planHref(plan.id, "money")) : appAction("Open your page", planHref(plan.id, "page")),
        source: planSource(now),
      });
    }
  }

  return items;
}

/** True for the "things left" that say somebody has no travel on record: those belong to the people rule. */
export function isMissingTravel(thing: Pick<ThingLeft, "key">): boolean {
  return thing.key.startsWith("flights:missing");
}

const TOOL_OF_KIND: Record<BookingKind, ToolKey> = { flight: "flights", lodging: "stay", car: "car", ride: "rides", meal: "food", shipment: "send-ahead" };
const NOUN_OF_KIND: Record<BookingKind, string> = {
  flight: "the flights",
  lodging: "the place to stay",
  car: "the car",
  ride: "the ride",
  meal: "the food",
  shipment: "the delivery",
};

function titleOf(booking: Booking): string {
  if (booking.details.kind === "lodging") return booking.details.propertyName ?? booking.vendorName ?? booking.title;
  return booking.vendorName ?? booking.title;
}

const upper = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);

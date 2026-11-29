// Send ahead (product spec 10.5: D7 to D10, and four notes of this app's own, D17 to D20).
// One item per shipment, saying where it stands.
//
//   D17  not sent yet, ship-by within 14 days            a note: "Send the box by Thu, Dec 10."
//   D7   5 days before ship-by, the place not asked yet  "worth a look": ask whether it will accept a parcel
//   D8   the day before ship-by                          "worth a look": pack and label it
//   D9   ship-by is today, or has passed                 "important", with a faster service that still works
//   D18  on its way                                      a note with the day it should arrive
//   D10  a day after it was due, not marked as arrived   "worth a look"
//   D19  arrived at a pickup point                       "worth a look": collect it within the days it is kept
//   D20  the parcel is marked as having a problem        "important"
//
// The sentences for the nudges come from shipmentStatus() in @/lib/shipping, so this list and
// the Send ahead screen always say the same thing. The app cannot see where a parcel is: every
// status here is one the person set.
//
// After the plan is over only something sent home is followed, for two weeks.

import { dayText } from "@/lib/people/text";
import { isPickupPoint, parcelNoun } from "@/lib/shipping";
import { addDays, diffDays, formatDate, zonedToUtc, type LocalDate } from "@/lib/time";
import type { BriefingSeverity } from "../briefing-types";
import { appAction, planHref, planSource, type PlanFacts, type RuleBucket, type RuleItem, type ShipmentFacts } from "./types";

export type ShippingInput = Pick<PlanFacts, "plan" | "now" | "phase" | "daysAfterEnd" | "shipments"> & Partial<Pick<PlanFacts, "today">>;

/**
 * After the plan, something sent home is still worth following for this many days. The Heads
 * up page and Home keep a finished plan in view for as long (see activePlans in
 * src/features/heads-up/queries.ts), or this note would never reach them.
 */
export const RETURN_WINDOW_DAYS = 14;

/** From this many days before the ship-by date, an unsent parcel is mentioned. */
export const SHIP_BY_WINDOW_DAYS = 14;

type Told = {
  ruleId: RuleItem["ruleId"];
  severity: BriefingSeverity;
  bucket: RuleBucket;
  headline: string;
  detail: string | null;
  when: LocalDate | null;
  explain: string;
  /** The words on the button, when they should differ from the Send ahead screen's own. */
  actionLabel?: string;
};

function tell(shipment: ShipmentFacts, today: LocalDate): Told | null {
  const { details, status, shipBy } = shipment;
  const noun = parcelNoun(details.shipmentKind);
  const n = Math.max(1, details.parcels.length);
  const what = n === 1 ? `the ${noun.one}` : `the ${n} ${noun.many}`;
  const your = n === 1 ? `Your ${noun.one}` : `Your ${n} ${noun.many}`;
  const it = n === 1 ? "It" : "They";
  const target = details.targetDeliveryDate ?? null;
  const shipByDate = details.shipByDate ?? null;

  if (status.stage === "problem") {
    return {
      ruleId: "D20",
      severity: "alert",
      bucket: { rank: 6, label: "a problem with the parcel" },
      headline: `There is a problem with ${what}.`,
      detail: status.nudge,
      when: target,
      explain: "A parcel is marked as having a problem.",
    };
  }

  if (status.stage === "planned" || status.stage === "packed") {
    if (!shipByDate) return null;
    const left = diffDays(today, shipByDate);
    if (left > SHIP_BY_WINDOW_DAYS) return null;
    if (left <= 0) {
      const faster = shipBy?.fasterOption;
      return {
        ruleId: "D9",
        severity: "alert",
        bucket: { rank: left < 0 ? 5 : 4, label: left < 0 ? "ship-by day has passed" : "ship-by day is today" },
        headline: left < 0 ? `The safe day to send ${what} was ${dayText(shipByDate)}.` : `Send ${what} today.`,
        detail:
          left < 0
            ? faster
              ? `${faster.serviceName} still gets it there by ${dayText(faster.targetDeliveryDate)} if you ship by ${dayText(faster.shipByDate)}.`
              : "Send it today, or pick a faster service."
            : status.nudge,
        when: shipByDate,
        explain: "The last safe day to hand this to the carrier is today or has passed.",
      };
    }
    if (left === 1) {
      return {
        ruleId: "D8",
        severity: "caution",
        bucket: { rank: 3, label: "ship-by day is tomorrow" },
        headline: status.stage === "packed" ? `Send ${what} by tomorrow.` : `Pack and label ${what}. Send by tomorrow.`,
        detail: target ? `That gets it there by ${dayText(target)}.` : null,
        when: shipByDate,
        explain: "The last safe day to send this is tomorrow.",
      };
    }
    if (status.action?.key === "message_property" && left <= 5 && status.nudge) {
      return {
        ruleId: "D7",
        severity: "caution",
        bucket: { rank: 2, label: "the place has not been asked, ship-by within five days" },
        headline: status.nudge,
        detail: `Send by ${dayText(shipByDate)}, once they say yes.`,
        when: shipByDate,
        explain: "The ship-by day is within five days and nobody has confirmed the place will take a parcel.",
      };
    }
    return {
      ruleId: "D17",
      severity: "info",
      bucket: { rank: 1, label: "ship-by day within two weeks" },
      headline: `Send ${what} by ${dayText(shipByDate)}.`,
      detail: [target ? `That gets it there by ${dayText(target)}.` : null, shipBy?.cuttingItClose ? `${shipBy.cuttingItClose}.` : null].filter(Boolean).join(" ") || null,
      when: shipByDate,
      explain: "The last safe day to send this is within two weeks.",
    };
  }

  if (status.stage === "shipped") {
    if (target && diffDays(target, today) > 0) {
      return {
        ruleId: "D10",
        severity: "caution",
        bucket: { rank: 2, label: "past its day, not marked as arrived" },
        headline: `Check that ${what} arrived.`,
        detail: [`${it} should have arrived ${formatDate(target)}.`, status.nudge?.replace(/^Did it arrive\?\s*/, "")].filter(Boolean).join(" "),
        when: addDays(target, 1),
        explain: "The day this parcel should have arrived has gone by, and it has not been marked as arrived.",
      };
    }
    return {
      ruleId: "D18",
      severity: "info",
      bucket: { rank: 1, label: "on its way" },
      headline: target ? `${your} ${n === 1 ? "is on its way and" : "are on their way and"} should arrive ${dayText(target)}.` : `${your} ${n === 1 ? "is on its way" : "are on their way"}.`,
      detail: status.nudge,
      when: target,
      explain: "A parcel you sent ahead is marked as shipped. The app cannot see where it is, so check the tracking page for that.",
      actionLabel: "Track it",
    };
  }

  if (status.stage === "delivered" && details.destinationType && isPickupPoint(details.destinationType) && status.nudge) {
    return {
      ruleId: "D19",
      severity: "caution",
      bucket: { rank: 2, label: "waiting at a pickup point" },
      headline: status.nudge,
      detail: null,
      when: null,
      explain: "A parcel is waiting at a pickup point, which only keeps it for a few days.",
    };
  }
  return null;
}

/**
 * The Send ahead item for each shipment of a plan.
 *
 *   shippingRule(planFacts(data, { now }))
 *   // [{ ruleId: "D10", headline: "Your box is on its way and should arrive Mon, Dec 21.", action: { label: "Mark as arrived", … }, … }]
 */
export function shippingRule(facts: ShippingInput): RuleItem[] {
  const { plan, now } = facts;
  if (facts.phase === "draft" || facts.phase === "archived") return [];
  const items: RuleItem[] = [];
  for (const shipment of facts.shipments) {
    // Once the plan is over, what was sent there no longer matters. What was sent home still does, for a while.
    if (facts.phase === "after" && (shipment.details.direction !== "return" || (facts.daysAfterEnd ?? 0) > RETURN_WINDOW_DAYS)) continue;
    // A box never sent is no longer worth a word once the day it had to be there has gone.
    const neededBy = shipment.details.direction === "outbound" ? (shipment.details.arrivalDate ?? plan.startDate) : null;
    const notGone = shipment.status.stage === "planned" || shipment.status.stage === "packed";
    if (notGone && neededBy && diffDays(neededBy, shipment.today) > 0) continue;
    // Each shipment's own today: where it ships from until it has gone.
    const told = tell(shipment, shipment.today);
    if (!told) continue;
    const label = told.actionLabel ?? shipment.status.action?.label ?? "Open Send ahead";
    items.push({
      ruleId: told.ruleId,
      subject: `ship:${shipment.booking.id}`,
      category: "shipping",
      severity: told.severity,
      bucket: told.bucket,
      headline: told.headline,
      detail: told.detail,
      // Her own name for it, as she wrote it: "For Theo's skis".
      why: `For ${shipment.booking.title}`,
      explain: told.explain,
      affects: { bookingId: shipment.booking.id, ...(told.when ? { date: told.when } : {}) },
      when: told.when ? laterOf(zonedToUtc(`${told.when}T17:00`, plan.tz), now) : null,
      directness: "booking",
      confidence: "plan",
      action: appAction(label, planHref(plan.id, "send-ahead")),
      source: planSource(now),
    });
  }
  return items;
}

const laterOf = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);

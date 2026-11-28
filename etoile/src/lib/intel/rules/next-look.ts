// "All clear. Next look: …" (product spec 5.13): the next date on which something new will be
// looked at for a plan, so an empty list still says what is coming. Pure.

import { dayText } from "@/lib/people/text";
import type { ThingLeft } from "@/lib/readiness";
import { addDays, compareDates, type LocalDate } from "@/lib/time";
import { isMissingTravel } from "./deadlines";
import { HOLIDAY_WINDOWS } from "./holiday-travel";
import { holidayTravelAdvice } from "./holiday-overrides";
import { SHIP_BY_WINDOW_DAYS } from "./shipping";
import type { PlanFacts } from "./types";
import { FORECAST_REACH_DAYS } from "./weather";

export type NextLook = {
  /** The local date, at the plan's place, when it will be looked at. */
  on: LocalDate;
  /** "Next look: the forecast for your dates, on Fri, Dec 4." */
  text: string;
  planId: string;
};

export type NextLookInput = Pick<PlanFacts, "plan" | "data" | "today" | "phase" | "readiness" | "shipments" | "travelDays" | "flights">;

/**
 * The next thing Heads up will look at for a plan, and when. Null when nothing dated is ahead.
 *
 *   nextLook(planFacts(data, { now }))?.text   // "Next look: the forecast for your dates, on Fri, Dec 4."
 */
export function nextLook(facts: NextLookInput): NextLook | null {
  const { plan, data, today } = facts;
  if (facts.phase !== "upcoming" && facts.phase !== "during") return null;
  const candidates: { on: LocalDate; what: string }[] = [];
  const add = (on: LocalDate | null | undefined, what: string) => {
    if (on && compareDates(on, today) > 0) candidates.push({ on, what });
  };

  if (plan.startDate) {
    add(addDays(plan.startDate, -30), "holidays and closures where you are going");
    add(addDays(plan.startDate, -FORECAST_REACH_DAYS), "the forecast for your dates");
    add(addDays(plan.startDate, -7), "the week-ahead forecast and what to pack");
  }
  // The day before the first flight still to come: airport status and check-in.
  const flight = facts.flights.find((leg) => leg.booked && compareDates(leg.departDate, today) > 0);
  if (flight) add(addDays(flight.departDate, -1), `check-in and airport status for ${flight.designator}`);

  // Holiday road and airport days coming into their window.
  for (const day of facts.travelDays) {
    if (!day.inUnitedStates || compareDates(day.date, today) <= 0) continue;
    const advice = holidayTravelAdvice(day.date, day.mode);
    if (!advice.period || (advice.severity !== "severe" && advice.severity !== "heavy")) continue;
    if (day.leg === "stay" && advice.severity !== "severe") continue;
    const window = HOLIDAY_WINDOWS[advice.severity];
    const what = day.mode === "fly" ? `the airports on ${dayText(day.date)}` : `the roads on ${dayText(day.date)}`;
    add(addDays(day.date, -window.mention), what);
    add(addDays(day.date, -window.caution), what);
  }

  // The plan's own dates: a book-by day coming into its last week, an order window opening, a to-do coming due.
  for (const thing of facts.readiness.thingsLeft) {
    if (!thing.dueBy || isMissingTravel(thing)) continue;
    const what = WHAT[thing.kind];
    if (!what) continue;
    if (thing.waiting) add(thing.dueBy, thing.kind === "food" ? "the order window opening for food" : what);
    else if (thing.kind === "task") add(addDays(thing.dueBy, -3), what);
    else if (thing.urgency === 1) add(addDays(thing.dueBy, -7), what);
  }
  for (const shipment of facts.shipments) {
    const { shipByDate, targetDeliveryDate } = shipment.details;
    if (shipment.status.stage === "planned" || shipment.status.stage === "packed") add(shipByDate ? addDays(shipByDate, -SHIP_BY_WINDOW_DAYS) : null, "the day to send what you are sending ahead");
    if (shipment.status.stage === "shipped") add(targetDeliveryDate ? addDays(targetDeliveryDate, 1) : null, "whether what you sent ahead arrived");
  }
  const replyBy = data.site?.replyDeadline ?? plan.replyDeadline;
  if (replyBy && data.people.some((person) => person.rsvpStatus === "invited" || person.rsvpStatus === "not_invited")) add(addDays(replyBy, -3), "who has replied");

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => compareDates(a.on, b.on));
  const first = candidates[0];
  return { on: first.on, planId: plan.id, text: `Next look: ${first.what}, on ${dayText(first.on)}.` };
}

/** What a dated "thing left" is called in a next-look line. Kinds left out here are not dated for Heads up. */
const WHAT: Partial<Record<ThingLeft["kind"], string>> = {
  flights: "the day to book flights by",
  stay: "the day to book a place to stay by",
  car: "the day to book the car by",
  rides: "a ride that needs reserving",
  food: "a food order that is due",
  task: "a to-do coming due",
};

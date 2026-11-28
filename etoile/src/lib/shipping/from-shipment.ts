// The ship-by arithmetic, re-run from what a saved send-ahead has on record.
//
// A shipment stores the answers the flow collected (where it is going, the day she arrives, the
// service, the ZIP codes, what the property said) next to the dates worked out from them. This
// is the one place that turns those stored answers back into the question, so "things left",
// Heads up and the Send ahead screen never each do it their own way.

import type { ShipmentDetails } from "@/lib/domain";
import type { LocalDate } from "@/lib/time";
import { isServiceKey } from "./calendar";
import { shipByPlan, type ShipByPlan } from "./ship-by";

export type ShipByFromDetailsOptions = {
  /**
   * Today where she ships from: `localDateOf(now, user.home.tz)`. With it the plan carries the
   * "ship-by date has passed" warning and a faster service that still makes it. Leave it out
   * for the dates alone.
   */
  today?: LocalDate;
  /** True when severe weather is forecast on the route: one more business day is allowed. */
  severeWeather?: boolean;
};

/**
 * The ship-by plan for a stored send-ahead (`booking.details` of a shipment), or null when it
 * does not say enough to work one out: no kind of destination, no arrival day, or a service the
 * transit table does not know. Never throws: a stored date that is not a date gives null.
 *
 *   const plan = shipByPlanFromDetails(shipment.details, { today });
 *   plan?.shipByDate          // "2026-12-10": the same day the flow stored, when nothing has changed
 *   plan?.steps               // how it was worked out, one sentence per step
 *
 * For a shipment saved through shipByFieldsToStore() the dates this returns are the dates on
 * record. When they differ, something on record changed after the dates were stored.
 */
export function shipByPlanFromDetails(
  details: Pick<
    ShipmentDetails,
    | "destinationType"
    | "arrivalDate"
    | "serviceKey"
    | "originPostal"
    | "destinationPostal"
    | "zone"
    | "international"
    | "propertyAnswers"
    | "shipmentKind"
    | "parcels"
  >,
  options: ShipByFromDetailsOptions = {},
): ShipByPlan | null {
  if (!details.destinationType || !details.arrivalDate || !isServiceKey(details.serviceKey)) return null;
  try {
    return shipByPlan({
      destination: details.destinationType,
      arrivalDate: details.arrivalDate,
      service: details.serviceKey,
      originPostalCode: details.originPostal,
      destinationPostalCode: details.destinationPostal,
      zone: details.zone,
      international: details.international,
      property: details.propertyAnswers,
      shipmentKind: details.shipmentKind,
      parcels: details.parcels,
      ...(options.today ? { today: options.today } : {}),
      ...(options.severeWeather ? { severeWeather: true } : {}),
    });
  } catch {
    // A date on record that is not a date: the stored dates still speak for themselves.
    return null;
  }
}

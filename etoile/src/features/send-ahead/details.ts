// What Send ahead writes on a booking. Pure: every function takes what is on record and an
// answer, and gives back the details to store. The actions (./actions.ts) do the asking, the
// checking and the writing.
//
// One rule: the dates and the label on a send-ahead are never typed. They are worked out by the
// shipping module from the answers on record, here, every time an answer changes (settle()),
// so the dates the trip, the schedule and Heads up read are always the arithmetic's own.

import type { PlaceRef, ShipmentDestinationType, ShipmentDetails, ShipmentKind } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import {
  DEFAULT_SERVICE,
  SERVICES,
  isPickupPoint,
  isServiceKey,
  isStaffedProperty,
  parseUsZip,
  sendAheadDefaultsFromStay,
  pickupPointOption,
  recommendProviders,
  servicesOf,
  shipByFieldsToStore,
  shipByPlanFromDetails,
  suggestContentFlags,
  withParcelStatus,
  type PickupPointKey,
  type ServiceKey,
  type SendAheadDefaults,
  type ServiceProvider,
} from "@/lib/shipping";
import type { LocalDate } from "@/lib/time";
import { destinationOf, labelOf, savedStay, wayHomeOf, type SendView, type Sender, type Stage, type Stay } from "./model";

/** The kinds of place she can say an address of her own is. */
export const OTHER_PLACES = ["hotel", "vacation_rental", "relative_home", "resort", "conference_venue", "cruise_precruise_hotel"] as const satisfies readonly ShipmentDestinationType[];
export type OtherPlace = (typeof OTHER_PLACES)[number];

export const PICKUP_KEYS = ["ups_access_point", "fedex_hold_at_location", "usps_general_delivery", "amazon_locker", "amazon_counter"] as const satisfies readonly PickupPointKey[];

export function isPickupKey(value: unknown): value is PickupPointKey {
  return (PICKUP_KEYS as readonly unknown[]).includes(value);
}
export function isOtherPlace(value: unknown): value is OtherPlace {
  return (OTHER_PLACES as readonly unknown[]).includes(value);
}

// --- the service -----------------------------------------------------------------------------------

const LADDERED: readonly ServiceProvider[] = ["ups", "fedex", "usps", "dhl", "lugless", "luggage_forward", "luggage_free"];

/** The slowest (and usually cheapest) service of a carrier for this trip, or null when it publishes none. */
export function slowestService(provider: string, details: Pick<ShipmentDetails, "international" | "destinationType">): ServiceKey | null {
  if (!(LADDERED as readonly string[]).includes(provider)) return null;
  return servicesOf(provider as ServiceProvider, { international: details.international, destination: details.destinationType })[0] ?? null;
}

/** The service a new send-ahead starts on: the one its place needs, else the first the shipping module recommends. */
export function startingService(kind: ShipmentKind, details: Pick<ShipmentDetails, "international" | "destinationType">): ServiceKey {
  const type = details.destinationType;
  if (type && isPickupPoint(type)) {
    const carrier = pickupPointOption(type as PickupPointKey).carrier;
    return (carrier === "amazon" ? null : slowestService(carrier, details)) ?? DEFAULT_SERVICE;
  }
  const first = recommendProviders({ shipmentKind: kind, international: details.international }).providers.find((option) => option.services.length > 0);
  return (first ? slowestService(first.provider, details) : null) ?? first?.services[0] ?? DEFAULT_SERVICE;
}

/** The service to use once the place has changed: the one on record when its carrier still delivers there. */
function serviceFor(kind: ShipmentKind, details: ShipmentDetails): ServiceKey {
  const type = details.destinationType;
  const current = isServiceKey(details.serviceKey) ? details.serviceKey : null;
  if (type && isPickupPoint(type)) {
    const carrier = pickupPointOption(type as PickupPointKey).carrier;
    if (current && (carrier === "amazon" || SERVICES[current].provider === carrier)) return current;
    return startingService(kind, details);
  }
  return current ?? startingService(kind, details);
}

// --- the dates and the label -----------------------------------------------------------------------

/**
 * The details with their dates and their label worked out again from the answers on record.
 * `today` is today where it ships from. A send-ahead that does not say enough yet (no kind of
 * place, no day) has no dates: the screen asks for what is missing.
 */
export function settle(data: PlanData, sender: Sender, input: ShipmentDetails, today: LocalDate): ShipmentDetails {
  const details: ShipmentDetails = { ...input };
  delete details.targetDeliveryDate;
  delete details.shipByDate;
  delete details.latestRiskyDate;
  details.warnings = [];

  if (details.direction === "return") {
    const home = wayHomeOf(details);
    if (home) {
      details.shipByDate = home.shipOnDate;
      details.targetDeliveryDate = home.arrivesByDate;
    }
    details.labelLines = [];
    delete details.holdNote;
    return details;
  }

  const plan = shipByPlanFromDetails(details, { today });
  if (plan) Object.assign(details, shipByFieldsToStore(plan));

  const label = labelOf(data, details, sender);
  details.labelLines = label ? label.lines.slice(0, 10) : [];
  if (label?.holdNote) details.holdNote = label.holdNote;
  else delete details.holdNote;
  return details;
}

// --- a new thing -----------------------------------------------------------------------------------

/** The parcels of a send-ahead with a new count: the ones on record keep their tracking, new ones start planned. */
export function parcelsFor(existing: ShipmentDetails["parcels"], count: number): ShipmentDetails["parcels"] {
  const kept = existing.slice(0, count);
  // A new box joins the others where they stand, so one tap still moves them together.
  const status = kept[0]?.status ?? "planned";
  return [...kept, ...Array.from({ length: Math.max(0, count - kept.length) }, () => ({ status }))];
}

/** What is inside, as the one line she wrote, with the warnings its words call for ticked. */
export function contentsFor(inside: string): ShipmentDetails["contents"] {
  const description = inside.trim();
  return description ? [{ description: description.slice(0, 200), quantity: 1, flags: suggestContentFlags(description) }] : [];
}

function crossesBorder(home: Pick<PlaceRef, "countryCode">, place: Pick<PlaceRef, "countryCode"> | null | undefined): boolean {
  return Boolean(home.countryCode && place?.countryCode && home.countryCode !== place.countryCode);
}

const flat = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** A stay of the plan and what it already answers: the one the plan is built around, or another she saved (by its id). */
function stayAnswers(view: SendView, sender: Sender, stayId?: string | null): { known: SendAheadDefaults; stay: Stay } | null {
  const usual = view.sendAhead.stayBookingId;
  const stay = savedStay(view.data, stayId ?? usual);
  if (!stay) return null;
  const known = stay.id === usual ? view.sendAhead.defaults : sendAheadDefaultsFromStay(stay.details, sender.home);
  return known ? { known, stay } : null;
}

/**
 * What the stay already says about packages, as a send-ahead's answers. The address is kept
 * only when the property gave one of its own (a package room, a receiving dock): the stay's
 * plain address is read from the stay itself, so it follows the stay when that changes.
 */
function answersFromStay(known: SendAheadDefaults | null, stay: Stay | undefined): NonNullable<ShipmentDetails["propertyAnswers"]> {
  const policy = stay?.details.packagePolicy;
  // The same street and ZIP code as the stay's own address is the stay's own address, however the state is spelled.
  const street = flat((known?.place?.addressLines ?? [])[0] ?? "");
  const zip = known?.place?.postalCode ?? "";
  const given = policy?.receivingAddress ?? "";
  const plain = given !== "" && street !== "" && flat(given).startsWith(street) && (zip === "" || given.includes(zip)) && !given.includes("\n");
  const own = given !== "" && !plain ? given : null;
  return {
    // "Yes" from the property is an answer; "no" is said on the screen, which then offers somewhere to hold it.
    confirmed: known?.property?.confirmed === true && known.property.accepts !== false,
    ...(known?.property?.holdDays !== undefined ? { holdDays: known.property.holdDays } : {}),
    ...(known?.property?.feePerBox ? { feePerBox: known.property.feePerBox } : {}),
    ...(own ? { receivingAddress: own } : {}),
  };
}

/**
 * A new send-ahead, filled in with everything the plan already knows: the stay's address, the
 * day she arrives, what the property said about packages. `to` sends it to a pickup point
 * instead. Not settled yet: pass it through settle().
 */
export function newDetails(view: SendView, sender: Sender, input: { kind: ShipmentKind; count: number; inside: string; to?: PickupPointKey | null }): ShipmentDetails {
  const known = view.sendAhead.defaults;
  const stay = view.sendAhead.stayBookingId ? view.data.bookings.find((booking) => booking.id === view.sendAhead.stayBookingId && booking.kind === "lodging") : undefined;
  const international = known?.international ?? crossesBorder(sender.home, view.plan.destination);
  const base: ShipmentDetails = {
    kind: "shipment",
    shipmentKind: input.kind,
    direction: "outbound",
    recipientName: sender.name,
    labelLines: [],
    warnings: [],
    international,
    contents: contentsFor(input.inside),
    parcels: parcelsFor([], input.count),
    ...(known?.arrivalDate ?? view.plan.startDate ? { arrivalDate: (known?.arrivalDate ?? view.plan.startDate) as LocalDate } : {}),
    ...(sender.home.postalCode ? { originPostal: sender.home.postalCode } : {}),
    ...(known?.destinationPostalCode ? { destinationPostal: known.destinationPostalCode } : {}),
  };

  if (input.to) {
    const details: ShipmentDetails = { ...base, destinationType: input.to };
    return { ...details, serviceKey: startingService(input.kind, details) };
  }

  if (known && stay) {
    const details: ShipmentDetails = {
      ...base,
      lodgingBookingId: stay.id,
      ...(known.destination ? { destinationType: known.destination } : {}),
      ...(known.propertyName ? { propertyName: known.propertyName.slice(0, 200) } : {}),
      ...(known.destination && isStaffedProperty(known.destination) && stay.confirmationCode ? { reservationNumber: stay.confirmationCode.slice(0, 80) } : {}),
      propertyAnswers: answersFromStay(known, stay as Stay),
    };
    return { ...details, serviceKey: startingService(input.kind, details) };
  }

  return { ...base, serviceKey: startingService(input.kind, base) };
}

// --- changing where it goes ------------------------------------------------------------------------

const zipIn = (address: string): string | null => {
  const found = /\b(\d{5})(?:-\d{4})?\s*$/.exec(address.trim());
  return found ? parseUsZip(found[1]) : null;
};

/**
 * Sent to a stay of the plan: the one the plan is built around, or with `stayId` another she
 * saved (Grandma's house, when the rental cannot take a box before check-in). `as` says what
 * kind of place it is when the stay itself does not.
 */
export function toStay(view: SendView, details: ShipmentDetails, as: OtherPlace | null, sender: Sender, stayId?: string | null): ShipmentDetails | null {
  const found = stayAnswers(view, sender, stayId);
  const type = found?.known.destination ?? as;
  if (!found || !type) return null;
  const { known, stay } = found;
  const usual = stay.id === view.sendAhead.stayBookingId;
  const next: ShipmentDetails = { ...details, destinationType: type, lodgingBookingId: stay.id };
  if (known.propertyName) next.propertyName = known.propertyName.slice(0, 200);
  else delete next.propertyName;
  if (isStaffedProperty(type) && stay.confirmationCode) next.reservationNumber = stay.confirmationCode.slice(0, 80);
  else delete next.reservationNumber;
  // The day she arrives is the trip's: another stay of the same trip does not move it.
  if (known.arrivalDate && (usual || !next.arrivalDate)) next.arrivalDate = known.arrivalDate;
  if (known.destinationPostalCode) next.destinationPostal = known.destinationPostalCode;
  else delete next.destinationPostal;
  next.propertyAnswers = answersFromStay(known, stay);
  next.international = known.international ?? details.international;
  return { ...next, serviceKey: serviceFor(details.shipmentKind ?? "box", next) };
}

/** Sent to a pickup point: a carrier's counter, the post office, a locker. Which one exactly comes later (toAddress). */
export function toPickup(details: ShipmentDetails, key: PickupPointKey): ShipmentDetails {
  const same = details.destinationType === key;
  const next: ShipmentDetails = { ...details, destinationType: key };
  delete next.lodgingBookingId;
  delete next.reservationNumber;
  if (!same) {
    // Another kind of place: the name and the address of the old one do not carry over.
    delete next.propertyName;
    next.propertyAnswers = { confirmed: false };
  }
  return { ...next, serviceKey: serviceFor(details.shipmentKind ?? "box", next) };
}

/** A name and an address she typed: which counter exactly, or a place of her own. */
export function toAddress(details: ShipmentDetails, input: { type: ShipmentDestinationType; name: string; address: string }): ShipmentDetails {
  const next: ShipmentDetails = { ...details, destinationType: input.type };
  delete next.lodgingBookingId;
  delete next.reservationNumber;
  if (input.name) next.propertyName = input.name.slice(0, 200);
  else delete next.propertyName;
  const before = details.destinationType === input.type ? details.propertyAnswers : undefined;
  next.propertyAnswers = { ...(before ?? { confirmed: false }), ...(input.address ? { receivingAddress: input.address.slice(0, 500) } : {}) };
  if (!input.address) delete next.propertyAnswers.receivingAddress;
  const zip = zipIn(input.address);
  if (zip) next.destinationPostal = zip;
  return { ...next, serviceKey: serviceFor(details.shipmentKind ?? "box", next) };
}

// --- where it stands -------------------------------------------------------------------------------

const PARCEL_STATUS: Record<Stage, ShipmentDetails["parcels"][number]["status"]> = { planned: "planned", on_its_way: "shipped", waiting: "delivered", problem: "problem" };

/** Every box moved to one stage, at one tap. */
export function atStage(details: ShipmentDetails, stage: Stage, now: Date): ShipmentDetails {
  const parcels = details.parcels.length > 0 ? details.parcels : parcelsFor([], 1);
  return { ...details, parcels: parcels.map((parcel) => (parcel.status === PARCEL_STATUS[stage] ? parcel : withParcelStatus(parcel, PARCEL_STATUS[stage], now))) };
}

// --- the way home ----------------------------------------------------------------------------------

/** What goes back the way it came: a suitcase and gear do. Gifts were given and groceries eaten, so that box starts empty. */
const COMES_BACK: readonly ShipmentKind[] = ["luggage", "gear"];

/**
 * The same thing, going home: handed over by the day she leaves, from where she stayed to her
 * own door. The day she leaves is kept as its `arrivalDate`, and it names no kind of place: it
 * is addressed to herself. Null when the plan does not say when she leaves.
 */
export function homewardDetails(view: SendView, sender: Sender, out: ShipmentDetails): ShipmentDetails | null {
  const destination = destinationOf(view.data, out);
  const leaves = destination.stay?.details.checkOutDate ?? view.sendAhead.defaults?.departureDate ?? view.plan.endDate;
  if (!leaves) return null;
  const kind = out.shipmentKind ?? "box";
  const provider = isServiceKey(out.serviceKey) ? SERVICES[out.serviceKey].provider : null;
  const base: ShipmentDetails = {
    kind: "shipment",
    shipmentKind: kind,
    direction: "return",
    recipientName: out.recipientName ?? sender.name,
    labelLines: [],
    warnings: [],
    international: out.international,
    arrivalDate: leaves,
    // What was in the box on the way out is not what comes home in it: she says so herself.
    contents: COMES_BACK.includes(kind) ? out.contents : [],
    parcels: parcelsFor([], Math.max(1, out.parcels.length)),
    ...(out.lodgingBookingId ? { lodgingBookingId: out.lodgingBookingId } : {}),
    ...(out.destinationPostal ? { originPostal: out.destinationPostal } : {}),
    ...(sender.home.postalCode ? { destinationPostal: sender.home.postalCode } : {}),
  };
  // The same carrier as on the way out, at its plainest speed; home is a house.
  const service = (provider ? slowestService(provider, { international: base.international, destinationType: "relative_home" }) : null) ?? startingService(kind, { international: base.international, destinationType: undefined });
  return { ...base, serviceKey: service };
}

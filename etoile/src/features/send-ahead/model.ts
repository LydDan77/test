// Send ahead as its screens and its actions read it. Pure: no React, no database, no clock.
//
// The plan view (loadPlanView with "sendAhead") already holds, for every thing being sent, THE
// dates, where it stands, the next nudge and its tracking links: those are never worked out
// again here. This file lines each of them up with its booking row and adds what only this
// tool shows, each from the shipping module's own function (src/lib/shipping):
//
//   thingsOf(view)                 every thing being sent, as its screens need it
//   labelOf(), gapsOf()            what to write on it, and what the label still lacks
//   noteOf()                       the note to the host or the hotel
//   warningsOf()                   what must not go in it
//   carriersOf(), detailsToCopy()  who to send it with, and what their form will ask for
//   speedsOf()                     the ship-by day for each speed
//   wayHomeOf()                    the days of the way home
//   mailFor()                      her own mail while she is away
//   sendHrefs()                    every address of the tool

import type { Booking, BookingOf, Task } from "@/db/schema";
import type { PlanHub, PlanSendAhead, SendAheadItem } from "@/features/plans/view-types";
import type { SessionUser } from "@/lib/auth";
import type { PlaceRef, ShipmentDestinationType, ShipmentDetails, ShipmentKind } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import type { ThingLeft } from "@/lib/readiness";
import {
  DESTINATION_WORDS,
  PROVIDER_NAMES,
  SERVICES,
  carrierName,
  contentsWarnings,
  copyTripDetails,
  destinationForStay,
  isOffshoreZip,
  isPickupPoint,
  isServiceKey,
  isStaffedProperty,
  labelBlock,
  mailOptions,
  parcelNoun,
  pickupPointOption,
  propertyMessage,
  recommendProviders,
  returnPlan,
  shipByOptions,
  type ContentsWarning,
  type LabelBlock,
  type LabelGap,
  type MailOption,
  type PickupPointKey,
  type PickupPointOption,
  type PropertyMessage,
  type ReturnPlan,
  type ServiceKey,
  type ShipByOption,
} from "@/lib/shipping";
import { counts } from "@/lib/people/shared";
import { localDateOf, type LocalDate } from "@/lib/time";

/** The view every Send ahead screen and action works from: any plan view that was asked for its "sendAhead" part. */
export type SendView = PlanHub & { sendAhead: PlanSendAhead };

/** The person sending: her name goes on the label, her home is where it ships from. */
export type Sender = Pick<SessionUser, "name" | "home">;

export type Shipment = Booking & BookingOf<"shipment">;
export type Stay = Booking & BookingOf<"lodging">;

// --- what is being sent ----------------------------------------------------------------------------

/** The kinds the first step offers, in the order it offers them. "My mail" is a screen of its own. */
export const SEND_KINDS = ["gift", "luggage", "gear", "box"] as const;
export type SendKind = (typeof SEND_KINDS)[number];

type KindWords = {
  /** The choice on the first step. */
  title: string;
  sub: string;
  /** What one of them is called on a row and in a title, and several: "Box of gifts", "boxes of gifts". */
  name: readonly [string, string];
  /** The question of "what's inside". */
  inside: string;
  /** An example of an answer, never an instruction. */
  example: string;
};

export const KIND_WORDS: Record<ShipmentKind, KindWords> = {
  gift: { title: "A box of gifts", sub: "Presents waiting there, not packed in a suitcase.", name: ["Box of gifts", "boxes of gifts"], inside: "What’s going in the box?", example: "Wrapped gifts and the stockings" },
  luggage: { title: "Clothes or a suitcase", sub: "Skip the baggage carousel.", name: ["Suitcase", "suitcases"], inside: "What’s going in the bag?", example: "Winter coats and boots" },
  gear: { title: "Gear", sub: "Skis, golf clubs, a stroller, a car seat.", name: ["Bag of gear", "bags of gear"], inside: "What gear are you sending?", example: "Two pairs of skis and boots" },
  box: { title: "Groceries that keep", sub: "Coffee, cereal, snacks. Nothing that needs a fridge.", name: ["Box of groceries", "boxes of groceries"], inside: "What’s going in the box?", example: "Coffee, cereal and snacks" },
  mail: { title: "A package by mail", sub: "One letter or parcel, waiting at a post office.", name: ["Package", "packages"], inside: "What’s in the package?", example: "Letters and a small parcel" },
  retail_order: { title: "An order from a store", sub: "The store ships it for you.", name: ["Order", "orders"], inside: "What did you order?", example: "Sunscreen and beach toys" },
};

export function isSendKind(value: unknown): value is SendKind | "mail" {
  return value === "mail" || (SEND_KINDS as readonly unknown[]).includes(value);
}

/** "Box of gifts to Lakeside house", "2 suitcases to Hotel Aurora", "Box of gifts home". */
export function titleFor(kind: ShipmentKind, count: number, where: string | null, returning = false): string {
  const [one, many] = KIND_WORDS[kind].name;
  const what = count === 1 ? one : `${count} ${many}`;
  const to = returning ? " home" : where ? ` to ${where}` : "";
  return `${what}${to}`.slice(0, 200);
}

// --- where it stands -------------------------------------------------------------------------------

/** The four words a person sees for where a thing stands. */
export const STAGES = ["planned", "on_its_way", "waiting", "problem"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_WORDS: Record<Stage, { title: string; sub: string }> = {
  planned: { title: "Planned", sub: "Not sent yet" },
  on_its_way: { title: "On its way", sub: "Handed to the carrier" },
  waiting: { title: "Waiting for you", sub: "It has arrived" },
  problem: { title: "A problem", sub: "The carrier says something is wrong" },
};

export function isStage(value: unknown): value is Stage {
  return (STAGES as readonly unknown[]).includes(value);
}

/** The stage of a thing, from the status the plan view worked out. */
export function stageOf(item: Pick<SendAheadItem, "status">): Stage {
  switch (item.status.stage) {
    case "problem":
      return "problem";
    case "shipped":
      return "on_its_way";
    case "delivered":
    case "picked_up":
      return "waiting";
    default:
      return "planned";
  }
}

// --- where it is going -----------------------------------------------------------------------------

export type Destination = {
  /** What kind of place it is, or null while she has not said. */
  type: ShipmentDestinationType | null;
  /** "Lakeside house", "UPS Access Point". Null when nothing is chosen yet. */
  name: string | null;
  /** The address, one line per entry. Empty when it is not known. */
  lines: string[];
  /** The plan's stay, when that is where it is going. */
  stay: Stay | null;
  /** The pickup point, when it is waiting at one. */
  pickup: PickupPointOption | null;
};

const tidy = (value: string | null | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();

function cityLine(place: Pick<PlaceRef, "locality" | "region" | "postalCode">): string {
  const cityState = [tidy(place.locality), tidy(place.region)].filter(Boolean).join(", ");
  return [cityState, tidy(place.postalCode)].filter(Boolean).join(" ");
}

/** The address of a place, one line per entry: its street lines, then "Windermere, FL 34786". */
export function addressLines(place: Pick<PlaceRef, "addressLines" | "locality" | "region" | "postalCode"> | null | undefined): string[] {
  if (!place) return [];
  return [...(place.addressLines ?? []).map(tidy), cityLine(place)].filter(Boolean);
}

function stayOf(data: PlanData, details: Pick<ShipmentDetails, "lodgingBookingId">): Stay | null {
  if (!details.lodgingBookingId) return null;
  return data.bookings.find((booking): booking is Stay => booking.kind === "lodging" && booking.id === details.lodgingBookingId) ?? null;
}

/** A stay of this plan by its id: one that still counts (not canceled, not "not needed"). Undefined for anything else. */
export function savedStay(data: Pick<PlanData, "bookings">, stayId: string | null | undefined): Stay | undefined {
  if (!stayId) return undefined;
  return data.bookings.find((booking): booking is Stay => booking.kind === "lodging" && booking.id === stayId && counts(booking));
}

/** Another place she saved under Stay that a box could go to instead. */
export type OtherStay = {
  bookingId: string;
  /** "Grandma June's house". */
  name: string;
  /** What kind of place the stay says it is, or null when she has to say. */
  type: ShipmentDestinationType | null;
  /** Its address in one line. Empty when it has none. */
  line: string;
};

/**
 * The other stays of the plan that have an address (Grandma's house, a second hotel), for
 * "send it there instead". The stay the plan is built around is not among them: the screens
 * offer that one already. A home comes first: someone is there to take a box in.
 */
export function otherStaysOf(view: Pick<SendView, "data" | "sendAhead">): OtherStay[] {
  const found: OtherStay[] = [];
  for (const booking of view.data.bookings) {
    if (booking.details.kind !== "lodging" || !counts(booking) || booking.status === "needed" || booking.id === view.sendAhead.stayBookingId) continue;
    const place = booking.details.place ?? null;
    const name = booking.details.propertyName ?? place?.name ?? null;
    if (!place || !name || addressLines(place).length === 0) continue;
    found.push({ bookingId: booking.id, name, type: destinationForStay(booking.details.lodgingType), line: addressLines(place).join(", ") });
  }
  return found.sort((a, b) => Number(b.type === "relative_home") - Number(a.type === "relative_home"));
}

export function destinationOf(data: PlanData, details: ShipmentDetails): Destination {
  const type = details.destinationType ?? null;
  const stay = stayOf(data, details);
  const pickup = type && isPickupPoint(type) ? pickupPointOption(type as PickupPointKey) : null;
  const place = stay?.details.place ?? null;
  const given = (details.propertyAnswers?.receivingAddress ?? "").split(/\r?\n/).map(tidy).filter(Boolean);
  return {
    type,
    name: details.propertyName ?? stay?.details.propertyName ?? place?.name ?? pickup?.name ?? null,
    lines: given.length > 0 ? given : addressLines(place),
    stay,
    pickup,
  };
}

// --- one thing being sent --------------------------------------------------------------------------

export type Thing = {
  /** The plan view's own reading: THE dates, the status, the tracking links. */
  item: SendAheadItem;
  booking: Shipment;
  details: ShipmentDetails;
  kind: ShipmentKind;
  /** How many boxes or bags. */
  count: number;
  /** "box" / "boxes". */
  noun: { one: string; many: string };
  /** "the box", "the 2 boxes". */
  the: string;
  /** "it" or "them". */
  it: "it" | "them";
  /** What is inside, as she wrote it. Empty when she did not say. */
  inside: string;
  stage: Stage;
  /** True for the way home. */
  returning: boolean;
  destination: Destination;
  /** This thing's own line of "things left", when it still has one: the same sentence the trip shows. */
  left: ThingLeft | null;
};

/**
 * True for the send-ahead a plan starts with when its template uses the tool: needed, and
 * nothing about it said yet. It is not something being sent: the tool opens on its first
 * question, and the first thing she sends takes this row (and its star's place) over.
 */
export function isPlaceholder(booking: Pick<Booking, "kind" | "status" | "details">): boolean {
  const details = booking.details;
  if (booking.kind !== "shipment" || details.kind !== "shipment" || booking.status !== "needed") return false;
  return !details.shipmentKind && !details.destinationType && !details.arrivalDate && details.contents.length === 0 && details.parcels.length === 0;
}

/** The rows a plan is still only waiting to be told about. */
export function placeholdersOf(view: SendView): Booking[] {
  return view.data.bookings.filter(isPlaceholder);
}

/** Every thing being sent, in the plan view's order (what has not gone yet first). */
export function thingsOf(view: SendView): Thing[] {
  const byId = new Map(view.data.bookings.map((booking) => [booking.id, booking]));
  const things: Thing[] = [];
  for (const item of view.sendAhead.items) {
    const booking = byId.get(item.bookingId);
    if (!booking || booking.details.kind !== "shipment" || isPlaceholder(booking)) continue;
    const details = booking.details;
    const kind = details.shipmentKind ?? "box";
    const count = Math.max(1, details.parcels.length);
    const noun = parcelNoun(kind);
    things.push({
      item,
      booking: booking as Shipment,
      details,
      kind,
      count,
      noun,
      the: count === 1 ? `the ${noun.one}` : `the ${count} ${noun.many}`,
      it: count === 1 ? "it" : "them",
      inside: details.contents.map((entry) => entry.description).join(", "),
      stage: stageOf(item),
      returning: details.direction === "return",
      destination: destinationOf(view.data, details),
      left: view.thingsLeft.items.find((left) => left.kind === "send-ahead" && left.target.bookingId === booking.id) ?? null,
    });
  }
  return things;
}

export function findThing(view: SendView, bookingId: string | null | undefined): Thing | null {
  if (!bookingId) return null;
  return thingsOf(view).find((thing) => thing.booking.id === bookingId) ?? null;
}

/** Today where a parcel ships from: the same day the plan view reads a send-ahead by. */
export function shipDay(view: Pick<SendView, "now">, sender: Sender): LocalDate {
  return localDateOf(view.now, sender.home.tz);
}

// --- the label -------------------------------------------------------------------------------------

/**
 * What to write on it, in the form its destination needs. Null while nobody has said where it
 * is going, and for the way home (that one is addressed to herself).
 */
export function labelOf(data: PlanData, details: ShipmentDetails, sender: Sender): LabelBlock | null {
  const type = details.destinationType;
  if (!type || details.direction === "return") return null;
  const stay = stayOf(data, details);
  const staffed = isStaffedProperty(type);
  const count = Math.max(1, details.parcels.length);
  const organizer = data.people.find((person) => person.role === "organizer");
  return labelBlock({
    destination: type,
    recipientName: details.recipientName ?? sender.name,
    arrivalDate: details.arrivalDate ?? null,
    propertyName: details.propertyName ?? stay?.details.propertyName ?? null,
    // Only a name she gave for the label: the stay's own contact line is free text ("Marisol, by message on Vrbo").
    hostName: staffed ? null : (details.propertyAnswers?.contact ?? null),
    reservationNumber: details.reservationNumber ?? (staffed ? stay?.confirmationCode : null) ?? null,
    place: stay?.details.place ?? null,
    receivingAddress: details.propertyAnswers?.receivingAddress ?? null,
    phone: organizer?.phone ?? null,
    parcelNumber: count > 1 ? 1 : null,
    parcelCount: count,
    international: details.international,
    shipmentKind: details.shipmentKind ?? null,
  });
}

/**
 * What the label still lacks, as sentences. The app keeps no phone number of hers to put on a
 * label, so that gap is not something a form here can close: it is said as a reminder instead
 * (see labelReminders).
 */
export function gapsOf(label: LabelBlock): LabelGap[] {
  const gaps = label.missing.filter((gap) => gap.field !== "phone");
  // A pickup point that has not been chosen lacks its name and its address: that is one thing to do, said once.
  return gaps.some((gap) => gap.field === "propertyName") ? gaps.filter((gap) => gap.field !== "address") : gaps;
}

/** The label's own short reminders, with the one about her phone when the label has none. */
export function labelReminders(label: LabelBlock): string[] {
  const phone = label.missing.some((gap) => gap.field === "phone") ? ["Write your mobile number on it too, so the desk or the carrier can reach you."] : [];
  return [...phone, ...label.notes];
}

// --- the note to the host or the hotel -------------------------------------------------------------

const lowerFirst = (text: string): string => (/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);
const isNamedCarrier = (provider: string | null | undefined): provider is string =>
  Boolean(provider) && provider !== "other" && Object.prototype.hasOwnProperty.call(PROVIDER_NAMES, provider as string);

/** The ready-written note asking whether it can come ahead. Null where there is nobody to ask (a pickup point, the way home). */
export function noteOf(thing: Thing, sender: Sender, label: LabelBlock | null, data: PlanData): PropertyMessage | null {
  const { details, item, booking } = thing;
  if (!details.destinationType || !details.arrivalDate || thing.returning) return null;
  const stay = thing.destination.stay;
  const organizer = data.people.find((person) => person.role === "organizer");
  return propertyMessage({
    destination: details.destinationType,
    guestName: details.recipientName ?? sender.name,
    arrivalDate: details.arrivalDate,
    departureDate: stay?.details.checkOutDate ?? null,
    reservationNumber: details.reservationNumber ?? stay?.confirmationCode ?? null,
    propertyName: thing.destination.name,
    hostName: details.propertyAnswers?.contact ?? null,
    parcelCount: thing.count,
    shipmentKind: thing.kind,
    contentsSummary: thing.inside ? lowerFirst(thing.inside) : null,
    carrier: isNamedCarrier(booking.provider) ? booking.provider : null,
    targetDeliveryDate: item.targetDeliveryDate,
    labelLines: label?.lines,
    phone: organizer?.phone ?? null,
  });
}

/** Who the note is for, in a heading and on a button: "your host", "the front desk". */
export function whoToAsk(type: ShipmentDestinationType): string {
  return DESTINATION_WORDS[type].whoToAsk;
}

// --- what must not go in it ------------------------------------------------------------------------

export function warningsOf(details: ShipmentDetails): ContentsWarning[] {
  return contentsWarnings(details.contents, isServiceKey(details.serviceKey) ? details.serviceKey : null, details.international, {
    destination: details.destinationType ?? null,
    offshore: isOffshoreZip(details.originPostal) || isOffshoreZip(details.destinationPostal),
  });
}

// --- who to send it with ---------------------------------------------------------------------------

export type Carrier = {
  /** Goes in bookings.provider when she books with them. */
  provider: string;
  name: string;
  /** One plain line on why. */
  line: string;
  /** Their own start page: nothing can be filled in for her. */
  url: string;
  /** Service levels for this carrier's own dates, slowest first. Empty when it publishes none. */
  services: ServiceKey[];
};

/** The carriers and luggage services that fit this thing, best first, and one sentence about the whole list. */
export function carriersOf(thing: Thing): { carriers: Carrier[]; note: string | null } {
  const { details, destination } = thing;
  const pickup = destination.pickup;
  if (pickup?.carrier === "amazon") {
    // Amazon delivers these itself: the one page to open is where she picks the locker or the counter.
    return { carriers: [{ provider: "amazon", name: "Amazon", line: pickup.suits, url: pickup.url, services: [] }], note: pickup.rules };
  }
  // A bag sent to a carrier's counter goes as a box with that carrier.
  const kind: ShipmentKind = pickup && (thing.kind === "luggage" || thing.kind === "gear") ? "box" : thing.kind;
  const recommended = recommendProviders({ shipmentKind: kind, international: details.international });
  const all: Carrier[] = recommended.providers.map((option) => ({ provider: option.provider, name: option.name, line: option.line, url: option.url, services: option.services }));
  if (pickup) return { carriers: all.filter((carrier) => carrier.provider === pickup.carrier), note: pickup.rules };
  return { carriers: all, note: recommended.note };
}

/** What a carrier's form will ask for that fits on one line, each to copy: "Send on", "Deliver by", "Number of boxes". */
export function detailsToCopy(thing: Thing, sender: Sender): { label: string; value: string }[] {
  const { item, details } = thing;
  return copyTripDetails({
    sendDate: item.shipByDate,
    targetDeliveryDate: item.targetDeliveryDate,
    parcels: details.parcels.length > 0 ? details.parcels : [{}],
    shipmentKind: thing.kind,
    contactName: details.recipientName ?? sender.name,
  }).fields.filter((field) => !field.value.includes("\n"));
}

/** A visit to a carrier's site that is on record. */
export type CarrierVisit = { handoffId: string; provider: string; name: string };

const visitOf = (handoff: { id: string; provider: string } | undefined): CarrierVisit | null =>
  handoff ? { handoffId: handoff.id, provider: handoff.provider, name: carrierName(handoff.provider) } : null;

/** The carrier she went to and has not answered about yet, and the one she last said she was still looking on. */
export function visitsOf(view: SendView, thing: Thing): { asking: CarrierVisit | null; lookedAt: CarrierVisit | null } {
  const mine = view.data.handoffs.filter((handoff) => handoff.bookingId === thing.booking.id);
  return {
    asking: visitOf([...mine].reverse().find((handoff) => handoff.outcome === null)),
    lookedAt: visitOf([...mine].reverse().find((handoff) => handoff.outcome === "still_looking")),
  };
}

// --- the speeds ------------------------------------------------------------------------------------

/**
 * The ship-by day for each speed its carrier offers, slowest first. For choosing between; the
 * day on record stays the one the plan view gives.
 */
export function speedsOf(thing: Thing, today: LocalDate): ShipByOption[] {
  const { details } = thing;
  if (!details.destinationType || !details.arrivalDate || thing.returning) return [];
  const current = isServiceKey(details.serviceKey) ? SERVICES[details.serviceKey].provider : undefined;
  try {
    return shipByOptions(
      {
        destination: details.destinationType,
        arrivalDate: details.arrivalDate,
        originPostalCode: details.originPostal,
        destinationPostalCode: details.destinationPostal,
        zone: details.zone,
        international: details.international,
        property: details.propertyAnswers,
        shipmentKind: thing.kind,
        parcels: details.parcels,
        today,
      },
      // A pickup point takes one carrier only: let the arithmetic pick it.
      isPickupPoint(details.destinationType) ? undefined : current,
    );
  } catch {
    return [];
  }
}

/** The name of the service on record: "UPS Ground". Null when none is. */
export function serviceName(details: Pick<ShipmentDetails, "serviceKey">): string | null {
  return isServiceKey(details.serviceKey) ? SERVICES[details.serviceKey].name : null;
}

// --- the way home ----------------------------------------------------------------------------------

/**
 * The days of the way home, re-run from what the return has on record (the day she checks out
 * is kept as its `arrivalDate`). Null when it does not say enough.
 */
export function wayHomeOf(details: ShipmentDetails): ReturnPlan | null {
  if (details.direction !== "return" || !details.arrivalDate || !isServiceKey(details.serviceKey)) return null;
  try {
    return returnPlan({
      checkoutDate: details.arrivalDate,
      service: details.serviceKey,
      originPostalCode: details.originPostal,
      destinationPostalCode: details.destinationPostal,
      zone: details.zone,
      international: details.international,
      shipmentKind: details.shipmentKind ?? null,
    });
  } catch {
    return null;
  }
}

/** True when the way home's own arithmetic still gives the days on record. */
export function wayHomeAgrees(item: Pick<SendAheadItem, "shipByDate" | "targetDeliveryDate">, plan: ReturnPlan | null): plan is ReturnPlan {
  return plan !== null && plan.shipOnDate === item.shipByDate && plan.arrivesByDate === item.targetDeliveryDate;
}

/** The way home that is already planned for an outbound thing, when there is one. */
export function returnFor(things: readonly Thing[], thing: Thing): Thing | null {
  if (thing.returning) return null;
  return things.find((other) => other.returning && other.kind === thing.kind && (other.details.lodgingBookingId ?? null) === (thing.details.lodgingBookingId ?? null)) ?? null;
}

// --- her own mail ----------------------------------------------------------------------------------

export const MAIL_RULE = "send-ahead:mail:";

/** What each reminder says on her to-do list. */
export const MAIL_TODO: Partial<Record<string, string>> = {
  hold_mail: "Ask USPS to hold your mail",
  premium_forwarding: "Set up mail forwarding with USPS",
  informed_delivery: "Sign up for USPS Informed Delivery",
};

/**
 * The to-do a trip or a get-together starts with for the same job: "Hold the mail". A reminder
 * to hold the mail, or to forward it on a trip too long for a hold, IS that to-do: it is given
 * the day and the words, and never joined by a second one.
 */
export const TEMPLATE_MAIL_RULE = "template:hold-mail";
const TEMPLATE_MAIL_TITLE = "Hold the mail";
const SAME_JOB: readonly string[] = ["hold_mail", "premium_forwarding"];

/** The plan's own "Hold the mail" to-do, when a reminder for this option would only repeat it. */
export function templateMailTodo(tasks: readonly Task[], optionKey: string): Task | null {
  if (!SAME_JOB.includes(optionKey)) return null;
  return tasks.find((task) => task.ruleKey === TEMPLATE_MAIL_RULE) ?? null;
}

/** The to-do already on her list for this option: her own reminder, or the plan's to-do once it says the same thing. */
function mailReminder(tasks: readonly Task[], optionKey: string): Task | null {
  const own = tasks.find((task) => task.ruleKey === `${MAIL_RULE}${optionKey}`);
  if (own) return own;
  const template = templateMailTodo(tasks, optionKey);
  if (!template) return null;
  // Still in the template's own words, it is about holding the mail; reworded by a reminder, it is about that option.
  const about = template.title === TEMPLATE_MAIL_TITLE ? "hold_mail" : Object.keys(MAIL_TODO).find((key) => MAIL_TODO[key] === template.title);
  return about === optionKey ? template : null;
}

export type MailChoice = MailOption & {
  /** The to-do already on her list for this one: a reminder she asked for, or the plan's own "Hold the mail". */
  reminder: Task | null;
};

/** The ways to look after her own mail, with the trip's dates filled in, the one that fits first. */
export function mailFor(view: SendView, sender: Sender): { choices: MailChoice[]; leaveOn: LocalDate | null; returnOn: LocalDate | null } {
  const { startDate, endDate } = view.plan;
  const trip = startDate && endDate ? { leaveOn: startDate, returnOn: endDate, today: shipDay(view, sender) } : null;
  const options = mailOptions(trip);
  const ordered = [...options.filter((option) => option.recommended), ...options.filter((option) => !option.recommended)];
  return {
    choices: ordered.map((option) => ({ ...option, reminder: mailReminder(view.data.tasks, option.key) })),
    leaveOn: startDate,
    returnOn: endDate,
  };
}

// --- addresses -------------------------------------------------------------------------------------

/** The steps of the tool that have a screen of their own. */
export const STEP_NAMES = ["what", "where", "place", "address", "day", "speed", "answer", "label", "name", "track", "mail"] as const;
export type StepName = (typeof STEP_NAMES)[number];

/**
 * Every address of the tool. `edit` marks a step opened from a thing's own screen to change
 * one answer: it goes back there, not on through the flow.
 */
export function sendHrefs(planId: string) {
  const base = `/plans/${planId}/send-ahead`;
  const q = (query: Record<string, string | undefined>): string => {
    const text = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")).toString();
    return text ? `${base}?${text}` : base;
  };
  return {
    /** The tool itself: the first question, the one thing, or the list. */
    root: base,
    /** "What are you sending?" */
    what: q({ step: "what" }),
    /** "What's going in the box?" for a new thing of this kind. */
    kind: (kind: string, to?: string) => q({ step: "what", kind, to }),
    mail: q({ step: "mail" }),
    thing: (id: string, extra: Record<string, string | undefined> = {}) => q({ box: id, ...extra }),
    step: (id: string, step: StepName, extra: Record<string, string | undefined> = {}) => q({ box: id, step, ...extra }),
  };
}

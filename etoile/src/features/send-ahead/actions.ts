"use server";

// What a person can do in Send ahead. Every action checks the user and the plan itself, and
// works from the same plan view the screen was drawn from (loadPlanView with "sendAhead"), so
// nothing a browser sends is trusted beyond "which plan, which of its send-aheads, which answer":
//
//   startSending      "What's going in the box?": a new send-ahead, filled in from the stay
//   changeWhat        what it is, how many, what is inside
//   choosePlace       where it waits: the stay, a carrier's counter, the post office, a locker
//   saveAddress       which counter exactly, or an address of her own
//   changeDay         the day she arrives
//   chooseSpeed       how fast it travels
//   reworkDates       the dates worked out again from what is on record
//   saveAnswer        what the host or the hotel said
//   saveLabel         the name, the confirmation number and the "care of" on the label
//   openCarrier       one tap on a carrier: the visit is on record before she is back
//   answerCarrier     "Did you book it?": yes, still looking, not this one (asked once)
//   saveTracking      the tracking number: the carrier is recognised, a wrong one says so
//   setStanding       where it stands, at one tap; "It arrived" settles it
//   planWayHome       the same thing, sent home after the trip
//   removeSending     not sending it after all
//   notSending        not sending anything ahead on this trip
//   remindAboutMail   a to-do for holding or forwarding her own mail
//   lookInside        (reads only) the warnings her words about the contents call for
//   whoCarries        (reads only) the carrier a tracking number belongs to
//
// The dates and the label of a send-ahead are never typed: every write goes through settle()
// (./details.ts), which works them out again from the answers on record.

import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Route } from "next";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Booking, Plan } from "@/db/schema";
import { curly } from "@/features/booking/words";
import { loadPlanView } from "@/features/plans/view";
import { fail, formText, invalid, ok, type ActionResult } from "@/lib/action";
import { requirePlan, requireUser, type SessionUser } from "@/lib/auth";
import { parseBookingDetails, parseMoneyInput, withoutEmptyText, type ShipmentDetails, type ShipmentKind } from "@/lib/domain";
import {
  SERVICES,
  carrierName,
  contentsWarnings,
  detectCarrier,
  isServiceKey,
  isTrackingCarrier,
  suggestContentFlags,
  withTrackingNumber,
  type TrackingCarrier,
} from "@/lib/shipping";
import { addDays, compareDates, isLocalDate, type LocalDate } from "@/lib/time";
import { atStage, contentsFor, homewardDetails, isOtherPlace, isPickupKey, newDetails, parcelsFor, settle, slowestService, toAddress, toPickup, toStay } from "./details";
import { MAIL_RULE, MAIL_TODO, carriersOf, destinationOf, findThing, isSendKind, isStage, mailFor, placeholdersOf, returnFor, savedStay, sendHrefs, shipDay, speedsOf, templateMailTodo, thingsOf, titleFor, type SendView, type Stage, type Thing } from "./model";

export type SendResult = ActionResult;

const GONE = "That is no longer on this trip. Go back to Send ahead and open it again.";
const TROUBLE = "We couldn’t save that just now. Try again.";

// --- what every action starts from -----------------------------------------------------------------

type Loaded = { user: SessionUser; plan: Plan; view: SendView; today: LocalDate; hrefs: ReturnType<typeof sendHrefs> };

/** Who is asking, their plan, and Send ahead as it stands right now. */
async function load(planId: string): Promise<Loaded> {
  // 1. Who is asking. 2. The plan, only if it is theirs: anything else ends in the not-found page.
  const user = await requireUser();
  const plan = await requirePlan(user, planId);
  const view = await loadPlanView(user, plan.id, { now: new Date(), include: ["sendAhead"] });
  return { user, plan, view, today: shipDay(view, user), hrefs: sendHrefs(plan.id) };
}

/** What a form sent, to put back after a mistake. */
function typed(formData: FormData, names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [name, formText(formData, name)]));
}

/** A mistake under one field. */
function mistake(field: string, message: string, values: Record<string, string>): SendResult {
  return fail(message, { fieldErrors: { [field]: [message] }, values });
}

/** The title a thing would have been given: one that still reads so is ours to keep in step. */
function ownTitle(thing: Thing): string {
  return titleFor(thing.kind, thing.count, thing.destination.name, thing.returning);
}

type More = Partial<Pick<Booking, "status" | "title" | "provider" | "vendorName">>;

/**
 * Works the dates and the label out again, checks the details against the schema and writes
 * them on the booking. False when they were refused or the write failed: the caller says so.
 */
async function store(loaded: Loaded, thing: Thing, details: ShipmentDetails, more: More = {}): Promise<boolean> {
  const settled = settle(loaded.view.data, loaded.user, details, loaded.today);
  const parsed = parseBookingDetails("shipment", withoutEmptyText(settled));
  if (!parsed.ok) {
    console.error("[send-ahead] details were refused:", parsed.error);
    return false;
  }
  // A title we wrote follows the thing; one somebody else wrote is left alone.
  const kind: ShipmentKind = parsed.details.shipmentKind ?? "box";
  const where = destinationOf(loaded.view.data, parsed.details).name;
  const title = thing.booking.title === ownTitle(thing) ? titleFor(kind, Math.max(1, parsed.details.parcels.length), where, thing.returning) : undefined;
  try {
    const db = await getDb();
    await db
      .update(schema.bookings)
      .set({ details: parsed.details, ...(title ? { title } : {}), ...more })
      .where(and(eq(schema.bookings.id, thing.booking.id), eq(schema.bookings.planId, loaded.plan.id), eq(schema.bookings.kind, "shipment")));
    return true;
  } catch (error) {
    console.error("[send-ahead] could not be saved:", error instanceof Error ? error.message : error);
    return false;
  }
}

/** Where a saved answer leads: back to the thing when it was opened to change one answer, else on through the flow. */
function after(loaded: Loaded, thing: Thing, editing: boolean, next: "where" | "label" | "thing"): Route {
  if (editing || next === "thing") return loaded.hrefs.thing(thing.booking.id) as Route;
  return loaded.hrefs.step(thing.booking.id, next) as Route;
}

// --- what she is sending ---------------------------------------------------------------------------

const whatSchema = z.object({
  kind: z.string().refine(isSendKind, "Choose what you’re sending."),
  count: z.coerce.number("Say how many.").int("Say how many, as a whole number.").min(1, "Send at least one.").max(10, "10 at most at a time. Plan the rest as another one."),
  inside: z.string().max(200, "Keep it to one short line."),
});

/**
 * "What's going in the box?": a new send-ahead, already holding everything the plan knows
 * (the stay's address, the day she arrives, what the property said about packages).
 *
 * Fields: planId, kind, count, inside, to (a pickup point, when it starts at one).
 */
export async function startSending(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const { plan, view, user } = loaded;
  const values = typed(formData, ["kind", "count", "inside", "to"]);
  const parsed = whatSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  if (values.to && !isPickupKey(values.to)) return fail("We don’t know that place. Go back and choose again.", { values });

  const kind = parsed.data.kind as ShipmentKind;
  const draft = newDetails(view, user, { kind, count: parsed.data.count, inside: parsed.data.inside, to: isPickupKey(values.to) ? values.to : null });
  const settled = settle(view.data, user, draft, loaded.today);
  const details = parseBookingDetails("shipment", withoutEmptyText(settled));
  if (!details.ok) {
    console.error("[send-ahead] new details were refused:", details.error);
    return fail(TROUBLE, { values });
  }

  let bookingId: string;
  try {
    const db = await getDb();
    bookingId = await db.transaction(async (tx) => {
      const fresh = { status: "planned" as const, title: titleFor(kind, parsed.data.count, destinationOf(view.data, details.details).name), details: details.details };
      // The send-ahead the plan was waiting to hear about becomes this one, so its place among the plan's things is kept.
      const waiting = placeholdersOf(view)[0];
      const [row] = waiting
        ? await tx.update(schema.bookings).set(fresh).where(and(eq(schema.bookings.id, waiting.id), eq(schema.bookings.planId, plan.id), eq(schema.bookings.kind, "shipment"))).returning({ id: schema.bookings.id })
        : await tx.insert(schema.bookings).values({ planId: plan.id, kind: "shipment", ...fresh }).returning({ id: schema.bookings.id });
      // Something is being sent, so Send ahead is in use (again): "we don't need it" is taken back.
      if (plan.kindsNotNeeded.includes("shipment")) {
        await tx.update(schema.plans).set({ kindsNotNeeded: plan.kindsNotNeeded.filter((entry) => entry !== "shipment") }).where(eq(schema.plans.id, plan.id));
      }
      return row.id;
    });
  } catch (error) {
    console.error("[send-ahead] could not be started:", error instanceof Error ? error.message : error);
    return fail(TROUBLE, { values });
  }
  redirect(loaded.hrefs.step(bookingId, "where") as Route);
}

/**
 * What it is, how many and what is inside, changed.
 *
 * Fields: planId, box, count, inside, edit ("1" when opened from the thing's own screen).
 */
export async function changeWhat(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const values = typed(formData, ["count", "inside"]);
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE, { values });
  const parsed = whatSchema.omit({ kind: true }).safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);

  const details: ShipmentDetails = { ...thing.details, contents: contentsFor(parsed.data.inside), parcels: parcelsFor(thing.details.parcels, parsed.data.count) };
  if (!(await store(loaded, thing, details))) return fail(TROUBLE, { values });
  redirect(after(loaded, thing, formText(formData, "edit") === "1", "where"));
}

// --- where it waits --------------------------------------------------------------------------------

/**
 * Where it should be waiting, at one tap: the plan's stay (`to` "stay", with `as` when the stay
 * does not say what kind of place it is), another stay she saved (`to` "stay:<bookingId>": the
 * id only counts when it is a stay of this plan) or a pickup point (a carrier's counter, the
 * post office, a locker).
 *
 * Fields: planId, box, to, as, edit.
 */
export async function choosePlace(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing || thing.returning) return fail(GONE);
  const to = formText(formData, "to");
  const as = formText(formData, "as");

  let details: ShipmentDetails | null;
  if (to === "stay") {
    if (as && !isOtherPlace(as)) return fail("Choose what kind of place it is.");
    details = toStay(loaded.view, thing.details, isOtherPlace(as) ? as : null, loaded.user);
    if (!details) return fail(loaded.view.sendAhead.defaults ? "Choose what kind of place it is." : "There is no stay on this trip yet. Add where you’re staying first.");
  } else if (to.startsWith("stay:")) {
    // The id came from the browser: it only counts as a stay of this plan (savedStay looks nowhere else).
    const stay = savedStay(loaded.view.data, to.slice("stay:".length));
    if (!stay) return fail("That place is no longer on this trip. Choose another from the list.");
    if (as && !isOtherPlace(as)) return fail("Choose what kind of place it is.");
    // A stay that does not say what it is (an "other" kind) is sent to as someone's home unless she says.
    details = toStay(loaded.view, thing.details, isOtherPlace(as) ? as : "relative_home", loaded.user, stay.id);
    if (!details) return fail("That place is no longer on this trip. Choose another from the list.");
  } else if (isPickupKey(to)) {
    details = toPickup(thing.details, to);
  } else {
    return fail("We don’t know that place. Choose one from the list.");
  }

  if (!(await store(loaded, thing, details))) return fail(TROUBLE);
  redirect(after(loaded, thing, formText(formData, "edit") === "1", "where"));
}

const addressSchema = z.object({
  name: z.string().max(200, "Use a shorter name."),
  address: z.string().max(500, "Keep the address to a few lines."),
});

/**
 * A name and an address she typed: which counter or post office exactly (the kind of place on
 * record stays), or a place of her own (`own` is "1", and `type` says what kind: a hotel, a
 * rental, a home …).
 *
 * Fields: planId, box, own, type (for a place of her own), name, address, edit.
 *
 * Everything the form still lacks is said at once, each under its own field: an empty form is
 * three plain sentences, never "that is no longer on this trip".
 */
export async function saveAddress(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const values = typed(formData, ["type", "name", "address"]);
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing || thing.returning) return fail(GONE, { values });
  const parsed = addressSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);

  // A place of her own says what kind it is; otherwise it is the pickup point on record, named.
  const pickup = thing.destination.pickup;
  const own = formText(formData, "own") === "1" || values.type !== "" || !pickup;
  const type = own ? (isOtherPlace(values.type) ? values.type : null) : (pickup?.key ?? null);

  const missing: Record<string, string[]> = {};
  if (!type) missing.type = ["Choose what kind of place it is."];
  if (!parsed.data.name) missing.name = [own ? "Add the name of the place, like Hotel Aurora or Grandma’s house." : "Add the name of the place, as the carrier lists it."];
  // General Delivery needs no street: the post office's city and ZIP code are enough.
  if (!parsed.data.address) missing.address = [type === "usps_general_delivery" ? "Add the post office’s city, state and ZIP code." : "Add the address, with the city, state and ZIP code."];
  const first = Object.values(missing)[0]?.[0];
  if (!type || first) return fail(first ?? "Choose what kind of place it is.", { fieldErrors: missing, values });

  const details = toAddress(thing.details, { type, name: parsed.data.name, address: parsed.data.address });
  if (!(await store(loaded, thing, details))) return fail(TROUBLE, { values });
  redirect(after(loaded, thing, formText(formData, "edit") === "1", "where"));
}

/**
 * The day she arrives (for the way home: the day she leaves).
 *
 * Fields: planId, box, day, edit.
 */
export async function changeDay(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const values = typed(formData, ["day"]);
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE, { values });
  if (!isLocalDate(values.day)) return mistake("day", "Choose the day.", values);
  if (compareDates(values.day, loaded.today) < 0) return mistake("day", "That day has passed. Choose today or a later day.", values);
  if (compareDates(values.day, addDays(loaded.today, 730)) > 0) return mistake("day", "That is more than two years away. Choose a nearer day.", values);

  if (!(await store(loaded, thing, { ...thing.details, arrivalDate: values.day }))) return fail(TROUBLE, { values });
  redirect(after(loaded, thing, formText(formData, "edit") === "1", "where"));
}

/**
 * How fast it travels: one of the speeds its carrier offers for this trip.
 *
 * Fields: planId, box, service, edit.
 */
export async function chooseSpeed(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE);
  const service = formText(formData, "service");
  // Only a speed the screen offered: the ones worked out for this thing, today.
  const offered = speedsOf(thing, loaded.today).some((option) => option.service === service);
  if (!isServiceKey(service) || !offered) return fail("That speed is not offered for this trip. Choose one from the list.");

  if (!(await store(loaded, thing, { ...thing.details, serviceKey: service }))) return fail(TROUBLE);
  redirect(after(loaded, thing, formText(formData, "edit") === "1", "where"));
}

/**
 * The dates worked out again from what is on record, for a send-ahead whose answers changed
 * after its dates were stored.
 *
 * Fields: planId, box.
 */
export async function reworkDates(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE);
  if (!(await store(loaded, thing, thing.details))) return fail(TROUBLE);
  refresh();
  return ok();
}

// --- what the property said ------------------------------------------------------------------------

const HOLD_CHOICES = ["", "0", "1", "2", "3", "5", "7", "14", "30"] as const;

/**
 * What the host or the hotel said. `answer` "yes" is the one-tap "They said yes"; "details"
 * carries what they told her (how early they will hold it, the fee, the address to use), which
 * then replaces the usual rules in the dates; "undo" takes the answer back.
 *
 * Fields: planId, box, answer, hold, fee, address, edit.
 */
export async function saveAnswer(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const values = typed(formData, ["hold", "fee", "address"]);
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing || thing.returning) return fail(GONE, { values });
  const answer = formText(formData, "answer");
  const before = thing.details.propertyAnswers ?? { confirmed: false };

  let answers: NonNullable<ShipmentDetails["propertyAnswers"]>;
  if (answer === "yes") {
    answers = { ...before, confirmed: true };
  } else if (answer === "undo") {
    answers = { ...before, confirmed: false };
  } else if (answer === "details") {
    if (!(HOLD_CHOICES as readonly string[]).includes(values.hold)) return mistake("hold", "Choose one from the list.", values);
    const fee = values.fee ? parseMoneyInput(values.fee, loaded.plan.currency) : null;
    if (values.fee && (!fee || fee.amount < 0)) return mistake("fee", "Enter the fee as an amount, like 10 or 12.50.", values);
    if (values.address.length > 500) return mistake("address", "Keep the address to a few lines.", values);
    answers = { ...before, confirmed: true };
    if (values.hold === "") delete answers.holdDays;
    else answers.holdDays = Number(values.hold);
    if (fee) answers.feePerBox = fee;
    else delete answers.feePerBox;
    if (values.address) answers.receivingAddress = values.address;
    else delete answers.receivingAddress;
  } else {
    return fail("We didn’t catch that. Try again.", { values });
  }

  if (!(await store(loaded, thing, { ...thing.details, propertyAnswers: answers }))) return fail(TROUBLE, { values });
  if (answer === "details") redirect(after(loaded, thing, formText(formData, "edit") === "1", "where"));
  refresh();
  return ok();
}

const labelSchema = z.object({
  recipient: z.string().min(1, "Add the name that goes on the label.").max(120, "Use a shorter name."),
  confirmation: z.string().max(80, "That is too long for a confirmation number."),
  contact: z.string().max(200, "Use a shorter name."),
});

/**
 * The name on the label, the stay's confirmation number and who it is in care of.
 *
 * Fields: planId, box, recipient, confirmation, contact.
 */
export async function saveLabel(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const values = typed(formData, ["recipient", "confirmation", "contact"]);
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE, { values });
  const parsed = labelSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);

  const details: ShipmentDetails = { ...thing.details, recipientName: parsed.data.recipient };
  if (parsed.data.confirmation) details.reservationNumber = parsed.data.confirmation;
  else delete details.reservationNumber;
  const answers = { ...(thing.details.propertyAnswers ?? { confirmed: false }) };
  if (parsed.data.contact) answers.contact = parsed.data.contact;
  else delete answers.contact;
  details.propertyAnswers = answers;

  if (!(await store(loaded, thing, details))) return fail(TROUBLE, { values });
  redirect(loaded.hrefs.step(thing.booking.id, "label", formText(formData, "edit") === "1" ? { edit: "1" } : {}) as Route);
}

// --- going to a carrier, and coming back -----------------------------------------------------------

const openSchema = z.object({ planId: z.string().min(1).max(64), box: z.string().min(1).max(64), provider: z.string().min(1).max(40) });

export type OpenCarrierResult = ActionResult<{ visit: { handoffId: string; provider: string; name: string } }>;

/**
 * One tap on a carrier or a luggage service. The link itself is a real link the browser opens;
 * this puts the visit on record, so the question is waiting when she comes back, today or
 * tomorrow. No carrier takes anything in a link, so nothing but the visit is recorded.
 */
export async function openCarrier(input: { planId: string; box: string; provider: string }): Promise<OpenCarrierResult> {
  const sent = openSchema.safeParse(input);
  if (!sent.success) return fail("We couldn’t open that. Reload the page and try again.");
  const loaded = await load(sent.data.planId);
  const thing = findThing(loaded.view, sent.data.box);
  if (!thing) return fail(GONE);
  // The address is the one the shipping module gives for this carrier, never one a browser sent.
  const carrier = carriersOf(thing).carriers.find((candidate) => candidate.provider === sent.data.provider);
  if (!carrier) return fail("That carrier is no longer offered for this one.");

  // A second tap on the same carrier in the same minute is the same visit.
  const again = loaded.view.data.handoffs.find(
    (handoff) => handoff.bookingId === thing.booking.id && handoff.outcome === null && handoff.provider === carrier.provider && Date.now() - handoff.openedAt.getTime() < 60_000,
  );
  if (again) return ok({ visit: { handoffId: again.id, provider: carrier.provider, name: carrier.name } });
  try {
    const db = await getDb();
    const [handoff] = await db
      .insert(schema.handoffs)
      .values({ bookingId: thing.booking.id, planId: loaded.plan.id, provider: carrier.provider, url: carrier.url, linkGrade: "observed", unfilled: [] })
      .returning({ id: schema.handoffs.id });
    refresh();
    return ok({ visit: { handoffId: handoff.id, provider: carrier.provider, name: carrier.name } });
  } catch (error) {
    console.error("[send-ahead] a visit could not be recorded:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }
}

const answerSchema = z.object({ planId: z.string().min(1).max(64), handoffId: z.string().min(1).max(64), outcome: z.enum(["booked", "still_looking", "not_this_one"]) });

export type AnswerCarrierResult = ActionResult<{ box: string; outcome: "booked" | "still_looking" | "not_this_one" }>;

/**
 * The answer to "Did you book it?". A visit is answered once: answering it again changes
 * nothing. "Yes" puts the carrier on record and, when its days differ from the ones planned
 * with, works the dates out again for that carrier.
 */
export async function answerCarrier(input: { planId: string; handoffId: string; outcome: string }): Promise<AnswerCarrierResult> {
  const sent = answerSchema.safeParse(input);
  if (!sent.success) return fail("We didn’t catch that. Try again.");
  const loaded = await load(sent.data.planId);
  const { outcome } = sent.data;
  // The visit must be one of this plan's, for one of its send-aheads.
  const handoff = loaded.view.data.handoffs.find((row) => row.id === sent.data.handoffId);
  const thing = handoff ? findThing(loaded.view, handoff.bookingId) : null;
  if (!handoff || !thing) return fail("We lost track of that. Reload the page.");
  if (handoff.outcome !== null) return ok({ box: thing.booking.id, outcome: handoff.outcome });

  const now = new Date();
  try {
    const db = await getDb();
    await db.transaction(async (tx) => {
      await tx.update(schema.handoffs).set({ outcome, resolvedAt: now }).where(and(eq(schema.handoffs.id, handoff.id), eq(schema.handoffs.planId, loaded.plan.id), isNull(schema.handoffs.outcome)));
      // Earlier visits she never answered about are closed with it: one trip to two carriers is one question.
      await tx
        .update(schema.handoffs)
        .set({ outcome: outcome === "booked" ? "not_this_one" : "still_looking", resolvedAt: now })
        .where(and(eq(schema.handoffs.bookingId, handoff.bookingId), eq(schema.handoffs.planId, loaded.plan.id), isNull(schema.handoffs.outcome), ne(schema.handoffs.id, handoff.id)));
    });
  } catch (error) {
    console.error("[send-ahead] an answer could not be saved:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }

  if (outcome === "booked") {
    const carrier = carriersOf(thing).carriers.find((candidate) => candidate.provider === handoff.provider);
    const details: ShipmentDetails = { ...thing.details };
    // Her carrier's own days: the dates follow the carrier she chose.
    const current = isServiceKey(details.serviceKey) ? SERVICES[details.serviceKey].provider : null;
    const service = current === handoff.provider ? null : slowestService(handoff.provider, details);
    if (service) details.serviceKey = service;
    const stillToSend = thing.stage === "planned";
    const saved = await store(loaded, thing, details, { provider: handoff.provider, vendorName: carrier?.name ?? null, ...(stillToSend ? { status: "booked" as const } : {}) });
    if (!saved) return fail(TROUBLE);
  }
  refresh();
  return ok({ box: thing.booking.id, outcome });
}

// --- tracking --------------------------------------------------------------------------------------

export type TrackingResult = ActionResult & {
  /** True when she may save the number as it is: the app could not vouch for it, and she can. */
  canInsist?: boolean;
};

/**
 * The tracking number, pasted. The carrier is recognised from its shape; a number that looks
 * mistyped, or like a payment card, is said so under the field and not saved until she says it
 * is right (`anyway`). With several boxes: one number per line, in order.
 *
 * Fields: planId, box, tracking, carrier (when she says who is carrying it), anyway.
 */
export async function saveTracking(_prev: TrackingResult | null, formData: FormData): Promise<TrackingResult> {
  const loaded = await load(formText(formData, "planId"));
  const values = typed(formData, ["tracking", "carrier"]);
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE, { values });
  const anyway = formText(formData, "anyway") === "1";
  if (values.carrier && !isTrackingCarrier(values.carrier)) return mistake("carrier", "Choose the carrier from the list.", values);

  const numbers = values.tracking.split(/[\n,;]+/).map((line) => line.trim()).filter(Boolean);
  if (numbers.length === 0) return mistake("tracking", "Paste the tracking number from your receipt or the carrier’s email.", values);
  if (numbers.some((number) => number.length > 60)) return mistake("tracking", "That is too long for a tracking number. Paste just the number.", values);
  const parcels = thing.details.parcels.length > 0 ? thing.details.parcels : parcelsFor([], 1);
  if (numbers.length > parcels.length) {
    const noun = thing.count === 1 ? `1 ${thing.noun.one}` : `${thing.count} ${thing.noun.many}`;
    return mistake("tracking", `That is ${numbers.length} numbers for ${noun}. Paste one for each, or change how many you’re sending first.`, values);
  }

  // The carrier she named, else the one she booked with, when the number could be theirs.
  const chosen: TrackingCarrier | null = isTrackingCarrier(values.carrier) ? values.carrier : isTrackingCarrier(thing.booking.provider) ? thing.booking.provider : null;
  const now = new Date();
  const next = [...parcels];
  let carrier: string | null = null;
  for (const [index, number] of numbers.entries()) {
    const found = detectCarrier(number, { preferCarrier: chosen });
    const named = isTrackingCarrier(values.carrier);
    // Sixteen digits that pass the card test are never saved here.
    if (found.looksLikeCardNumber) return mistake("tracking", curly(found.message ?? "This looks like a card number, not a tracking number. Check what you pasted."), values);
    // A wrong one says so: a failed check digit, or a shape no carrier uses.
    const doubtful = found.best === null || found.best.checkDigit === "fail";
    if (doubtful && !anyway) {
      const message = curly(found.message ?? "We don’t recognise that number. Check it against your receipt.");
      return { ...mistake("tracking", message, values), canInsist: true };
    }
    // A shape several carriers share: she says which one, once.
    if (!doubtful && found.needsConfirmation && !named && !anyway) {
      const message = curly(found.message ?? "Several carriers use numbers like this one. Choose who is carrying it.");
      return { ...mistake("tracking", message, values), canInsist: true };
    }
    const result = withTrackingNumber(next[index], number, now, { preferCarrier: chosen, storeCardLikeNumber: false });
    const parcel = { ...result.parcel };
    if (named) parcel.carrierDetected = values.carrier;
    next[index] = parcel;
    carrier ??= parcel.carrierDetected ?? null;
  }

  const provider = thing.booking.provider ?? carrier;
  const more: More = { status: "booked", ...(provider ? { provider, vendorName: thing.booking.vendorName ?? carrierName(provider) } : {}) };
  if (!(await store(loaded, thing, { ...thing.details, parcels: next }, more))) return fail(TROUBLE, { values });
  redirect(loaded.hrefs.thing(thing.booking.id) as Route);
}

// --- where it stands -------------------------------------------------------------------------------

export type StandingResult = ActionResult<{ stage: Stage }>;

/**
 * Where it stands, changed at one tap: planned, on its way, waiting for her, a problem. "It
 * arrived" is the third of them, and settles it: the thing's screen then says so once
 * (`arrived=1` in its address).
 *
 * Fields: planId, box, stage.
 */
export async function setStanding(_prev: StandingResult | null, formData: FormData): Promise<StandingResult> {
  const loaded = await load(formText(formData, "planId"));
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE);
  const stage = formText(formData, "stage");
  if (!isStage(stage)) return fail("We didn’t catch that. Try again.");

  const details = atStage(thing.details, stage, new Date());
  // Back to "planned" it is only planned again, unless a carrier is already booked for it.
  const status = stage === "planned" && !thing.booking.provider ? "planned" : "booked";
  if (!(await store(loaded, thing, details, { status }))) return fail(TROUBLE);
  if (stage === "waiting" && thing.stage !== "waiting") redirect(loaded.hrefs.thing(thing.booking.id, { arrived: "1" }) as Route);
  refresh();
  return ok({ stage });
}

// --- the way home ----------------------------------------------------------------------------------

/**
 * The same thing, sent home after the trip, with its own dates: handed over by the day she
 * leaves (never after it), and when to expect it back.
 *
 * Fields: planId, box (the one that went out).
 */
export async function planWayHome(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const { view, user, plan } = loaded;
  const thing = findThing(view, formText(formData, "box"));
  if (!thing || thing.returning) return fail(GONE);
  // Asked twice (two taps, two tabs): the one that is there is the answer.
  const already = returnFor(thingsOf(view), thing);
  if (already) redirect(loaded.hrefs.thing(already.booking.id) as Route);

  const draft = homewardDetails(view, user, thing.details);
  if (!draft) return fail("We don’t know the day you leave yet. Add the trip’s last day, or your stay’s check-out day, first.");
  const parsed = parseBookingDetails("shipment", withoutEmptyText(settle(view.data, user, draft, loaded.today)));
  if (!parsed.ok) {
    console.error("[send-ahead] the way home was refused:", parsed.error);
    return fail(TROUBLE);
  }
  let bookingId: string;
  try {
    const db = await getDb();
    const [row] = await db
      .insert(schema.bookings)
      .values({ planId: plan.id, kind: "shipment", status: "planned", title: titleFor(thing.kind, thing.count, null, true), details: parsed.details })
      .returning({ id: schema.bookings.id });
    bookingId = row.id;
  } catch (error) {
    console.error("[send-ahead] the way home could not be planned:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }
  redirect(loaded.hrefs.thing(bookingId) as Route);
}

// --- not sending it after all ----------------------------------------------------------------------

/**
 * A send-ahead taken off the trip.
 *
 * Fields: planId, box.
 */
export async function removeSending(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const thing = findThing(loaded.view, formText(formData, "box"));
  if (!thing) return fail(GONE);
  try {
    const db = await getDb();
    await db.delete(schema.bookings).where(and(eq(schema.bookings.id, thing.booking.id), eq(schema.bookings.planId, loaded.plan.id), eq(schema.bookings.kind, "shipment")));
  } catch (error) {
    console.error("[send-ahead] could not be removed:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }
  redirect(loaded.hrefs.root as Route);
}

/**
 * "Not sending anything ahead": the send-ahead a plan was waiting to hear about is let go, and
 * Send ahead is marked not needed for this plan, until she sends something after all. Things
 * she is already sending are left as they are.
 *
 * Fields: planId.
 */
export async function notSending(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const { plan, view } = loaded;
  if (thingsOf(view).length > 0) return fail("Something is already being sent on this trip. Take it off first if you’re not sending it after all.");
  const ids = placeholdersOf(view).map((booking) => booking.id);
  try {
    const db = await getDb();
    await db.transaction(async (tx) => {
      if (ids.length > 0) await tx.delete(schema.bookings).where(and(inArray(schema.bookings.id, ids), eq(schema.bookings.planId, plan.id), eq(schema.bookings.kind, "shipment")));
      if (!plan.kindsNotNeeded.includes("shipment")) await tx.update(schema.plans).set({ kindsNotNeeded: [...plan.kindsNotNeeded, "shipment"] }).where(eq(schema.plans.id, plan.id));
    });
  } catch (error) {
    console.error("[send-ahead] could not be marked as not needed:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }
  redirect(view.plan.href as Route);
}

// --- her own mail ----------------------------------------------------------------------------------

/**
 * A to-do for looking after her own mail (asking USPS to hold it, signing up for forwarding),
 * on the day the shipping module says to arrange it. Asked twice, it is still one to-do; and
 * when the plan already carries "Hold the mail" from its template, that to-do is given the day
 * and the words instead of being joined by a second one about the same thing.
 *
 * Fields: planId, option.
 */
export async function remindAboutMail(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const loaded = await load(formText(formData, "planId"));
  const key = formText(formData, "option");
  const choice = mailFor(loaded.view, loaded.user).choices.find((option) => option.key === key);
  if (!choice || !choice.remindOn) return fail("There is nothing to be reminded of for that one.");
  if (choice.reminder) return ok();
  const title = MAIL_TODO[choice.key] ?? choice.name;
  const existing = templateMailTodo(loaded.view.data.tasks, choice.key);
  try {
    const db = await getDb();
    if (existing && !existing.done) {
      await db
        .update(schema.tasks)
        .set({ title, notes: choice.forThisTrip, dueDate: choice.remindOn })
        .where(and(eq(schema.tasks.id, existing.id), eq(schema.tasks.planId, loaded.plan.id)));
    } else {
      await db.insert(schema.tasks).values({
        planId: loaded.plan.id,
        kind: "todo",
        title,
        notes: choice.forThisTrip,
        dueDate: choice.remindOn,
        source: "rule",
        ruleKey: `${MAIL_RULE}${choice.key}`,
      });
    }
  } catch (error) {
    console.error("[send-ahead] a mail reminder could not be saved:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }
  refresh();
  return ok();
}

// --- reading only ----------------------------------------------------------------------------------

export type InsideWarning = { title: string; text: string; instead: string; blocked: boolean };

/**
 * The warnings her words about the contents call for, as she types them ("a power bank",
 * "2 bottles of wine"). Reads nothing and writes nothing; the same warnings are worked out
 * again from what is saved.
 */
export async function lookInside(input: { inside: string; abroad?: boolean }): Promise<ActionResult<{ warnings: InsideWarning[] }>> {
  await requireUser();
  const inside = typeof input?.inside === "string" ? input.inside.slice(0, 200) : "";
  if (!inside.trim()) return ok({ warnings: [] });
  const found = contentsWarnings([{ description: inside, flags: suggestContentFlags(inside) }], null, input?.abroad === true);
  return ok({ warnings: found.map((warning) => ({ title: warning.title, text: curly(warning.text), instead: curly(warning.instead), blocked: warning.level === "block" })) });
}

/**
 * The carrier a pasted tracking number belongs to, as she pastes it. Reads nothing and writes
 * nothing: saveTracking does the saving, and the checking again.
 */
export async function whoCarries(input: { tracking: string }): Promise<ActionResult<{ carrier: string | null; sure: boolean; message: string | null }>> {
  await requireUser();
  const text = typeof input?.tracking === "string" ? input.tracking.slice(0, 200) : "";
  const first = text.split(/[\n,;]+/).map((line) => line.trim()).filter(Boolean)[0];
  if (!first) return ok({ carrier: null, sure: false, message: null });
  const found = detectCarrier(first);
  const sure = found.best !== null && !found.needsConfirmation;
  return ok({ carrier: found.looksLikeCardNumber ? null : (found.best?.carrierName ?? null), sure, message: found.message ? curly(found.message) : null });
}

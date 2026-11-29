"use server";

// What a person can do in Rides. Every action checks the user and the plan itself, and works
// from the same plan view the screen was drawn from, so nothing a browser sends is trusted
// beyond "which plan, which rows of its arrivals board, which answer":
//
//   choosePickup   "We'll pick them up": who drives, from which door, when. A stop on the schedule.
//   startCar       "Book them a car": a planned ride, then the search opens (Uber, Lyft)
//   theyHaveIt     "They've got it", or "They'll ride in the rental car"
//   addRide        a ride for any other moment (dinner out)
//   removeRide     a ride for another moment taken away again (and a pickup nobody counts on any more)
//   keepRide       a pickup its people no longer count on, kept anyway as a ride of its own
//   settleRides    "Everyone's covered" / "We don't need rides": the ride a new plan was waiting for is let go
//
// A ride is a booking of kind "ride" (who drives, from where, when); an arrival keeps how it is
// met and which ride meets it. Both are written together, so the arrivals board, the schedule,
// travel day and "things left" all follow from one write.

import { and, eq, inArray } from "drizzle-orm";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Booking, Plan } from "@/db/schema";
import { loadPlanView } from "@/features/plans/view";
import { fail, formText, invalid, type ActionResult } from "@/lib/action";
import { requirePlan, requireUser, type SessionUser } from "@/lib/auth";
import { parseBookingDetails, withoutEmptyText, type PlaceRef, type RideDetails } from "@/lib/domain";
import { isSettled } from "@/lib/people/shared";
import { firstNameOf, listOf } from "@/lib/people/text";
import { addDays, isLocalDate, localDateOf, zonedToUtc } from "@/lib/time";
import { driverChoices, findSubject, ridesModel, stayPlaceOf, subjectKeyOfRide, type RideSubject, type RidesModel, type RidesView } from "./model";

type DbTx = Parameters<Parameters<Awaited<ReturnType<typeof getDb>>["transaction"]>[0]>[0];

export type RideResult = ActionResult;

const GONE = "That changed since you opened this. Go back to Rides and choose again.";
const TROUBLE = "We couldn’t save that just now. Try again.";

type Loaded = { user: SessionUser; plan: Plan; view: RidesView; model: RidesModel };

/** Who is asking, their plan, and Rides as it stands right now. */
async function load(planId: string): Promise<Loaded> {
  // 1. Who is asking. 2. The plan, only if it is theirs: anything else ends in the not-found page.
  const user = await requireUser();
  const plan = await requirePlan(user, planId);
  const view = await loadPlanView(user, plan.id, { now: new Date(), include: ["people", "booking"] });
  return { user, plan, view, model: ridesModel(view) };
}

const ridesHref = (planId: string, query: Record<string, string> = {}): Route => {
  const text = new URLSearchParams(query).toString();
  return `/plans/${planId}/rides${text ? `?${text}` : ""}` as Route;
};

/** Where a choice leads: the next landing still to choose for, then "Tell everyone"; a change goes back to the list. */
async function whereNext({ user, plan }: Loaded, subject: RideSubject): Promise<Route> {
  if (subject.direction !== "arrival" || !subject.open) return ridesHref(plan.id);
  const view = await loadPlanView(user, plan.id, { now: new Date(), include: ["people", "booking"] });
  const after = ridesModel(view);
  if (after.nextOpen) return ridesHref(plan.id, { ride: after.nextOpen.key });
  return ridesHref(plan.id, { step: "tell", chosen: "1" });
}

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];
const arrivalIdsOf = (subject: RideSubject): string[] => subject.rows.map((row) => row.arrivalId).filter((id): id is string => id !== null);

/** Every row of the board, both ways. */
function allRows(view: RidesView) {
  return [...view.people.board.arrivals.rows, ...view.people.board.departures.rows];
}

/** The ride booking that is this subject's alone (no other landing is met by it), to change in place. */
function ownRide(view: RidesView, subject: RideSubject): Booking | null {
  const ride = subject.ride;
  if (!ride) return null;
  const mine = new Set(subject.rows.map((row) => row.key));
  const shared = allRows(view).some((row) => row.ride.rideBookingId === ride.id && !mine.has(row.key));
  return shared ? null : ride;
}

/** "Dana, Chris, Ruth and Walt": first names in the order given (a household at a time, as on the board). */
function namesText(view: RidesView, personIds: readonly string[]): string {
  const byId = new Map(view.data.people.map((person) => [person.id, person]));
  const names = personIds.map((id) => byId.get(id)).filter((person) => person !== undefined).map((person) => firstNameOf(person.name));
  return names.length > 6 ? `${names.slice(0, 5).join(", ")} and ${names.length - 5} more` : listOf(names);
}

/** "Airport pickup for Ruth and Walt", "Ride to the airport for Dana and Chris". */
function rideTitle(view: RidesView, direction: RideSubject["direction"], personIds: readonly string[], what: "pickup" | "car"): string {
  const names = namesText(view, personIds);
  const base = direction === "departure" ? "Ride to the airport" : what === "pickup" ? "Airport pickup" : "Ride from the airport";
  return (names ? `${base} for ${names}` : base).slice(0, 200);
}

/**
 * These people no longer ride with any other ride on record: they come off its lists. A ride
 * that was only a plan and now meets nobody is taken away; one that is booked stays on record
 * (it is a real booking, hers to cancel), no longer tied to their landing.
 */
async function detach(tx: DbTx, plan: Plan, view: RidesView, subject: RideSubject, keepId: string | null): Promise<void> {
  const mine = new Set(subject.rows.map((row) => row.key));
  const arrivalIds = arrivalIdsOf(subject);
  const linked = unique(subject.rows.map((row) => row.ride.rideBookingId).filter((id): id is string => id !== null && id !== keepId));
  for (const id of linked) {
    const booking = view.data.bookings.find((row) => row.id === id);
    if (!booking || booking.details.kind !== "ride") continue;
    const details = booking.details;
    const others = allRows(view).filter((row) => row.ride.rideBookingId === id && !mine.has(row.key));
    const where = and(eq(schema.bookings.id, booking.id), eq(schema.bookings.planId, plan.id));
    if (isSettled(booking)) {
      await tx.update(schema.bookings).set({ details: { ...details, arrivalIds: details.arrivalIds.filter((arrivalId) => !arrivalIds.includes(arrivalId)) } }).where(where);
      continue;
    }
    if (others.length === 0) {
      await tx.delete(schema.bookings).where(where);
      continue;
    }
    const passengerIds = details.passengerIds.filter((personId) => !subject.personIds.includes(personId));
    const personIds = booking.personIds.filter((personId) => !subject.personIds.includes(personId));
    await tx
      .update(schema.bookings)
      .set({
        personIds,
        title: rideTitle(view, others[0].direction, passengerIds.length > 0 ? passengerIds : personIds, details.rideType === "personal_pickup" ? "pickup" : "car"),
        details: { ...details, passengerIds, arrivalIds: details.arrivalIds.filter((arrivalId) => !arrivalIds.includes(arrivalId)) },
      })
      .where(where);
  }
}

/**
 * A ride is being arranged, so Rides is in use (again): if she had said "we don't need rides",
 * that is taken back.
 */
async function ridesInUse(tx: DbTx, plan: Plan): Promise<void> {
  if (!plan.kindsNotNeeded.includes("ride")) return;
  await tx.update(schema.plans).set({ kindsNotNeeded: plan.kindsNotNeeded.filter((kind) => kind !== "ride") }).where(eq(schema.plans.id, plan.id));
}

/** The ride a new plan starts out waiting for is let go: every one of them, should there be two. */
async function dropPlaceholders(tx: DbTx, plan: Plan, model: RidesModel, keepId: string | null = null): Promise<void> {
  const ids = model.placeholders.map((booking) => booking.id).filter((id) => id !== keepId);
  if (ids.length === 0) return;
  await tx.delete(schema.bookings).where(and(eq(schema.bookings.planId, plan.id), eq(schema.bookings.kind, "ride"), eq(schema.bookings.status, "needed"), inArray(schema.bookings.id, ids)));
}

/**
 * How these landings are met, written on their arrivals.
 *
 * A landing that a ride on record meets says "needs a ride" and points at that ride: who drives
 * and whether it is booked are read from the ride itself. So when the ride is later called off
 * or removed on its own screen, the landing falls back to "needs a ride" by itself, and Rides,
 * the arrivals board and the trip's tile all ask again.
 */
async function markArrivals(tx: DbTx, plan: Plan, subject: RideSubject, answer: { rideBookingId: string } | { rideNeed: "not_needed" | "rental_car" }): Promise<void> {
  const ids = arrivalIdsOf(subject);
  if (ids.length === 0) return;
  const fields = "rideBookingId" in answer ? { rideNeed: "needs_ride" as const, driverPersonId: null, rideBookingId: answer.rideBookingId } : { rideNeed: answer.rideNeed, driverPersonId: null, rideBookingId: null };
  await tx.update(schema.arrivals).set(fields).where(and(eq(schema.arrivals.planId, plan.id), inArray(schema.arrivals.id, ids)));
}

/** A place without the note that was typed for it (a door). */
function withoutNotes(place: PlaceRef): PlaceRef {
  const { notes: _notes, ...rest } = place;
  void _notes;
  return rest;
}

// --- "We'll pick them up" ---------------------------------------------------------------------------

const pickupSchema = z.object({
  driver: z.string().min(1, "Choose who is driving."),
  door: z.string().max(80, "Use a shorter description, like Door 4."),
  date: z.string().refine((value) => isLocalDate(value), "Choose the day."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter the time, like 7:15 PM."),
});

/**
 * Someone in the plan drives. The ride is on record at once (there is nothing to reserve): it
 * shows as a stop on that day in the schedule and on travel day, and the arrivals it meets say
 * who is driving.
 *
 * Fields: planId, ride (the subject's key), driver (a person's id), door, date, time.
 */
export async function choosePickup(_prev: RideResult | null, formData: FormData): Promise<RideResult> {
  const loaded = await load(formText(formData, "planId"));
  const { plan, view, model } = loaded;

  // 3. Validate what was sent.
  const values = { driver: formText(formData, "driver"), door: formText(formData, "door").replace(/\s+/g, " "), date: formText(formData, "date"), time: formText(formData, "time") };
  const parsed = pickupSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const input = parsed.data;

  // 4. The ride is looked up on the board again; the driver must be someone who could drive it.
  const subject = findSubject(view, model, formText(formData, "ride"));
  if (!subject) return fail(GONE, { values });
  const driver = driverChoices(view, subject).find((choice) => choice.personId === input.driver);
  if (!driver) return fail("Choose someone from the list to drive.", { fieldErrors: { driver: ["Choose someone from the list to drive."] }, values });

  const landing = subject.direction === "arrival";
  const from = subject.from;
  const to = subject.to;
  const tz = from?.tz ?? to?.tz ?? view.plan.destination?.tz ?? view.plan.tz;
  const first = subject.moments[0];
  const last = subject.moments[subject.moments.length - 1];
  let pickupAt: Date;
  try {
    pickupAt = zonedToUtc(`${input.date}T${input.time}`, tz);
    // Only the time is asked. Around midnight the day follows from the flight: the first such
    // time after the last landing, or the last one before the flight home.
    if (subject.direction !== "other" && first) {
      const around = [addDays(input.date, -1), input.date, addDays(input.date, 1)].map((day) => zonedToUtc(`${day}T${input.time}`, tz));
      const fits = landing ? around.filter((at) => at.getTime() >= Date.parse(last.at.at)) : around.filter((at) => at.getTime() < Date.parse(first.at.at)).reverse();
      if (fits.length > 0 && Math.abs(fits[0].getTime() - Date.parse((landing ? last : first).at.at)) <= 12 * 3_600_000) pickupAt = fits[0];
    }
  } catch {
    return fail("That time doesn’t exist there. Check it and try again.", { fieldErrors: { time: ["That time doesn’t exist there. Check it."] }, values });
  }
  // A pickup before they land, or a drive to the airport after the flight has gone, is a slip of the finger.
  if (landing && first && pickupAt.getTime() < Date.parse(first.at.at)) {
    const sentence = "That’s before they land. Choose a later time.";
    return fail(sentence, { fieldErrors: { time: [sentence] }, values });
  }
  if (subject.direction === "departure" && last && pickupAt.getTime() >= Date.parse(last.at.at)) {
    const sentence = "That’s after the flight leaves. Choose an earlier time.";
    return fail(sentence, { fieldErrors: { time: [sentence] }, values });
  }

  const existing = ownRide(view, subject);
  // A car that is already booked stays on record; the pickup is a ride of its own.
  // With no ride of their own yet, the ride the plan was waiting for becomes this one.
  const reuse = existing && !(isSettled(existing) && existing.details.kind === "ride" && existing.details.rideType !== "personal_pickup") ? existing : (model.placeholders[0] ?? null);
  const before: Partial<RideDetails> = reuse?.details.kind === "ride" ? reuse.details : {};
  const arrivalIds = subject.canHoldAnswer ? arrivalIdsOf(subject) : [];
  const details = parseBookingDetails(
    "ride",
    withoutEmptyText({
      kind: "ride",
      rideType: "personal_pickup",
      fromPlace: from ? (landing && input.door ? { ...withoutNotes(from), notes: input.door } : withoutNotes(from)) : undefined,
      toPlace: to ?? undefined,
      pickupAt: { at: pickupAt.toISOString(), tz },
      passengerIds: subject.personIds,
      bags: subject.bags ?? before.bags,
      childSeatNeeded: subject.proposal?.query.childSeatNeeded || before.childSeatNeeded || undefined,
      driverPersonId: driver.personId,
      vehicleSeats: driver.seats ?? undefined,
      arrivalIds,
    }),
  );
  if (!details.ok) {
    console.error("[rides] pickup details were refused:", details.error);
    return fail(TROUBLE, { values });
  }

  const title =
    subject.direction === "other" && reuse
      ? reuse.title
      : (landing ? `${driver.firstName} picks up ${namesText(view, subject.personIds) || "the arrivals"}` : `${driver.firstName} drives ${namesText(view, subject.personIds) || "everyone"} to the airport`).slice(0, 200);
  const fields = {
    status: "booked" as const,
    title,
    personIds: subject.personIds,
    provider: null,
    vendorName: null,
    startsAt: pickupAt,
    startTz: tz,
    details: details.details,
  };

  // 5. Write: the ride, and how each landing it meets is met.
  try {
    const db = await getDb();
    await db.transaction(async (tx) => {
      await detach(tx, plan, view, subject, reuse?.id ?? null);
      const [saved] = reuse
        ? await tx.update(schema.bookings).set(fields).where(and(eq(schema.bookings.id, reuse.id), eq(schema.bookings.planId, plan.id))).returning({ id: schema.bookings.id })
        : await tx.insert(schema.bookings).values({ planId: plan.id, kind: "ride", ...fields }).returning({ id: schema.bookings.id });
      if (!saved) throw new Error("The ride to save is gone");
      await dropPlaceholders(tx, plan, model, saved.id);
      await ridesInUse(tx, plan);
      await markArrivals(tx, plan, subject, { rideBookingId: saved.id });
    });
  } catch (error) {
    console.error("[rides] a pickup could not be saved:", error instanceof Error ? error.message : error);
    return fail(TROUBLE, { values });
  }

  // 6. Show the change: the next landing to choose for, or the list.
  redirect(await whereNext(loaded, subject));
}

// --- "Book them a car" ------------------------------------------------------------------------------

/**
 * A car is to be booked for them. A planned ride goes on record, tied to their landing, and
 * the search opens with the airport, the stay and the time filled in (the shared booking flow
 * takes it from there: the seller, "Did you book it?", saving the confirmation).
 *
 * Only what differs from the plan's own proposal is written, so the pick-up time goes on
 * following the flight until she changes it.
 *
 * Fields: planId, ride.
 */
export async function startCar(_prev: RideResult | null, formData: FormData): Promise<RideResult> {
  const loaded = await load(formText(formData, "planId"));
  const { plan, view, model } = loaded;
  const subject = findSubject(view, model, formText(formData, "ride"));
  if (!subject) return fail(GONE);

  const own = ownRide(view, subject);
  // A car is already under way for exactly these people: open it where it stands.
  if (own && subject.how === "car") {
    redirect((isSettled(own) ? `/plans/${plan.id}/rides/${own.id}` : ridesHref(plan.id, { for: `b-${own.id}` })) as Route);
  }
  // With no ride of their own yet, the ride the plan was waiting for becomes this one.
  const existing = own ?? model.placeholders[0] ?? null;

  const before: Partial<RideDetails> = existing?.details.kind === "ride" ? existing.details : {};
  const arrivalIds = subject.canHoldAnswer ? arrivalIdsOf(subject) : [];
  // One landing with a proposal of its own follows the plan. Anything else says its own time and places.
  const follows = subject.direction !== "other" && subject.rows.length === 1 && subject.proposal !== null && arrivalIds.length === 1;
  const details = parseBookingDetails(
    "ride",
    withoutEmptyText({
      kind: "ride",
      rideType: "rideshare",
      fromPlace: follows ? undefined : subject.from ? withoutNotes(subject.from) : undefined,
      toPlace: follows ? undefined : (subject.to ?? undefined),
      pickupAt: follows ? undefined : (subject.pickupAt ?? undefined),
      passengerIds: subject.personIds,
      bags: before.bags ?? subject.bags ?? undefined,
      childSeatNeeded: (!follows && subject.proposal?.query.childSeatNeeded) || before.childSeatNeeded || undefined,
      arrivalIds,
    }),
  );
  if (!details.ok) {
    console.error("[rides] car details were refused:", details.error);
    return fail(TROUBLE);
  }
  const fields = {
    status: "planned" as const,
    title: subject.direction === "other" && own ? own.title : rideTitle(view, subject.direction, subject.personIds, "car"),
    personIds: subject.personIds,
    provider: null,
    vendorName: null,
    confirmationCode: null,
    startsAt: subject.pickupAt ? new Date(subject.pickupAt.at) : null,
    startTz: subject.pickupAt?.tz ?? null,
    details: details.details,
  };

  let bookingId: string;
  try {
    const db = await getDb();
    bookingId = await db.transaction(async (tx) => {
      await detach(tx, plan, view, subject, existing?.id ?? null);
      const [saved] = existing
        ? await tx.update(schema.bookings).set(fields).where(and(eq(schema.bookings.id, existing.id), eq(schema.bookings.planId, plan.id))).returning({ id: schema.bookings.id })
        : await tx.insert(schema.bookings).values({ planId: plan.id, kind: "ride", ...fields }).returning({ id: schema.bookings.id });
      if (!saved) throw new Error("The ride to save is gone");
      await dropPlaceholders(tx, plan, model, saved.id);
      await ridesInUse(tx, plan);
      await markArrivals(tx, plan, subject, { rideBookingId: saved.id });
      return saved.id;
    });
  } catch (error) {
    console.error("[rides] a car could not be planned:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }

  redirect(ridesHref(plan.id, { for: `b-${bookingId}` }));
}

// --- "They've got it" -------------------------------------------------------------------------------

/**
 * They make their own way ("own"), or they ride in the rental car that is booked ("rental").
 * Nothing is booked: the answer is kept on their arrival, and any ride that was only planned
 * for them is taken away.
 *
 * Fields: planId, ride, how ("own" | "rental").
 */
export async function theyHaveIt(_prev: RideResult | null, formData: FormData): Promise<RideResult> {
  const loaded = await load(formText(formData, "planId"));
  const { plan, view, model } = loaded;
  const how = z.enum(["own", "rental"]).safeParse(formText(formData, "how"));
  if (!how.success) return fail("Choose one of the answers.");
  const subject = findSubject(view, model, formText(formData, "ride"));
  if (!subject || subject.direction === "other") return fail(GONE);
  // The answer lives on their arrival. A household split across two flights has only one.
  if (!subject.canHoldAnswer) return fail("We can’t keep that answer for people on a second flight of the same household. Choose a pickup or a car for them instead.");
  if (how.data === "rental" && !subject.rental && subject.how !== "rental") return fail("There’s no rental car booked for them yet. Book the car first, or choose another answer.");

  try {
    const db = await getDb();
    await db.transaction(async (tx) => {
      await detach(tx, plan, view, subject, null);
      await markArrivals(tx, plan, subject, { rideNeed: how.data === "rental" ? "rental_car" : "not_needed" });
      // The last landing to be answered, and nobody needs a ride arranged: the plan stops waiting for one.
      const mine = new Set(subject.rows.map((row) => row.key));
      const stillOpen = model.arrivals.some((entry) => entry.open && entry.rows.some((row) => !mine.has(row.key)));
      if (subject.direction === "arrival" && !stillOpen) await dropPlaceholders(tx, plan, model);
    });
  } catch (error) {
    console.error("[rides] an answer could not be saved:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }

  redirect(await whereNext(loaded, subject));
}

// --- a ride for any other moment --------------------------------------------------------------------

const otherSchema = z.object({
  what: z.string().max(80, "Use a shorter name, like Dinner out."),
  to: z.string().min(1, "Say where you’re going.").max(160, "Use a shorter name for the place."),
  from: z.string().max(160, "Use a shorter name for the place."),
  date: z.string().refine((value) => isLocalDate(value), "Choose the day."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter the time, like 6:30 PM."),
});

/**
 * A ride that meets no flight: dinner out, a day at the park. It goes on record as a ride to
 * settle, and the same choices follow (one of us drives, or a car is booked).
 *
 * Fields: planId, what, to, from (empty: where they are staying), date, time, people (ids, repeated).
 */
export async function addRide(_prev: RideResult | null, formData: FormData): Promise<RideResult> {
  const { plan, view, model } = await load(formText(formData, "planId"));
  const sent = formData.getAll("people").filter((entry): entry is string => typeof entry === "string");
  const clean = (name: string) => formText(formData, name).replace(/\s+/g, " ");
  const values = { what: clean("what"), to: clean("to"), from: clean("from"), date: formText(formData, "date"), time: formText(formData, "time"), people: sent.join(",") };
  const parsed = otherSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const input = parsed.data;

  // Ids from the browser are kept only when they are people of this plan.
  const known = new Set(view.data.people.map((person) => person.id));
  const riders = unique(sent.flatMap((entry) => entry.split(",")).map((id) => id.trim())).filter((id) => known.has(id));
  if (riders.length === 0 && view.data.people.length > 0) return fail("Tick at least one person.", { fieldErrors: { people: ["Tick at least one person."] }, values });

  const planTz = view.plan.destination?.tz ?? view.plan.tz;
  const stay = stayPlaceOf(view);
  const from: PlaceRef | null = input.from ? { kind: "address", name: input.from, tz: stay?.tz ?? planTz } : stay ? withoutNotes(stay) : null;
  const tz = from?.tz ?? planTz;
  const to: PlaceRef = { kind: "venue", name: input.to, tz };
  let pickupAt: Date;
  try {
    pickupAt = zonedToUtc(`${input.date}T${input.time}`, tz);
  } catch {
    return fail("That time doesn’t exist there. Check it and try again.", { fieldErrors: { time: ["That time doesn’t exist there. Check it."] }, values });
  }
  if (localDateOf(pickupAt, tz) < localDateOf(new Date(), tz)) {
    const sentence = "That day has already passed. Choose a day still to come.";
    return fail(sentence, { fieldErrors: { date: [sentence] }, values });
  }

  const details = parseBookingDetails("ride", withoutEmptyText({ kind: "ride", fromPlace: from ?? undefined, toPlace: to, pickupAt: { at: pickupAt.toISOString(), tz }, passengerIds: riders, arrivalIds: [] }));
  if (!details.ok) {
    console.error("[rides] another ride's details were refused:", details.error);
    return fail(TROUBLE, { values });
  }

  const fields = { status: "planned" as const, title: input.what || `Ride to ${input.to}`.slice(0, 200), personIds: riders, startsAt: pickupAt, startTz: tz, details: details.details };
  const waiting = model.placeholders[0] ?? null;
  const db = await getDb();
  const row = await db.transaction(async (tx) => {
    // The ride the plan was waiting for becomes this one.
    const [saved] = waiting
      ? await tx.update(schema.bookings).set(fields).where(and(eq(schema.bookings.id, waiting.id), eq(schema.bookings.planId, plan.id))).returning({ id: schema.bookings.id })
      : await tx.insert(schema.bookings).values({ planId: plan.id, kind: "ride", ...fields }).returning({ id: schema.bookings.id });
    if (!saved) throw new Error("The ride to save is gone");
    await dropPlaceholders(tx, plan, model, saved.id);
    await ridesInUse(tx, plan);
    return saved;
  });

  redirect(ridesHref(plan.id, { ride: subjectKeyOfRide(row.id) }));
}

/**
 * A ride for another moment, taken away again. Only one that is still a plan: a ride that is
 * booked is called off on its own screen, where its confirmation is.
 *
 * Fields: planId, ride.
 */
export async function removeRide(_prev: RideResult | null, formData: FormData): Promise<RideResult> {
  const { plan, view, model } = await load(formText(formData, "planId"));
  const subject = findSubject(view, model, formText(formData, "ride"));
  if (!subject || subject.direction !== "other" || !subject.ride) return fail(GONE);
  const ride = subject.ride;
  if (isSettled(ride) && subject.how === "car") redirect(`/plans/${plan.id}/rides/${ride.id}` as Route);

  const db = await getDb();
  await db.delete(schema.bookings).where(and(eq(schema.bookings.id, ride.id), eq(schema.bookings.planId, plan.id)));
  redirect(ridesHref(plan.id));
}

/**
 * A pickup that was arranged for a landing which no longer counts on it, kept all the same
 * (she is meeting them anyway). It stops being tied to that landing and stands as a ride of
 * its own, so Rides stops asking about it.
 *
 * Fields: planId, ride.
 */
export async function keepRide(_prev: RideResult | null, formData: FormData): Promise<RideResult> {
  const { plan, view, model } = await load(formText(formData, "planId"));
  const subject = findSubject(view, model, formText(formData, "ride"));
  if (!subject || !subject.orphan || !subject.ride || subject.ride.details.kind !== "ride") return fail(GONE);
  const db = await getDb();
  await db
    .update(schema.bookings)
    .set({ details: { ...subject.ride.details, arrivalIds: [] } })
    .where(and(eq(schema.bookings.id, subject.ride.id), eq(schema.bookings.planId, plan.id)));
  redirect(ridesHref(plan.id));
}

// --- nothing (more) to arrange ----------------------------------------------------------------------

/**
 * A new plan starts out waiting for a ride to be arranged. When everyone turns out to be
 * covered, she says so and that wait ends ("Everyone's covered"). With `none` set she is
 * saying the trip needs no rides at all: Rides is then marked not needed for this plan, until
 * she arranges one after all.
 *
 * Fields: planId, none ("1" for "We don't need rides").
 */
export async function settleRides(_prev: RideResult | null, formData: FormData): Promise<RideResult> {
  const { plan, model } = await load(formText(formData, "planId"));
  const none = formText(formData, "none") === "1";
  try {
    const db = await getDb();
    await db.transaction(async (tx) => {
      await dropPlaceholders(tx, plan, model);
      if (none && !plan.kindsNotNeeded.includes("ride")) await tx.update(schema.plans).set({ kindsNotNeeded: [...plan.kindsNotNeeded, "ride"] }).where(eq(schema.plans.id, plan.id));
    });
  } catch (error) {
    console.error("[rides] could not be settled:", error instanceof Error ? error.message : error);
    return fail(TROUBLE);
  }
  redirect(ridesHref(plan.id));
}

"use server";

// What a person can do in a booking tool. Every action checks the user and the plan itself,
// and works from the same plan view the screen was drawn from (loadPlanView), so nothing a
// browser sends is trusted beyond "which plan, which thing, which answer":
//
//   changeSearch       a Change sheet's answer, saved on the planned booking
//   answerAsk          the one question a tool asks first (Flights: which airport), then on to the search
//   setKindNeeded      "We don't need a car for this trip", and bringing it back
//   openSeller         one tap on a seller: the hand-off is on record before she is back
//   answerHandoff      "Did you book it?": yes, still looking, not this one (asked once)
//   readConfirmation   a pasted confirmation, read into the save form (nothing is kept)
//   saveBooking        the save form: the booking is booked
//   setTheirOwn        a household that books its own flights
//   takeNextStep       a next step taken: a planned booking, or a reminder
//   dismissNextStep    a next step waved away, and remembered
//   cancelBooking      a booking called off
//   removeBooking      a booking taken off the plan

import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Route } from "next";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Booking, NewBooking, Plan } from "@/db/schema";
import { loadPlanView } from "@/features/plans/view";
import { fail, formText, ok, type ActionResult } from "@/lib/action";
import { findBookingInPlan, requirePlan, requireUser, type SessionUser } from "@/lib/auth";
import { bookingDetailsFromQuery, parseConfirmation, providerName, type NextStep, type SearchKind } from "@/lib/booking";
import { emptyBookingDetails, parseBookingDetails, withoutEmptyText, type ExpenseCategory, type ExpenseSplit } from "@/lib/domain";
import { bookingCostSplit } from "@/lib/money";
import { airportByIata, airportPlaceByIata } from "@/lib/places";
import { TOOL_FOR_KIND } from "@/lib/templates";
import { localDateOf } from "@/lib/time";
import { flowContext, kindSpec } from "./kinds";
import { findBooked, findTarget, flowModel, toolHref } from "./model";
import { NEW_TARGET, bookingTarget, type BookingDraft, type BookingView, type FlowContext, type FlowModel, type FlowTarget, type FormValues, type KindSpec, type SearchPatch, type SellerVisit } from "./types";

type DbTx = Parameters<Parameters<Awaited<ReturnType<typeof getDb>>["transaction"]>[0]>[0];

const GONE = "That is no longer waiting to be booked. Go back to the trip and open it again.";
const NOT_HERE_YET = "That can’t be booked here yet.";

// --- what every action starts from -----------------------------------------------------------------

type Loaded = { user: SessionUser; plan: Plan; spec: KindSpec; view: BookingView; ctx: FlowContext; model: FlowModel };

/** Who is asking, their plan, and the tool as the flow sees it right now. Null for a kind with no spec. */
async function load(planId: string, kind: string): Promise<Loaded | null> {
  // 1. Who is asking. 2. The plan, only if it is theirs: anything else ends in the not-found page.
  const user = await requireUser();
  const plan = await requirePlan(user, planId);
  const spec = kindSpec(kind);
  if (!spec) return null;
  const view = await loadPlanView(user, plan.id, { now: new Date(), include: ["booking"] });
  return { user, plan, spec, view, ctx: flowContext(view, user), model: flowModel(view, spec.kind) };
}

/** Every text field a form sent. A name sent several times (tick boxes) is joined with commas. */
function formValues(formData: FormData, skip: readonly string[] = []): FormValues {
  const values: FormValues = {};
  for (const name of new Set(formData.keys())) {
    if (skip.includes(name) || name.startsWith("$ACTION")) continue;
    const all = formData.getAll(name).filter((entry): entry is string => typeof entry === "string");
    if (all.length === 0) continue;
    values[name] = all.length === 1 ? formText(formData, name) : all.map((entry) => entry.trim()).filter(Boolean).join(",");
  }
  return values;
}

const asLists = (errors: Record<string, string>): Record<string, string[]> => Object.fromEntries(Object.entries(errors).map(([name, message]) => [name, [message]]));

/** A mistake in the form: each sentence goes under its own field. */
function mistakes(errors: Record<string, string>, values: FormValues) {
  const first = Object.values(errors)[0] ?? "Check what you entered.";
  return fail(first, { fieldErrors: asLists(errors), values });
}

// Parts of a booking's details that are merged a level down instead of replaced.
const MERGED_KEYS = new Set(["search"]);
const isPlain = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** A booking's details with a change laid over them. `null` in the change takes a value away. */
function mergeDetails(existing: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete out[key];
    else if (MERGED_KEYS.has(key) && isPlain(value)) out[key] = mergeDetails(isPlain(out[key]) ? (out[key] as Record<string, unknown>) : {}, value);
    else out[key] = value;
  }
  return out;
}

/**
 * The booking row a target stands for, made if there is none yet: a search the plan proposes
 * becomes a planned booking the first time she touches it. A row that named nobody takes the
 * people its search is for.
 */
async function ensureBooking(tx: DbTx, plan: Plan, kind: SearchKind, target: FlowTarget): Promise<Booking> {
  if (target.booking) {
    if (target.booking.personIds.length > 0 || target.search.personIds.length === 0) return target.booking;
    const [row] = await tx
      .update(schema.bookings)
      .set({ personIds: target.search.personIds, ...(kind === "flight" ? { title: target.search.title } : {}) })
      .where(and(eq(schema.bookings.id, target.booking.id), eq(schema.bookings.planId, plan.id)))
      .returning();
    return row ?? target.booking;
  }
  const [row] = await tx
    .insert(schema.bookings)
    .values({ planId: plan.id, kind, status: "planned", title: target.title, personIds: target.search.personIds, details: emptyBookingDetails(kind) })
    .returning();
  return row;
}

// --- changing one line of a search -----------------------------------------------------------------

export type ChangeResult = ActionResult<{ target: string }>;

/**
 * A Change sheet's answer. Only what she changed is written on the booking, so the lines she
 * left alone go on following the plan (and keep their reasons).
 */
export async function changeSearch(_prev: ChangeResult | null, formData: FormData): Promise<ChangeResult> {
  const result = await applyChange(formData);
  if (result.ok) refresh();
  return result;
}

/**
 * The one question a tool asks before its search (Flights: "Which airport are you flying
 * from?"). The answer is saved exactly as a Change sheet's would be, and the tool opens on
 * what comes next: the next question, or the search itself.
 */
export async function answerAsk(_prev: ChangeResult | null, formData: FormData): Promise<ChangeResult> {
  const result = await applyChange(formData);
  if (!result.ok) return result;
  const kind = formText(formData, "kind");
  redirect(toolHref(formText(formData, "planId"), TOOL_FOR_KIND[kind as SearchKind], { for: result.target }) as Route);
}

async function applyChange(formData: FormData): Promise<ChangeResult> {
  const loaded = await load(formText(formData, "planId"), formText(formData, "kind"));
  if (!loaded) return fail(NOT_HERE_YET);
  const { user, plan, spec, model, ctx } = loaded;
  const values = formValues(formData, ["planId", "kind", "target", "row"]);

  const target = findTarget(model, formText(formData, "target"));
  if (!target) return fail(GONE, { values });

  // The kind's own reading of the sheet: every mistake is a sentence under its field.
  const read = spec.change(formText(formData, "row"), values, target, ctx);
  if (!read.ok) return mistakes(read.fieldErrors, values);
  const patch: SearchPatch = read.patch;

  const db = await getDb();
  let details = target.booking ? (target.booking.details as Record<string, unknown>) : (emptyBookingDetails(spec.kind) as Record<string, unknown>);
  if (patch.details) {
    const parsed = parseBookingDetails(spec.kind, withoutEmptyText(mergeDetails(details, patch.details)));
    if (!parsed.ok) {
      console.error(`[booking] a ${spec.kind} change was refused:`, parsed.error);
      return fail("Those two don’t fit together. Check the days and try again.", { values });
    }
    details = parsed.details as Record<string, unknown>;
  }

  const bookingId = await db.transaction(async (tx) => {
    const booking = await ensureBooking(tx, plan, spec.kind, target);
    await tx
      .update(schema.bookings)
      .set({
        details: details as Booking["details"],
        ...(patch.personIds ? { personIds: patch.personIds } : {}),
        ...(patch.title ? { title: patch.title } : {}),
        // Details are set now: it is planned, not just needed.
        ...(booking.status === "needed" ? { status: "planned" as const } : {}),
      })
      .where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.planId, plan.id)));
    // "Remember this as my home airport": kept on her account, so her next trip starts from it.
    if (patch.homeAirportIata && airportByIata(patch.homeAirportIata)) {
      await tx.update(schema.users).set({ homeAirportIata: patch.homeAirportIata }).where(eq(schema.users.id, user.id));
    }
    return booking.id;
  });

  return ok({ target: bookingTarget(bookingId) });
}

// --- going to a seller, and coming back -------------------------------------------------------------

const openSchema = z.object({
  planId: z.string().min(1).max(64),
  kind: z.string().min(1).max(20),
  target: z.string().min(1).max(200),
  provider: z.string().min(1).max(40),
});

export type OpenResult = ActionResult<{ target: string; visit: SellerVisit }>;

/**
 * One tap on a seller. The link itself is a real link the browser opens; this puts the
 * hand-off on record (the seller, the address the plan worked out, what it could not carry),
 * so the question is waiting when she comes back, today or tomorrow.
 */
export async function openSeller(input: { planId: string; kind: string; target: string; provider: string }): Promise<OpenResult> {
  const sent = openSchema.safeParse(input);
  if (!sent.success) return fail("We couldn’t open that. Reload the page and try again.");
  const loaded = await load(sent.data.planId, sent.data.kind);
  if (!loaded) return fail(NOT_HERE_YET);
  const { plan, spec, model } = loaded;

  const target = findTarget(model, sent.data.target);
  if (!target) return fail(GONE);
  // The address is the one the plan works out, never one a browser sent.
  const link = target.links.find((candidate) => candidate.provider === sent.data.provider);
  if (!link) return fail("That place to look is no longer offered for this search.");

  const db = await getDb();
  const result = await db.transaction(async (tx) => {
    const booking = await ensureBooking(tx, plan, spec.kind, target);
    // A second tap on the same seller in the same minute is the same visit.
    const again = target.handoffs.find((handoff) => handoff.outcome === null && handoff.provider === link.provider && Date.now() - handoff.openedAt.getTime() < 60_000);
    const handoff =
      again ??
      (
        await tx
          .insert(schema.handoffs)
          .values({ bookingId: booking.id, planId: plan.id, provider: link.provider, url: link.url, linkGrade: link.grade, unfilled: link.unfilled })
          .returning()
      )[0];
    if (booking.status === "needed" || booking.status === "planned") {
      await tx
        .update(schema.bookings)
        .set({ status: "looking", provider: link.provider })
        .where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.planId, plan.id)));
    }
    return { bookingId: booking.id, handoffId: handoff.id };
  });

  refresh();
  return ok({ target: bookingTarget(result.bookingId), visit: { handoffId: result.handoffId, provider: link.provider, name: link.name, unfilled: link.unfilled } });
}

const answerSchema = z.object({
  planId: z.string().min(1).max(64),
  handoffId: z.string().min(1).max(64),
  outcome: z.enum(["booked", "still_looking", "not_this_one"]),
});

export type AnswerResult = ActionResult<{ bookingId: string; outcome: "booked" | "still_looking" | "not_this_one" }>;

/**
 * The answer to "Did you book it?". A hand-off is answered once: answering it again changes
 * nothing. Earlier visits she never answered about are closed with it, so one trip to two
 * sellers is one question.
 */
export async function answerHandoff(input: { planId: string; handoffId: string; outcome: string }): Promise<AnswerResult> {
  const sent = answerSchema.safeParse(input);
  if (!sent.success) return fail("We didn’t catch that. Try again.");
  const user = await requireUser();
  const plan = await requirePlan(user, sent.data.planId);
  const { handoffId, outcome } = sent.data;

  const db = await getDb();
  // The hand-off must be one of this plan's.
  const [handoff] = await db.select().from(schema.handoffs).where(and(eq(schema.handoffs.id, handoffId), eq(schema.handoffs.planId, plan.id))).limit(1);
  if (!handoff) return fail("We lost track of that search. Reload the page.");
  if (handoff.outcome !== null) return ok({ bookingId: handoff.bookingId, outcome: handoff.outcome });

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(schema.handoffs).set({ outcome, resolvedAt: now }).where(and(eq(schema.handoffs.id, handoff.id), isNull(schema.handoffs.outcome)));
    await tx
      .update(schema.handoffs)
      .set({ outcome: outcome === "booked" ? "not_this_one" : "still_looking", resolvedAt: now })
      .where(and(eq(schema.handoffs.bookingId, handoff.bookingId), eq(schema.handoffs.planId, plan.id), isNull(schema.handoffs.outcome), ne(schema.handoffs.id, handoff.id)));
    if (outcome === "not_this_one") {
      // Back to the choices. With nowhere else still being looked at, it is planned again.
      const others = await tx
        .select({ id: schema.handoffs.id })
        .from(schema.handoffs)
        .where(and(eq(schema.handoffs.bookingId, handoff.bookingId), eq(schema.handoffs.planId, plan.id), eq(schema.handoffs.outcome, "still_looking")));
      if (others.length === 0) {
        await tx
          .update(schema.bookings)
          .set({ status: "planned", provider: null })
          .where(and(eq(schema.bookings.id, handoff.bookingId), eq(schema.bookings.planId, plan.id), eq(schema.bookings.status, "looking")));
      }
    }
  });

  refresh();
  return ok({ bookingId: handoff.bookingId, outcome });
}

// --- reading a pasted confirmation -----------------------------------------------------------------

export type ReadConfirmationResult = ActionResult<{ values: FormValues; unsure: string[]; notes: string[] }>;

const NO_CODE_IN_THAT = "We couldn’t find a confirmation number in that. It’s usually six letters and numbers, like K7QX2M.";

/**
 * A pasted confirmation, read into the save form for her to check. Nothing is written: the
 * text itself is never kept, only what she saves afterwards.
 */
export async function readConfirmation(_prev: ReadConfirmationResult | null, formData: FormData): Promise<ReadConfirmationResult> {
  const loaded = await load(formText(formData, "planId"), formText(formData, "kind"));
  if (!loaded) return fail(NOT_HERE_YET);
  const { plan, spec, model, ctx, view } = loaded;
  const text = formText(formData, "text");
  const values = { text };
  if (!text) return mistakes({ text: "Paste the confirmation here, or type the confirmation number." }, values);

  const target = findTarget(model, formText(formData, "target"));
  const editing = findBooked(model, formText(formData, "booking"))?.booking ?? null;
  const form = spec.record.form(target, editing, ctx);

  // Just the code, typed: that is an answer too.
  if (/^[A-Za-z0-9][A-Za-z0-9-]{3,13}$/.test(text) && /\d/.test(text)) {
    return ok({ values: { ...form.values, code: text.toUpperCase(), noCode: "" }, unsure: [], notes: [] });
  }

  const parsed = parseConfirmation(text, {
    kind: spec.kind,
    referenceDate: plan.startDate ?? localDateOf(view.now, plan.tz),
    currency: plan.currency,
    isAirportCode: (code) => airportByIata(code) !== undefined,
  });
  // Nothing in it that this kind of booking is made of: say so under the field.
  if (parsed.kind === null || parsed.confidence < 0.15) return mistakes({ text: parsed.kind === null && parsed.warnings[0] ? parsed.warnings[0] : NO_CODE_IN_THAT }, values);

  const read = spec.record.fromParsed(parsed, form, ctx);
  return ok({ values: { ...read.values, noCode: "" }, unsure: read.unsure, notes: read.notes });
}

// --- saving ----------------------------------------------------------------------------------------

export type SaveResult = ActionResult<{ bookingId: string }>;

const EXPENSE_CATEGORY: Record<SearchKind, ExpenseCategory> = { flight: "airfare", lodging: "lodging", car: "car_rental", ride: "rideshare_taxi", meal: "meals" };

/** The cost of a booking under Money: shared the way this kind of plan shares, among the people it covers. */
async function recordPrice(tx: DbTx, user: SessionUser, plan: Plan, kind: SearchKind, booking: Booking, draft: BookingDraft, view: BookingView): Promise<string | null> {
  // The cost goes when the price is taken off the booking: Money never keeps one the booking no longer has.
  if (!draft.price) {
    if (booking.expenseId) await tx.delete(schema.expenses).where(and(eq(schema.expenses.id, booking.expenseId), eq(schema.expenses.planId, plan.id)));
    return null;
  }
  const organizer = view.data.people.find((person) => person.role === "organizer");
  // Who paid: the person the form names (a friend's own ticket is the friend's cost, finding
  // T5), else the organizer. Only ever a person of this plan.
  const named = draft.paidByPersonId ? view.data.people.find((person) => person.id === draft.paidByPersonId) : undefined;
  const payerId = named?.id ?? organizer?.id ?? null;
  const fields = { amount: draft.price.amount, currency: draft.price.currency, merchant: draft.vendorName ?? draft.title, description: draft.title };
  // Shared among the people the booking is for and nobody else: a stay is for the people sleeping there, never someone who lives nearby (finding F11; the rule is Money's own).
  // When the only ones sharing are the payer's own household (or the payer alone), nobody owes anybody.
  const split: ExpenseSplit = draft.personIds.length === 0 && kind !== "lodging" ? { method: "none", parts: [] } : bookingCostSplit({ ...view.data, bookings: [...view.data.bookings.filter((row) => row.id !== booking.id), booking] }, booking, new Date(), payerId);
  if (booking.expenseId) {
    const [existing] = await tx.select({ paidByPersonId: schema.expenses.paidByPersonId }).from(schema.expenses).where(and(eq(schema.expenses.id, booking.expenseId), eq(schema.expenses.planId, plan.id))).limit(1);
    if (existing) {
      // A split she set by hand under Money is kept unless who paid has changed.
      const payerChanged = existing.paidByPersonId !== payerId;
      await tx.update(schema.expenses).set({ ...fields, ...(payerChanged ? { paidByPersonId: payerId, split } : {}) }).where(and(eq(schema.expenses.id, booking.expenseId), eq(schema.expenses.planId, plan.id)));
      return booking.expenseId;
    }
  }
  const [expense] = await tx
    .insert(schema.expenses)
    .values({
      planId: plan.id,
      // The day she paid is today where she is, not by the calendar of the place she is going (finding T28; Money dates its own costs the same way).
      date: localDateOf(new Date(), user.home.tz),
      ...fields,
      category: EXPENSE_CATEGORY[kind],
      paidByPersonId: payerId,
      split,
      reimbursable: view.template.money.reimbursable,
      projectCode: plan.projectCode,
      bookingId: booking.id,
      status: "paid",
    })
    .returning({ id: schema.expenses.id });
  return expense.id;
}

/**
 * Beds: the people ticked into the stay just saved leave every other stay whose nights overlap
 * it, and the stay becomes the one their own page names (finding F10: Dan was ticked into
 * Grandma's house and still slept at the lake house everywhere else). A stay on other nights
 * (a hotel the night before) keeps them.
 */
async function settleBeds(tx: DbTx, plan: Plan, saved: Booking, spec: KindSpec, ctx: FlowContext): Promise<void> {
  if (saved.details.kind !== "lodging" || !spec.afterSave) return;
  const known = new Set(ctx.view.data.people.map((person) => person.id));
  const sleepers = (spec.afterSave(saved, ctx).sleepers ?? []).filter((id) => known.has(id));
  const from = saved.details.checkInDate ?? null;
  const to = saved.details.checkOutDate ?? null;
  const overlaps = (other: { checkInDate?: string; checkOutDate?: string }) => {
    // With a day missing on either side there is no telling them apart: they overlap.
    if (!from || !to || !other.checkInDate || !other.checkOutDate) return true;
    return other.checkInDate < to && from < other.checkOutDate;
  };
  const stays = await tx.select().from(schema.bookings).where(and(eq(schema.bookings.planId, plan.id), eq(schema.bookings.kind, "lodging"), ne(schema.bookings.id, saved.id)));
  for (const other of stays) {
    if (other.details.kind !== "lodging" || other.status === "cancelled" || other.status === "not_needed" || !overlaps(other.details)) continue;
    // A stay that named nobody was for everyone: now it is for everyone but these.
    const before = other.personIds.length > 0 ? other.personIds : ctx.view.data.people.filter((person) => person.rsvpStatus !== "no").map((person) => person.id);
    const rooms = other.details.rooms.map((room) => ({ ...room, personIds: room.personIds.filter((id) => !sleepers.includes(id)) }));
    const touched = before.some((id) => sleepers.includes(id)) || other.details.rooms.some((room) => room.personIds.some((id) => sleepers.includes(id)));
    if (!touched) continue;
    await tx
      .update(schema.bookings)
      .set({ personIds: before.filter((id) => !sleepers.includes(id)), details: { ...other.details, rooms } })
      .where(and(eq(schema.bookings.id, other.id), eq(schema.bookings.planId, plan.id)));
  }
  // The stay's own rooms: someone unticked has no bed in one of them any more. (A room names
  // its people, and the sleeping plan reads the rooms: left alone, the room would go on
  // saying they sleep here, whatever the form said.) A room this empties is let go.
  if (sleepers.length > 0 && saved.details.rooms.some((room) => room.personIds.some((id) => !sleepers.includes(id)))) {
    const rooms = saved.details.rooms
      .map((room) => ({ before: room.personIds.length, room: { ...room, personIds: room.personIds.filter((id) => sleepers.includes(id)) } }))
      .filter(({ before, room }) => room.personIds.length > 0 || before === 0)
      .map(({ room }) => room);
    await tx
      .update(schema.bookings)
      .set({ details: { ...saved.details, rooms } })
      .where(and(eq(schema.bookings.id, saved.id), eq(schema.bookings.planId, plan.id)));
  }
  // Their own page names this stay; someone unticked no longer points at it.
  if (sleepers.length > 0) await tx.update(schema.people).set({ lodgingBookingId: saved.id }).where(and(eq(schema.people.planId, plan.id), inArray(schema.people.id, sleepers)));
  const gone = ctx.view.data.people.filter((person) => person.lodgingBookingId === saved.id && !sleepers.includes(person.id)).map((person) => person.id);
  if (gone.length > 0) await tx.update(schema.people).set({ lodgingBookingId: null, room: null }).where(and(eq(schema.people.planId, plan.id), inArray(schema.people.id, gone)));
}

/** A recorded flight's arrivals: one per household and direction, read from the flight from now on. */
async function linkArrivals(tx: DbTx, plan: Plan, booking: Booking, spec: KindSpec, ctx: FlowContext): Promise<void> {
  if (!spec.afterSave || booking.details.kind !== "flight") return;
  const wanted = spec.afterSave(booking, ctx).arrivals ?? [];
  const segments = booking.details.segments;
  const settled = new Set(ctx.view.data.bookings.filter((row) => row.id !== booking.id && (row.status === "booked" || row.status === "done")).map((row) => row.id));
  const existing = await tx.select().from(schema.arrivals).where(eq(schema.arrivals.planId, plan.id));

  // A household that is no longer on this booking is no longer read from it.
  const stale = existing.filter((row) => row.bookingId === booking.id && row.source === "booking" && !wanted.some((entry) => entry.partyId === row.partyId && entry.direction === row.direction));
  if (stale.length > 0) await tx.delete(schema.arrivals).where(and(eq(schema.arrivals.planId, plan.id), inArray(schema.arrivals.id, stale.map((row) => row.id))));

  for (const entry of wanted) {
    const segment = segments[entry.segmentIndex];
    if (!segment) continue;
    const arriving = entry.direction === "arrival";
    const iata = arriving ? segment.destinationIata : segment.originIata;
    const tz = arriving ? segment.destinationTz : segment.originTz;
    const homeIata = arriving ? segments[0].originIata : segments[segments.length - 1].destinationIata;
    const fields = {
      personIds: entry.personIds,
      mode: "flight" as const,
      bookingId: booking.id,
      segmentIndex: entry.segmentIndex,
      carrier: null,
      number: null,
      fromLabel: airportByIata(homeIata)?.city || homeIata,
      toPlace: airportPlaceByIata(iata) ?? { kind: "airport" as const, name: iata, iata, tz },
      scheduledAt: new Date(arriving ? segment.arrivesAt : segment.departsAt),
      expectedAt: null,
      tz,
      source: "booking" as const,
    };
    const row = existing.find((candidate) => candidate.partyId === entry.partyId && candidate.direction === entry.direction);
    if (!row) {
      await tx.insert(schema.arrivals).values({ planId: plan.id, partyId: entry.partyId, direction: entry.direction, status: "scheduled", ...fields });
      continue;
    }
    // The household's row already reads another recorded flight (a household on two flights):
    // the board reads these people straight from this one.
    if (row.bookingId && row.bookingId !== booking.id && settled.has(row.bookingId)) continue;
    await tx
      .update(schema.arrivals)
      .set({ ...fields, status: row.status === "unknown" || row.status === "cancelled" ? "scheduled" : row.status })
      .where(and(eq(schema.arrivals.id, row.id), eq(schema.arrivals.planId, plan.id)));
  }
}

/**
 * The save form. The booking is booked; its price goes under Money; a flight's arrivals are
 * linked to it; the hand-off it came from is answered. Then the tool opens on what is booked,
 * which says so and offers what to do next.
 *
 * A mistake comes back as sentences under the fields. A failure to write comes back with no
 * field errors and everything she typed, for the failure screen to hold.
 */
export async function saveBooking(_prev: SaveResult | null, formData: FormData): Promise<SaveResult> {
  const loaded = await load(formText(formData, "planId"), formText(formData, "kind"));
  if (!loaded) return fail(NOT_HERE_YET);
  const { user, plan, spec, model, ctx, view } = loaded;
  const values = formValues(formData, ["planId", "kind", "target", "booking", "handoff"]);

  const targetKey = formText(formData, "target");
  const target = findTarget(model, targetKey);
  // Changing a booking that is already on record names it by id: it must be one of this tool's.
  const editingId = formText(formData, "booking");
  const editing = editingId ? (findBooked(model, editingId)?.booking ?? null) : null;
  if (editingId && !editing) return fail("That booking is no longer part of this plan.", { fieldErrors: { form: ["That booking is no longer part of this plan."] }, values });
  if (!target && !editing && targetKey !== NEW_TARGET) return fail(GONE, { fieldErrors: { form: [GONE] }, values });

  const read = spec.record.toDraft(values, target, editing, ctx);
  if (!read.ok) return mistakes(read.fieldErrors, values);
  const draft = read.draft;

  const details = parseBookingDetails(spec.kind, withoutEmptyText(draft.details));
  if (!details.ok) {
    console.error(`[booking] ${spec.kind} details were refused:`, details.error);
    const sentence = "Something in that doesn’t add up. Check the days and the times, then try again.";
    return fail(sentence, { fieldErrors: { form: [sentence] }, values });
  }

  // The hand-off this answer came from, if it is one of this plan's.
  const handoffId = formText(formData, "handoff");
  const handoff = handoffId ? view.data.handoffs.find((row) => row.id === handoffId) : undefined;
  const provider = draft.provider ?? (handoff ? providerName(handoff.provider) : (editing?.provider ?? draft.vendorName));

  let bookingId: string;
  try {
    const db = await getDb();
    bookingId = await db.transaction(async (tx) => {
      const row = editing ?? target?.booking ?? null;
      const fields = {
        status: editing?.status === "done" ? ("done" as const) : ("booked" as const),
        title: draft.title,
        personIds: draft.personIds,
        provider,
        vendorName: draft.vendorName,
        confirmationCode: draft.confirmationCode,
        priceAmount: draft.price?.amount ?? null,
        priceCurrency: draft.price?.currency ?? null,
        ...(draft.paidByPersonId !== undefined ? { paidByPersonId: draft.price && draft.paidByPersonId && view.data.people.some((person) => person.id === draft.paidByPersonId) ? draft.paidByPersonId : null } : {}),
        startsAt: draft.startsAt,
        startTz: draft.startTz,
        endsAt: draft.endsAt,
        endTz: draft.endTz,
        details: details.details,
        ...(draft.notes !== undefined ? { notes: draft.notes } : {}),
      } satisfies Partial<NewBooking>;
      const [saved] = row
        ? await tx.update(schema.bookings).set(fields).where(and(eq(schema.bookings.id, row.id), eq(schema.bookings.planId, plan.id))).returning()
        : await tx.insert(schema.bookings).values({ planId: plan.id, kind: spec.kind, ...fields }).returning();
      if (!saved) throw new Error("The booking to save is gone");

      const expenseId = await recordPrice(tx, user, plan, spec.kind, saved, draft, view);
      if (expenseId !== saved.expenseId) await tx.update(schema.bookings).set({ expenseId }).where(and(eq(schema.bookings.id, saved.id), eq(schema.bookings.planId, plan.id)));

      // Every visit for this booking is answered now: this one with yes, any other with "not this one".
      const now = new Date();
      if (handoff && handoff.bookingId === saved.id) {
        await tx.update(schema.handoffs).set({ outcome: "booked", resolvedAt: handoff.resolvedAt ?? now }).where(and(eq(schema.handoffs.id, handoff.id), eq(schema.handoffs.planId, plan.id)));
      }
      await tx
        .update(schema.handoffs)
        .set({ outcome: "not_this_one", resolvedAt: now })
        .where(and(eq(schema.handoffs.bookingId, saved.id), eq(schema.handoffs.planId, plan.id), isNull(schema.handoffs.outcome)));

      await linkArrivals(tx, plan, saved, spec, ctx);
      await settleBeds(tx, plan, saved, spec, ctx);
      // One is booked after all: the tool she had waved away is back in use.
      if (plan.kindsNotNeeded.includes(spec.kind)) {
        await tx.update(schema.plans).set({ kindsNotNeeded: plan.kindsNotNeeded.filter((kind) => kind !== spec.kind) }).where(eq(schema.plans.id, plan.id));
      }
      return saved.id;
    });
  } catch (error) {
    // No field errors: the screen holds what she typed and offers to try again.
    console.error("[booking] a booking could not be saved:", error instanceof Error ? error.message : error);
    return fail("We couldn’t save your booking just now.", { values });
  }

  // A booking that was already on record was changed, not booked: its star was lit before, so
  // the screen says "saved" quietly instead of showing a star coming on again.
  const wasSettled = editing !== null && (editing.status === "booked" || editing.status === "done");
  redirect((toolHref(plan.id, TOOL_FOR_KIND[spec.kind], wasSettled ? { changed: bookingId } : { booked: bookingId })) as Route);
}

// --- a household that books its own ----------------------------------------------------------------

export type OwnResult = ActionResult<{ target: string; theirOwn: boolean }>;

/** "They'll book their own": the search stays ready to send them, and the booking stays planned. */
export async function setTheirOwn(_prev: OwnResult | null, formData: FormData): Promise<OwnResult> {
  const loaded = await load(formText(formData, "planId"), formText(formData, "kind"));
  if (!loaded) return fail(NOT_HERE_YET);
  const { plan, spec, model } = loaded;
  const target = findTarget(model, formText(formData, "target"));
  if (!target) return fail(GONE);
  const theirOwn = formText(formData, "own") === "1";

  const db = await getDb();
  const bookingId = await db.transaction(async (tx) => {
    const booking = await ensureBooking(tx, plan, spec.kind, target);
    await tx
      .update(schema.bookings)
      .set({ guestProvided: theirOwn, ...(booking.status === "needed" ? { status: "planned" as const } : {}) })
      .where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.planId, plan.id)));
    return booking.id;
  });
  refresh();
  return ok({ target: bookingTarget(bookingId), theirOwn });
}

// --- next steps ------------------------------------------------------------------------------------

export type NextStepResult = ActionResult<{ ruleKey: string; done: "reminder" | "dismissed" | "gone" }>;

const withoutFullStop = (sentence: string) => sentence.trim().replace(/\.$/, "");

async function loadStep(formData: FormData): Promise<{ user: SessionUser; plan: Plan; view: BookingView; step: NextStep | null; ruleKey: string }> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const ruleKey = formText(formData, "ruleKey");
  const view = await loadPlanView(user, plan.id, { now: new Date(), include: ["booking"] });
  // The step is found among the ones the plan proposes right now: a key alone creates nothing.
  return { user, plan, view, ruleKey, step: view.booking.nextSteps.find((candidate) => candidate.ruleKey === ruleKey) ?? null };
}

/**
 * A next step taken. A reminder becomes a to-do with its day. A booking to make becomes a
 * planned booking, already filled in, and its tool opens on the search.
 */
export async function takeNextStep(_prev: NextStepResult | null, formData: FormData): Promise<NextStepResult> {
  const { plan, view, step, ruleKey } = await loadStep(formData);
  if (!step) {
    refresh();
    return ok({ ruleKey, done: "gone" });
  }
  const db = await getDb();
  const ownBooking = step.bookingId ? view.data.bookings.find((booking) => booking.id === step.bookingId) : undefined;

  if (step.type === "remind") {
    if (step.task) {
      await db
        .insert(schema.tasks)
        .values({ planId: plan.id, kind: "todo", title: step.task.title, dueDate: step.task.dueDate ?? step.dueDate ?? null, essential: step.task.essential, bookingId: ownBooking?.id ?? null, source: "rule", ruleKey: step.ruleKey })
        .onConflictDoNothing();
    }
    refresh();
    return ok({ ruleKey, done: "reminder" });
  }

  const tool = TOOL_FOR_KIND[step.bookingKind];
  if (step.type === "check" || step.bookingKind === "shipment") {
    redirect((ownBooking ? `/plans/${plan.id}/${tool}/${ownBooking.id}` : `/plans/${plan.id}/${tool}`) as Route);
  }
  const kind = step.bookingKind as SearchKind;

  // A booking to make. One that is already on the plan (the car, the stay) is opened as it is.
  if (ownBooking && ownBooking.kind === kind) redirect((toolHref(plan.id, tool, { for: bookingTarget(ownBooking.id) })) as Route);
  const proposal = step.proposal;
  if (!proposal || proposal.kind !== kind) redirect((`/plans/${plan.id}/${tool}`) as Route);

  const details = parseBookingDetails(kind, withoutEmptyText(bookingDetailsFromQuery(proposal.query)));
  if (!details.ok) {
    console.error(`[booking] a next step's ${kind} details were refused:`, details.error);
    return fail("We couldn’t set that up. Open the tool and fill it in there.");
  }
  const when = "pickupAt" in details.details ? details.details.pickupAt : "windowStart" in details.details ? details.details.windowStart : undefined;
  const [row] = await db
    .insert(schema.bookings)
    .values({ planId: plan.id, kind, status: "planned", title: proposal.title, personIds: proposal.personIds, details: details.details, startsAt: when ? new Date(when.at) : null, startTz: when?.tz ?? null })
    .returning({ id: schema.bookings.id });
  redirect((toolHref(plan.id, tool, { for: bookingTarget(row.id) })) as Route);
}

/**
 * A next step waved away, and remembered: the plan never suggests it again. (There is no
 * column for "not needed" on a suggestion, so it is kept as a finished to-do under the
 * suggestion's own key, which is where the plan already looks.)
 */
export async function dismissNextStep(_prev: NextStepResult | null, formData: FormData): Promise<NextStepResult> {
  const { plan, step, ruleKey } = await loadStep(formData);
  if (step) {
    const db = await getDb();
    await db.transaction(async (tx) => {
      await tx
        .insert(schema.tasks)
        .values({ planId: plan.id, kind: "todo", title: step.task?.title ?? withoutFullStop(step.sentence).slice(0, 200), notes: "You said this isn’t needed.", essential: false, done: true, doneAt: new Date(), source: "rule", ruleKey: step.ruleKey })
        .onConflictDoNothing();
      // "No car needed" beside a suggestion to find the car is the same answer as on the Car
      // screen: the whole tool is not needed, so it stops being a thing left (finding T8).
      if (step.type === "book" && isSkippable(step.bookingKind) && !plan.kindsNotNeeded.includes(step.bookingKind)) {
        await tx.update(schema.plans).set({ kindsNotNeeded: [...plan.kindsNotNeeded, step.bookingKind] }).where(eq(schema.plans.id, plan.id));
      }
    });
  }
  refresh();
  return ok({ ruleKey, done: step ? "dismissed" : "gone" });
}

// --- "we don't need one for this trip" ---------------------------------------------------------------

/** The tools she can wave away here. Rides and Send ahead have their own way; Food is planned night by night. */
const SKIPPABLE = ["flight", "lodging", "car"] as const;
type Skippable = (typeof SKIPPABLE)[number];
const isSkippable = (kind: string): kind is Skippable => (SKIPPABLE as readonly string[]).includes(kind);

export type KindNeededResult = ActionResult<{ kind: string; needed: boolean }>;

/**
 * "We don't need a car for this trip" (or a stay, or flights), and bringing it back. The
 * answer is kept on the plan: the tool has no star, is not a thing left, and its tile says
 * "Not needed" (decision 13). Nothing on record is touched: a booking that exists stays.
 *
 * Fields: planId, kind ("flight", "lodging" or "car"), needed ("1" to bring it back).
 */
export async function setKindNeeded(_prev: KindNeededResult | null, formData: FormData): Promise<KindNeededResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const kind = formText(formData, "kind");
  if (!isSkippable(kind)) return fail(NOT_HERE_YET);
  const needed = formText(formData, "needed") === "1";
  const now = plan.kindsNotNeeded.filter((entry) => entry !== kind);
  const next = needed ? now : [...now, kind];
  if (next.length !== plan.kindsNotNeeded.length) {
    const db = await getDb();
    await db.update(schema.plans).set({ kindsNotNeeded: next }).where(eq(schema.plans.id, plan.id));
  }
  redirect(toolHref(plan.id, TOOL_FOR_KIND[kind]) as Route);
}

// --- calling a booking off, taking it away -----------------------------------------------------------

export type BookingChangeResult = ActionResult<{ bookingId: string }>;

/** The arrivals that were read from a flight go with it. */
async function unlinkArrivals(tx: DbTx, plan: Plan, bookingId: string): Promise<void> {
  await tx.delete(schema.arrivals).where(and(eq(schema.arrivals.planId, plan.id), eq(schema.arrivals.bookingId, bookingId), eq(schema.arrivals.source, "booking")));
}

/** A booking called off. It stays on record as canceled; what it settled is left to do again. */
export async function cancelBooking(_prev: BookingChangeResult | null, formData: FormData): Promise<BookingChangeResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const booking = await findBookingInPlan(plan.id, formText(formData, "bookingId"));
  if (!booking) return fail("That booking is no longer part of this plan.");
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.update(schema.bookings).set({ status: "cancelled" }).where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.planId, plan.id)));
    await unlinkArrivals(tx, plan, booking.id);
  });
  redirect((`/plans/${plan.id}/${TOOL_FOR_KIND[booking.kind]}`) as Route);
}

/** A booking taken off the plan altogether. */
export async function removeBooking(_prev: BookingChangeResult | null, formData: FormData): Promise<BookingChangeResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const booking = await findBookingInPlan(plan.id, formText(formData, "bookingId"));
  if (!booking) return fail("That booking is no longer part of this plan.");
  const db = await getDb();
  await db.transaction(async (tx) => {
    await unlinkArrivals(tx, plan, booking.id);
    // Its cost goes with it (finding T7): left behind, Money counted a flight that is no
    // longer on the trip, and recording it again counted it twice.
    await tx.delete(schema.expenses).where(and(eq(schema.expenses.planId, plan.id), eq(schema.expenses.bookingId, booking.id)));
    if (booking.expenseId) await tx.delete(schema.expenses).where(and(eq(schema.expenses.planId, plan.id), eq(schema.expenses.id, booking.expenseId)));
    await tx.delete(schema.bookings).where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.planId, plan.id)));
  });
  redirect((`/plans/${plan.id}/${TOOL_FOR_KIND[booking.kind]}`) as Route);
}

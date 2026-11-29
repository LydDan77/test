"use server";

// What a person can do on Food's own screens (the nights of the trip, and the ways to feed one).
// Everything that happens once an order is going to a seller (changing a line of it, opening
// the seller, saving the confirmation, changing or removing what is on record) is the shared
// booking flow's: src/features/booking/actions.ts.
//
//   planMeal   one tap on a night's choice: a delivery (a meal, groceries, catering) becomes a
//              planned order, already filled in, and its search opens; "We're cooking" settles
//              the night there and then
//   saveMeal   the short form behind "A table booked" and "Someone's bringing it"
//
// Both check the user and the plan themselves, and work from the same plan view the screens
// are drawn from: the night must be one of the plan's own, and a person named by id must be
// one of the plan's people.

import { and, eq, inArray } from "drizzle-orm";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Booking } from "@/db/schema";
import { toolHref } from "@/features/booking/model";
import { bookingTarget, type BookingView, type FormValues } from "@/features/booking/types";
import { loadPlanView } from "@/features/plans/view";
import { fail, formText, type ActionResult } from "@/lib/action";
import { requirePlan, requireUser } from "@/lib/auth";
import { parseBookingDetails, withoutEmptyText } from "@/lib/domain";
import { addDays, compareDates, isLocalDate, zonedToUtc, type LocalDate } from "@/lib/time";
import { foodNights, foodZone, homeDraft, isUntouched, mealTitle, MEAL_TYPE_OF, proposalFor, windowFor, type DeliverySort, type HomeSort } from "./meals";

export type MealResult = ActionResult<{ bookingId: string }>;

const NO_DATES = "Give the trip its dates first. Food is planned night by night.";
const NOT_A_NIGHT = "That night isn’t part of this trip. Go back and choose one of its nights.";

const sentSchema = z.object({
  planId: z.string().min(1).max(64),
  night: z.string().refine(isLocalDate, "Choose a night"),
});

/** The night, only if it is one of the plan's own (or a day or two either side: people arrive early and leave late). */
function nightOf(view: BookingView, night: LocalDate): { ok: true; night: LocalDate } | { ok: false; error: string } {
  const { startDate, endDate } = view.plan;
  if (!startDate) return { ok: false, error: NO_DATES };
  const last = endDate ?? startDate;
  if (compareDates(night, addDays(startDate, -2)) < 0 || compareDates(night, addDays(last, 2)) > 0) return { ok: false, error: NOT_A_NIGHT };
  return { ok: true, night };
}

/** A meal the plan asks for that nobody has touched: no kind, no day. The first thing planned takes its place. */
function untouched(view: BookingView): Booking | null {
  return view.data.bookings.find(isUntouched) ?? null;
}

/**
 * What someone was bringing for this night before they said they can't make it (decision 9):
 * the new choice for the night takes its place, so the night is not asked about twice.
 */
async function replaceFallenThrough(view: BookingView, planId: string, night: LocalDate): Promise<void> {
  const gone = (foodNights(view).nights.find((entry) => entry.date === night)?.items ?? []).filter((item) => item.declined).map((item) => item.bookingId);
  if (gone.length === 0) return;
  const db = await getDb();
  await db.delete(schema.bookings).where(and(eq(schema.bookings.planId, planId), eq(schema.bookings.kind, "meal"), inArray(schema.bookings.id, gone)));
}

async function load(formData: FormData) {
  // 1. Who is asking. 2. The plan, only if it is theirs: anything else ends in the not-found page.
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const view = await loadPlanView(user, plan.id, { now: new Date(), include: ["booking"] });
  return { user, plan, view };
}

/**
 * One of a night's choices that needs no form. A delivery becomes a planned order (or the one
 * already planned for that night is opened) and its search opens; "We're cooking" settles the
 * night. A table and a guest bringing it have a short form: see saveMeal.
 */
export async function planMeal(_prev: MealResult | null, formData: FormData): Promise<MealResult> {
  const { plan, view } = await load(formData);
  const sent = sentSchema.safeParse({ planId: plan.id, night: formText(formData, "night") });
  if (!sent.success) return fail(NOT_A_NIGHT);
  const where = nightOf(view, sent.data.night);
  if (!where.ok) return fail(where.error);
  const night = where.night;
  const sort = formText(formData, "sort");
  if (sort !== "delivered" && sort !== "groceries" && sort !== "catering" && sort !== "cooking") return fail("Choose one of the ways to feed everyone.");

  const db = await getDb();
  const spare = untouched(view);
  const tz = foodZone(view);

  if (sort === "cooking") {
    const read = homeDraft("cooking", {}, view, { night });
    if (!read.ok) return fail(Object.values(read.fieldErrors)[0] ?? "We couldn’t set that up.");
    const bookingId = await writeHome(plan.id, read.draft, spare, false);
    await replaceFallenThrough(view, plan.id, night);
    redirect(toolHref(plan.id, "food", { booked: bookingId }) as Route);
  }

  // An order of this kind already waiting for this night is the one to go on with.
  const type = MEAL_TYPE_OF[sort as DeliverySort];
  const waiting = foodNights(view)
    .nights.find((entry) => entry.date === night)
    ?.items.find((item) => !item.settled && item.sort === sort);
  if (waiting) redirect(toolHref(plan.id, "food", { for: bookingTarget(waiting.bookingId) }) as Route);

  const proposal = proposalFor(view, type);
  const window = windowFor(view, night, sort);
  // Only what makes it this order is written: which kind, and which evening. Where it goes, how
  // many it feeds and what they can't eat stay the plan's to work out, so an address recorded
  // later (or a guest who replies) still reaches an order planned today.
  let start: { at: string; tz: string };
  let end: { at: string; tz: string };
  try {
    start = { at: zonedToUtc(`${window.date}T${window.start}`, tz).toISOString(), tz };
    end = { at: zonedToUtc(`${window.date}T${window.end}`, tz).toISOString(), tz };
  } catch {
    return fail("We couldn’t set that up. Try another night, or go back and try again.");
  }
  const details = parseBookingDetails("meal", { kind: "meal", mealType: type, windowStart: start, windowEnd: end });
  if (!details.ok) {
    console.error("[food] a planned order's details were refused:", details.error);
    return fail("We couldn’t set that up. Try another night, or go back and try again.");
  }
  const values = {
    status: "planned" as const,
    title: mealTitle(sort as DeliverySort, null),
    personIds: proposal.personIds,
    details: details.details,
    startsAt: new Date(start.at),
    startTz: start.tz,
    endsAt: new Date(end.at),
    endTz: end.tz,
  };
  const [row] = spare
    ? await db.update(schema.bookings).set(values).where(and(eq(schema.bookings.id, spare.id), eq(schema.bookings.planId, plan.id))).returning({ id: schema.bookings.id })
    : await db.insert(schema.bookings).values({ planId: plan.id, kind: "meal", ...values }).returning({ id: schema.bookings.id });
  if (!row) return fail("We couldn’t set that up. Go back and try again.");
  await replaceFallenThrough(view, plan.id, night);
  redirect(toolHref(plan.id, "food", { for: bookingTarget(row.id) }) as Route);
}

type Draft = Extract<ReturnType<typeof homeDraft>, { ok: true }>["draft"];

/** A night settled without a seller, written as a booked meal (see ./meals.ts for how it is kept). */
async function writeHome(planId: string, draft: Draft, spare: Booking | null, guestProvided: boolean): Promise<string> {
  const details = parseBookingDetails("meal", withoutEmptyText(draft.details));
  if (!details.ok) throw new Error(`Meal details were refused: ${details.error}`);
  const values = {
    status: "booked" as const,
    title: draft.title,
    personIds: draft.personIds,
    vendorName: draft.vendorName,
    confirmationCode: draft.confirmationCode,
    startsAt: draft.startsAt,
    startTz: draft.startTz,
    endsAt: draft.endsAt,
    endTz: draft.endTz,
    guestProvided,
    details: details.details,
  };
  const db = await getDb();
  const [row] = spare
    ? await db.update(schema.bookings).set(values).where(and(eq(schema.bookings.id, spare.id), eq(schema.bookings.planId, planId))).returning({ id: schema.bookings.id })
    : await db.insert(schema.bookings).values({ planId, kind: "meal", ...values }).returning({ id: schema.bookings.id });
  if (!row) throw new Error("The meal to save is gone");
  return row.id;
}

/** Every text field the form sent, by name. */
function typed(formData: FormData): FormValues {
  const values: FormValues = {};
  for (const name of new Set(formData.keys())) {
    if (name === "planId" || name === "night" || name === "sort" || name.startsWith("$ACTION")) continue;
    values[name] = formText(formData, name);
  }
  return values;
}

/**
 * The short form behind "A table booked" and "Someone's bringing it". A mistake comes back as a
 * sentence under its field, with what was typed. Then Food opens on the nights, which say so.
 */
export async function saveMeal(_prev: MealResult | null, formData: FormData): Promise<MealResult> {
  const { plan, view } = await load(formData);
  const values = typed(formData);
  const sent = sentSchema.safeParse({ planId: plan.id, night: formText(formData, "night") });
  if (!sent.success) return fail(NOT_A_NIGHT, { values });
  const where = nightOf(view, sent.data.night);
  if (!where.ok) return fail(where.error, { values });
  const sort = formText(formData, "sort");
  if (sort !== "table" && sort !== "bringing") return fail("Choose one of the ways to feed everyone.", { values });

  // The person bringing it, when named from the list, must be one of this plan's people:
  // homeDraft reads the id against the plan's own rows and drops any other.
  const read = homeDraft(sort as HomeSort, values, view, { night: where.night });
  if (!read.ok) {
    const fieldErrors = Object.fromEntries(Object.entries(read.fieldErrors).map(([name, message]) => [name, [message]]));
    return fail(Object.values(read.fieldErrors)[0] ?? "Check what you entered.", { fieldErrors, values });
  }

  let bookingId: string;
  try {
    bookingId = await writeHome(plan.id, read.draft, untouched(view), sort === "bringing");
    await replaceFallenThrough(view, plan.id, where.night);
  } catch (error) {
    console.error("[food] a night could not be saved:", error instanceof Error ? error.message : error);
    return fail("We couldn’t save that just now. Nothing was lost: try again.", { values });
  }
  redirect(toolHref(plan.id, "food", { booked: bookingId }) as Route);
}

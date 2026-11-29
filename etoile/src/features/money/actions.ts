"use server";

// Money: what things cost, who paid, and who has paid whom back. Every action is a public POST
// endpoint, so each one checks the person and the plan itself, and every id the browser sent
// against that plan, before it writes anything.
//
//   addCost          a cost: the amount, what it was, who paid, the day, and how it is shared
//   updateCost       the same answers for a cost that is already there
//   removeCost       takes a cost out of Money
//   addBookingCost   one tap: the price of something that is booked becomes a cost
//   markPaid         one of the payments that settle up has been made
//   undoPaid         it had not been, after all
//   markClaims       at work: everything to claim back was submitted, or was paid back
//   setProjectCode   at work: the plan's project code, which goes on every expense and in the file

import { and, eq, isNull, or } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Booking, Expense, Person, Plan } from "@/db/schema";
import { fail, formText, invalid, ok, type ActionFailure, type ActionResult } from "@/lib/action";
import { findBookingInPlan, requirePlan, requireUser } from "@/lib/auth";
import { EXPENSE_CATEGORIES, MAX_MONEY_MINOR_UNITS, currencySchema, expenseSplitSchema, formatMoney, parseMoneyInput, type ExpenseCategory, type ExpenseSplit } from "@/lib/domain";
import { isId } from "@/lib/ids";
import { allocate, bookingCostSplit, settleUpPlan } from "@/lib/money";
import { isExpected, isSettled } from "@/lib/people/shared";
import { templateConfig } from "@/lib/templates";
import { isLocalDate, localDateOf } from "@/lib/time";
import { BOOKING_CATEGORY, COMMON_CURRENCIES, MOST_COSTS, SPLIT_MODES, bookingPayer, everyoneSharing, guessCategory, isOfferable } from "./model";
import { moneyRoutes } from "./routes";

const GONE = "That cost is no longer in Money.";
/** The to-do a work plan starts with: "Note the project code". */
const PROJECT_CODE_TODO = "template:project-code";
/** And the one it ends with: "Submit expenses". */
const SUBMIT_EXPENSES_TODO = "template:submit-expenses";

const costSchema = z.object({
  what: z.string().min(1, "Say what it was for").max(120, "Use a shorter name"),
  note: z.string().max(300, "Keep the note under 300 letters"),
  date: z.string().refine(isLocalDate, "Choose the day again"),
  currency: currencySchema.catch(""),
  category: z.string().refine((value) => value === "" || (EXPENSE_CATEGORIES as readonly string[]).includes(value), "Choose what kind of cost it is again"),
  split: z.enum(SPLIT_MODES, "Say how it’s shared"),
  status: z.enum(["paid", "submitted", "reimbursed"]).catch("paid"),
});

export type CostResult = ActionResult<{ expenseId: string }>;

type Written = Pick<
  Expense,
  "date" | "merchant" | "description" | "category" | "amount" | "currency" | "paidByPersonId" | "paymentMethod" | "split" | "reimbursable" | "attendeeIds" | "status"
>;

async function peopleOf(planId: string): Promise<Person[]> {
  const db = await getDb();
  return db.select().from(schema.people).where(eq(schema.people.planId, planId));
}

/**
 * Reads the form both actions share and turns it into the columns to write, or into the
 * sentences to show beside the fields.
 *
 * Fields
 *   amount       the amount as typed ("1,234.50"), in `currency` (the plan's own when left out)
 *   what         what it was for
 *   note         a line about it (optional)
 *   paidBy       a person's id; at work also "company"
 *   date         the local day (YYYY-MM-DD)
 *   category     a category key, or empty to have it guessed from `what`
 *   split        "all" (everyone, the way this kind of plan shares), "each" (everyone, by
 *                person, on a plan that shares by household), "some" (with one `sharers` field
 *                per household or person ticked), "exact" (with one `exact:<id>` amount per
 *                household or person), "none", or "keep" (leave an existing split alone)
 *   notPaid      present when it is booked or expected and not paid yet
 *   claim        at work, present when it can be claimed back
 *   status       at work: "paid", "submitted" or "reimbursed"
 *   attendees    at work: one field per person who was there (optional)
 *
 * A household's or a person's id only counts when it is part of this plan.
 */
async function readCost(plan: Plan, formData: FormData, existing: Expense | null): Promise<{ ok: true; cost: Written } | { ok: false; result: ActionFailure }> {
  const template = templateConfig(plan);
  const work = template.money.mode === "expense_report";
  const byParty = template.money.split === "by_party";

  const sharers = formData.getAll("sharers").filter((value): value is string => typeof value === "string");
  const values: Record<string, string> = {
    amount: formText(formData, "amount"),
    currency: formText(formData, "currency") || plan.currency,
    what: formText(formData, "what").replace(/\s+/g, " "),
    note: formText(formData, "note").replace(/\s+/g, " "),
    paidBy: formText(formData, "paidBy"),
    date: formText(formData, "date"),
    category: formText(formData, "category"),
    split: formText(formData, "split") || (work ? "none" : "all"),
    status: formText(formData, "status") || "paid",
    sharers: sharers.join(","),
  };
  for (const [name, value] of formData.entries()) if (name.startsWith("exact:") && typeof value === "string") values[name] = formText(formData, name);

  const refuse = (field: string, message: string) => ({ ok: false as const, result: fail(`${message}.`, { fieldErrors: { [field]: [message] }, values }) });

  const parsed = costSchema.safeParse(values);
  if (!parsed.success) return { ok: false, result: invalid(parsed.error, values) };
  const input = parsed.data;

  // The currency: the plan's own, one already used here, or one of the few on offer.
  const currency = input.currency;
  if (currency !== plan.currency && currency !== existing?.currency && !(COMMON_CURRENCIES as readonly string[]).includes(currency)) return refuse("currency", "Choose the currency again");

  const amountTyped = parseMoneyInput(values.amount, currency);
  if (!values.amount) return refuse("amount", "Enter what it cost, like 42.50");
  if (!amountTyped) return refuse("amount", "Enter the amount as one number, like 42.50");
  if (amountTyped.amount <= 0) return refuse("amount", "Enter what it cost, as an amount above zero");
  const amount = amountTyped.amount;

  const people = await peopleOf(plan.id);
  const byId = new Map(people.map((person) => [person.id, person]));

  // Who paid.
  const paidByPersonId = byId.has(values.paidBy) ? values.paidBy : null;
  if (paidByPersonId === null) {
    if (values.paidBy !== "" && values.paidBy !== "company") return refuse("paidBy", "Choose who paid again: that person is no longer on the list");
    // Only at work can nobody on the list have paid: the company did.
    if (!work) return refuse("paidBy", "Say who paid");
    if (input.split !== "none") return refuse("paidBy", "Say which person paid, so we can work out who owes them");
  }

  // How it is shared. A unit is a household on a plan that shares by household, a person otherwise.
  const membersOf = (unitId: string): Person[] => (byParty ? people.filter((person) => person.partyId === unitId) : byId.has(unitId) ? [byId.get(unitId)!] : []);
  /** The members of a unit who share: the ones still expected, or all of them when nobody is. */
  const sharingOf = (unitId: string): Person[] => {
    const members = membersOf(unitId);
    const expected = members.filter(isExpected);
    return expected.length > 0 ? expected : members;
  };
  const method = byParty ? ("by_party" as const) : ("equal" as const);

  let split: ExpenseSplit;
  switch (input.split) {
    case "none":
      split = { method: "none", parts: [] };
      break;
    case "keep":
      if (!existing) return refuse("split", "Say how it’s shared");
      split = existing.split;
      break;
    case "all":
    case "each": {
      const everyone = everyoneSharing(people);
      if (everyone.length === 0) return refuse("split", "Add someone to the plan first, or choose not to split it");
      // "each" is by person whatever the plan's usual way: a household of three pays three shares.
      split = { method: input.split === "each" ? "equal" : method, parts: everyone.map((personId) => ({ personId })) };
      break;
    }
    case "some": {
      const chosen = [...new Set(sharers)].flatMap((unitId) => sharingOf(unitId));
      if (chosen.length === 0) return refuse("sharers", "Tick at least one, or choose another way to share it");
      split = { method, parts: [...new Set(chosen.map((person) => person.id))].map((personId) => ({ personId })) };
      break;
    }
    case "exact": {
      const parts: ExpenseSplit["parts"] = [];
      let sum = 0;
      for (const [name, typed] of Object.entries(values)) {
        if (!name.startsWith("exact:") || typed === "") continue;
        const unitId = name.slice("exact:".length);
        const members = sharingOf(unitId);
        if (members.length === 0) continue;
        const own = parseMoneyInput(typed, currency);
        if (!own || own.amount < 0 || own.amount > MAX_MONEY_MINOR_UNITS) return refuse("exact", "Enter each amount as one number, like 42.50");
        if (own.amount === 0) continue;
        sum += own.amount;
        // A household's amount is its members' to share between them.
        allocate(own.amount, members.map(() => 1)).forEach((part, index) => parts.push({ personId: members[index].id, amount: part }));
      }
      const said = (minor: number) => formatMoney({ amount: minor, currency });
      if (parts.length === 0) return refuse("exact", `Say who owes what. The amounts should add up to ${said(amount)}`);
      if (sum < amount) return refuse("exact", `These add up to ${said(sum)}. ${said(amount - sum)} is still left to share`);
      if (sum > amount) return refuse("exact", `These add up to ${said(sum)}, which is ${said(sum - amount)} more than the cost`);
      split = { method: "exact", parts };
      break;
    }
  }
  const checked = expenseSplitSchema.safeParse(split);
  if (!checked.success) return refuse("split", "Say how it’s shared again");

  const notPaid = formData.has("notPaid");
  const reimbursable = work ? paidByPersonId !== null && formData.has("claim") : (existing?.reimbursable ?? false);
  const sentAttendees = formData.getAll("attendees").filter((value): value is string => typeof value === "string");
  const offered = template.money.categories;

  return {
    ok: true,
    cost: {
      date: input.date,
      merchant: input.what,
      description: input.note || null,
      category: (input.category as ExpenseCategory) || existing?.category || guessCategory(`${input.what} ${input.note}`, offered),
      amount,
      currency,
      paidByPersonId,
      // A person pays with their own money unless something else was recorded; the company with its card.
      paymentMethod: paidByPersonId === null ? "company_card" : existing && existing.paymentMethod !== "company_card" ? existing.paymentMethod : "personal_card",
      split: checked.data,
      reimbursable,
      attendeeIds: work ? [...new Set(sentAttendees)].filter((id) => byId.has(id)) : (existing?.attendeeIds ?? []),
      status: notPaid ? "planned" : work && reimbursable ? input.status : "paid",
    },
  };
}

/**
 * Adds a cost to a plan. See readCost() for the fields; `planId` says which plan.
 *
 * With `bookingId` it is the price of something booked, added through the form so she could
 * say how it is shared: the cost is tied to that booking (which must be part of this plan and
 * not in Money already), exactly as addBookingCost() ties it.
 */
export async function addCost(_prev: CostResult | null, formData: FormData): Promise<CostResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));

  const read = await readCost(plan, formData, null);
  if (!read.ok) return read.result;

  const db = await getDb();
  const costs = await db.select({ id: schema.expenses.id, bookingId: schema.expenses.bookingId }).from(schema.expenses).where(eq(schema.expenses.planId, plan.id));
  if (costs.length >= MOST_COSTS) return fail(`Money holds up to ${MOST_COSTS} costs for one plan. Remove one you no longer need first.`);

  // The id came from the browser: it only counts as a booking of this plan.
  const sentBooking = formText(formData, "bookingId");
  let booking: Booking | null = null;
  if (sentBooking) {
    booking = await findBookingInPlan(plan.id, sentBooking);
    if (!booking) return fail("That booking is no longer part of this plan.");
    if (!isOfferable(booking, costs)) return fail("That one is already in Money.");
  }

  const values = { planId: plan.id, ...read.cost, projectCode: plan.projectCode };
  if (!booking) {
    const [row] = await db.insert(schema.expenses).values(values).returning({ id: schema.expenses.id });
    refresh();
    return ok({ expenseId: row.id });
  }
  const tied = booking;
  const expenseId = await db.transaction(async (tx) => {
    // The kind of cost is the booking's own unless she chose one.
    const [row] = await tx
      .insert(schema.expenses)
      .values({ ...values, category: formText(formData, "category") ? values.category : BOOKING_CATEGORY[tied.kind], bookingId: tied.id })
      .returning({ id: schema.expenses.id });
    await tx.update(schema.bookings).set({ expenseId: row.id }).where(and(eq(schema.bookings.id, tied.id), eq(schema.bookings.planId, plan.id)));
    return row.id;
  });
  refresh();
  return ok({ expenseId });
}

async function findCost(planId: string, expenseId: string): Promise<Expense | null> {
  // Junk never reaches the database, and a cost of another plan is the same answer as none.
  if (!isId(expenseId)) return null;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.expenses)
    .where(and(eq(schema.expenses.id, expenseId), eq(schema.expenses.planId, planId)))
    .limit(1);
  return row ?? null;
}

/** Changes a cost. Fields: `planId`, `expenseId`, and everything readCost() reads. */
export async function updateCost(_prev: CostResult | null, formData: FormData): Promise<CostResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const existing = await findCost(plan.id, formText(formData, "expenseId"));
  if (!existing) return fail(GONE);

  const read = await readCost(plan, formData, existing);
  if (!read.ok) return read.result;

  const db = await getDb();
  await db
    .update(schema.expenses)
    .set(read.cost)
    .where(and(eq(schema.expenses.id, existing.id), eq(schema.expenses.planId, plan.id)));

  refresh();
  return ok({ expenseId: existing.id });
}

export type MoneyResult = ActionResult;

/**
 * Takes a cost out of Money. Fields: `planId`, `expenseId`. A booking it came from keeps its
 * price (and is offered again). On success the browser goes back to Money, so only a refusal
 * comes back.
 */
export async function removeCost(_prev: MoneyResult | null, formData: FormData): Promise<MoneyResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const existing = await findCost(plan.id, formText(formData, "expenseId"));
  if (!existing) return fail(GONE);

  const db = await getDb();
  await db.delete(schema.expenses).where(and(eq(schema.expenses.id, existing.id), eq(schema.expenses.planId, plan.id)));

  refresh();
  redirect(moneyRoutes(plan.id).list);
}

/**
 * One tap: the price of something that is booked becomes a cost, shared the way this kind of
 * plan shares, among the people the booking is for and nobody else (a stay: the people
 * sleeping there). The card she tapped said so first. Fields: `planId`, `bookingId`.
 */
export async function addBookingCost(_prev: CostResult | null, formData: FormData): Promise<CostResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const booking = await findBookingInPlan(plan.id, formText(formData, "bookingId"));
  if (!booking) return fail("That booking is no longer part of this plan.");

  const db = await getDb();
  const costs = await db.select({ id: schema.expenses.id, bookingId: schema.expenses.bookingId }).from(schema.expenses).where(eq(schema.expenses.planId, plan.id));
  if (booking.priceAmount === null || booking.priceAmount <= 0 || !booking.priceCurrency) return fail("We don’t have a price for that booking yet. Add the price to the booking, or add the cost here by hand.");
  if (!isOfferable(booking, costs)) return fail("That one is already in Money.");
  if (costs.length >= MOST_COSTS) return fail(`Money holds up to ${MOST_COSTS} costs for one plan. Remove one you no longer need first.`);

  const template = templateConfig(plan);
  const [parties, people, arrivals, bookings] = await Promise.all([
    db.select().from(schema.parties).where(eq(schema.parties.planId, plan.id)),
    peopleOf(plan.id),
    db.select().from(schema.arrivals).where(eq(schema.arrivals.planId, plan.id)),
    db.select().from(schema.bookings).where(eq(schema.bookings.planId, plan.id)),
  ]);
  const now = new Date();
  const paidByPersonId = bookingPayer(booking, people);
  // The same split the card showed: the people the booking is for (a stay: the people sleeping there).
  const split = bookingCostSplit({ plan, parties, people, arrivals, bookings }, booking, now, paidByPersonId);

  const expenseId = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.expenses)
      .values({
        planId: plan.id,
        // The day she paid is today where she is, not by the calendar of the place she is going.
        date: localDateOf(now, user.home.tz),
        merchant: (booking.vendorName ?? booking.title).slice(0, 120),
        description: booking.vendorName && booking.vendorName !== booking.title ? booking.title.slice(0, 300) : null,
        category: BOOKING_CATEGORY[booking.kind],
        amount: booking.priceAmount!,
        currency: booking.priceCurrency!,
        paidByPersonId,
        paymentMethod: paidByPersonId === null ? "company_card" : "personal_card",
        split,
        reimbursable: template.money.reimbursable && paidByPersonId !== null,
        projectCode: plan.projectCode,
        bookingId: booking.id,
        // Booked means paid, as far as anyone can tell; anything short of that is still to come.
        status: isSettled(booking) ? "paid" : "planned",
      })
      .returning({ id: schema.expenses.id });
    await tx.update(schema.bookings).set({ expenseId: row.id }).where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.planId, plan.id)));
    return row.id;
  });

  refresh();
  return ok({ expenseId });
}

// --- settling up -----------------------------------------------------------------------------------

export type PaidResult = ActionResult<{ settlementId: string }>;

/**
 * One of the payments that settle up has been made. Fields: `planId`, `currency`, and the two
 * sides as the screen named them (`fromId`, `toId`: households on a plan that settles between
 * households, people otherwise).
 *
 * Nothing the browser says about the amount is used: the payment is looked up again among the
 * ones that settle the plan right now, and that one is recorded. A payment that is no longer
 * among them (pressed twice, or settled in another tab) changes nothing.
 */
export async function markPaid(_prev: PaidResult | null, formData: FormData): Promise<PaidResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const currency = currencySchema.safeParse(formText(formData, "currency"));
  const fromId = formText(formData, "fromId");
  const toId = formText(formData, "toId");
  if (!currency.success || !isId(fromId) || !isId(toId)) return fail("That payment is no longer one of the ones that settle up.");

  const db = await getDb();
  const [parties, people, expenses, settlements] = await Promise.all([
    db.select().from(schema.parties).where(eq(schema.parties.planId, plan.id)),
    peopleOf(plan.id),
    db.select().from(schema.expenses).where(eq(schema.expenses.planId, plan.id)),
    db.select().from(schema.settlements).where(eq(schema.settlements.planId, plan.id)),
  ]);
  // The same payments the screen shows: `by` follows the plan's template, as the view's does.
  const payment = settleUpPlan({ plan, parties, people, expenses, settlements }, { currency: currency.data }).payments.find((one) => one.fromId === fromId && one.toId === toId);
  if (!payment) return fail("That one is already settled. Nothing was changed.");
  const known = new Set(people.map((person) => person.id));
  if (!known.has(payment.fromPersonId) || !known.has(payment.toPersonId)) return fail("One of those people is no longer on the list.");

  const [row] = await db
    .insert(schema.settlements)
    .values({ planId: plan.id, fromPersonId: payment.fromPersonId, toPersonId: payment.toPersonId, amount: payment.amount, currency: payment.currency })
    .returning({ id: schema.settlements.id });

  refresh();
  return ok({ settlementId: row.id });
}

/** A payment marked as paid by mistake: it is owed again. Fields: `planId`, `settlementId`. */
export async function undoPaid(_prev: MoneyResult | null, formData: FormData): Promise<MoneyResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const settlementId = formText(formData, "settlementId");
  if (!isId(settlementId)) return fail("That payment is no longer on record.");

  const db = await getDb();
  const removed = await db
    .delete(schema.settlements)
    .where(and(eq(schema.settlements.id, settlementId), eq(schema.settlements.planId, plan.id)))
    .returning({ id: schema.settlements.id });
  if (removed.length === 0) return fail("That payment is no longer on record.");

  refresh();
  return ok();
}

// --- at work ---------------------------------------------------------------------------------------

export type ClaimsResult = ActionResult<{ changed: number }>;

/**
 * At work, by hand: everything still to claim back has been submitted (`to` = "submitted"), or
 * everything submitted has been paid back (`to` = "reimbursed"). Fields: `planId`, `to`.
 */
export async function markClaims(_prev: ClaimsResult | null, formData: FormData): Promise<ClaimsResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const to = z.enum(["submitted", "reimbursed"]).safeParse(formText(formData, "to"));
  if (!to.success) return fail("Say whether they were submitted or paid back.");

  const db = await getDb();
  const changed = await db
    .update(schema.expenses)
    .set({ status: to.data })
    .where(and(eq(schema.expenses.planId, plan.id), eq(schema.expenses.reimbursable, true), eq(schema.expenses.status, to.data === "submitted" ? "paid" : "submitted")))
    .returning({ id: schema.expenses.id });
  if (changed.length === 0) return fail(to.data === "submitted" ? "There’s nothing left to submit." : "Nothing is waiting to be paid back.");
  // The to-do a work plan starts with is this very thing: handing the claims in ticks it.
  if (to.data === "submitted") {
    await db
      .update(schema.tasks)
      .set({ done: true, doneAt: new Date() })
      .where(and(eq(schema.tasks.planId, plan.id), eq(schema.tasks.ruleKey, SUBMIT_EXPENSES_TODO), eq(schema.tasks.done, false)));
  }

  refresh();
  return ok({ changed: changed.length });
}

const projectCodeSchema = z.object({ projectCode: z.string().max(60, "Use a shorter project code") });

export type ProjectCodeResult = ActionResult<{ projectCode: string | null }>;

/**
 * At work: the plan's project code, typed once. It goes on the plan, on every expense of the
 * plan that does not carry a code of its own (so the file has it on every row), and it ticks
 * the plan's own to-do "Note the project code". Empty takes the code off again.
 *
 * Fields: `planId`, `projectCode`. On success the browser goes back to Money, so only a
 * refusal comes back.
 */
export async function setProjectCode(_prev: ProjectCodeResult | null, formData: FormData): Promise<ProjectCodeResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const values = { projectCode: formText(formData, "projectCode").replace(/\s+/g, " ") };
  const parsed = projectCodeSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  if (templateConfig(plan).money.mode !== "expense_report") return fail("Only a work plan has a project code.", { values });

  const code = parsed.data.projectCode || null;
  const before = plan.projectCode;
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.update(schema.plans).set({ projectCode: code }).where(eq(schema.plans.id, plan.id));
    // Every expense that carried the plan's code (or none) follows it; one given a code of its own keeps it.
    await tx
      .update(schema.expenses)
      .set({ projectCode: code })
      .where(and(eq(schema.expenses.planId, plan.id), before ? or(isNull(schema.expenses.projectCode), eq(schema.expenses.projectCode, before)) : isNull(schema.expenses.projectCode)));
    // The to-do the plan started with is this very thing: done once there is a code, open again without one.
    await tx
      .update(schema.tasks)
      .set(code ? { done: true, doneAt: new Date() } : { done: false, doneAt: null })
      .where(and(eq(schema.tasks.planId, plan.id), eq(schema.tasks.ruleKey, PROJECT_CODE_TODO), eq(schema.tasks.done, !code)));
  });

  refresh();
  redirect(moneyRoutes(plan.id).list);
}

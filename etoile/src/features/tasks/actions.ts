"use server";

// The things to do, to pack and to bring: the small jobs a plan carries. Every action is a
// public POST endpoint, so each one checks the person and the plan itself, and every id the
// browser sent against that plan, before it writes anything.
//
//   addTask      a new thing to do, to pack, or for guests to bring
//   updateTask   what it is, who is doing it (or bringing it), by when, how many
//   removeTask   takes it off the list
//
// Ticking one off is `setTaskDone` in @/features/plans/actions: the trip's own "Mark done"
// and this list use the same action, so the two can never disagree.

import { and, count, eq, max } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Task } from "@/db/schema";
import { fail, formText, invalid, ok, type ActionResult } from "@/lib/action";
import { findPersonInPlan, requirePlan, requireUser } from "@/lib/auth";
import { isId } from "@/lib/ids";
import { isLocalDate } from "@/lib/time";

/** The most things one plan's lists hold. A guard, not a limit anyone should meet. */
const MOST_TASKS = 300;
const GONE = "That’s no longer on the list.";
const GONE_PERSON = "That person is no longer part of this plan. Choose someone else.";

const taskSchema = z.object({
  title: z.string().min(1, "Say what it is").max(160, "Use fewer words"),
  dueDate: z.string().refine((value) => value === "" || isLocalDate(value), "Choose the day again"),
  quantity: z.string().refine((value) => value === "" || (/^\d{1,3}$/.test(value) && Number(value) >= 1), "Enter a number from 1 to 999"),
});

export type TaskResult = ActionResult<{ taskId: string }>;

function read(formData: FormData) {
  return {
    title: formText(formData, "title").replace(/\s+/g, " "),
    who: formText(formData, "who"),
    dueDate: formText(formData, "dueDate"),
    quantity: formText(formData, "quantity"),
  };
}

/**
 * Adds something to the plan's lists.
 *
 * Fields
 *   planId
 *   kind       "todo" (the default), "packing" or "bring" (guests can take it on the plan's page)
 *   title      what it is
 *   who        optional: the person doing it; for "bring", the person bringing it
 *   dueDate    optional: by when (YYYY-MM-DD)
 *   quantity   optional, for "bring": how many
 *
 * A thing to do is one of the plan's things left until it is ticked off. Things to pack and to
 * bring are lists of their own and are never counted.
 */
export async function addTask(_prev: TaskResult | null, formData: FormData): Promise<TaskResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));

  const values = { ...read(formData), kind: formText(formData, "kind") || "todo" };
  const kind = z.enum(["todo", "packing", "bring"]).safeParse(values.kind);
  if (!kind.success) return fail("Choose what kind of thing it is.", { values });
  const parsed = taskSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);

  // The id came from the browser: it only counts if that person is on this plan's list.
  const person = values.who ? await findPersonInPlan(plan.id, values.who) : null;
  if (values.who && !person) return fail(GONE_PERSON, { fieldErrors: { who: [GONE_PERSON] }, values });

  const db = await getDb();
  const [{ total, last }] = await db.select({ total: count(), last: max(schema.tasks.sortOrder) }).from(schema.tasks).where(eq(schema.tasks.planId, plan.id));
  if (total >= MOST_TASKS) return fail(`A plan holds up to ${MOST_TASKS} things to do. Remove one you no longer need first.`, { values });

  const bring = kind.data === "bring";
  const [row] = await db
    .insert(schema.tasks)
    .values({
      planId: plan.id,
      kind: kind.data,
      title: parsed.data.title,
      essential: kind.data === "todo",
      dueDate: kind.data === "todo" && parsed.data.dueDate ? parsed.data.dueDate : null,
      assigneePersonId: !bring && person ? person.id : null,
      claimedByPersonId: bring && person ? person.id : null,
      quantity: bring && parsed.data.quantity ? Number(parsed.data.quantity) : null,
      source: "user",
      sortOrder: (last ?? -1) + 1,
    })
    .returning({ id: schema.tasks.id });

  refresh();
  return ok({ taskId: row.id });
}

async function findTask(planId: string, taskId: string): Promise<Task | null> {
  // Junk never reaches the database, and a to-do of another plan is the same answer as none.
  if (!isId(taskId)) return null;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.tasks)
    .where(and(eq(schema.tasks.id, taskId), eq(schema.tasks.planId, planId)))
    .limit(1);
  return row ?? null;
}

/**
 * Changes one thing on the lists: what it is, who has it, by when, how many.
 *
 * Fields: `planId`, `taskId`, `title`, `who`, `dueDate`, `quantity`.
 * `who` is a person's id, "" for nobody, or "typed" to leave a name a guest typed on the page
 * as it is. For something to bring it says who is bringing it; otherwise who is doing it.
 */
export async function updateTask(_prev: TaskResult | null, formData: FormData): Promise<TaskResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const task = await findTask(plan.id, formText(formData, "taskId"));
  if (!task) return fail(GONE);

  const values = read(formData);
  const parsed = taskSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);

  const keepTyped = values.who === "typed";
  const person = values.who && !keepTyped ? await findPersonInPlan(plan.id, values.who) : null;
  if (values.who && !keepTyped && !person) return fail(GONE_PERSON, { fieldErrors: { who: [GONE_PERSON] }, values });

  const bring = task.kind === "bring";
  const db = await getDb();
  await db
    .update(schema.tasks)
    .set({
      title: parsed.data.title,
      ...(bring
        ? {
            quantity: parsed.data.quantity ? Number(parsed.data.quantity) : null,
            ...(keepTyped ? {} : { claimedByPersonId: person?.id ?? null, claimedByName: null }),
          }
        : {
            assigneePersonId: person?.id ?? null,
            dueDate: task.kind === "todo" ? parsed.data.dueDate || null : task.dueDate,
          }),
    })
    .where(and(eq(schema.tasks.id, task.id), eq(schema.tasks.planId, plan.id)));

  refresh();
  return ok({ taskId: task.id });
}

/** Takes one thing off the lists. Fields: `planId`, `taskId`. */
export async function removeTask(_prev: TaskResult | null, formData: FormData): Promise<TaskResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const task = await findTask(plan.id, formText(formData, "taskId"));
  if (!task) return fail(GONE);

  const db = await getDb();
  await db.delete(schema.tasks).where(and(eq(schema.tasks.id, task.id), eq(schema.tasks.planId, plan.id)));

  refresh();
  return ok({ taskId: task.id });
}

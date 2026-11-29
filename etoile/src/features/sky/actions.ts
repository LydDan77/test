"use server";

import { and, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { planStatus } from "@/features/plans/status";
import { fail, formText, type ActionFailure } from "@/lib/action";
import { peopleInPlan, requirePlan, requireUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";
import { YOUR_SKY } from "./keep";

// "Who was there?", after a get-together (finding F45). What is kept in Your sky is who came,
// and a guest who answered "maybe", or never answered, would be left out of the picture for
// good. So once the plan is over she can say who was there, and their star is kept.
//
// It only ever touches the people who never said yes or no: someone who said "I'm coming" or
// "Can't make it" gave their own answer, and this does not overwrite it.

export type WhoWasThereState = ActionFailure | null;

/**
 * Saves who was at a finished get-together. Fields: `planId`, and one `came` per person who was
 * there (ids of people who had not said yes or no). Everyone unsure who is not ticked is
 * recorded as not having come. On success she is back in Your sky, where the picture now has them.
 */
export async function saveWhoWasThere(_prev: WhoWasThereState, formData: FormData): Promise<WhoWasThereState> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  // "Over" is read at the same moment the screen she pressed this on was (requestNow): the
  // question is only ever offered for a plan that screen showed as over.
  if (plan.isExample || planStatus(plan, await requestNow()) !== "past") return fail("This can be said once the trip is over.");
  const now = new Date();

  // Every id that came from the browser is checked against the plan before it is used.
  const sent = formData.getAll("came").filter((value): value is string => typeof value === "string" && value !== "");
  const came = new Set(await peopleInPlan(plan.id, sent));
  if (came.size !== new Set(sent).size) return fail("One of those people is no longer part of this plan.");

  const db = await getDb();
  await db.transaction(async (tx) => {
    // Only the guests who never said for sure: nobody's own yes or no is changed here.
    const unsure = await tx
      .select({ id: schema.people.id })
      .from(schema.people)
      .where(and(eq(schema.people.planId, plan.id), inArray(schema.people.rsvpStatus, ["not_invited", "invited", "maybe"])));
    const there = unsure.filter((person) => came.has(person.id)).map((person) => person.id);
    const away = unsure.filter((person) => !came.has(person.id)).map((person) => person.id);
    if (there.length > 0) await tx.update(schema.people).set({ rsvpStatus: "yes", rsvpVia: "organizer", rsvpAt: now, needsHostConfirmation: false }).where(inArray(schema.people.id, there));
    if (away.length > 0) await tx.update(schema.people).set({ rsvpStatus: "no", rsvpVia: "organizer", rsvpAt: now, needsHostConfirmation: false }).where(inArray(schema.people.id, away));
  });

  redirect(YOUR_SKY); // throws; must stay outside try/catch
}

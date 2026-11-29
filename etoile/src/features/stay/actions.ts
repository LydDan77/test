"use server";

// Stay's own action. Everything else a person does in Stay (changing a line of the search,
// opening a seller, pasting the confirmation, saving, changing or removing a stay) is the shared
// booking flow's: src/features/booking/actions.ts, with what is particular to a stay in ./spec.ts.
//
//   addStay   "Look for another place": a second stay (a hotel the night before, another house)
//             starts as a planned search of its own, and opens

import { and, eq } from "drizzle-orm";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { toolHref } from "@/features/booking/model";
import { bookingTarget } from "@/features/booking/types";
import { fail, formText, type ActionResult } from "@/lib/action";
import { requirePlan, requireUser } from "@/lib/auth";
import { emptyBookingDetails } from "@/lib/domain";

export type AddStayResult = ActionResult<{ bookingId: string }>;

const sentSchema = z.object({ planId: z.string().min(1, "Choose a plan").max(64, "Choose a plan") });

/** How many stays one plan can hold: far more than a trip has, and a list still has to end. */
const MOST_STAYS = 30;

/**
 * Another place to stay. It starts as the plan's own search (the same dates and people) for her
 * to change, and its search opens. One that was started and never touched is opened again
 * rather than making a second.
 */
export async function addStay(_prev: AddStayResult | null, formData: FormData): Promise<AddStayResult> {
  // 1. Who is asking. 2. The plan, only if it is theirs.
  const user = await requireUser();
  const sent = sentSchema.safeParse({ planId: formText(formData, "planId") });
  if (!sent.success) return fail("We lost track of the trip. Go back and open it again.");
  const plan = await requirePlan(user, sent.data.planId);

  const db = await getDb();
  const stays = await db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, plan.id), eq(schema.bookings.kind, "lodging")));
  const fresh = stays.find((row) => row.status === "planned" && row.details.kind === "lodging" && !row.details.checkInDate && !row.details.place && !row.details.propertyName);
  if (fresh) redirect(toolHref(plan.id, "stay", { for: bookingTarget(fresh.id) }) as Route);
  if (stays.length >= MOST_STAYS) return fail("That’s a lot of places to stay. Remove one you no longer need first.");

  const [row] = await db
    .insert(schema.bookings)
    .values({ planId: plan.id, kind: "lodging", status: "planned", title: "Another place to stay", personIds: [], details: emptyBookingDetails("lodging") })
    .returning({ id: schema.bookings.id });
  redirect(toolHref(plan.id, "stay", { for: bookingTarget(row.id) }) as Route);
}

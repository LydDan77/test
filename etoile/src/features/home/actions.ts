"use server";

import { redirect } from "next/navigation";
import { seedExamplePlan } from "@/features/plans/seed";
import { fail, type ActionResult } from "@/lib/action";
import { requireUser } from "@/lib/auth";

// Home's one action: "Look around the example", for someone who has no plans at all.
//
// A new account starts with the example plan. A person who removed it and now has nothing on
// Home is offered it again; taking the offer brings it back (the same rows a new account gets,
// for the next Christmas week) and opens it. A person who still has the example gets that one, not
// a second. Nothing is sent by the browser: the action is about the person's own account only.

export type ExampleResult = ActionResult;

const SORRY = "We couldn’t open the example just now. Try again in a moment.";

export async function lookAroundExample(_prev: ExampleResult | null, _formData?: FormData): Promise<ExampleResult> {
  void _prev;
  void _formData;
  // 1. Who is asking. Signed out: to the sign-in page.
  const user = await requireUser("/");

  // 2. Bring the example back, or find the one that is there. There is nothing to validate and
  //    no id to check: a person has at most one example, and it is their own.
  let planId: string | null;
  try {
    planId = (await seedExamplePlan(user, { restore: true })).planId;
  } catch (error) {
    console.error("[home] the example plan could not be brought back:", error instanceof Error ? error.message : error);
    return fail(SORRY);
  }
  if (!planId) return fail(SORRY);

  // 3. Open it. (redirect() throws: it stays outside the try.)
  redirect(`/plans/${planId}`);
}

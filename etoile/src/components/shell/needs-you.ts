import "server-only";

import { loadNeedsYouCount } from "@/features/home/queries";
import type { SessionUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";

// The count on the Heads up tab.
//
// "Everything that says 'needs you' counts the same set" (DESIGN.md section 1): with two plans
// under way, two things need her; Home's sentence says "Two things need you", the bell's badge
// says 2, and the "Needs you" group in Heads up holds those two cards and nothing else.
//
// So the shell does not count anything itself: it asks the function Home's own sentence is
// built on (loadNeedsYouCount in src/features/home/queries.ts, which reads her plans and
// nothing else). It runs on every page of the signed-in app, inside its own <Suspense>. If it
// fails, the tab simply shows no badge (there is none at zero either) and the page is whole;
// the failure is logged, never shown as a wrong number.

export async function needsYouCount(user: SessionUser): Promise<number> {
  try {
    const count = await loadNeedsYouCount(user, { now: await requestNow() });
    return Number.isInteger(count) && count > 0 ? count : 0;
  } catch (error) {
    // redirect() and notFound() travel as errors: let those through.
    if (error instanceof Error && "digest" in error && typeof error.digest === "string" && error.digest.startsWith("NEXT_")) throw error;
    console.error("The count for the Heads up tab could not be worked out:", error instanceof Error ? error.message : error);
    return 0;
  }
}

import "server-only";

// What is kept in Your sky: every trip that is over, as its constellation with everything lit.
//
//   const kept = await loadKeptTrips(user, { now, limit: 6 });
//   kept.total            // how many trips are kept in her sky: the one count every screen says
//   kept.trips            // the newest `limit` of them, newest first,
//                         // ready for <YourSkyStrip> and <YourSky>
//
// A plan that had a guest list (a family get-together) is kept as its people: one star for
// everyone who came, and its line may count them ("Nine of us"). A trip of her own is kept as
// its things, and never counts or names anybody. Nothing is ever kept hollow: a thing never
// finished, or a guest who could not come, is left out (DESIGN.md section 1, "What is kept").
//
// What a kept trip is, is worked out in one place, keptFrom() in @/features/sky/keep: the
// strip here, the Your sky screen, the keepsake picture and the trip's own screen all show the
// same stars in the same places. A star that was never lit keeps its slot (it is "gone", and a
// kept figure does not draw it), so the kept figure is the trip's own figure, not a new shape.
//
// Every finished plan is read in full to know whether it kept anything (see loadKept).

import type { PlanViewer } from "@/features/plans/view";
import type { KeptPlan } from "@/features/sky/keep";
import { loadKept } from "@/features/sky/queries";

export type { KeptPlan };

/**
 * The newest `limit` kept trips, for the strip, and how many are kept in all. `total` is the
 * number Your sky itself counts ("That makes six."): only trips that really are kept, never the
 * made-up example, and never a finished plan in which nothing was done (findings T12, F3, D19).
 */
export async function loadKeptTrips(user: PlanViewer, options: { now: Date; limit?: number }): Promise<{ trips: KeptPlan[]; total: number }> {
  const { now, limit = 6 } = options;
  const kept = await loadKept(user, { now });
  return { trips: kept.trips.slice(0, limit), total: kept.total };
}

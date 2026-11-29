import "server-only";

// What is kept in Your sky: every trip that is over, as its constellation with everything lit.
//
//   const kept = await loadKeptTrips(user, { now, limit: 6 });
//   kept.total            // how many of her trips are over
//   kept.trips            // the newest `limit` of them that kept something, newest first,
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
// Each kept trip is read in full, so keep `limit` small where only the strip is shown.

import { findPlanData, listPlans } from "@/features/plans/queries";
import { planViewFrom, type PlanViewer } from "@/features/plans/view";
import { keptFrom, type KeptPlan } from "@/features/sky/keep";

export type { KeptPlan };

export async function loadKeptTrips(user: PlanViewer, options: { now: Date; limit?: number }): Promise<{ trips: KeptPlan[]; total: number }> {
  const { now, limit = 6 } = options;
  const past = (await listPlans(user, { now }))
    .filter((plan) => plan.status === "past")
    .sort((a, b) => (b.endDate ?? b.startDate ?? "").localeCompare(a.endDate ?? a.startDate ?? ""));
  const rows = await Promise.all(past.slice(0, limit).map((plan) => findPlanData(user, plan.id)));
  const trips: KeptPlan[] = [];
  for (const data of rows) {
    if (!data) continue;
    const kept = keptFrom(planViewFrom(data, user, { now }));
    if (kept) trips.push(kept); // nothing was ever lit: there is no picture to keep
  }
  return { trips, total: past.length };
}

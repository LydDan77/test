import "server-only";

// Your sky and the keepsake, for pages.
//
//   const sky = await loadYourSky(user, { now });
//   sky.newest      // the newest kept trip, with the sky its picture is drawn under and what to send
//   sky.earlier     // every earlier kept trip, newest first
//   sky.after       // set in the week after the newest trip: welcome home, the money, the page
//   sky.coming      // before the first trip is over: the plan that will be the first
//
//   const picture = await loadKeepsake(user, planId, { now });    // one plan's picture, for its owner
//
// Both read the database and nothing outside it, so call them inside <Suspense>, after
// requireUser(). Everything about a plan comes from its plan view, the same wiring its own
// screens use; what is kept and what is offered afterwards is worked out in ./keep.

import { findPlanData, listPlans, type PlanListItem } from "@/features/plans/queries";
import { planViewFrom } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import type { PlanData } from "@/lib/plan-data";
import { skyPlace, type SkyPlace } from "@/lib/sky";
import { AFTER_PARTS, afterTrip, keepsakeFrom, keptFrom, pictureOf, type AfterTrip, type Keepsake, type KeptPlan } from "./keep";

type Viewer = Pick<SessionUser, "id" | "name" | "home" | "homeAirportIata" | "units" | "timeStyle" | "militaryStyle">;

/** The most kept trips the screen draws. Past this it says how many more there are. */
export const YOUR_SKY_LIMIT = 60;
/** Each kept trip is read in full: this many at a time. */
const BATCH = 8;

export type YourSkyData = {
  /** Home, as a sky is drawn for it. */
  home: SkyPlace;
  /** The newest kept trip, large. Null before the first trip is over (or when none kept anything). */
  newest: Keepsake | null;
  /** Every earlier kept trip, newest first (at most YOUR_SKY_LIMIT in all). */
  earlier: KeptPlan[];
  /** How many trips are in her sky in all: the number "That makes seven." counts. */
  total: number;
  /** Kept trips that are not drawn because there are more than YOUR_SKY_LIMIT. */
  notShown: number;
  /** The week after the newest kept trip. Null otherwise. */
  after: AfterTrip | null;
  /** The plan that is coming up soonest, for the empty state: "Your first one is Christmas, 23 days away." */
  coming: Pick<PlanListItem, "id" | "title" | "daysToGo"> | null;
};

async function readAll(user: Viewer, plans: readonly PlanListItem[]): Promise<PlanData[]> {
  const found: PlanData[] = [];
  for (let start = 0; start < plans.length; start += BATCH) {
    const batch = await Promise.all(plans.slice(start, start + BATCH).map((plan) => findPlanData(user, plan.id)));
    for (const data of batch) if (data) found.push(data);
  }
  return found;
}

export async function loadYourSky(user: Viewer, options: { now: Date; limit?: number }): Promise<YourSkyData> {
  const { now, limit = YOUR_SKY_LIMIT } = options;
  const list = await listPlans(user, { now });
  const past = list.filter((plan) => plan.status === "past").sort((a, b) => (b.endDate ?? b.startDate ?? "").localeCompare(a.endDate ?? a.startDate ?? ""));
  const rows = await readAll(user, past.slice(0, limit));

  let newest: Keepsake | null = null;
  let after: AfterTrip | null = null;
  const earlier: KeptPlan[] = [];
  for (const data of rows) {
    if (!newest) {
      const view = planViewFrom(data, user, { now, include: AFTER_PARTS });
      newest = keepsakeFrom(view, user.home, now);
      if (newest) after = afterTrip(view, user);
      continue;
    }
    const kept = keptFrom(planViewFrom(data, user, { now }));
    if (kept) earlier.push(kept);
  }
  const shown = (newest ? 1 : 0) + earlier.length;
  const notShown = Math.max(0, past.length - rows.length);
  const coming = list.find((plan) => plan.status === "in_progress" || plan.status === "upcoming") ?? null;
  return {
    home: skyPlace(user.home),
    newest,
    earlier,
    total: shown + notShown,
    notShown,
    after,
    coming: coming ? { id: coming.id, title: coming.title, daysToGo: coming.daysToGo } : null,
  };
}

/**
 * One plan's picture, for its owner: after the plan it is the keepsake; before, the picture so
 * far. Null when the plan is not this person's own (or is not there): somebody else's plan and
 * no plan are the same answer.
 */
export async function loadKeepsake(user: Viewer, planId: string, options: { now: Date }): Promise<Keepsake | null> {
  const data = await findPlanData(user, planId);
  if (!data) return null;
  return pictureOf(planViewFrom(data, user, { now: options.now }), user.home, options.now);
}

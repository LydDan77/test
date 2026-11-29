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
//   const { trips, total } = await loadKept(user, { now });       // every kept trip, and the one count of them
//
// Both read the database and nothing outside it, so call them inside <Suspense>, after
// requireUser(). Everything about a plan comes from its plan view, the same wiring its own
// screens use; what is kept and what is offered afterwards is worked out in ./keep.

import { cache } from "react";
import { findPlanData, listPlans, type PlanListItem } from "@/features/plans/queries";
import { planViewFrom, type PlanViewer } from "@/features/plans/view";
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

async function readAll(user: Pick<Viewer, "id">, plans: readonly PlanListItem[]): Promise<PlanData[]> {
  const found: PlanData[] = [];
  for (let start = 0; start < plans.length; start += BATCH) {
    const batch = await Promise.all(plans.slice(start, start + BATCH).map((plan) => findPlanData(user, plan.id)));
    for (const data of batch) if (data) found.push(data);
  }
  return found;
}

/** Her finished plans, newest first. The made-up example is never one of them (decision 1). */
function finishedPlans(list: readonly PlanListItem[]): PlanListItem[] {
  return list.filter((plan) => plan.status === "past" && !plan.isExample).sort((a, b) => (b.endDate ?? b.startDate ?? "").localeCompare(a.endDate ?? a.startDate ?? ""));
}

/**
 * Every trip that is kept, newest first, and how many that is: the one count that Home, Trips,
 * You and Your sky all say (finding T12: "Four in your sky", "Four trips so far" and "That
 * makes three" were three different sets). A finished plan in which nothing was done keeps
 * nothing and is not counted anywhere.
 *
 *   const { trips, total } = await loadKept(user, { now });
 *
 * Each finished plan is read in full to know whether it kept anything (at most
 * YOUR_SKY_LIMIT of them; any beyond that are counted as kept, unseen).
 */
export function loadKept(user: PlanViewer, options: { now: Date }): Promise<KeptTrips> {
  // A screen asks twice (its sentence, and its strip): within one request the plans are read once.
  const asked = keptThisRequest();
  const key = `${user.id}@${options.now.getTime()}`;
  let answer = asked.get(key);
  if (!answer) {
    answer = readKept(user, options.now);
    asked.set(key, answer);
  }
  return answer;
}

export type KeptTrips = { trips: KeptPlan[]; total: number; notShown: number };

/** What loadKept() has been asked in this request. (Outside a request, as in a test, nothing is remembered.) */
const keptThisRequest = cache(() => new Map<string, Promise<KeptTrips>>());

async function readKept(user: PlanViewer, now: Date): Promise<KeptTrips> {
  const past = finishedPlans(await listPlans(user, { now }));
  const rows = await readAll(user, past.slice(0, YOUR_SKY_LIMIT));
  const trips: KeptPlan[] = [];
  for (const data of rows) {
    const kept = keptFrom(planViewFrom(data, user, { now }));
    if (kept) trips.push(kept); // nothing was done: there is no picture to keep
  }
  const notShown = Math.max(0, past.length - YOUR_SKY_LIMIT);
  return { trips, total: trips.length + notShown, notShown };
}

export async function loadYourSky(user: Viewer, options: { now: Date; limit?: number }): Promise<YourSkyData> {
  const { now, limit = YOUR_SKY_LIMIT } = options;
  const list = await listPlans(user, { now });
  const past = finishedPlans(list);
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
  // What will be the first: a plan of her own that is under way or coming up. Never the example.
  const coming = list.find((plan) => !plan.isExample && (plan.status === "in_progress" || plan.status === "upcoming")) ?? null;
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

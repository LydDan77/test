import "server-only";

import { notFound } from "next/navigation";
import { findPlanData, listPlans } from "@/features/plans/queries";
import { plansThatCanNeedYou } from "@/features/plans/status";
import type { SessionUser } from "@/lib/auth";
import { ALL_CLEAR_WORDS, type AllClear, type Briefing, type BriefingCategory, type BriefingItem, type PlanBriefing } from "@/lib/intel/briefing-types";
import { gatherBriefing } from "@/lib/intel/gather";
import { RETURN_WINDOW_DAYS } from "@/lib/intel/rules";
import { parcelsHaveGone } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import { diffDays, localDateOf } from "@/lib/time";
import { mutedKinds, readHeadsUpStates } from "./state";

// Heads up, for pages. Each function loads what it needs (the person's plans, their stored
// marks), fetches the live signals those plans need right now, and returns finished items:
// sentences to show as they are, each with its level, its source and at most one button.
//
//   loadHomeHeadsUp(user, { now })           Home: the top few across the person's plans
//   loadHeadsUp(user, { now })               the Heads up page: everything, in three groups
//   loadPlanHeadsUp(user, plan, { now })     one plan's hub: its own items
//
// All three read the database and may wait briefly on outside sources, so call them inside
// <Suspense>, after requireUser(). `now` comes from `await requestNow()`.
//
// They never throw for a source that is down: the list is then built from what did answer, and
// `unavailable` names what did not. When it is not empty, say so on the screen.

type Viewer = Pick<SessionUser, "id" | "units" | "timeStyle" | "militaryStyle">;

export type HeadsUpOptions = {
  /** The request's time: `await requestNow()`. Defaults to the clock. */
  now?: Date;
};

/** The most plans Heads up works through in one read: the ones under way first, then the soonest. */
export const MAX_PLANS = 12;
/** A finished plan stays in Heads up this many days, for what is left to wrap up. */
const WRAP_UP_DAYS = 7;

/** True while a finished plan still has a box on its way home that has not been marked as arrived. */
function hasBoxOnItsWayHome(data: PlanData): boolean {
  return data.bookings.some((booking) => {
    if (booking.details.kind !== "shipment" || booking.status === "cancelled" || booking.status === "not_needed" || booking.status === "done") return false;
    const { direction, parcels } = booking.details;
    return direction === "return" && !(parcelsHaveGone(parcels) && parcels.every((parcel) => parcel.status === "delivered" || parcel.status === "picked_up"));
  });
}

/**
 * The plans Heads up covers:
 *  - the plans whose next thing can "need you" (under way, coming up, not dated yet): the very
 *    selection Home and the tab's badge make, so "Needs you" is one set everywhere;
 *  - plans that ended within the last week, for what is left to wrap up;
 *  - plans that ended within the last two weeks and still have a box on its way home: the
 *    Send ahead rule follows a return shipment for RETURN_WINDOW_DAYS, and a box sent across
 *    the country is due more than a week after the trip.
 * Archived plans have nothing to say.
 */
async function activePlans(user: Viewer, now: Date): Promise<{ plans: PlanData[]; onlyUndated: boolean }> {
  const list = await listPlans(user, { now });
  const current = plansThatCanNeedYou(list);
  const daysSince = (plan: (typeof list)[number]) => {
    const last = plan.endDate ?? plan.startDate;
    return plan.status === "past" && last !== null ? diffDays(last, localDateOf(now, plan.tz)) : null;
  };
  const finished = list.filter((plan) => {
    const days = daysSince(plan);
    return days !== null && days <= Math.max(WRAP_UP_DAYS, RETURN_WINDOW_DAYS);
  });
  const wanted = [...current, ...finished].slice(0, MAX_PLANS);
  const loaded = await Promise.all(wanted.map((plan) => findPlanData(user, plan.id)));
  const plans: PlanData[] = [];
  wanted.forEach((plan, index) => {
    const data = loaded[index];
    if (!data) return;
    const days = daysSince(plan);
    // Past the wrap-up week, a finished plan stays only for a box still on its way home.
    if (days !== null && days > WRAP_UP_DAYS && !hasBoxOnItsWayHome(data)) return;
    plans.push(data);
  });
  return { plans, onlyUndated: current.length > 0 && current.every((plan) => plan.status === "draft") && finished.length === 0 };
}

/**
 * Everything, for the Heads up page.
 *
 *   const briefing = await loadHeadsUp(user, { now });
 *   briefing.sections     // "Needs you", "Good to know", "In the news": always all three, in order.
 *                         // "Needs you" holds each plan's one next thing and nothing else: the
 *                         // same things Home's sentence counts and the tab's badge shows.
 *   briefing.allClear     // set when "Needs you" is empty: its headline, detail and "next look" line
 *   briefing.putAway      // items marked done or dismissed, for an "undo" list
 *   briefing.unavailable  // sources that did not answer; say so when it is not empty
 *   briefing.credits      // credit lines to show with the list (the weather source requires one)
 *
 * Each item carries `key` and `bucket`: put both in the form that calls markHeadsUpDone or
 * dismissHeadsUp.
 */
export async function loadHeadsUp(user: Viewer, options: HeadsUpOptions = {}): Promise<Briefing> {
  const now = options.now ?? new Date();
  const [{ plans, onlyUndated }, states] = await Promise.all([activePlans(user, now), readHeadsUpStates(user.id)]);
  const briefing = await gatherBriefing(user, plans, { now, states });
  // Plans exist, but none has dates yet: say that, rather than "make a plan".
  if (onlyUndated && briefing.allClear) return { ...briefing, allClear: { ...briefing.allClear, detail: ALL_CLEAR_WORDS.noDates } };
  return briefing;
}

/** What Home shows. */
export type HomeHeadsUp = {
  /** The top few across every plan (at most five), most pressing first. Each names its plan in `planTitle`. */
  items: BriefingItem[];
  /** While a plan is under way or starts within a day: the single most pressing item, to show above "Now". Null otherwise. */
  mostUrgent: BriefingItem | null;
  /** How many items are in "Needs you" in all: one per plan with a next thing, the same number as Home's sentence and the tab's badge. */
  needsYouCount: number;
  /** How many open items there are in all, across every group. */
  openCount: number;
  /** Set when nothing needs the person: one calm line, with what will be looked at next. */
  allClear: AllClear | null;
  /** Sources that did not answer, in plain words. */
  unavailable: string[];
  /** Credit lines to show with the list. */
  credits: { text: string; url: string }[];
  /** When the list was worked out (an ISO instant). */
  asOf: string;
};

/**
 * Heads up for Home: the top few across the person's plans.
 *
 *   const headsUp = await loadHomeHeadsUp(user, { now });
 *   headsUp.items.length === 0 ? headsUp.allClear?.detail : headsUp.items.map(…)
 *
 * The caps are already applied (at most five; at most one note; at most two of one kind; at
 * most three from one plan when several have something to say; ordinary headlines never here).
 */
export async function loadHomeHeadsUp(user: Viewer, options: HeadsUpOptions = {}): Promise<HomeHeadsUp> {
  const briefing = await loadHeadsUp(user, options);
  return {
    items: briefing.home,
    mostUrgent: briefing.mostUrgent,
    needsYouCount: briefing.counts.needsYou,
    openCount: briefing.counts.open,
    allClear: briefing.allClear,
    unavailable: briefing.unavailable,
    credits: briefing.credits,
    asOf: briefing.asOf,
  };
}

/** What one plan's hub shows. */
export type PlanHeadsUp = PlanBriefing & {
  /** Items of this plan the person marked done or dismissed, for an "undo" list. */
  putAway: BriefingItem[];
  /** The kinds the person has muted for this plan. */
  muted: BriefingCategory[];
  unavailable: string[];
  credits: { text: string; url: string }[];
  asOf: string;
};

/**
 * Heads up for one plan.
 *
 *   const data = await loadPlanData(user, planId);
 *   const headsUp = await loadPlanHeadsUp(user, data, { now });
 *   headsUp.top          // the hub: its top three
 *   headsUp.items        // every open item of this plan, ranked
 *   headsUp.todayLine    // while the plan is under way: "Today in Orlando: 78° / 61°, light showers."
 *   headsUp.allClear     // set when nothing in this plan needs the person
 *
 * Pass the PlanData the page already loaded, or a plan id. A plan that is not the person's own
 * (or does not exist) ends in the not-found page, as loadPlanData does.
 */
export async function loadPlanHeadsUp(user: Viewer, plan: PlanData | string, options: HeadsUpOptions = {}): Promise<PlanHeadsUp> {
  const now = options.now ?? new Date();
  const data = typeof plan === "string" ? await findPlanData(user, plan) : plan;
  // A PlanData handed in was loaded for somebody: make sure it was this person.
  if (!data || data.plan.ownerId !== user.id) notFound();
  const states = await readHeadsUpStates(user.id);
  const briefing = await gatherBriefing(user, [data], { now, states });
  const mine: PlanBriefing = briefing.plans.find((entry) => entry.planId === data.plan.id) ?? {
    planId: data.plan.id,
    planTitle: data.plan.title,
    items: [],
    top: [],
    todayLine: null,
    // A plan that is archived or cannot be read has nothing to say.
    allClear: { headline: ALL_CLEAR_WORDS.headline, detail: ALL_CLEAR_WORDS.nothing, next: null },
  };
  return {
    ...mine,
    putAway: briefing.putAway.filter((item) => item.planId === data.plan.id),
    muted: mutedKinds(states, data.plan.id),
    unavailable: briefing.unavailable,
    credits: briefing.credits,
    asOf: briefing.asOf,
  };
}

import "server-only";

import { notFound, unstable_rethrow } from "next/navigation";
import { findPlanData, listPlans } from "@/features/plans/queries";
import { plansThatCanNeedYou, planStatus } from "@/features/plans/status";
import type { PlanViewer } from "@/features/plans/view";
import { keptNote } from "@/features/sky/keep";
import type { SessionUser } from "@/lib/auth";
import type { PlaceRef } from "@/lib/domain";
import { ALL_CLEAR_WORDS, BRIEFING_CATEGORIES, parseMuteKey, type AllClear, type Briefing, type BriefingCategory, type BriefingItem, type BriefingStateInput, type PlanBriefing } from "@/lib/intel/briefing-types";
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
//   loadHeadsUp(user, { now })               everything, in three groups
//   loadHeadsUpPage(user, { now })           the Heads up page: the same, with what the screen needs
//                                            beside it (what is muted, each plan's place), the notes
//                                            of the week after a trip, and never a throw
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
  return (await gather(user, options.now ?? new Date())).briefing;
}

/** The plans, the person's marks and the list worked out from them: one read, for loadHeadsUp and loadHeadsUpPage. */
async function gather(user: Viewer, now: Date): Promise<{ briefing: Briefing; plans: PlanData[]; states: BriefingStateInput[] }> {
  const [{ plans, onlyUndated }, states] = await Promise.all([activePlans(user, now), readHeadsUpStates(user.id)]);
  const briefing = await gatherBriefing(user, plans, { now, states });
  // Plans exist, but none has dates yet: say that, rather than "make a plan".
  if (onlyUndated && briefing.allClear) return { briefing: { ...briefing, allClear: { ...briefing.allClear, detail: ALL_CLEAR_WORDS.noDates } }, plans, states };
  return { briefing, plans, states };
}

// --- the Heads up page ----------------------------------------------------------------------------

/** A kind of note the person has stopped for one plan. */
export type MutedKind = { planId: string; planTitle: string; category: BriefingCategory };

/** What the Heads up page shows: the list, and the few things the screen needs beside it. */
export type HeadsUpPage = Briefing & {
  /**
   * True when Heads up could not be worked out at all: the groups are empty and `allClear` is
   * null. Say "Heads up is not available right now", never "All clear".
   */
  failed: boolean;
  /** The kinds she has stopped, plan by plan, for the list of what was put away. */
  muted: MutedKind[];
  /** Each plan in the list by id: its place and first day, for the small sky that leads a note about a place. */
  places: Record<string, { destination: PlaceRef | null; startDate: string | null }>;
};

/**
 * Everything the Heads up page shows. It is loadHeadsUp() with three additions:
 *
 *  - the week after a trip, its "kept" note joins "Good to know" ("Christmas is in your sky.",
 *    from @/features/sky/keep): it is put away, brought back and muted like any other note
 *    (its key begins with the plan's id, so the same actions take it);
 *  - `muted` and `places`, which the screen needs and the list does not hold;
 *  - it never throws: if the whole thing fails, `failed` is true and the list is empty.
 *
 *   const headsUp = await loadHeadsUpPage(user, { now });
 *   if (headsUp.failed) …                       // "Heads up is not available right now"
 *   headsUp.sections, headsUp.putAway, headsUp.muted, headsUp.unavailable, headsUp.credits
 */
export async function loadHeadsUpPage(user: PlanViewer, options: HeadsUpOptions = {}): Promise<HeadsUpPage> {
  const now = options.now ?? new Date();
  try {
    const { briefing, plans, states } = await gather(user, now);
    const titles = new Map(plans.map((data) => [data.plan.id, data.plan.title]));
    const mutes = states.map((row) => parseMuteKey(row.itemKey)).filter((mute): mute is NonNullable<typeof mute> => mute !== null);
    const muted: MutedKind[] = [];
    for (const data of plans) {
      for (const category of BRIEFING_CATEGORIES) {
        if (mutes.some((mute) => mute.planId === data.plan.id && mute.category === category)) muted.push({ planId: data.plan.id, planTitle: data.plan.title, category });
      }
    }

    // The week after a trip: it is in her sky, and its picture can be sent.
    const stored = new Map(states.map((row) => [row.itemKey, row]));
    const open: BriefingItem[] = [];
    const away: BriefingItem[] = [];
    // Loaded here, not at the top: the plan view itself imports this file (for loadPlanHeadsUp),
    // and two files that import each other at the top cannot be replaced one at a time in a test.
    const { planViewFrom } = await import("@/features/plans/view");
    for (const data of plans) {
      // Only a plan that is over keeps anything: the others need no view worked out for this.
      if (planStatus(data.plan, now) !== "past") continue;
      let note: BriefingItem | null = null;
      try {
        note = keptNote(planViewFrom(data, user, { now }), now);
      } catch (error) {
        // One plan that cannot be read must not take the list down with it.
        console.error("[heads-up] could not work out what a plan kept:", error instanceof Error ? error.message : error);
      }
      if (!note || !titles.has(note.planId)) continue;
      if (muted.some((mute) => mute.planId === note.planId && mute.category === note.category)) continue;
      const mark = stored.get(note.key);
      if (mark) away.push({ ...note, state: mark.state });
      else open.push(note);
    }

    const sections = briefing.sections.map((section) => {
      if (section.key !== "good_to_know" || open.length === 0) return section;
      // Good news goes first among the things that are only good to know; anything more serious stays above it.
      const serious = section.items.filter((item) => item.severity !== "info");
      const rest = section.items.filter((item) => item.severity === "info");
      const items = [...serious, ...open, ...rest];
      return { ...section, items, showFirst: items.length };
    });

    return {
      ...briefing,
      sections,
      putAway: [...away, ...briefing.putAway],
      counts: { ...briefing.counts, open: briefing.counts.open + open.length },
      failed: false,
      muted,
      places: Object.fromEntries(plans.map((data) => [data.plan.id, { destination: data.plan.destination, startDate: data.plan.startDate }])),
    };
  } catch (error) {
    // redirect() and notFound() travel as errors: let those through.
    unstable_rethrow(error);
    console.error("[heads-up] Heads up could not be worked out:", error instanceof Error ? error.message : error);
    return {
      asOf: now.toISOString(),
      sections: [],
      home: [],
      plans: [],
      mostUrgent: null,
      putAway: [],
      counts: { open: 0, needsYou: 0 },
      // Not "All clear": nothing was looked at.
      allClear: null,
      unavailable: ["Heads up"],
      credits: [],
      failed: true,
      muted: [],
      places: {},
    };
  }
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

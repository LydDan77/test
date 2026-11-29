// What a plan's dates say about it. Pure: no database, no clock of its own (pass `now`).
// Safe to import anywhere, client components included.

import type { Plan } from "@/db/schema";
import type { PlanStatus } from "@/lib/domain";
import { diffDays, localDateOf, type InstantInput } from "@/lib/time";

type Dated = Pick<Plan, "startDate" | "endDate" | "archivedAt" | "tz"> & Partial<Pick<Plan, "isExample">>;

/**
 * True once the example plan's first day has arrived, at its own place. From then on it is
 * put away by itself (decision 1): a made-up trip is never under way, never Travel day, never
 * finished and never kept in Your sky. Always false for a plan of her own.
 */
export function exampleHasBegun(plan: Pick<Plan, "startDate" | "tz"> & Partial<Pick<Plan, "isExample">>, now: InstantInput): boolean {
  return plan.isExample === true && plan.startDate !== null && localDateOf(now, plan.tz) >= plan.startDate;
}

/**
 * A plan's status, which is never stored:
 *  - "archived"     put away by the person, whatever its dates; and the example plan from its
 *                   first day on (see exampleHasBegun);
 *  - "draft"        no dates yet;
 *  - "upcoming"     the first day is still ahead;
 *  - "in_progress"  today is one of its days;
 *  - "past"         the last day is behind.
 * "Today" is today at the plan's place (plan.tz), so a plan in Tokyo starts when it is that
 * morning in Tokyo.
 */
export function planStatus(plan: Dated, now: InstantInput): PlanStatus {
  if (plan.archivedAt) return "archived";
  if (!plan.startDate) return "draft";
  const today = localDateOf(now, plan.tz);
  if (today < plan.startDate) return "upcoming";
  if (plan.isExample) return "archived";
  return today <= (plan.endDate ?? plan.startDate) ? "in_progress" : "past";
}

/**
 * Whole days from today, at the plan's place, until its first day: 23 for "23 days to go",
 * 0 on the day, negative once it has begun. Null for a plan without dates.
 */
export function daysToGo(plan: Pick<Plan, "startDate" | "tz">, now: InstantInput): number | null {
  return plan.startDate ? diffDays(localDateOf(now, plan.tz), plan.startDate) : null;
}

/**
 * How many people a plan is for. The new-plan flow asks for a count before any names, so until
 * more people have been added than that, the count the person gave is the better number.
 */
export function headcount(plan: Pick<Plan, "expectedPeople">, peopleAdded: number): number {
  return Math.max(plan.expectedPeople, peopleAdded);
}

/** The most plans whose next thing "needs you" at once: the ones Home reads in full. */
export const NEEDS_YOU_PLAN_LIMIT = 8;

/**
 * The plans whose one next thing "needs you": under way, coming up or not dated yet, in list
 * order, at most NEEDS_YOU_PLAN_LIMIT. Home's sentence, the badge on the Heads up tab and the
 * "Needs you" group of the Heads up page all start from this one selection (DESIGN.md
 * section 1), so they cannot count different plans. A finished or archived plan needs nothing.
 */
export function plansThatCanNeedYou<T extends { status: PlanStatus; isExample?: boolean }>(list: readonly T[]): T[] {
  const live = list.filter((plan) => plan.status === "in_progress" || plan.status === "upcoming" || plan.status === "draft");
  // Her own plans first: the made-up example never takes a place from one of them (decision 1).
  return [...live.filter((plan) => !plan.isExample), ...live.filter((plan) => plan.isExample)].slice(0, NEEDS_YOU_PLAN_LIMIT);
}

/** Lists show plans in this order: happening now, coming up, drafts, finished, put away. */
export const PLAN_STATUS_ORDER: Record<PlanStatus, number> = {
  in_progress: 0,
  upcoming: 1,
  draft: 2,
  past: 3,
  archived: 4,
};

/** What each status is called on a plan row. */
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  draft: "Draft",
  upcoming: "Coming up",
  in_progress: "Happening now",
  past: "Finished",
  archived: "Archived",
};

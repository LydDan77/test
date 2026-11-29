import "server-only";

import { loadPlanView } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";
import { scheduleModel, type ScheduleModel, type ScheduleView } from "./model";

// What every screen of Schedule starts from: the person, the moment, and the plan's view with
// its schedule (the days, the stops, the gaps and conflicts), from one load.

export type ScheduleScreen = {
  user: Awaited<ReturnType<typeof requireUser>>;
  now: Date;
  view: ScheduleView;
  model: ScheduleModel;
};

/**
 * Loads Schedule for one plan. Signed out: to sign-in, and back to `path` afterwards. Not her
 * plan, or not there: the not-found page. Call it inside <Suspense>.
 */
export async function loadSchedule(planId: string, path: string): Promise<ScheduleScreen> {
  const user = await requireUser(path);
  const now = await requestNow();
  const view = await loadPlanView(user, planId, { now, include: ["schedule"] });
  return { user, now, view, model: scheduleModel(view) };
}

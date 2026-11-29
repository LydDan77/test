import "server-only";

import { loadPlanView } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";
import { moneyModel, type MoneyModel, type MoneyView } from "./model";

// What every screen of Money starts from: the person, the moment, and the plan's view with its
// money (the totals, the balances, the payments that settle up), from one load.

export type MoneyScreen = {
  user: Awaited<ReturnType<typeof requireUser>>;
  now: Date;
  view: MoneyView;
  model: MoneyModel;
};

/**
 * Loads Money for one plan. Signed out: to sign-in, and back to `path` afterwards. Not her
 * plan, or not there: the not-found page. Call it inside <Suspense>.
 */
export async function loadMoney(planId: string, path: string): Promise<MoneyScreen> {
  const user = await requireUser(path);
  const now = await requestNow();
  const view = await loadPlanView(user, planId, { now, include: ["money"] });
  return { user, now, view, model: moneyModel(view) };
}

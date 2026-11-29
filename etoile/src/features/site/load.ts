import "server-only";

import { requestOrigin } from "@/features/people/load";
import { loadPlanView } from "@/features/plans/view";
import type { PlanSharePage, PlanView } from "@/features/plans/view-types";
import { requireUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";
import { siteRoutes, type SiteRoutes } from "./routes";

// What every screen of the Share page tool starts from: the person, the moment, the plan's view
// with its page (one load), this site's own address for writing a whole link, and the tool's
// addresses.

export type SiteTool = {
  user: Awaited<ReturnType<typeof requireUser>>;
  now: Date;
  view: PlanView<"sharePage">;
  /** The plan's page. Every plan is made with one; a plan without is shown the way to make one. */
  page: PlanSharePage | null;
  /** "https://etoile.app" or "http://localhost:3000": to write a link out whole. */
  origin: string;
  routes: SiteRoutes;
};

/**
 * Loads the Share page tool for one plan. Signed out: to sign-in, and back to `path`
 * afterwards. Not her plan, or not there: the not-found page. Call it inside <Suspense>.
 */
export async function loadSiteTool(planId: string, path: string): Promise<SiteTool> {
  const user = await requireUser(path);
  const now = await requestNow();
  const [view, origin] = await Promise.all([loadPlanView(user, planId, { now, include: ["sharePage"] }), requestOrigin()]);
  return { user, now, view, page: view.sharePage, origin, routes: siteRoutes(view.plan.id) };
}

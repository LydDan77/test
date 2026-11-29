import "server-only";

import { loadPlanView } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { requestOrigin } from "@/lib/guest";
import { requestNow } from "@/lib/request";
import { peopleModel, type PeopleModel, type PeopleView } from "./model";

// What every screen of Who's coming starts from: the person, the moment, the plan's view (the
// hub, the people and the share page's state, from one load) and this site's own address, for
// writing a household's whole link into the words to send.

// This site's own address lives with the rest of what a share page needs (decision 14): it is
// re-exported here because older imports of this feature read it from this file.
export { requestOrigin };

export type PeopleScreen = {
  user: Awaited<ReturnType<typeof requireUser>>;
  now: Date;
  view: PeopleView;
  model: PeopleModel;
  origin: string;
};

/**
 * Loads Who's coming for one plan. Signed out: to sign-in, and back to `path` afterwards. Not
 * her plan, or not there: the not-found page. Call it inside <Suspense>.
 */
export async function loadPeople(planId: string, path: string): Promise<PeopleScreen> {
  const user = await requireUser(path);
  const now = await requestNow();
  const [view, origin] = await Promise.all([loadPlanView(user, planId, { now, include: ["people", "sharePage"] }), requestOrigin()]);
  return { user, now, view, model: peopleModel(view), origin };
}

import "server-only";

import { headers } from "next/headers";
import { loadPlanView } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { requestNow } from "@/lib/request";
import { peopleModel, type PeopleModel, type PeopleView } from "./model";

// What every screen of Who's coming starts from: the person, the moment, the plan's view (the
// hub, the people and the share page's state, from one load) and this site's own address, for
// writing a household's whole link into the words to send.

/**
 * This site's address as the browser asked for it: "https://etoile.app", "http://localhost:3000".
 * Only used to show the organizer her own links. A host that does not look like one falls back
 * to the public address.
 */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return `https://${BRAND.domain}`;
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const sent = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim();
  const proto = sent === "http" || sent === "https" ? sent : local ? "http" : "https";
  return `${proto}://${host}`;
}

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

import "server-only";

// What is kept in Your sky: every trip that is over, as its constellation with everything lit.
//
//   const kept = await loadKeptTrips(user, { now, limit: 6 });
//   kept.total            // how many trips are in her sky
//   kept.trips            // the newest `limit` of them, newest first, ready for <YourSkyStrip> and <YourSky>
//
// A plan that had a guest list (a family get-together) is kept as its people: one star for
// everyone who came, and its line may count them ("Nine of us"). A trip of her own is kept as
// its things, and never counts or names anybody. Nothing is ever kept hollow: a thing never
// finished, or a guest who could not come, is left out (DESIGN.md section 1, "What is kept").
//
// Each kept trip is read in full, so keep `limit` small where only the strip is shown.

import type { Route } from "next";
import { findPlanData, listPlans } from "@/features/plans/queries";
import { planViewFrom, type PlanViewer } from "@/features/plans/view";
import { countWord, planPeopleStars, seedFromId, type ConstellationStar } from "@/lib/constellation";

export type KeptPlan = {
  id: string;
  /** The trip, opened again. */
  href: Route;
  name: string;
  /** "July 2026" */
  when: string;
  /** "Six of us": only for a get-together. */
  who?: string;
  year?: number;
  /** "Orlando, Florida · Dec 19–27, 2026" */
  where: string;
  seed: number;
  /** Only what was lit. */
  stars: ConstellationStar[];
  /** True for a plan that is kept as its people. */
  gathering: boolean;
};

const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export async function loadKeptTrips(user: PlanViewer, options: { now: Date; limit?: number }): Promise<{ trips: KeptPlan[]; total: number }> {
  const { now, limit = 6 } = options;
  const past = (await listPlans(user, { now }))
    .filter((plan) => plan.status === "past")
    .sort((a, b) => (b.endDate ?? b.startDate ?? "").localeCompare(a.endDate ?? a.startDate ?? ""));
  const rows = await Promise.all(past.slice(0, limit).map((plan) => findPlanData(user, plan.id)));
  const trips: KeptPlan[] = [];
  for (const data of rows) {
    if (!data) continue;
    const view = planViewFrom(data, user, { now });
    const seed = seedFromId(data.plan.id);
    const gathering = data.plan.template === "family_event";
    const people = gathering ? planPeopleStars({ seed, people: data.people }) : null;
    const stars = (people ? people.stars : view.figure.stars).filter((star) => star.state === "lit").map(({ id, name, mag }) => ({ id, name, mag, state: "lit" as const }));
    if (stars.length === 0) continue; // nothing was ever lit: there is no picture to keep
    const first = view.plan.startDate ?? view.plan.endDate;
    const year = first ? Number(first.slice(0, 4)) : undefined;
    trips.push({
      id: data.plan.id,
      href: view.plan.href as Route,
      name: view.plan.title,
      when: first ? MONTH.format(new Date(`${first}T00:00:00Z`)) : "",
      who: people && people.coming > 1 ? `${countWord(people.coming)} of us` : undefined,
      year,
      where: [view.plan.placeText, view.plan.datesText && year ? `${view.plan.datesText}, ${year}` : view.plan.datesText].filter(Boolean).join(" · "),
      seed,
      stars,
      gathering,
    });
  }
  return { trips, total: past.length };
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { TRIP_PAGE, TRIP_PARTS, Trip, TripLoading } from "@/features/plans/trip";
import { loadPlanView } from "@/features/plans/view";
import { litStar } from "@/features/plans/words";
import { requireUser } from "@/lib/auth";
import { requestOrigin } from "@/lib/guest";
import { requestNow } from "@/lib/request";

// The name while the trip loads, and when it cannot be found. Once it is loaded the screen
// names the tab after the trip itself (<TabTitle> in src/features/plans/trip.tsx).
export const metadata: Metadata = { title: "Trip" };

// A trip (DESIGN.md section 10; drawn in 2-trip.png and 8-work-trip.png): the cover, then on
// paper over it what is left, all ten tools, who's coming, this trip's Heads up and its page.
// The screen itself is src/features/plans/trip.tsx; this file only loads the one plan view.
//
//   /plans/<id>             the trip
//   /plans/<id>?lit=car     she has just come back from booking the car: that star blooms on
//                           the cover and its tile's gold edge fades (decision 5)

export default function TripPage({ params, searchParams }: PageProps<"/plans/[planId]">) {
  return (
    <Page bar={false} bleed className={TRIP_PAGE}>
      <Suspense fallback={<TripLoading />}>
        <Loaded params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function Loaded({ params, searchParams }: Pick<PageProps<"/plans/[planId]">, "params" | "searchParams">) {
  const [{ planId }, query] = await Promise.all([params, searchParams]);
  const user = await requireUser(`/plans/${planId}`);
  const now = await requestNow();
  // Not theirs, or not there: the not-found page (./not-found.tsx).
  const view = await loadPlanView(user, planId, { now, include: TRIP_PARTS });
  return <Trip user={user} view={view} lit={litStar(query.lit)} origin={await requestOrigin()} />;
}

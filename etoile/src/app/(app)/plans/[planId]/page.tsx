import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { TRIP_PARTS, Trip, TripLoading } from "@/features/plans/trip";
import { loadPlanView } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";

export const metadata: Metadata = { title: "Trip" };

// A trip (DESIGN.md section 10; drawn in 2-trip.png and 8-work-trip.png): the cover, then on
// paper over it what is left, all ten tools, who's coming, this trip's Heads up and its page.
// The screen itself is src/features/plans/trip.tsx; this file only loads the one plan view.

export default function TripPage({ params }: PageProps<"/plans/[planId]">) {
  return (
    <Page bar={false} bleed>
      <Suspense fallback={<TripLoading />}>
        <Loaded params={params} />
      </Suspense>
    </Page>
  );
}

async function Loaded({ params }: Pick<PageProps<"/plans/[planId]">, "params">) {
  const { planId } = await params;
  const user = await requireUser(`/plans/${planId}`);
  const now = await requestNow();
  // Not theirs, or not there: the not-found page (./not-found.tsx).
  const view = await loadPlanView(user, planId, { now, include: TRIP_PARTS });
  return <Trip user={user} view={view} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { Trip, TripLoading } from "@/features/plans/trip";
import { requestNow } from "@/lib/request";
import { TRIP_STATES, sampleTrip, type TripState } from "../samples";

export const metadata: Metadata = { title: "The kit: a trip, in each state" };

// /dev/kit/plans/trip?state=…: a trip's own screen (src/features/plans/trip.tsx) with a sample
// plan in each state it has to read well in, to hold against 2-trip.png, 8-work-trip.png and
// states.png. The states are listed at /dev/kit/plans. Its buttons act on a plan that does not
// exist, so pressing one ends in "not found". Not served in production.

export default function KitTripPage({ searchParams }: PageProps<"/dev/kit/plans/trip">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Page bar={false} bleed>
      <Suspense fallback={<TripLoading />}>
        <Sample searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function Sample({ searchParams }: Pick<PageProps<"/dev/kit/plans/trip">, "searchParams">) {
  const { state } = await searchParams;
  const asked = typeof state === "string" && state in TRIP_STATES ? (state as TripState) : "example";
  const { user, view } = sampleTrip(asked, await requestNow());
  return <Trip user={user} view={view} />;
}

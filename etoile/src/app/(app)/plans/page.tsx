import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { Trips, TripsAway, TripsLoading } from "@/features/plans/trips";
import { requireUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";

export const metadata: Metadata = { title: "Trips" };

// Trips (DESIGN.md section 10): her plans, soonest first, then Your sky. With `?show=away`, the
// trips that are finished or were put away. The screens are in src/features/plans/trips.tsx.

export default function TripsPage({ searchParams }: PageProps<"/plans">) {
  return (
    <Page>
      <Suspense fallback={<TripsLoading />}>
        <Loaded searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function Loaded({ searchParams }: Pick<PageProps<"/plans">, "searchParams">) {
  const { show } = await searchParams;
  const user = await requireUser(show === "away" ? "/plans?show=away" : "/plans");
  const now = await requestNow();
  return show === "away" ? <TripsAway user={user} now={now} /> : <Trips user={user} now={now} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { HouseholdScreen } from "@/features/people/household-screen";
import { loadPeople } from "@/features/people/load";
import { PeopleLoading } from "@/features/people/parts";

export const metadata: Metadata = { title: "Who’s coming" };

// One household (or group, or team): its people, its private link, and how it arrives.

export default function HouseholdPage({ params }: PageProps<"/plans/[planId]/people/household/[partyId]">) {
  return (
    <Suspense fallback={<PeopleLoading label="Loading" />}>
      <Household params={params} />
    </Suspense>
  );
}

async function Household({ params }: Pick<PageProps<"/plans/[planId]/people/household/[partyId]">, "params">) {
  const { planId, partyId } = await params;
  const screen = await loadPeople(planId, `/plans/${planId}/people/household/${partyId}`);
  return <HouseholdScreen screen={screen} partyId={partyId} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { loadPeople } from "@/features/people/load";
import { PeopleLoading } from "@/features/people/parts";
import { PersonScreen } from "@/features/people/person-screen";

export const metadata: Metadata = { title: "Who’s coming" };

// One person: what is known, their reply, their travel, the organizer's private note.

export default function PersonPage({ params }: PageProps<"/plans/[planId]/people/[personId]">) {
  return (
    <Suspense fallback={<PeopleLoading label="Loading" />}>
      <OnePerson params={params} />
    </Suspense>
  );
}

async function OnePerson({ params }: Pick<PageProps<"/plans/[planId]/people/[personId]">, "params">) {
  const { planId, personId } = await params;
  const screen = await loadPeople(planId, `/plans/${planId}/people/${personId}`);
  return <PersonScreen screen={screen} personId={personId} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { PeopleListScreen } from "@/features/people/list-screen";
import { loadPeople } from "@/features/people/load";
import { PeopleLoading } from "@/features/people/parts";

export const metadata: Metadata = { title: "Who’s coming" };

// Who's coming: the people of a plan, their replies and how everyone arrives. The shell is
// static; everything that reads the address, the session or the plan streams in below.

export default function PeoplePage({ params }: PageProps<"/plans/[planId]/people">) {
  return (
    <Suspense fallback={<PeopleLoading cards={3} layout="list" />}>
      <People params={params} />
    </Suspense>
  );
}

async function People({ params }: Pick<PageProps<"/plans/[planId]/people">, "params">) {
  const { planId } = await params;
  const screen = await loadPeople(planId, `/plans/${planId}/people`);
  return <PeopleListScreen screen={screen} />;
}

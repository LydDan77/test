import type { Metadata } from "next";
import { Suspense } from "react";
import { AddPeopleScreen } from "@/features/people/add-screen";
import { loadPeople } from "@/features/people/load";
import { PeopleLoading } from "@/features/people/parts";

export const metadata: Metadata = { title: "Add people" };

// Add people: "Who are you inviting?", a household at a time. `?party=<id>` adds to a
// household that is already there.

export default function AddPeoplePage({ params, searchParams }: PageProps<"/plans/[planId]/people/add">) {
  return (
    <Suspense fallback={<PeopleLoading label="Loading" />}>
      <Add params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Add({ params, searchParams }: Pick<PageProps<"/plans/[planId]/people/add">, "params" | "searchParams">) {
  const [{ planId }, query] = await Promise.all([params, searchParams]);
  const party = typeof query.party === "string" && query.party ? query.party : undefined;
  const screen = await loadPeople(planId, `/plans/${planId}/people/add${party ? `?party=${party}` : ""}`);
  return <AddPeopleScreen screen={screen} partyId={party} />;
}

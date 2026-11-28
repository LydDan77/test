import type { Metadata } from "next";
import { Suspense } from "react";
import { ArriveScreen } from "@/features/people/arrive-screen";
import { loadPeople } from "@/features/people/load";
import { PeopleLoading } from "@/features/people/parts";

export const metadata: Metadata = { title: "How they arrive" };

// How one household arrives; with `?way=home`, how it goes home.

export default function ArrivePage({ params, searchParams }: PageProps<"/plans/[planId]/people/arrive/[partyId]">) {
  return (
    <Suspense fallback={<PeopleLoading label="Loading" cards={1} />}>
      <Arrive params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Arrive({ params, searchParams }: Pick<PageProps<"/plans/[planId]/people/arrive/[partyId]">, "params" | "searchParams">) {
  const [{ planId, partyId }, query] = await Promise.all([params, searchParams]);
  const home = query.way === "home";
  const screen = await loadPeople(planId, `/plans/${planId}/people/arrive/${partyId}${home ? "?way=home" : ""}`);
  return <ArriveScreen screen={screen} partyId={partyId} way={home ? "home" : "there"} />;
}

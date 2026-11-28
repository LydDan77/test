import type { Metadata } from "next";
import { Suspense } from "react";
import { loadPeople } from "@/features/people/load";
import { PeopleLoading } from "@/features/people/parts";
import { SendPageScreen } from "@/features/people/send-screen";

export const metadata: Metadata = { title: "Send the page" };

// Send the page: each household's own link, with the words to send already written.

export default function SendPage({ params }: PageProps<"/plans/[planId]/people/send">) {
  return (
    <Suspense fallback={<PeopleLoading label="Loading the links" />}>
      <Send params={params} />
    </Suspense>
  );
}

async function Send({ params }: Pick<PageProps<"/plans/[planId]/people/send">, "params">) {
  const { planId } = await params;
  const screen = await loadPeople(planId, `/plans/${planId}/people/send`);
  return <SendPageScreen screen={screen} />;
}

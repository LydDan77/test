import type { Metadata } from "next";
import { Suspense } from "react";
import { AddCostScreen } from "@/features/money/add-screen";
import { loadMoney } from "@/features/money/load";
import { MoneyLoading } from "@/features/money/parts";

export const metadata: Metadata = { title: "Add a cost" };

// Add a cost: "Add a cost", then with `?step=2` "Split it". The form keeps what was typed
// between the two, so the step is read in the browser, not here. With `?booking=<id>` it is
// the price of something booked, to share another way than the one Money proposed.

export default function AddCostPage({ params, searchParams }: PageProps<"/plans/[planId]/money/add">) {
  return (
    <Suspense fallback={<MoneyLoading label="Loading" />}>
      <Add params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Add({ params, searchParams }: Pick<PageProps<"/plans/[planId]/money/add">, "params" | "searchParams">) {
  const { planId } = await params;
  // `booking`: the price of something booked, with its answers filled in. Anything that is not
  // a booking of this plan with a price still to add is simply a new cost.
  const { booking } = await searchParams;
  const screen = await loadMoney(planId, `/plans/${planId}/money/add`);
  return <AddCostScreen screen={screen} bookingId={typeof booking === "string" ? booking : undefined} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { AddCostScreen } from "@/features/money/add-screen";
import { loadMoney } from "@/features/money/load";
import { MoneyLoading } from "@/features/money/parts";

export const metadata: Metadata = { title: "Add a cost" };

// Add a cost: "Add a cost", then with `?step=2` "Split it". The form keeps what was typed
// between the two, so the step is read in the browser, not here.

export default function AddCostPage({ params }: PageProps<"/plans/[planId]/money/add">) {
  return (
    <Suspense fallback={<MoneyLoading label="Loading" />}>
      <Add params={params} />
    </Suspense>
  );
}

async function Add({ params }: Pick<PageProps<"/plans/[planId]/money/add">, "params">) {
  const { planId } = await params;
  const screen = await loadMoney(planId, `/plans/${planId}/money/add`);
  return <AddCostScreen screen={screen} />;
}

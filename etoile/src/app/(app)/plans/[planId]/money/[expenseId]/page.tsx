import type { Metadata } from "next";
import { Suspense } from "react";
import { CostScreen } from "@/features/money/cost-screen";
import { loadMoney } from "@/features/money/load";
import { MoneyLoading } from "@/features/money/parts";

export const metadata: Metadata = { title: "Change a cost" };

// One cost: change it (its split included), or remove it.

export default function CostPage({ params }: PageProps<"/plans/[planId]/money/[expenseId]">) {
  return (
    <Suspense fallback={<MoneyLoading label="Loading" />}>
      <Cost params={params} />
    </Suspense>
  );
}

async function Cost({ params }: Pick<PageProps<"/plans/[planId]/money/[expenseId]">, "params">) {
  const { planId, expenseId } = await params;
  const screen = await loadMoney(planId, `/plans/${planId}/money/${expenseId}`);
  return <CostScreen screen={screen} expenseId={expenseId} />;
}

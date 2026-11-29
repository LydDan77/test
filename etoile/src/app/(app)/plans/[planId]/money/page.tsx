import type { Metadata } from "next";
import { Suspense } from "react";
import { loadMoney } from "@/features/money/load";
import { MoneyLoading } from "@/features/money/parts";
import { MoneyScreen } from "@/features/money/screen";

export const metadata: Metadata = { title: "Money" };

// Money: what it cost, who paid, who owes whom. The shell is static; everything that reads the
// address, the session or the plan streams in below.

export default function MoneyPage({ params }: PageProps<"/plans/[planId]/money">) {
  return (
    <Suspense fallback={<MoneyLoading cards={3} layout="list" />}>
      <Money params={params} />
    </Suspense>
  );
}

async function Money({ params }: Pick<PageProps<"/plans/[planId]/money">, "params">) {
  const { planId } = await params;
  const screen = await loadMoney(planId, `/plans/${planId}/money`);
  return <MoneyScreen screen={screen} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { loadMoney } from "@/features/money/load";
import { MoneyLoading } from "@/features/money/parts";
import { ProjectCodeScreen } from "@/features/money/project-code-screen";

export const metadata: Metadata = { title: "Project code" };

// At work: the plan's project code, typed once. It goes on every expense and into the file.

export default function ProjectCodePage({ params }: PageProps<"/plans/[planId]/money/project-code">) {
  return (
    <Suspense fallback={<MoneyLoading label="Loading" cards={1} />}>
      <ProjectCode params={params} />
    </Suspense>
  );
}

async function ProjectCode({ params }: Pick<PageProps<"/plans/[planId]/money/project-code">, "params">) {
  const { planId } = await params;
  const screen = await loadMoney(planId, `/plans/${planId}/money/project-code`);
  return <ProjectCodeScreen screen={screen} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { WordsScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "Your words" };

// Share page: What she writes herself: a welcome, a pinned note, a line over the bring list.

export default function Page({ params }: PageProps<"/plans/[planId]/[tool]/words">) {
  return (
    <Suspense fallback={<SiteLoading />}>
      <Screen params={params} />
    </Suspense>
  );
}

async function Screen({ params }: Pick<PageProps<"/plans/[planId]/[tool]/words">, "params">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/words`);
  return <WordsScreen tool={tool} />;
}

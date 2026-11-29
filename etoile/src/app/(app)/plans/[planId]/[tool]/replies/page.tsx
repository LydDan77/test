import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { RepliesScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "When they reply" };

// Share page: What guests are asked when they reply, and the reply-by day.

export default function Page({ params }: PageProps<"/plans/[planId]/[tool]/replies">) {
  return (
    <Suspense fallback={<SiteLoading />}>
      <Screen params={params} />
    </Suspense>
  );
}

async function Screen({ params }: Pick<PageProps<"/plans/[planId]/[tool]/replies">, "params">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/replies`);
  return <RepliesScreen tool={tool} />;
}

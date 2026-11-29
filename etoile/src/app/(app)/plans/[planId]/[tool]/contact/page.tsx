import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { ContactScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "Who to ask" };

// Share page: Who guests should ask, at the foot of the page.

export default function Page({ params }: PageProps<"/plans/[planId]/[tool]/contact">) {
  return (
    <Suspense fallback={<SiteLoading />}>
      <Screen params={params} />
    </Suspense>
  );
}

async function Screen({ params }: Pick<PageProps<"/plans/[planId]/[tool]/contact">, "params">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/contact`);
  return <ContactScreen tool={tool} />;
}

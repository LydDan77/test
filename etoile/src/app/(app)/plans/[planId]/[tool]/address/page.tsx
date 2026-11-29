import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { AddressScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "The page’s address" };

// Share page: The page’s address, checked as she types.

export default function Page({ params }: PageProps<"/plans/[planId]/[tool]/address">) {
  return (
    <Suspense fallback={<SiteLoading />}>
      <Screen params={params} />
    </Suspense>
  );
}

async function Screen({ params }: Pick<PageProps<"/plans/[planId]/[tool]/address">, "params">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/address`);
  return <AddressScreen tool={tool} />;
}

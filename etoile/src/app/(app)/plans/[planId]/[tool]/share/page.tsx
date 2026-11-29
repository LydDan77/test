import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { ShareScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "Share the page" };

// Share page, step 3: the address to copy or share, a QR code, each household's own link, and
// taking the page down.

export default function ShareThePage({ params }: PageProps<"/plans/[planId]/[tool]/share">) {
  return (
    <Suspense fallback={<SiteLoading label="Loading the links" />}>
      <Sharing params={params} />
    </Suspense>
  );
}

async function Sharing({ params }: Pick<PageProps<"/plans/[planId]/[tool]/share">, "params">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/share`);
  return <ShareScreen tool={tool} />;
}

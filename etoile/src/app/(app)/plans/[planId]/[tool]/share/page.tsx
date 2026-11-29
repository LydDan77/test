import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { ShareScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "Share the page" };

// Share page, step 3: the address to copy or share, a QR code, each household's own link, and
// taking the page down.

export default function ShareThePage({ params, searchParams }: PageProps<"/plans/[planId]/[tool]/share">) {
  return (
    <Suspense fallback={<SiteLoading label="Loading the links" />}>
      <Sharing params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Sharing({ params, searchParams }: Pick<PageProps<"/plans/[planId]/[tool]/share">, "params" | "searchParams">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/share`);
  // "?up=1": she arrived from "Put the page up", so the page's star is seen coming on.
  return <ShareScreen tool={tool} justUp={(await searchParams).up === "1"} />;
}

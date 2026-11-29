import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { PasscodeScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "Passcode" };

// Share page: Whether the page asks for a passcode.

export default function Page({ params }: PageProps<"/plans/[planId]/[tool]/passcode">) {
  return (
    <Suspense fallback={<SiteLoading />}>
      <Screen params={params} />
    </Suspense>
  );
}

async function Screen({ params }: Pick<PageProps<"/plans/[planId]/[tool]/passcode">, "params">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/passcode`);
  return <PasscodeScreen tool={tool} />;
}

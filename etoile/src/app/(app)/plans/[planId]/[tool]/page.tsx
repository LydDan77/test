import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { ChooseScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "Share page" };

// Share page, step 1 of "Choose · Look · Share" (choose what shows): each part of the page a
// row with a switch, and the few things that are hers to decide. The shell is static;
// everything that reads the address, the session or the plan streams in below.
//
// WHY THIS FOLDER IS CALLED [tool]. The tool's address is /plans/<id>/page (the build spec
// fixes it). A route folder cannot be called `page` here: with `page/` beside the trip's own
// `page.tsx`, this version of Next.js (16.4, Turbopack) comes up from a restart sending every
// open page "HMR hash mismatch", and every screen of the app reloads in a loop. So the segment
// is dynamic and answers to one word only (TOOL_SEGMENT, "page"); anything else is the
// not-found page, as it was before. Every other tool's folder is static, and a static folder
// always wins over this one. Do not rename this folder to `page`.

export default function SharePageTool({ params }: PageProps<"/plans/[planId]/[tool]">) {
  return (
    <Suspense fallback={<SiteLoading />}>
      <Choose params={params} />
    </Suspense>
  );
}

async function Choose({ params }: Pick<PageProps<"/plans/[planId]/[tool]">, "params">) {
  const { planId, tool: segment } = await params;
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page`);
  return <ChooseScreen tool={tool} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadSiteTool } from "@/features/site/load";
import { TOOL_SEGMENT } from "@/features/site/routes";
import { LookScreen, SiteLoading } from "@/features/site/screens";

export const metadata: Metadata = { title: "Look it over" };

// Share page, step 2: the real page, as a guest will see it through their link (the default)
// or as anyone who only has the address will (?as=anyone), and who sees which part.

export default function LookItOver({ params, searchParams }: PageProps<"/plans/[planId]/[tool]/look">) {
  return (
    <Suspense fallback={<SiteLoading label="Loading the page" />}>
      <Look params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Look({ params, searchParams }: Pick<PageProps<"/plans/[planId]/[tool]/look">, "params" | "searchParams">) {
  const [{ planId, tool: segment }, query] = await Promise.all([params, searchParams]);
  if (segment !== TOOL_SEGMENT) notFound();
  const tool = await loadSiteTool(planId, `/plans/${planId}/page/look`);
  return <LookScreen tool={tool} as={query.as === "anyone" ? "anyone" : "guest"} />;
}

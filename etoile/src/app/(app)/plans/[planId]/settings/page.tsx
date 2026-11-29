import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsLoading, TripSettings, TripSettingsChange, readChange } from "@/features/plans/settings";
import { loadPlanView } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { requestOrigin } from "@/lib/guest";
import { requestNow } from "@/lib/request";

export const metadata: Metadata = { title: "Trip settings" };

// A trip's settings: what the app knows about the plan, one thing changed at a time, then
// copy, put away and delete. The screens are in src/features/plans/settings.tsx.

export default function SettingsPage({ params, searchParams }: PageProps<"/plans/[planId]/settings">) {
  return (
    <Suspense fallback={<SettingsLoading />}>
      <Loaded params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loaded({ params, searchParams }: Pick<PageProps<"/plans/[planId]/settings">, "params" | "searchParams">) {
  const [{ planId }, query] = await Promise.all([params, searchParams]);
  const user = await requireUser(`/plans/${planId}/settings`);
  const now = await requestNow();
  // Not theirs, or not there: the not-found page.
  const view = await loadPlanView(user, planId, { now });
  const change = readChange(query.change);
  const origin = await requestOrigin();
  // A work trip has no budget of its own: that question is not asked.
  if (change && !(change === "budget" && view.plan.template === "work" && view.plan.workMode !== "event")) return <TripSettingsChange view={view} change={change} origin={origin} />;
  return <TripSettings view={view} saved={readChange(query.saved)} origin={origin} />;
}

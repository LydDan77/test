import type { Metadata } from "next";
import { Suspense } from "react";
import { ItemScreen } from "@/features/schedule/item-screen";
import { loadSchedule } from "@/features/schedule/load";
import { ScheduleLoading } from "@/features/schedule/parts";

export const metadata: Metadata = { title: "Change it" };

// Something she added to the schedule: change it, put it in a calendar, remove it.

export default function ScheduleItemPage({ params }: PageProps<"/plans/[planId]/schedule/[itemId]">) {
  return (
    <Suspense fallback={<ScheduleLoading label="Loading" />}>
      <Item params={params} />
    </Suspense>
  );
}

async function Item({ params }: Pick<PageProps<"/plans/[planId]/schedule/[itemId]">, "params">) {
  const { planId, itemId } = await params;
  const screen = await loadSchedule(planId, `/plans/${planId}/schedule/${itemId}`);
  return <ItemScreen screen={screen} itemId={itemId} />;
}

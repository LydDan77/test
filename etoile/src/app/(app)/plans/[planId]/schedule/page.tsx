import type { Metadata } from "next";
import { Suspense } from "react";
import { loadSchedule } from "@/features/schedule/load";
import { ScheduleLoading } from "@/features/schedule/parts";
import { ScheduleScreen } from "@/features/schedule/screen";

export const metadata: Metadata = { title: "Schedule" };

// Schedule: the trip day by day, from what is booked and what she adds by hand. The shell is
// static; everything that reads the address, the session or the plan streams in below.

export default function SchedulePage({ params }: PageProps<"/plans/[planId]/schedule">) {
  return (
    <Suspense fallback={<ScheduleLoading cards={3} layout="list" />}>
      <Schedule params={params} />
    </Suspense>
  );
}

async function Schedule({ params }: Pick<PageProps<"/plans/[planId]/schedule">, "params">) {
  const { planId } = await params;
  const screen = await loadSchedule(planId, `/plans/${planId}/schedule`);
  return <ScheduleScreen screen={screen} />;
}

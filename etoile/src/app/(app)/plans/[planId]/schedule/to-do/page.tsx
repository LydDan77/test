import type { Metadata } from "next";
import { Suspense } from "react";
import { loadSchedule } from "@/features/schedule/load";
import { ScheduleLoading } from "@/features/schedule/parts";
import { TasksScreen } from "@/features/tasks/screen";

export const metadata: Metadata = { title: "Things to do" };

// The things to do, to pack and to bring. `?add=1` opens straight on "What needs doing?".

export default function ThingsToDoPage({ params, searchParams }: PageProps<"/plans/[planId]/schedule/to-do">) {
  return (
    <Suspense fallback={<ScheduleLoading label="Loading the things to do" layout="list" />}>
      <Things params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Things({ params, searchParams }: Pick<PageProps<"/plans/[planId]/schedule/to-do">, "params" | "searchParams">) {
  const [{ planId }, query] = await Promise.all([params, searchParams]);
  const screen = await loadSchedule(planId, `/plans/${planId}/schedule/to-do`);
  return <TasksScreen screen={screen} startAdding={query.add === "1"} />;
}

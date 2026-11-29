import type { Metadata } from "next";
import { Suspense } from "react";
import { PrintSheet } from "@/components/ui/schedule-parts";
import { Loading, Skeleton } from "@/components/ui/states";
import { loadSchedule } from "@/features/schedule/load";
import { PrintScreen } from "@/features/schedule/print-screen";

export const metadata: Metadata = { title: "Print the schedule" };

// The schedule for a printer: ink on white, no app around it, every time both ways.

function PrintLoading() {
  return (
    <PrintSheet title={<Skeleton className="h-8 w-3/5" />}>
      <Loading label="Loading the schedule">
        <div className="mt-7 flex flex-col gap-4">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className={index % 3 === 0 ? "h-6 w-2/5" : "h-5 w-4/5"} />
          ))}
        </div>
      </Loading>
    </PrintSheet>
  );
}

export default function PrintSchedulePage({ params }: PageProps<"/plans/[planId]/schedule/print">) {
  return (
    <Suspense fallback={<PrintLoading />}>
      <Print params={params} />
    </Suspense>
  );
}

async function Print({ params }: Pick<PageProps<"/plans/[planId]/schedule/print">, "params">) {
  const { planId } = await params;
  const screen = await loadSchedule(planId, `/plans/${planId}/schedule/print`);
  return <PrintScreen screen={screen} />;
}

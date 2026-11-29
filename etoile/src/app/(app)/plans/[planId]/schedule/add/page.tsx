import type { Metadata } from "next";
import { Suspense } from "react";
import { AddItemScreen, PickDayScreen } from "@/features/schedule/add-screen";
import { loadSchedule } from "@/features/schedule/load";
import { ScheduleLoading } from "@/features/schedule/parts";
import { isLocalDate } from "@/lib/time";

export const metadata: Metadata = { title: "Add to the schedule" };

// Add something: "Pick a day", then with `?day=YYYY-MM-DD` "Add it".

export default function AddToSchedulePage({ params, searchParams }: PageProps<"/plans/[planId]/schedule/add">) {
  return (
    <Suspense fallback={<ScheduleLoading label="Loading" />}>
      <Add params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Add({ params, searchParams }: Pick<PageProps<"/plans/[planId]/schedule/add">, "params" | "searchParams">) {
  const [{ planId }, query] = await Promise.all([params, searchParams]);
  const day = typeof query.day === "string" && isLocalDate(query.day) ? query.day : null;
  const screen = await loadSchedule(planId, `/plans/${planId}/schedule/add${day ? `?day=${day}` : ""}`);
  return day ? <AddItemScreen screen={screen} day={day} /> : <PickDayScreen screen={screen} />;
}

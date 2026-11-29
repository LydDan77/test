import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PrintDay, PrintSheet, PrintStop } from "@/components/ui/schedule-parts";
import { BRAND } from "@/lib/brand";
import { formatDate } from "@/lib/time";
import type { ScheduleScreen } from "./load";
import type { DayModel } from "./model";
import { PrintButton } from "./print-button";
import { stopSub, stopTime } from "./stops";

// The schedule for a printer: the days and their stops in ink on white, with nothing of the
// app around them. Every time is shown both ways, the 24-hour time beneath, whatever the
// person's own setting: a sheet on the fridge is read by everyone.

export function PrintScreen({ screen }: { screen: ScheduleScreen }) {
  const { view, model, user } = screen;
  const { plan } = view;
  const days = model.blocks.filter((block): block is DayModel => block.kind === "day" && block.stops.length > 0);
  // On paper a time always carries its 24-hour line.
  const reader = { ...user, timeStyle: user.timeStyle === "12h" ? ("12h_with_24h" as const) : user.timeStyle };
  const year = plan.startDate ? plan.startDate.slice(0, 4) : null;
  const sub = [plan.datesText ? (year ? `${plan.datesText}, ${year}` : plan.datesText) : null, plan.placeText].filter(Boolean).join(" · ");
  const name = model.name.toLowerCase();

  return (
    <PrintSheet
      title={plan.title}
      sub={sub || undefined}
      tools={
        <>
          <Button href={model.routes.list} icon={ArrowLeft}>
            Back to the {name}
          </Button>
          <PrintButton />
        </>
      }
      foot={`${model.name} from ${BRAND.name}, as of ${formatDate(view.today, { year: true })}. Times are local to each place.`}
    >
      {days.length === 0 ? <p className="mt-6 text-17 text-ink-2">Nothing is on the {name} yet.</p> : null}
      {days.map((day) => (
        <PrintDay key={day.date} title={day.label} note={day.note ?? undefined}>
          {/* On paper nothing opens: a day's travel is printed flight by flight. */}
          {day.stops
            .flatMap((stop) => stop.inside ?? [stop])
            .map((stop) => (
            <PrintStop
              key={stop.key}
              time={stopTime(stop, reader)}
              title={stop.title}
              sub={
                <>
                  {stopSub(stop, reader)}
                  {stop.zoneNote ? <span className="block font-semibold text-ink">{stop.zoneNote}</span> : null}
                </>
              }
            />
            ))}
        </PrintDay>
      ))}
    </PrintSheet>
  );
}

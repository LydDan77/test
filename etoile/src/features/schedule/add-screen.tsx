import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/field";
import { RowList } from "@/components/ui/rows";
import { DayChoice } from "@/components/ui/schedule-parts";
import { Section, SectionHead } from "@/components/ui/section";
import { curly } from "@/features/plans/words";
import { listOf } from "@/lib/people/text";
import type { LocalDate } from "@/lib/time";
import { ItemForm } from "./item-form";
import type { ScheduleScreen } from "./load";
import { itemFormContext, pickDays } from "./model";
import { ScheduleFlow } from "./parts";

// Add something to the schedule, in two steps: "Pick a day", then "Add it" with the one
// question "What's happening on Thu Dec 24?". Coming from a day on the schedule, the day is
// already picked and the flow opens on the second step.

export const ADD_STEPS = ["Pick a day", "Add it"] as const;

/** Step 1: every day of the plan with what is on it so far, and a date field for any other day. */
export function PickDayScreen({ screen }: { screen: ScheduleScreen }) {
  const { view, model } = screen;
  const days = pickDays(view);
  return (
    <ScheduleFlow screen={screen} steps={ADD_STEPS} step={1} title="Which day?" lead={days.length > 0 ? "Pick the day, then say what’s happening." : "This plan has no dates yet. Choose the day it’s on."}>
      {days.length > 0 ? (
        <Section gap="tight" aria-label="The days of the plan">
          <RowList as="ul">
            {days.map((day) => (
              <DayChoice key={day.date} href={day.href} weekday={day.weekday} date={day.monthDay} title={day.title} sub={day.sub ?? undefined} aria-label={`${day.weekday} ${day.monthDay}: ${day.title}`} />
            ))}
          </RowList>
        </Section>
      ) : null}

      <Section aria-labelledby="h-other-day">
        <SectionHead id="h-other-day" title={days.length > 0 ? "Another day" : "The day"} />
        {/* A plain form that only asks for an address: it works before the page's scripts arrive. */}
        <form action={model.routes.add()} method="get" className="flex flex-col gap-3">
          <DateInput label={days.length > 0 ? "A day before or after" : "Which day?"} name="day" required defaultValue={days.length > 0 ? undefined : view.today} />
          <Button type="submit" block iconEnd={ArrowRight}>
            Next: add it
          </Button>
        </form>
      </Section>
    </ScheduleFlow>
  );
}

/** Step 2: the one form, for the day that was picked. */
export function AddItemScreen({ screen, day }: { screen: ScheduleScreen; day: LocalDate }) {
  const { view } = screen;
  const context = itemFormContext(view, day);
  const already = view.schedule.days.find((entry) => entry.date === day)?.entries.map((entry) => curly(entry.title)) ?? [];
  const shown = already.slice(0, 3);
  const lead =
    already.length === 0
      ? "Booked things show up by themselves. Add anything else."
      : `Already that day: ${listOf(already.length > 3 ? [...shown, `${already.length - 3} more`] : shown)}.`;
  return (
    <ScheduleFlow screen={screen} back="pick" steps={ADD_STEPS} step={2} title={`What’s happening on ${context.dayLabel}?`} lead={lead}>
      <Section gap="tight" aria-label="Add it">
        <ItemForm context={context} />
      </Section>
    </ScheduleFlow>
  );
}

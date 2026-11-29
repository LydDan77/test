import { ArrowUpRight, CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section, SectionHead } from "@/components/ui/section";
import { Time } from "@/components/ui/time";
import { curly } from "@/features/plans/words";
import { calendarChoices } from "./calendar";
import { ItemForm } from "./item-form";
import type { ScheduleScreen } from "./load";
import { itemFormContext, itemSummary } from "./model";
import { GoneScreen, ScheduleFlow } from "./parts";
import { RemoveItem } from "./remove-item";
import { pageInSentence } from "./words";

// Something she added, on its own screen: what it is and when, the same form to change it,
// the buttons that put it in a calendar, and the way to remove it (behind a sheet).

export function ItemScreen({ screen, itemId }: { screen: ScheduleScreen; itemId: string }) {
  const { view, user, model } = screen;
  const item = view.data.items.find((row) => row.id === itemId);
  if (!item) return <GoneScreen screen={screen} />;

  const context = itemFormContext(view, item.localDate, item);
  const summary = itemSummary(item);
  const title = curly(item.title);
  const calendar = item.status === "cancelled" ? null : (calendarChoices(view).find((choice) => choice.id === `item:${item.id}`) ?? null);
  const onPage = view.data.site !== null && item.visibility !== "private";

  return (
    <ScheduleFlow
      screen={screen}
      title={title}
      lead={
        <>
          {summary.day}
          {summary.start ? (
            <>
              {" "}
              at <Time at={summary.start.at} tz={summary.start.tz} user={user} />
            </>
          ) : summary.allDay ? (
            ", all day"
          ) : (
            ", no time yet"
          )}
          {summary.where ? ` · ${summary.where}` : null}
        </>
      }
    >
      <Section gap="tight" aria-labelledby="h-change">
        <SectionHead id="h-change" title="Change it" />
        <ItemForm context={context} />
      </Section>

      {calendar ? (
        <Section aria-labelledby="h-calendar">
          <SectionHead id="h-calendar" title="Add it to your calendar" />
          <div className="flex flex-wrap gap-2.5">
            {calendar.links.map((link) => (
              <Button key={link.provider} href={link.url} external icon={CalendarPlus} iconEnd={ArrowUpRight} aria-label={`${link.actionLabel}: ${title}`}>
                {link.name}
              </Button>
            ))}
            {/* The spoken name starts with the words that are shown (finding A12). */}
            <Button href={model.routes.calendarFile(calendar.id)} external download icon={CalendarPlus} aria-label={`Apple Calendar: a calendar file for ${title}`}>
              Apple Calendar
            </Button>
          </div>
        </Section>
      ) : null}

      <Section aria-label="Remove it">
        <RemoveItem
          planId={view.plan.id}
          itemId={item.id}
          title={title}
          lines={[onPage ? `It comes off the ${model.name.toLowerCase()} and off ${pageInSentence(view.plan)}.` : `It comes off the ${model.name.toLowerCase()}.`, "Nothing you booked is touched."]}
        />
      </Section>
    </ScheduleFlow>
  );
}

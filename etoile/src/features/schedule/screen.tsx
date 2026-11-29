import { ArrowRight, ArrowUpRight, CalendarPlus, CircleAlert, Info, Plus, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { Assure } from "@/components/ui/flow";
import { NowLine, RowList } from "@/components/ui/rows";
import { DayHead, QuietDays } from "@/components/ui/schedule-parts";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Tag } from "@/components/ui/tag";
import { Time } from "@/components/ui/time";
import { TaskRow } from "@/features/tasks/controls";
import { tasksModel } from "@/features/tasks/model";
import { calendarChoices } from "./calendar";
import type { ScheduleScreen as Screen } from "./load";
import type { ConflictModel, DayModel, GapModel, ScheduleBlock } from "./model";
import { ScheduleFlow } from "./parts";
import { ScrollToDay } from "./scroll-to-day";
import { Stop } from "./stops";
import { pageInSentence } from "./words";

// Schedule: the trip day by day. One sentence and one button; then each day with its stops in
// order, each with its time both ways, what it is, where and who. A booked thing opens its
// booking in its own tool; something she added opens where it is changed. Gaps and clashes are
// said where they are, each with the button that fixes it. Then the things to do, the
// calendar, and a page to print.

/** How many things are offered one at a time for a calendar before the rest are left to the file. */
const MOST_SINGLE = 40;

/** A gap or a clash, said calmly, with the button that fixes it. Something only worth knowing is one quiet line. */
function Conflict({ conflict }: { conflict: ConflictModel }) {
  if (conflict.level === "info" && !conflict.fix) return <Assure icon={Info}>{conflict.sentence}</Assure>;
  return (
    <ItemCard
      className="mt-2.5"
      icon={conflict.level === "info" ? Info : CircleAlert}
      title={conflict.sentence}
      sub={conflict.advice}
      action={conflict.fix ? <Button href={conflict.fix.href}>{conflict.fix.label}</Button> : undefined}
    />
  );
}

function Day({ day, screen, page }: { day: DayModel; screen: Screen; page: string }) {
  const { user, now, model } = screen;
  const nowLine =
    day.nowAfter !== null ? (
      <NowLine key="now">
        <b>Now</b> <Time at={now} tz={model.tz} user={user} />
      </NowLine>
    ) : null;
  const rows: ReactNode[] = day.stops.map((stop) => <Stop key={stop.key} stop={stop} user={user} page={page} />);
  if (nowLine && day.nowAfter !== null) rows.splice(day.nowAfter, 0, nowLine);
  return (
    <Section id={day.anchor} aria-labelledby={`h-${day.anchor}`} className="scroll-mt-3">
      <DayHead id={`h-${day.anchor}`} title={day.label} tag={day.today ? <Tag>Today</Tag> : undefined} add={{ href: day.addHref, label: "Add", "aria-label": `Add something to ${day.label}` }} />
      {rows.length > 0 ? <RowList>{rows}</RowList> : <SectionSub>{day.today ? "Nothing planned today." : "Nothing planned yet."}</SectionSub>}
      {day.conflicts.map((conflict) => (
        <Conflict key={conflict.key} conflict={conflict} />
      ))}
    </Section>
  );
}

/** A day with nothing on it, or several in a row: one quiet line, not a heading and an empty card each. */
function Gap({ gap }: { gap: GapModel }) {
  const id = `g-${gap.from}`;
  return (
    <Section gap="tight" aria-labelledby={id}>
      <QuietDays id={id} title={gap.label} add={{ href: gap.addHref, label: "Add", "aria-label": gap.days === 1 ? `Add something to ${gap.label}` : `Pick a day to add something: ${gap.label}` }} />
    </Section>
  );
}

function Blocks({ blocks, screen, page }: { blocks: ScheduleBlock[]; screen: Screen; page: string }) {
  return (
    <>
      {blocks.map((block) => (block.kind === "day" ? <Day key={block.date} day={block} screen={screen} page={page} /> : <Gap key={block.key} gap={block} />))}
    </>
  );
}

export function ScheduleScreen({ screen }: { screen: Screen }) {
  const { view, model, user } = screen;
  const { routes } = model;
  const page = pageInSentence(view.plan);
  const tasks = tasksModel(view);
  const shortList = [...tasks.todo, ...tasks.pack].slice(0, 3);
  const leftAfter = view.thingsLeft.count - 1;
  const said = leftAfter === 0 ? "Done. Everything is set." : `Done. ${leftAfter} ${leftAfter === 1 ? "thing" : "things"} left.`;
  const single = calendarChoices(view);
  const earlier = model.blocks.slice(0, model.earlier);
  const rest = model.blocks.slice(model.earlier);
  const name = model.name.toLowerCase();

  const lead = model.sentence.next ? (
    <>
      Next: <strong>{model.sentence.next.title}</strong>
      {model.sentence.next.day ? `, ${model.sentence.next.day}` : null} at <Time at={model.sentence.next.at} tz={model.sentence.next.tz} user={user} />.
    </>
  ) : (
    (model.sentence.lead ?? undefined)
  );

  return (
    <ScheduleFlow
      screen={screen}
      // A list she reads and comes back to: on a computer it keeps the rail and the 720 column (finding D13).
      layout="list"
      back="trip"
      title={model.sentence.title}
      lead={lead}
      action={
        <Button kind="primary" size="main" href={model.action.href} icon={model.action.icon === "add" ? Plus : undefined} iconEnd={model.action.icon === "finish" ? ArrowRight : undefined}>
          {model.action.label}
        </Button>
      }
    >
      {model.loose.length > 0 ? (
        <Section aria-labelledby="h-look">
          <SectionHead id="h-look" title="Worth a look" />
          <div className="-mt-2.5">
            {model.loose.map((conflict) => (
              <Conflict key={conflict.key} conflict={conflict} />
            ))}
          </div>
        </Section>
      ) : null}

      {earlier.length > 0 ? (
        <Section>
          <MoreFold more="See what came before today" fewer="Hide what came before today">
            <Blocks blocks={earlier} screen={screen} page={page} />
          </MoreFold>
        </Section>
      ) : null}

      <Blocks blocks={rest} screen={screen} page={page} />
      <ScrollToDay />

      {/* One button says "Add something": the pinned one, always in reach. The soft one stands only when the pinned button is another thing (a key moment to finish, or "to today"). */}
      {model.action.label !== "Add something" ? (
        <Section gap="tight">
          <Button href={routes.add()} icon={Plus} block>
            Add something
          </Button>
        </Section>
      ) : null}

      <Section aria-labelledby="h-todo">
        <SectionHead id="h-todo" title="Things to do" link={tasks.total > 0 ? { href: routes.todo, label: "See all", "aria-label": "See all the things to do" } : undefined} />
        <SectionSub>{tasks.brief}</SectionSub>
        {shortList.length > 0 ? (
          <RowList as="ul">
            {shortList.map((task) => (
              <TaskRow key={task.id} planId={view.plan.id} task={task} people={tasks.people} said={task.essential ? said : null} change={false} />
            ))}
          </RowList>
        ) : (
          <Button href={routes.todo} icon={Plus} block>
            {tasks.total > 0 ? "Open the things to do" : "Add something to do"}
          </Button>
        )}
      </Section>

      {single.length > 0 || !model.empty ? (
        // The calendar and the printed page are for once in a while: one quiet button at the foot keeps them out of the day-by-day.
        <Section>
          <MoreFold more="Calendar and print" fewer="Hide calendar and print">
            {single.length > 0 ? (
              <div className="mt-[18px]" role="group" aria-labelledby="h-calendar">
                <SectionHead id="h-calendar" as="h3" title="In your calendar" />
                {/* `download`: the file is saved (or handed to the calendar) and no empty tab is left behind. */}
                <Button href={routes.calendarFile()} external download block icon={CalendarPlus}>
                  Add the whole trip to my calendar
                </Button>
                <FinePrint>
                  A calendar file with {single.length} {single.length === 1 ? "thing" : "things"}: what is booked, and what you added. It opens in Apple Calendar, Google Calendar or Outlook. Get it again after a change and it updates what is there.
                </FinePrint>
                <MoreFold className="mt-3" more="Or add one thing at a time" fewer="Hide these">
                  <ul className="mt-2.5 flex flex-col gap-2.5">
                    {single.slice(0, MOST_SINGLE).map((choice) => (
                      <ItemCard
                        key={choice.id}
                        as="li"
                        icon={CalendarPlus}
                        title={choice.title}
                        sub={choice.when || undefined}
                        action={
                          <div className="flex flex-wrap gap-2">
                            {choice.links.map((link) => (
                              <Button key={link.provider} href={link.url} external iconEnd={ArrowUpRight} aria-label={`${link.actionLabel}: ${choice.title}`}>
                                {link.name}
                              </Button>
                            ))}
                            {/* The spoken name starts with the words that are shown (finding A12). */}
                            <Button href={routes.calendarFile(choice.id)} external download aria-label={`Apple Calendar: a calendar file for ${choice.title}`}>
                              Apple Calendar
                            </Button>
                          </div>
                        }
                      />
                    ))}
                  </ul>
                  {single.length > MOST_SINGLE ? <FinePrint>The file above has all {single.length}.</FinePrint> : null}
                </MoreFold>
              </div>
            ) : null}
            {!model.empty ? (
              <div className="mt-[18px]">
                <Button href={routes.print} icon={Printer} block>
                  Print the {name}
                </Button>
              </div>
            ) : null}
          </MoreFold>
        </Section>
      ) : null}
    </ScheduleFlow>
  );
}

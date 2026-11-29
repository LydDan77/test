import { Globe } from "lucide-react";
import { MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { RowList } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import type { ScheduleScreen } from "@/features/schedule/load";
import { ScheduleFlow } from "@/features/schedule/parts";
import { AddTask, BringTaskRow, TaskRow } from "./controls";
import { tasksModel } from "./model";

// The things to do: the small jobs the plan carries (the ones its template started it with,
// and her own). One sentence and one button; then what is still to do, soonest first, what to
// pack, the bring list guests take from (with who took what), and what is done, folded away.

export function TasksScreen({ screen, startAdding = false }: { screen: ScheduleScreen; startAdding?: boolean }) {
  const { view, model } = screen;
  const tasks = tasksModel(view);
  const planId = view.plan.id;
  const leftAfter = view.thingsLeft.count - 1;
  const said = leftAfter === 0 ? "Done. Everything is set." : `Done. ${leftAfter} ${leftAfter === 1 ? "thing" : "things"} left.`;
  const taken = tasks.bring.filter((task) => task.taken !== null).length;

  return (
    <ScheduleFlow
      screen={screen}
      // A list she ticks through and comes back to: on a computer it keeps the rail, as the schedule does.
      layout="list"
      title={tasks.sentence.title}
      lead={tasks.sentence.lead ?? undefined}
      action={<AddTask planId={planId} people={tasks.people} page={tasks.page} readers={tasks.readers} startOpen={startAdding} />}
    >
      {tasks.todo.length > 0 ? (
        <Section aria-labelledby="h-todo">
          <SectionHead id="h-todo" title="To do" note={`${tasks.todo.length} left`} />
          <RowList as="ul" aria-labelledby="h-todo">
            {tasks.todo.map((task) => (
              <TaskRow key={task.id} planId={planId} task={task} people={tasks.people} said={task.essential ? said : null} />
            ))}
          </RowList>
        </Section>
      ) : null}

      {tasks.pack.length > 0 ? (
        <Section aria-labelledby="h-pack">
          <SectionHead id="h-pack" title="To pack" note={`${tasks.pack.length} left`} />
          <RowList as="ul" aria-labelledby="h-pack">
            {tasks.pack.map((task) => (
              <TaskRow key={task.id} planId={planId} task={task} people={tasks.people} said={task.essential ? said : null} />
            ))}
          </RowList>
        </Section>
      ) : null}

      {tasks.bring.length > 0 ? (
        <Section aria-labelledby="h-bring">
          <SectionHead id="h-bring" title="To bring" note={`${taken} of ${tasks.bring.length} taken`} />
          <SectionSub>{tasks.page ? `${tasks.readers} say what they’ll bring on ${tasks.page}. You can put a name on one here too.` : "Put a name on each one."}</SectionSub>
          <RowList as="ul" aria-labelledby="h-bring">
            {tasks.bring.map((task) => (
              <BringTaskRow key={task.id} planId={planId} task={task} people={tasks.people} />
            ))}
          </RowList>
          {tasks.page && !tasks.pageLive ? (
            <ItemCard
              className="mt-2.5"
              icon={Globe}
              title="Your page isn’t published yet."
              sub={`${tasks.readers} can take things from this list once it is.`}
              action={<Button href={model.routes.tool("page")}>Open {view.words.tools.page}</Button>}
            />
          ) : null}
        </Section>
      ) : null}

      {tasks.done.length > 0 ? (
        <Section aria-labelledby="h-done">
          <SectionHead id="h-done" title="Done" note={`${tasks.done.length} done`} />
          <MoreFold more={tasks.done.length === 1 ? "See the one that’s done" : `See the ${tasks.done.length} that are done`} fewer="Hide what’s done" open={tasks.open === 0 && tasks.bring.length === 0}>
            <RowList as="ul" aria-labelledby="h-done" className="mt-2.5">
              {tasks.done.map((task) => (
                <TaskRow key={task.id} planId={planId} task={task} people={tasks.people} />
              ))}
            </RowList>
          </MoreFold>
        </Section>
      ) : null}
    </ScheduleFlow>
  );
}

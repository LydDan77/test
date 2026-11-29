"use client";

import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, ChangeButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice-inputs";
import { DateInput, FieldStack, Select, TextInput } from "@/components/ui/field";
import { BringRow } from "@/components/ui/rows";
import { TickButton, TickMark, TodoRow } from "@/components/ui/schedule-parts";
import { Sheet } from "@/components/ui/sheet";
import { Status } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { setTaskDone, type TaskDoneResult } from "@/features/plans/actions";
import { addTask, removeTask, updateTask, type TaskResult } from "./actions";
import type { TaskKindKey, TaskModel } from "./model";

// The things to do, as rows you can act on: tick one off, hand it to someone, change it, take
// it off the list, add another. Each is one small form; the sheet asks at most three things.

type Person = { id: string; name: string };

const KINDS = [
  { value: "todo", label: "To do" },
  { value: "packing", label: "To pack" },
  { value: "bring", label: "To bring" },
] as const;

const EXAMPLE: Record<TaskKindKey, string> = { todo: "Hold the mail", packing: "Swimsuits and sunscreen", bring: "Board games" };

/**
 * One thing to do or to pack: its tick, what it is, who has it and by when, and Change.
 * Ticking it off is one press; another press brings it back. Either is said in a toast, so it
 * is heard as well as seen (finding A6). `said` is the word for one that counts among the
 * plan's things left ("Done. 8 things left."): its star has come on. Any other gets a tick.
 */
export function TaskRow({ planId, task, people, said, change = true }: { planId: string; task: TaskModel; people: Person[]; said?: string | null; /** False where the row only ticks (the short list on Schedule). */ change?: boolean }) {
  const toast = useToast();
  const [state, formAction, pending] = useActionState<TaskDoneResult | null, FormData>(async (prev, formData) => {
    const result = await setTaskDone(prev, formData);
    if (result.ok) {
      if (result.done && said) toast(said);
      else toast(result.done ? "Ticked off." : "Back on the list.", { mark: "tick" });
    }
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  // Its own tool has done the job: shown ticked, with no tick to press and nothing to change here.
  if (task.byTool) return <TodoRow done tick={<TickMark label={`Done in ${task.byTool}`} />} title={task.title} sub={task.sub ?? undefined} />;
  return (
    <TodoRow
      done={task.done}
      tick={
        <form action={formAction} className="flex-none">
          <input type="hidden" name="planId" value={planId} readOnly />
          <input type="hidden" name="taskId" value={task.id} readOnly />
          <input type="hidden" name="done" value={task.done ? "false" : "true"} readOnly />
          <TickButton done={task.done} busy={pending} label={task.done ? `Bring back ${task.title}` : `Tick off ${task.title}`} />
        </form>
      }
      title={task.title}
      sub={task.sub ?? undefined}
      note={
        failed ? (
          <Problem>{failed.error}</Problem>
        ) : task.go && !task.done ? (
          // A tool is where this one gets done: the way there, under the words.
          <span className="flex flex-col items-start gap-2">
            {task.note}
            <Button href={task.go.href} iconEnd={ArrowRight}>
              {task.go.label}
            </Button>
          </span>
        ) : (
          (task.note ?? undefined)
        )
      }
      end={change ? <TaskChange planId={planId} task={task} people={people} /> : undefined}
    />
  );
}

/** Something for guests to bring: what it is, who took it, and Change. */
export function BringTaskRow({ planId, task, people }: { planId: string; task: TaskModel; people: Person[] }) {
  return (
    <BringRow
      title={task.title}
      status={
        <>
          <Status kind={task.taken ? "done" : "wait"}>{task.taken ?? "Nobody yet"}</Status>
          {task.note ? <span className="text-15 text-ink-2">{task.note}</span> : null}
        </>
      }
      action={<TaskChange planId={planId} task={task} people={people} />}
    />
  );
}

/** "Change" on a thing to do: the pill opens a sheet with its few answers, and the way to take it off the list. */
export function TaskChange({ planId, task, people }: { planId: string; task: TaskModel; people: Person[] }) {
  const [open, setOpen] = useState(false);
  // A new form each time the sheet opens: a mistake from last time is not shown again.
  const [opens, setOpens] = useState(0);
  const question = task.kind === "bring" ? "Who’s bringing it?" : task.kind === "packing" ? "What should it say?" : "Who’s doing it, and by when?";
  return (
    <>
      <ChangeButton
        what={task.title}
        onClick={() => {
          setOpens((count) => count + 1);
          setOpen(true);
        }}
      />
      <Sheet open={open} onClose={() => setOpen(false)} kicker={task.title} title={question}>
        {open ? <ChangeForm key={opens} planId={planId} task={task} people={people} onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}

function ChangeForm({ planId, task, people, onDone }: { planId: string; task: TaskModel; people: Person[]; onDone: () => void }) {
  const [state, formAction, pending] = useActionState<TaskResult | null, FormData>(async (prev, formData) => {
    const result = await updateTask(prev, formData);
    if (result.ok) onDone();
    return result;
  }, null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, startRemoving] = useTransition();
  const failed = state && !state.ok ? state : null;
  const errorOf = (name: string) => failed?.fieldErrors?.[name]?.[0];
  const typed = (name: keyof TaskModel["values"]) => failed?.values?.[name] ?? task.values[name];
  const named = failed ? Object.values(failed.fieldErrors ?? {}).some((messages) => messages && messages.length > 0) : false;
  const whoOptions = [...(task.typedName ? [{ value: "typed", label: `${task.typedName} (said so on the page)` }] : []), ...people.map((person) => ({ value: person.id, label: person.name }))];

  function remove() {
    if (removing) return;
    startRemoving(async () => {
      const form = new FormData();
      form.set("planId", planId);
      form.set("taskId", task.id);
      const result = await removeTask(null, form);
      if (result.ok) onDone();
      else setRemoveError(result.error);
    });
  }

  return (
    <form action={formAction} className="flex flex-col" noValidate>
      <input type="hidden" name="planId" value={planId} readOnly />
      <input type="hidden" name="taskId" value={task.id} readOnly />
      <FieldStack>
        <TextInput label="What is it?" name="title" defaultValue={typed("title")} autoComplete="off" maxLength={160} error={errorOf("title")} />
        {task.kind === "packing" ? null : (
          <Select label={task.kind === "bring" ? "Who’s bringing it?" : "Who’s doing it?"} name="who" defaultValue={typed("who")} placeholder="Nobody yet" options={whoOptions} error={errorOf("who")} />
        )}
        {task.kind === "todo" ? <DateInput label="By when?" optional name="dueDate" defaultValue={typed("dueDate")} error={errorOf("dueDate")} /> : null}
        {task.kind === "bring" ? <TextInput label="How many?" optional name="quantity" inputMode="numeric" defaultValue={typed("quantity")} autoComplete="off" maxLength={3} error={errorOf("quantity")} /> : null}
      </FieldStack>
      {failed && !named ? <Problem className="mt-4">{failed.error}</Problem> : null}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Saving…" className="mt-6">
        Save it
      </Button>
      <Button size="main" icon={Trash2} onClick={remove} busy={removing} busyLabel="Taking it off…" className="mt-2.5">
        Take it off the list
      </Button>
      {removeError ? <Problem>{removeError}</Problem> : null}
      <Button size="main" onClick={onDone} className="mt-2.5">
        Leave it as it is
      </Button>
    </form>
  );
}

/**
 * The screen's one button, "Add something to do", and the sheet it opens: what kind of thing,
 * what it is, and for a thing to do who has it and by when.
 */
export function AddTask({
  planId,
  people,
  page,
  readers,
  startOpen = false,
  kind = "primary",
  label = "Add something to do",
}: {
  planId: string;
  people: Person[];
  /** "the family’s page", or null without one. */
  page: string | null;
  /** Who reads that page: "Guests", "Attendees". */
  readers: string;
  startOpen?: boolean;
  kind?: "primary" | "soft";
  label?: string;
}) {
  const [open, setOpen] = useState(startOpen);
  const [opens, setOpens] = useState(0);
  return (
    <>
      <Button
        kind={kind}
        size="main"
        icon={Plus}
        onClick={() => {
          setOpens((count) => count + 1);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="What needs doing?">
        {open ? <AddForm key={opens} planId={planId} people={people} page={page} readers={readers} onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}

function AddForm({ planId, people, page, readers, onDone }: { planId: string; people: Person[]; page: string | null; readers: string; onDone: () => void }) {
  const [kind, setKind] = useState<TaskKindKey>("todo");
  const [title, setTitle] = useState("");
  const [state, formAction, pending] = useActionState<TaskResult | null, FormData>(async (prev, formData) => {
    const result = await addTask(prev, formData);
    if (result.ok) onDone();
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  const errorOf = (name: string) => failed?.fieldErrors?.[name]?.[0];
  const named = failed ? Object.values(failed.fieldErrors ?? {}).some((messages) => messages && messages.length > 0) : false;
  const options = people.map((person) => ({ value: person.id, label: person.name }));

  return (
    <form action={formAction} className="flex flex-col" noValidate>
      <input type="hidden" name="planId" value={planId} readOnly />
      <FieldStack>
        <Segmented
          label="What kind of thing?"
          name="kind"
          options={KINDS}
          value={kind}
          onChange={(value) => setKind(value as TaskKindKey)}
          hint={kind === "bring" ? (page ? `${readers} can say they’ll bring it on ${page}.` : "Something for someone to bring.") : kind === "packing" ? "Something to put in a bag." : undefined}
        />
        <TextInput label="What is it?" name="title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={EXAMPLE[kind]} autoComplete="off" maxLength={160} error={errorOf("title")} />
        {kind === "todo" && options.length > 1 ? <Select label="Who’s doing it?" name="who" defaultValue={failed?.values?.who ?? ""} placeholder="Nobody yet" options={options} error={errorOf("who")} /> : null}
        {kind === "todo" ? <DateInput label="By when?" optional name="dueDate" defaultValue={failed?.values?.dueDate ?? ""} error={errorOf("dueDate")} /> : null}
        {kind === "bring" ? <TextInput label="How many?" optional name="quantity" inputMode="numeric" defaultValue={failed?.values?.quantity ?? ""} autoComplete="off" maxLength={3} error={errorOf("quantity")} /> : null}
      </FieldStack>
      {failed && !named ? <Problem className="mt-4">{failed.error}</Problem> : null}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Adding…" className="mt-6">
        Add it
      </Button>
      <Button size="main" onClick={onDone} className="mt-2.5">
        Not now
      </Button>
    </form>
  );
}

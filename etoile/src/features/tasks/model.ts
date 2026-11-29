// The things to do, to pack and to bring, as their screen shows them. Pure: it reads the
// plan's own rows (view.data.tasks) and lines them up with their words. Nothing is counted
// here that the plan counts elsewhere: "things left" stays the hub's.

import type { Task } from "@/db/schema";
import type { PlanHub } from "@/features/plans/view-types";
import { curly } from "@/features/plans/words";
import { dayWords, pageInSentence } from "@/features/schedule/words";
import { isSiteLive } from "@/lib/domain";
import { firstNameOf } from "@/lib/people/text";
import { capitalize } from "@/lib/templates";
import { compareDates, type LocalDate } from "@/lib/time";

export type TaskKindKey = "todo" | "packing" | "bring";

/** The answers the change sheet starts from. */
export type TaskValues = {
  title: string;
  /** A person's id, "" for nobody, or "typed" for a name a guest typed on the page. */
  who: string;
  dueDate: string;
  quantity: string;
};

export type TaskModel = {
  id: string;
  kind: TaskKindKey;
  /** "Beach towels (9)". */
  title: string;
  done: boolean;
  /** Ticking it off lights a star: it is one of the plan's things left. */
  essential: boolean;
  /** Who is doing it and by when, in a few words: "Rob · by Mon Dec 14". Null when neither is known. */
  sub: string | null;
  /** A note she wrote on it. */
  note: string | null;
  /** To bring: who took it, as its status says it ("Ruth’s bringing these"). Null while nobody has. */
  taken: string | null;
  values: TaskValues;
  /** A name a guest typed when they took it, with no person on the list behind it. */
  typedName: string | null;
};

export type TasksModel = {
  /** Still to do, soonest first. */
  todo: TaskModel[];
  /** Still to pack. */
  pack: TaskModel[];
  /** The bring list guests take from. */
  bring: TaskModel[];
  /** Ticked off. */
  done: TaskModel[];
  /** How many are still open (to do and to pack). */
  open: number;
  total: number;
  sentence: { title: string; lead: string | null };
  /** One line for the Schedule screen's row. */
  brief: string;
  /** Everyone who can be handed something. */
  people: { id: string; name: string }[];
  /** "the family’s page". Null when the plan has no page. */
  page: string | null;
  /** Who reads that page, to start a sentence: "Guests", "Travelers", "Attendees". */
  readers: string;
  /** True when guests can open the page right now. */
  pageLive: boolean;
};

type Person = { id: string; name: string; role: string };

function nameOf(person: Person | undefined): string | null {
  if (!person) return null;
  return person.role === "organizer" ? "You" : firstNameOf(person.name);
}

/** "these" for several of something, "it" for one. */
function itOrThese(task: Pick<Task, "title" | "quantity">): string {
  return (task.quantity ?? 1) > 1 || /s$/i.test(task.title.trim()) ? "these" : "it";
}

function modelOf(task: Task, people: Map<string, Person>, today: LocalDate): TaskModel {
  const kind = task.kind as TaskKindKey;
  const doer = nameOf(task.assigneePersonId ? people.get(task.assigneePersonId) : undefined);
  const taker = task.claimedByPersonId ? people.get(task.claimedByPersonId) : undefined;
  const typedName = !taker && task.claimedByName?.trim() ? task.claimedByName.trim() : null;
  const takerName = nameOf(taker) ?? typedName;
  const due = task.dueDate;
  const late = due !== null && !task.done && compareDates(today, due) > 0;
  const when = due ? (late ? `was due ${dayWords(due)}` : due === today ? "by today" : `by ${dayWords(due)}`) : null;
  const sub = kind === "bring" ? null : [doer, when].filter(Boolean).join(" · ") || null;
  return {
    id: task.id,
    kind,
    title: curly(task.quantity && task.quantity > 1 ? `${task.title} (${task.quantity})` : task.title),
    done: task.done,
    essential: task.essential,
    // A line that opens with the date reads as a sentence: "Was due Mon Dec 14".
    sub: sub ? sub[0].toUpperCase() + sub.slice(1) : null,
    note: task.notes ? curly(task.notes) : null,
    taken: kind === "bring" && takerName ? (takerName === "You" ? `You’re bringing ${itOrThese(task)}` : `${takerName}’s bringing ${itOrThese(task)}`) : null,
    values: {
      title: task.title,
      who: kind === "bring" ? (taker ? taker.id : typedName ? "typed" : "") : task.assigneePersonId && people.has(task.assigneePersonId) ? task.assigneePersonId : "",
      dueDate: due ?? "",
      quantity: task.quantity ? String(task.quantity) : "",
    },
    typedName,
  };
}

function byDue(a: Task, b: Task): number {
  return (a.dueDate && b.dueDate ? compareDates(a.dueDate, b.dueDate) : a.dueDate ? -1 : b.dueDate ? 1 : 0) || a.sortOrder - b.sortOrder;
}

/**
 * The plan's things to do.
 *
 *   const tasks = tasksModel(view);
 *   tasks.sentence.title   // "4 things to do."
 *   tasks.todo             // soonest first, each with who and by when
 *   tasks.bring            // the bring list, with who took what
 */
export function tasksModel(view: Pick<PlanHub, "data" | "today" | "plan" | "words">): TasksModel {
  const { data, today, plan } = view;
  const people = new Map<string, Person>(data.people.map((person) => [person.id, person]));
  const rows = [...data.tasks];
  const open = rows.filter((task) => !task.done && task.kind !== "bring");
  const todoRows = open.filter((task) => task.kind === "todo").sort(byDue);
  const packRows = open.filter((task) => task.kind === "packing").sort((a, b) => a.sortOrder - b.sortOrder);
  const bringRows = rows.filter((task) => task.kind === "bring").sort((a, b) => a.sortOrder - b.sortOrder);
  const doneRows = rows.filter((task) => task.done && task.kind !== "bring").sort((a, b) => (b.doneAt?.getTime() ?? 0) - (a.doneAt?.getTime() ?? 0) || a.sortOrder - b.sortOrder);
  const model = (task: Task) => modelOf(task, people, today);

  const count = open.length;
  const first = todoRows[0] ?? packRows[0] ?? null;
  const firstDue = first?.dueDate ?? null;
  const firstLine = first
    ? firstDue && compareDates(today, firstDue) > 0
      ? `${curly(first.title)} was due ${dayWords(firstDue)}.`
      : `Next: ${curly(first.title)}${firstDue ? `, by ${firstDue === today ? "today" : dayWords(firstDue)}` : ""}.`
    : null;
  const total = rows.length;
  const sentence =
    total === 0
      ? { title: "Nothing to do yet.", lead: "Add the small jobs here, so nobody has to remember them." }
      : count === 0
        ? { title: doneRows.length > 0 ? "Everything’s ticked off." : "Nothing left to do.", lead: bringRows.length > 0 ? "The bring list is below." : null }
        : { title: `${count} ${count === 1 ? "thing" : "things"} to do.`, lead: firstLine };
  const brief = total === 0 ? "Nothing yet. Add the small jobs so nobody has to remember them." : count === 0 ? "All ticked off." : `${count} left. ${firstLine ?? ""}`.trim();

  return {
    todo: todoRows.map(model),
    pack: packRows.map(model),
    bring: bringRows.map(model),
    done: doneRows.map(model),
    open: count,
    total,
    sentence,
    brief,
    people: data.people.map((person) => ({ id: person.id, name: person.role === "organizer" ? `${person.name} (you)` : person.name })),
    page: data.site ? pageInSentence(plan) : null,
    readers: capitalize(view.words.people),
    pageLive: data.site ? isSiteLive(data.site, today) : false,
  };
}

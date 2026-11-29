// The things to do, to pack and to bring, as their screen shows them. Pure: it reads the
// plan's own rows (view.data.tasks) and lines them up with their words. Nothing is counted
// here that the plan counts elsewhere: "things left" stays the hub's.

import type { Route } from "next";
import type { Task } from "@/db/schema";
import type { PlanHub } from "@/features/plans/view-types";
import { curly } from "@/features/plans/words";
import { dayWords, pageInSentence } from "@/features/schedule/words";
import { isSiteLive, parcelsHaveGone } from "@/lib/domain";
import { counts, isSettled } from "@/lib/people/shared";
import { firstNameOf } from "@/lib/people/text";
import { capitalize, TOOL_FOR_KIND, type PlanTool } from "@/lib/templates";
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
  /**
   * Set when its own tool has done the job ("Rides", once everyone has a ride): the tool's
   * name. It is shown ticked, among what is done, and cannot be unticked here: the tool decides.
   */
  byTool: string | null;
  /** While it is open and a tool is where it gets done: the way there ("Add the project code", "Open Rides"). */
  go: { label: string; href: Route } | null;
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

type Person = { id: string; name: string; role: string; rsvpStatus?: string };

function nameOf(person: Person | undefined): string | null {
  if (!person) return null;
  return person.role === "organizer" ? "You" : firstNameOf(person.name);
}

/**
 * The person a to-do or a thing to bring is down to, unless they have since said they can't
 * make it. Nothing is rewritten when a guest says no (decision 9): their to-dos read as nobody's
 * again and what they were bringing as not taken, until she hands it to someone else.
 */
function stillComing(person: Person | undefined): Person | undefined {
  return person && person.rsvpStatus !== "no" ? person : undefined;
}

/** "these" for several of something, "it" for one. */
function itOrThese(task: Pick<Task, "title" | "quantity">): string {
  return (task.quantity ?? 1) > 1 || /s$/i.test(task.title.trim()) ? "these" : "it";
}

/** The plan's own starting to-dos that a tool answers for, by the key they were made with. */
const TOOL_OF_RULE: Partial<Record<string, PlanTool>> = { "template:airport-pickups": "rides", "template:project-code": "money" };

type ToolsView = Pick<PlanHub, "data" | "words"> & Partial<Pick<PlanHub, "tools">>;

/**
 * The tool that has already done what a to-do asks, or null. A to-do never stays open beside a
 * tool that says the same thing is settled:
 *  - one the app made about a booking (the rule "things left" goes by too): that booking is
 *    booked, or dropped; a send-ahead once it has gone;
 *  - "Arrange airport pickups": Rides has everyone covered and nothing left to arrange;
 *  - "Note the project code": the plan has one.
 */
export function settledByTool(task: Pick<Task, "done" | "kind" | "bookingId" | "ruleKey" | "source">, view: ToolsView): PlanTool | null {
  if (task.done || task.kind !== "todo") return null;
  // Only a to-do the app made about that booking ("Reserve the ride"): one she wrote herself
  // and tied to it ("Tell Marisol which day the box arrives") is hers to tick.
  if (task.bookingId && task.source !== "user") {
    const booking = view.data.bookings.find((row) => row.id === task.bookingId);
    if (booking) {
      const gone = booking.details.kind === "shipment" ? booking.status === "done" || parcelsHaveGone(booking.details.parcels) : isSettled(booking);
      if (!counts(booking) || gone) return TOOL_FOR_KIND[booking.kind];
    }
  }
  const tool = task.ruleKey ? TOOL_OF_RULE[task.ruleKey] : undefined;
  if (tool === "rides") {
    const tile = view.tools?.find((entry) => entry.tool === "rides");
    return tile && tile.tone === "done" && tile.thing === null ? "rides" : null;
  }
  if (tool === "money") return view.data.plan.projectCode?.trim() ? "money" : null;
  return null;
}

/** Where an open to-do gets done, when a tool is the place: the project code is typed in Money, pickups are arranged in Rides. */
function wayTo(task: Pick<Task, "done" | "ruleKey">, view: Pick<PlanHub, "plan" | "words">): TaskModel["go"] {
  const tool = !task.done && task.ruleKey ? TOOL_OF_RULE[task.ruleKey] : undefined;
  if (tool === "money") return { label: "Add the project code", href: `/plans/${view.plan.id}/money/project-code` as Route };
  if (tool === "rides") return { label: `Open ${view.words.tools.rides}`, href: `/plans/${view.plan.id}/rides` as Route };
  return null;
}

function modelOf(task: Task, people: Map<string, Person>, today: LocalDate, byTool: string | null, go: TaskModel["go"]): TaskModel {
  const kind = task.kind as TaskKindKey;
  const owner = stillComing(task.assigneePersonId ? people.get(task.assigneePersonId) : undefined);
  const doer = nameOf(owner);
  const taker = stillComing(task.claimedByPersonId ? people.get(task.claimedByPersonId) : undefined);
  const typedName = !taker && task.claimedByName?.trim() ? task.claimedByName.trim() : null;
  const takerName = nameOf(taker) ?? typedName;
  const due = task.dueDate;
  const late = due !== null && !task.done && compareDates(today, due) > 0;
  // A day that has passed is said as what to do, never as a late chore ("was due …").
  const when = due ? (late ? "as soon as you can" : due === today ? "by today" : `by ${dayWords(due)}`) : null;
  const sub = byTool ? `Settled in ${byTool}` : kind === "bring" ? null : [doer, when].filter(Boolean).join(" · ") || null;
  return {
    id: task.id,
    kind,
    title: curly(task.quantity && task.quantity > 1 ? `${task.title} (${task.quantity})` : task.title),
    done: task.done || byTool !== null,
    essential: task.essential,
    byTool,
    go: byTool ? null : go,
    // A line that opens with the date reads as a sentence: "By Mon Dec 14".
    sub: sub ? sub[0].toUpperCase() + sub.slice(1) : null,
    note: task.notes ? curly(task.notes) : null,
    taken: kind === "bring" && takerName ? (takerName === "You" ? `You’re bringing ${itOrThese(task)}` : `${takerName}’s bringing ${itOrThese(task)}`) : null,
    values: {
      title: task.title,
      who: kind === "bring" ? (taker ? taker.id : typedName ? "typed" : "") : (owner?.id ?? ""),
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
export function tasksModel(view: Pick<PlanHub, "data" | "today" | "plan" | "words"> & Partial<Pick<PlanHub, "tools">>): TasksModel {
  const { data, today, plan } = view;
  const people = new Map<string, Person>(data.people.map((person) => [person.id, person]));
  const rows = [...data.tasks];
  // A to-do its own tool has already done is done, ticked or not: it never stays open beside "Everyone has a ride".
  const byTool = new Map<string, string>();
  for (const task of rows) {
    const tool = settledByTool(task, view);
    if (tool) byTool.set(task.id, view.words.tools[tool]);
  }
  const finished = (task: Task) => task.done || byTool.has(task.id);
  const open = rows.filter((task) => !finished(task) && task.kind !== "bring");
  const todoRows = open.filter((task) => task.kind === "todo").sort(byDue);
  const packRows = open.filter((task) => task.kind === "packing").sort((a, b) => a.sortOrder - b.sortOrder);
  const bringRows = rows.filter((task) => task.kind === "bring").sort((a, b) => a.sortOrder - b.sortOrder);
  const doneRows = rows.filter((task) => finished(task) && task.kind !== "bring").sort((a, b) => (b.doneAt?.getTime() ?? 0) - (a.doneAt?.getTime() ?? 0) || a.sortOrder - b.sortOrder);
  const model = (task: Task) => modelOf(task, people, today, byTool.get(task.id) ?? null, wayTo(task, view));

  const count = open.length;
  const first = todoRows[0] ?? packRows[0] ?? null;
  const firstDue = first?.dueDate ?? null;
  const firstLine = first ? `Next: ${curly(first.title)}${!firstDue ? "" : compareDates(today, firstDue) > 0 ? ", as soon as you can" : `, by ${firstDue === today ? "today" : dayWords(firstDue)}`}.` : null;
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

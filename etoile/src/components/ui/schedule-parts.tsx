import { Check, ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Standalone } from "@/components/shell/chrome";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { DateBlock } from "./rows";
import { tidy } from "./text";

// The schedule, and the things to do. None of these is drawn in DESIGN.md as a part of its
// own; each is built from parts that are: the date block of "The plan", a row of a card (72
// tall, a bold line and a quiet one, a chevron when it goes somewhere), the tick of a finished
// thing, the underlined link beside a heading. See them at /dev/kit/schedule.
//
//   <DayChoice>    a day to pick: its date block, what is on it so far, a chevron
//   <StopFoot>     the line under a stop's words: where it stands, and <ChangeWord>
//   <ChangeWord>   the word "Change" on a row that is itself the way to change the thing
//   <TodoRow>      a thing to do: its tick, what it is, who has it and by when, and Change
//   <TickButton>   the tick itself: one press marks it done, another brings it back
//   <PrintSheet>   a page for a printer: ink on white, no app around it (<PrintPaper> is the sheet alone)
//   <PrintDay>, <PrintStop>   a day and its stops on that page

// --- a day to pick --------------------------------------------------------------------------------

type DayChoiceOwn = {
  /** "Thu" */
  weekday: string;
  /** "Dec 24" */
  date: string;
  /** What is on that day so far: "Christmas Eve dinner and 2 more", or "Nothing yet". */
  title: ReactNode;
  /** One quiet line: "Day 6 · Today". */
  sub?: ReactNode;
  className?: string;
};

/**
 * One day in a list of days to choose from ("Pick a day"): the date block that leads a day
 * of the plan, what is on it so far, and a chevron. The whole row is one target, 80 tall. Put
 * them in a <RowList as="ul">.
 *
 *   <DayChoice href={…} weekday="Thu" date="Dec 24" title="Christmas Eve dinner" sub="Day 6" />
 */
export function DayChoice({ weekday, date, title, sub, className, ...rest }: DayChoiceOwn & PressableProps) {
  return (
    <li className={className}>
      <Pressable {...rest} className="flex min-h-20 w-full items-center gap-3.5 py-3 text-left">
        <DateBlock weekday={weekday} date={date} />
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="text-17 leading-[1.3] [overflow-wrap:anywhere]">{tidy(title)}</b>
          {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
        </span>
        <ChevronRight className="size-5 flex-none text-ink-3" strokeWidth={2} aria-hidden="true" />
      </Pressable>
    </li>
  );
}

// --- under a stop ---------------------------------------------------------------------------------

/**
 * The line under a stop's words (a <StopRow>'s `tag`): where the thing stands as a small
 * <Status>, and, for something the person added themselves, <ChangeWord>. They sit side by
 * side and wrap when the words are long.
 *
 *   <StopRow href={…} … tag={<StopFoot><Status kind="plain" size="s">On the family’s page</Status><ChangeWord /></StopFoot>} />
 */
export function StopFoot({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx("flex flex-wrap items-center gap-x-3 gap-y-1", className)}>{children}</span>;
}

/**
 * The word "Change", on a row that is itself the link to where the thing is changed. A row has
 * no room for the Change pill beside a time and three lines of words, so the row is the target
 * and this says what pressing it does: 13px bold, underlined in starlight like the link beside
 * a heading. It is not a control of its own; never use it outside a pressable row.
 */
export function ChangeWord({ children = "Change" }: { children?: ReactNode }) {
  return <span className="text-13 font-bold text-ink underline decoration-star-ink decoration-2 underline-offset-4">{children}</span>;
}

// --- a thing to do --------------------------------------------------------------------------------

/**
 * The tick of a thing to do: a 44px target around a 28px circle, empty until it is done and
 * then filled with ink and a tick. It is a submit button, so it works in a plain
 * <form action={…}>; `label` says what pressing it does ("Tick off Hold the mail").
 */
export function TickButton({ done, label, busy = false, className, ...rest }: { done: boolean; /** What pressing it does, for a screen reader. */ label: string; busy?: boolean } & Omit<ComponentProps<"button">, "children" | "aria-label">) {
  return (
    <button
      type="submit"
      {...rest}
      aria-label={label}
      aria-busy={busy || undefined}
      className={cx("grid size-11 flex-none place-items-center rounded-full motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.92]", busy && "cursor-progress", className)}
    >
      <span aria-hidden="true" data-mark="" className={cx("grid size-7 place-items-center rounded-full", done ? "bg-primary text-on-primary" : "bg-surface edge")}>
        <Check className={cx("size-4", !done && "opacity-0")} strokeWidth={3} />
      </span>
    </button>
  );
}

/**
 * A thing to do, as a row: its tick, what it is, one quiet line (who has it and by when), and
 * whatever changes it at the end. A row that is done keeps its filled tick and goes quieter.
 * With large text the control at the end drops under the words.
 *
 *   <TodoRow tick={<TickButton done={false} label="Tick off Hold the mail" />} title="Hold the mail"
 *     sub="Rob · by Fri Dec 18" end={<ChangeButton what="Hold the mail" … />} />
 */
export function TodoRow({
  tick,
  title,
  sub,
  note,
  done = false,
  end,
  as: Tag = "li",
  className,
}: {
  /** The <TickButton>, in its form. Left out for a row that is not ticked off (something to bring). */
  tick?: ReactNode;
  title: ReactNode;
  /** "Rob · by Fri Dec 18", or a <Status>. */
  sub?: ReactNode;
  /** A note written on it, in ordinary weight, on a row of its own under the words. */
  note?: ReactNode;
  done?: boolean;
  /** The control that changes it: a Change pill. */
  end?: ReactNode;
  as?: "li" | "div";
  className?: string;
}) {
  return (
    <Tag className={cx("flex min-h-[72px] flex-wrap items-center gap-x-3 gap-y-2 py-3", className)}>
      {tick}
      <span className="flex min-w-0 flex-[1_1_8rem] flex-col gap-0.5">
        <b className={cx("text-17 leading-[1.3] [overflow-wrap:anywhere]", done && "font-semibold text-ink-2")}>{tidy(title)}</b>
        {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
      </span>
      {end}
      {/* The note gets the whole row under the words, indented to them, as a reason does under an answer. */}
      {note ? <span className={cx("flex-[1_0_100%] text-15 text-ink-2 [overflow-wrap:anywhere]", tick ? "pl-14" : undefined)}>{tidy(note)}</span> : null}
    </Tag>
  );
}

// --- a page for a printer -------------------------------------------------------------------------

// Paper is white and its words are night, whatever theme the screen is in: inside the sheet
// the colour tokens are the light ones again, so every part of the system drawn on it (a
// lockup, a status) is ink on white too.
const PAPER =
  "[--bg:#FFFFFF] [--surface:#FFFFFF] [--surface-2:#EBEFF6] [--surface-3:#DFE5EF] [--line:#D9DFEA] [--ink:#0E1730] [--ink-2:#434D68] [--ink-3:#5C6782] [--primary:#0E1730] [--on-primary:#FFFFFF] [--star-ink:#A86400]";

/**
 * The sheet itself: white paper with ink on it, the plan's name over a rule, then the days.
 * <PrintSheet> lays it on a page of its own; it is exported for the gallery, which shows a
 * sheet lying among other things.
 */
export function PrintPaper({
  title,
  sub,
  foot,
  headingLevel: Heading = "h1",
  className,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  foot?: ReactNode;
  /** The sheet's own title is the page's heading; say otherwise where the sheet lies inside another page. */
  headingLevel?: "h1" | "h2" | "h3";
  className?: string;
  children: ReactNode;
}) {
  return (
    <article className={cx(PAPER, "rounded-card bg-surface px-5 py-6 text-ink shadow-card rail:px-10 rail:py-9 print:rounded-none print:p-0 print:shadow-none", className)}>
      <header className="border-b-2 border-ink pb-4">
        <Heading className="moment text-28 [overflow-wrap:anywhere]">{title}</Heading>
        {sub ? <p className="mt-1 text-17 text-ink-2">{tidy(sub)}</p> : null}
      </header>
      {children}
      {foot ? <footer className="mt-8 border-t border-line pt-3 text-13 font-semibold text-ink-3">{tidy(foot)}</footer> : null}
    </article>
  );
}

/**
 * A page for a printer: a white sheet with ink on it and nothing of the app around it. On a
 * screen it is the sheet lying on the page (in either theme), with `tools` above it (a way
 * back, the button that prints); on paper only the sheet is printed. It is a whole screen: it
 * brings its own <main> and asks the tabs to step aside.
 *
 *   <PrintSheet title="Hartley Family Christmas" sub="Dec 21–29 · Orlando, Florida" tools={…} foot="Printed from Étoile">
 *     <PrintDay title="Mon Dec 21" note="Day 1">
 *       <PrintStop time={<Time … variant="lockup" size="s" />} title="Check in at Lakeside house" sub="Everyone" />
 *     </PrintDay>
 *   </PrintSheet>
 */
export function PrintSheet({ title, sub, tools, foot, className, children }: { title: ReactNode; sub?: ReactNode; /** Shown on a screen only. */ tools?: ReactNode; foot?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <main className={cx("mx-auto w-full max-w-[720px] px-4 pt-[calc(16px+env(safe-area-inset-top))] pb-16 print:max-w-none print:p-0", className)}>
      <Standalone />
      {/* On paper the page behind the sheet is white as well, whatever the screen's theme. */}
      <style>{"@media print{html,body{background:#fff!important}@page{margin:16mm 14mm}}"}</style>
      {tools ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">{tools}</div> : null}
      <PrintPaper title={title} sub={sub} foot={foot}>
        {children}
      </PrintPaper>
    </main>
  );
}

/** A day on a printed page: its heading over a hairline, then its stops. A short day is kept on one page. */
export function PrintDay({ title, note, children }: { /** "Mon Dec 21" */ title: ReactNode; /** "Day 1" */ note?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-7 break-inside-avoid-page">
      <h2 className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 text-20 font-bold">
        <span>{tidy(title)}</span>
        {note ? <span className="flex-none text-13 font-semibold text-ink-2">{tidy(note)}</span> : null}
      </h2>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

/** A stop on a printed page: the time both ways, what it is, and one quiet line. Never split across two pages. */
export function PrintStop({ time, title, sub }: { /** The time, both ways: <Time variant="lockup" size="s" … />. */ time: ReactNode; title: ReactNode; sub?: ReactNode }) {
  return (
    // With large text the words drop under the time instead of being squeezed beside it.
    <li className="flex break-inside-avoid flex-wrap items-start gap-x-4 gap-y-1 py-2.5">
      <span className="w-[5.5rem] flex-none">{time}</span>
      <span className="flex min-w-0 flex-[1_1_10rem] flex-col">
        <b className="text-17 leading-[1.3] [overflow-wrap:anywhere]">{tidy(title)}</b>
        {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
      </span>
    </li>
  );
}

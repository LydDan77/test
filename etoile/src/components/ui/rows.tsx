import type { LucideIcon } from "lucide-react";
import { ArrowUpRight, Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar, AvatarStack, type StackPerson, type Tint } from "./avatar";
import { Bubble } from "./bubble";
import { ChangeButton } from "./button";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { Hint } from "./tag";
import { tidy } from "./text";

// List rows (DESIGN.md section 7). Rows sit inside one card, separated by a hairline, each at
// least 72 tall. A row leads with a picture (an icon circle, a small sky if it is about a
// place, a date block, initials), then one bold line and one quieter line. If the row does
// something, its button or chevron is inside it.
//
//   <RowList>…rows…</RowList>      the card, with the hairlines
//   NoteRow    a short note               76   icon circle or small sky
//   DayRow     a day of the plan          80   a 60 by 56 date block
//   BringRow   something to bring         76   ends with a status or a button
//   LookRow    a filled-in answer         72   40px icon circle; ends with Change; a reason underneath
//   StopRow    a stop on travel day       72   the time lockup, small
//   WhoIsRow   where someone is           72   up to three initials and a count (inside <WhoIsList>)
//   PersonCell a person                        56px initial, name, status; three to a row (<PeopleGrid>)
//   WhereRow   a place to search          72   a 48px ink letter tile; ends with an out-arrow. Its own card.
//   ChoiceRow  a big choice               76   44px icon circle; ends with a chevron. Its own card.
//   PlanRow    another plan              122   a 92px thumbnail, its name, place and dates, its next thing

/** The card that holds rows: white, radius 24, a hairline between one row and the next. */
export function RowList({
  as: Tag = "div",
  className,
  children,
  ...rest
}: {
  as?: "div" | "ul" | "ol";
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <Tag {...rest} className={cx("divide-y divide-line rounded-card bg-surface px-4 py-1 shadow-card", className)}>
      {children}
    </Tag>
  );
}

// --- a short note ----------------------------------------------------------------------------

type NoteOwn = {
  icon?: LucideIcon;
  /** The gold circle: the note is about the one thing that needs you. */
  next?: boolean;
  /** Instead of the icon circle: a small sky (44px, radius 14) for a note about a place. */
  lead?: ReactNode;
  /** A note that is only read: it goes nowhere and cannot be pressed (the landing page's three lines). */
  still?: boolean;
  className?: string;
  /** One sentence. Put what matters in <strong>: "<strong>Book the minivan by Dec 5.</strong> Holiday rentals sell out." */
  children: ReactNode;
};

export function NoteRow({ icon, next, lead, still = false, className, children, ...rest }: NoteOwn & PressableProps) {
  const row = cx("flex min-h-[76px] w-full items-center gap-3.5 py-3.5 text-left", className);
  const inside = (
    <>
      {lead ?? <Bubble icon={icon} next={next} />}
      <p className="min-w-0 text-17 leading-[1.38] text-pretty text-ink-2 [&_strong]:text-ink">{tidy(children)}</p>
    </>
  );
  // Nothing to press: a plain row, not a button that does nothing.
  if (still) return <div className={row}>{inside}</div>;
  return (
    <Pressable {...rest} className={row}>
      {inside}
    </Pressable>
  );
}

// --- a day of the plan -----------------------------------------------------------------------

/** The 60 by 56 block that leads a day: "Sat" over "Dec 19". In rem, so it grows with its words. */
export function DateBlock({ weekday, date, className }: { weekday: string; date: string; className?: string }) {
  return (
    <span className={cx("flex min-h-[3.5rem] min-w-[3.75rem] flex-none flex-col items-center justify-center rounded-chip bg-surface-2 px-1 py-1 leading-[1.15]", className)}>
      <span className="text-13 font-semibold text-ink-2">{weekday}</span>
      <b className="text-15 font-extrabold whitespace-nowrap">{date}</b>
    </span>
  );
}

export function DayRow({
  weekday,
  date,
  title,
  sub,
  icon: Icon,
  as: Tag = "li",
  className,
}: {
  /** "Sat" */
  weekday: string;
  /** "Dec 19" */
  date: string;
  title: ReactNode;
  sub?: ReactNode;
  /** What kind of day it is, quietly, at the end of the row. */
  icon?: LucideIcon;
  as?: "li" | "div";
  className?: string;
}) {
  return (
    <Tag className={cx("flex min-h-20 items-center gap-3.5 py-3", className)}>
      <DateBlock weekday={weekday} date={date} />
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-17 leading-[1.3]">{tidy(title)}</b>
        {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
      </span>
      {Icon ? <Icon className="size-6 flex-none text-ink-3" strokeWidth={2} aria-hidden="true" /> : null}
    </Tag>
  );
}

// --- something to bring ----------------------------------------------------------------------

export function BringRow({
  title,
  status,
  action,
  as: Tag = "li",
  className,
}: {
  title: ReactNode;
  /** A <Status>: "Megan's bringing these", "Nobody yet". No star here: a star is a yes to the plan. */
  status: ReactNode;
  /** "I'll bring it" */
  action?: ReactNode;
  as?: "li" | "div";
  className?: string;
}) {
  return (
    <Tag className={cx("flex min-h-[76px] flex-wrap items-center gap-3 py-3.5", className)}>
      <span className="flex flex-[1_1_9rem] flex-col gap-0.5">
        <b className="text-17">{tidy(title)}</b>
        {status}
      </span>
      {action}
    </Tag>
  );
}

// --- a filled-in answer ("Here's what we'll look for") ----------------------------------------

/**
 * What the app already knows, filled in, with Change beside it and the reason underneath.
 * Avoid a form: show the answer and let the person change it.
 *
 *   <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM"
 *     because="30 minutes after you land" becauseIcon={PlaneLanding} change={{ href: … }} />
 */
export function LookRow({
  icon,
  label,
  value,
  sub,
  because,
  becauseIcon,
  change,
  className,
}: {
  icon: LucideIcon;
  /** What it is: "Pick up" */
  label: string;
  /** The answer: "Orlando airport (MCO)" */
  value: ReactNode;
  sub?: ReactNode;
  /** Why the app chose it, as a chip on its own row: "30 minutes after you land". */
  because?: ReactNode;
  becauseIcon?: LucideIcon;
  /** Where Change goes, or what it does. Leave it out for an answer that cannot be changed here. */
  change?: PressableProps;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-wrap items-start gap-x-3 py-3.5", className)}>
      <Bubble icon={icon} size="s" />
      <div className="flex min-w-0 flex-[1_1_8rem] flex-col">
        <span className="text-15 font-semibold text-ink-2">{label}</span>
        <span className="text-17 leading-[1.3] font-bold">{tidy(value)}</span>
        {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
      </div>
      {change ? <ChangeButton what={label.toLowerCase()} {...change} /> : null}
      {because ? (
        // The reason gets the whole row under the answer, indented to the words.
        <span className="flex flex-[1_0_100%] pl-[52px]">
          <Hint icon={becauseIcon} className="mt-2">
            {because}
          </Hint>
        </span>
      ) : null}
    </div>
  );
}

/** The card that holds LookRows. */
export function LookList({ className, children, ...rest }: { className?: string; children: ReactNode; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <div {...rest} className={cx("divide-y divide-line rounded-card bg-surface px-4 py-0.5 shadow-card", className)}>
      {children}
    </div>
  );
}

// --- a stop on travel day --------------------------------------------------------------------

type StopOwn = {
  /** The time, both ways: <Time variant="lockup" size="s" … />. */
  time: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  /** A status or one bold line under the words ("On time, checked 8:05 AM"; "Orlando time from here on"). */
  tag?: ReactNode;
  className?: string;
};

export function StopRow({ time, title, sub, tag, className, ...rest }: StopOwn & PressableProps) {
  const pressable = rest.href !== undefined || ("onClick" in rest && rest.onClick !== undefined);
  const inner = (
    <>
      <span className="w-[5.125rem] flex-none">{time}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-17 leading-[1.3]">{tidy(title)}</b>
        {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
        {tag ? <span className="mt-[5px]">{tag}</span> : null}
      </span>
      {pressable ? <ChevronRight className="size-5 flex-none self-center text-ink-3" strokeWidth={2} aria-hidden="true" /> : null}
    </>
  );
  const classes = cx("flex min-h-[72px] w-full items-start gap-3 py-[13px] text-left", className);
  return pressable ? (
    <Pressable {...rest} className={classes}>
      {inner}
    </Pressable>
  ) : (
    <div className={classes}>{inner}</div>
  );
}

/** One bold line under a stop, for a fact the rest of the day hangs on: "Orlando time from here on". */
export function StopNote({ children }: { children: ReactNode }) {
  return <span className="block text-13 font-bold text-ink">{tidy(children)}</span>;
}

/** The line that says where she is now, above the stops: a dot, "Now", and a few words. */
export function NowLine({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p className={cx("flex min-h-12 items-center gap-2 text-15 text-ink-2 [&_b]:text-ink", className)}>
      <span aria-hidden="true" className="mr-1 ml-0.5 size-2.5 flex-none rounded-full bg-ink shadow-[0_0_0_4px_var(--surface-3)]" />
      <span>{tidy(children)}</span>
    </p>
  );
}

// --- where someone is ------------------------------------------------------------------------

/**
 * The card of "who's where" rows. The initials share one column across the rows, so every name
 * starts on the same line.
 */
export function WhoIsList({ className, children, ...rest }: { className?: string; children: ReactNode; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <ul {...rest} className={cx("grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-card bg-surface px-4 py-1 shadow-card", className)}>
      {children}
    </ul>
  );
}

export function WhoIsRow({
  people,
  names,
  status,
  asOf,
  className,
}: {
  /** Who is in this group. At most three initials are shown, then a count. */
  people: readonly StackPerson[];
  /** The names, written out: "You, Nora, Elsie and June". */
  names: ReactNode;
  /** A <Status>: under way ("In the air from London") or not started ("At home. Leaving 9:30 AM"). */
  status: ReactNode;
  /** Where the fact came from and when: "British Airways, 8:05 AM". */
  asOf?: ReactNode;
  className?: string;
}) {
  return (
    <li className={cx("col-span-full grid min-h-[72px] grid-cols-subgrid items-center border-line py-3 [&+&]:border-t", className)}>
      <AvatarStack people={people} max={3} overlap={8} className="min-w-14" />
      <span className="flex min-w-0 flex-col">
        <b className="text-17 leading-[1.3]">{names}</b>
        {status}
        {asOf ? <span className="pl-[25px] text-13 text-ink-3">{tidy(asOf)}</span> : null}
      </span>
    </li>
  );
}

// --- a person --------------------------------------------------------------------------------

/** The card of people, three to a row. */
export function PeopleGrid({ className, children, ...rest }: { className?: string; children: ReactNode; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <ul {...rest} className={cx("grid grid-cols-3 gap-x-1 gap-y-5 rounded-card bg-surface px-2 py-5 shadow-card", className)}>
      {children}
    </ul>
  );
}

export function PersonCell({
  name,
  you = false,
  tint,
  waiting = false,
  status,
  className,
}: {
  name: string;
  /** Adds a quiet "(you)" after the name. */
  you?: boolean;
  tint?: Tint;
  /** No reply yet: the initial sits in a dashed outline. */
  waiting?: boolean;
  /** A small <Status size="s">: "Coming", "No reply yet", "Flight booked". */
  status: ReactNode;
  className?: string;
}) {
  return (
    <li className={cx("flex flex-col items-center text-center", className)}>
      <Avatar name={name} tint={tint} waiting={waiting} size="l" />
      <span className="mt-1.5 text-17 leading-[1.3] font-bold [overflow-wrap:anywhere]">
        {name}
        {you ? <span className="font-medium text-ink-2"> (you)</span> : null}
      </span>
      <span className="flex justify-center [&>span]:gap-[5px]">{status}</span>
    </li>
  );
}

// --- a place to search -----------------------------------------------------------------------

type WhereOwn = {
  /** The seller's name: "Kayak". Its first letter is the tile. */
  name: string;
  /** One line about it: "Compares all the rental companies". */
  sub?: ReactNode;
  className?: string;
};

/** A seller's site to open, already filled in. Its own card; ends with an out-arrow. */
export function WhereRow({ name, sub, className, ...rest }: WhereOwn & PressableProps) {
  return (
    <Pressable {...rest} className={cx("flex min-h-[72px] w-full items-center gap-3.5 rounded-tile bg-surface py-3 pr-4 pl-3 text-left shadow-card", className)}>
      <span aria-hidden="true" className="grid size-12 flex-none place-items-center rounded-chip bg-primary text-20 font-extrabold text-on-primary">
        {Array.from(name.trim())[0]?.toLocaleUpperCase("en-US") ?? "?"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-18 leading-[1.25] font-bold">{name}</span>
        {sub ? <span className="block text-15 text-ink-2">{tidy(sub)}</span> : null}
      </span>
      <ArrowUpRight className="size-[22px] flex-none text-ink" strokeWidth={2} aria-hidden="true" />
    </Pressable>
  );
}

// --- a big choice ----------------------------------------------------------------------------

type ChoiceOwn = {
  icon?: LucideIcon;
  title: ReactNode;
  sub?: ReactNode;
  /**
   * For a set where one is the current one (the theme under You): the current row ends with a
   * tick instead of a chevron, and the others with nothing.
   */
  selected?: boolean;
  className?: string;
};

/** One of two or three big choices ("A trip", "A family get-together", "Work travel"). Its own card. */
export function ChoiceRow({ icon, title, sub, selected, className, ...rest }: ChoiceOwn & PressableProps) {
  return (
    <Pressable {...rest} className={cx("flex min-h-[76px] w-full items-center gap-3.5 rounded-tile bg-surface p-3.5 text-left shadow-card", className)}>
      {icon ? <Bubble icon={icon} /> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-18 leading-[1.25]">{tidy(title)}</b>
        {sub ? <span className="text-15 leading-[1.35] text-ink-2">{tidy(sub)}</span> : null}
      </span>
      {selected === undefined ? (
        <ChevronRight className="size-5 flex-none text-ink-3" strokeWidth={2} aria-hidden="true" />
      ) : selected ? (
        <span aria-hidden="true" className="grid size-6 flex-none place-items-center rounded-full bg-primary text-on-primary">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      ) : (
        <span aria-hidden="true" className="size-6 flex-none rounded-full edge" />
      )}
    </Pressable>
  );
}

// --- another plan ----------------------------------------------------------------------------

type PlanOwn = {
  /** The plan's small picture (92px, radius 20, no names): a thumbnail from src/components/sky. */
  thumb?: ReactNode;
  name: ReactNode;
  /** Place and dates: "Austin · Jan 12–15". */
  where?: ReactNode;
  /** Its next thing as a <Status kind="next">, or "All set" with a tick. */
  status?: ReactNode;
  className?: string;
};

/** A row for another plan, as one link: its picture, its name in the moment face, and what it needs. */
export function PlanRow({ thumb, name, where, status, className, ...rest }: PlanOwn & PressableProps) {
  return (
    <Pressable {...rest} className={cx("flex w-full items-center gap-3.5 rounded-card bg-surface p-3 text-left shadow-card", className)}>
      {thumb ?? <span aria-hidden="true" className="block size-[92px] flex-none rounded-tile bg-plate shadow-sky" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="moment text-24 leading-[1.15] [overflow-wrap:anywhere]">{name}</span>
        {where ? <span className="mt-[3px] mb-1.5 text-15 text-ink-2">{tidy(where)}</span> : null}
        {status}
      </span>
      <ChevronRight className="size-5 flex-none text-ink-3" strokeWidth={2} aria-hidden="true" />
    </Pressable>
  );
}

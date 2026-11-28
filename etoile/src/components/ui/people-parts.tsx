import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { Avatar, type Tint } from "./avatar";
import { Bubble } from "./bubble";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { tidy } from "./text";

// People, as lists you can act on. None of these is drawn in DESIGN.md as a part of its own;
// each is built from parts that are: the initials of the guest list (44px, a tint when coming,
// a dashed outline when there is no reply), a row of a card (72 tall, a bold line and a quiet
// one, a chevron when it goes somewhere), the card that holds rows, the quiet fill of a reason.
// See them at /dev/kit/people.
//
//   <GroupCard>     a household, a group or a team: its name, one quiet line, and its people
//   <PersonRow>     one person in a list: initials, name, where they stand, and a way in
//   <FactRow>       something the app knows about a person, with whatever changes it at the end
//   <GroupLabel>    a quiet label over a list inside a section: the day, the airport
//   <TimeGap>       where a stop's time goes when there is no time yet
//   <MessageBlock>  the words to send, already written, with the buttons that send them

/**
 * One person in a list: their initial (a dashed outline while there is no reply), their name,
 * where they stand as a word plus a shape, and one quiet line when there is more to say. With
 * an `href` or an `onClick` the whole row is one target and ends with a chevron.
 *
 *   <PersonRow name="Ruth Hartley" tint="dawn" status={<Status kind="done">Coming</Status>} href={…} />
 *   <PersonRow name="Dana Hartley" waiting status={<Status kind="wait">No reply yet</Status>} href={…} />
 */
export function PersonRow({
  name,
  you = false,
  tint,
  waiting = false,
  status,
  sub,
  as: Tag = "li",
  className,
  ...rest
}: {
  name: string;
  /** Adds a quiet "(you)" after the name. */
  you?: boolean;
  tint?: Tint;
  /** No reply yet: the initial sits in a dashed outline. */
  waiting?: boolean;
  /** A <Status>: "Coming", "No reply yet", "Can't make it". Always a word plus a shape. */
  status: ReactNode;
  /** One quiet line under it: "Child", or how they are travelling. */
  sub?: ReactNode;
  as?: "li" | "div";
  className?: string;
} & PressableProps) {
  const pressable = rest.href !== undefined || ("onClick" in rest && rest.onClick !== undefined);
  const inner = (
    <>
      <Avatar name={name} tint={tint} waiting={waiting} />
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-17 leading-[1.3] [overflow-wrap:anywhere]">
          {name}
          {you ? <span className="font-medium text-ink-2"> (you)</span> : null}
        </b>
        {status}
        {sub ? <span className="mt-0.5 text-15 text-ink-2">{tidy(sub)}</span> : null}
      </span>
      {pressable ? <ChevronRight className="size-5 flex-none text-ink-3" strokeWidth={2} aria-hidden="true" /> : null}
    </>
  );
  const row = "flex min-h-[72px] w-full items-center gap-3.5 py-3 text-left";
  return (
    <Tag className={className}>
      {pressable ? (
        <Pressable {...rest} className={row}>
          {inner}
        </Pressable>
      ) : (
        <div className={row}>{inner}</div>
      )}
    </Tag>
  );
}

/**
 * A household, a group or a team, as one card: its name, one quiet line ("From Seattle · 2 of 2
 * coming"), then its people as rows with a hairline between them. Give the head an `href` and it
 * is one link to the household, ending with a chevron. `foot` is for one button under the rows.
 * Without a `name` it is only the card of rows (people who are each on their own).
 *
 *   <GroupCard name="The Seattle Hartleys" sub="From Seattle · 2 of 2 coming" href={…}>
 *     <PersonRow … /><PersonRow … />
 *   </GroupCard>
 */
export function GroupCard({
  name,
  sub,
  href,
  headingLevel: Heading = "h3",
  foot,
  className,
  children,
  ...rest
}: {
  name?: string;
  sub?: ReactNode;
  /** Where the head goes: the household's own screen. */
  href?: Route;
  headingLevel?: "h2" | "h3";
  foot?: ReactNode;
  className?: string;
  /** The rows: <PersonRow> each. */
  children?: ReactNode;
  "aria-label"?: string;
}) {
  const head = name ? (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <Heading className="text-18 leading-[1.25] font-bold [overflow-wrap:anywhere]">{name}</Heading>
        {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
      </span>
      {href ? <ChevronRight className="size-5 flex-none text-ink-3" strokeWidth={2} aria-hidden="true" /> : null}
    </>
  ) : null;
  const headRow = "flex min-h-[60px] w-full items-center gap-3 py-3 text-left";
  return (
    <div {...rest} className={cx("divide-y divide-line rounded-card bg-surface px-4 py-1 shadow-card", className)}>
      {head ? (
        href ? (
          <Pressable href={href} className={headRow}>
            {head}
          </Pressable>
        ) : (
          <div className={headRow}>{head}</div>
        )
      ) : null}
      {children ? <ul className="divide-y divide-line">{children}</ul> : null}
      {foot ? <div className="flex flex-wrap gap-2.5 py-3.5">{foot}</div> : null}
    </div>
  );
}

/**
 * Something the app knows, filled in, with whatever changes it at the end of the row. It is
 * <LookRow> (and sits in a <LookList> beside LookRows) for the case where "Change" is not a
 * link but opens a sheet: `end` takes that control, which brings its own Change pill.
 *
 *   <FactRow icon={Phone} label="Phone and email" value="206-555-0113" sub="ruth@example.com" end={<FactChange … />} />
 */
export function FactRow({
  icon,
  label,
  value,
  sub,
  long = false,
  end,
  below,
  className,
}: {
  icon: LucideIcon;
  /** What it is: "Phone and email". */
  label: string;
  /** The answer, or what to say when there is none yet ("Not known yet"). */
  value: ReactNode;
  sub?: ReactNode;
  /** The answer is a sentence or more (a note): set in ordinary weight, so a paragraph does not shout. */
  long?: boolean;
  /** The control that changes it: a Change pill that opens a sheet. */
  end?: ReactNode;
  /** Under the answer, indented to the words: a button or two that use it ("Call", "Text"). */
  below?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-wrap items-start gap-x-3 py-3.5", className)}>
      <Bubble icon={icon} size="s" />
      <div className="flex min-w-0 flex-[1_1_8rem] flex-col">
        <span className="text-15 font-semibold text-ink-2">{label}</span>
        <span className={cx("text-17 whitespace-pre-line [overflow-wrap:anywhere]", long ? "leading-[1.4]" : "leading-[1.3] font-bold")}>{tidy(value)}</span>
        {sub ? <span className="text-15 text-ink-2 [overflow-wrap:anywhere]">{tidy(sub)}</span> : null}
      </div>
      {end}
      {below ? <div className="mt-3 flex flex-[1_0_100%] flex-wrap gap-2.5 pl-[52px]">{below}</div> : null}
    </div>
  );
}

/**
 * A quiet label over a list inside a section, one step under the section's own heading: the
 * day, the airport ("Sat, Dec 19 · MCO"). 15px bold in supporting ink, with a note at the end
 * of the line when there is one.
 */
export function GroupLabel({ id, as: Heading = "h3", note, className, children }: { id?: string; as?: "h3" | "h4"; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cx("mb-2 flex min-h-8 items-end justify-between gap-3 px-1", className)}>
      <Heading id={id} className="text-15 font-bold text-ink-2">
        {tidy(children)}
      </Heading>
      {note ? <span className="flex-none text-13 font-semibold text-ink-3">{tidy(note)}</span> : null}
    </div>
  );
}

/**
 * Where a stop's time goes when there is no time yet: two short words in the lockup's column
 * ("No time yet"), so the row keeps its shape and nothing reads as a time.
 *
 *   <StopRow time={<TimeGap>No time yet</TimeGap>} title="Dana and Chris (2)" … />
 */
export function TimeGap({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx("block pt-0.5 text-13 leading-[1.3] font-bold text-ink-3", className)}>{children}</span>;
}

/**
 * The words to send, already written: a message in a quiet block, exactly as it will be pasted
 * (its line breaks kept, its link whole and never cut), and under it the buttons that send it.
 * The app sends nothing itself: the buttons say "Share" and "Copy".
 *
 *   <MessageBlock label="The words to send" actions={<>…Share… …Copy…</>}>
 *     Hi Dana and Chris, here's our page for Christmas. …
 *   </MessageBlock>
 */
export function MessageBlock({ label, actions, className, children }: { /** For a screen reader: what the block is. */ label: string; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cx("w-full min-w-0", className)}>
      <blockquote aria-label={label} className="rounded-chip bg-surface-2 px-4 py-3.5 text-17 leading-[1.42] whitespace-pre-line text-ink [overflow-wrap:anywhere]">
        {children}
      </blockquote>
      {actions ? <div className="mt-3 flex flex-wrap gap-2.5">{actions}</div> : null}
    </div>
  );
}

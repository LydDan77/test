import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Bubble } from "./bubble";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { tidy } from "./text";

// Money. Not drawn in DESIGN.md as a part of its own; built from parts that are: a row of a
// card (72 tall, an icon circle, a bold line and a quiet one, a chevron when it goes
// somewhere) with the one thing a list of costs needs besides, the amount at the end of the
// first line. See it at /dev/kit/money.
//
//   <CostRow>   a cost in a list: what it was, who paid and how it is shared, and the amount

type CostOwn = {
  /** What kind of cost it is, as an icon circle (a bed, a fork, a plane). */
  icon?: LucideIcon;
  /** Instead of the icon circle: a person's initial (<Avatar>) for a row about a person. */
  lead?: ReactNode;
  /** What it was: "Dockside Pizza Co." Shown as typed; a long one wraps. */
  title: ReactNode;
  /** The amount, already written out in its own currency: "$141.40". */
  amount: string;
  /** Who paid and how it is shared: "You paid · split by household". */
  sub?: ReactNode;
  /** One more quiet line: the day, a line about it. */
  note?: ReactNode;
  /** Where it stands, as a small <Status>: "Not paid yet", "To claim back". */
  foot?: ReactNode;
  /** Booked or expected, not paid: the amount is set lighter. Say so in `foot` as well. */
  quiet?: boolean;
  as?: "li" | "div";
  className?: string;
};

/**
 * One cost in a list of costs. Put them in a <RowList as="ul">. With an `href` the whole row is
 * one link to where the cost is changed, and ends with a chevron.
 *
 *   <CostRow href={…} icon={Utensils} title="Dockside Pizza Co." amount="$141.40"
 *     sub="You paid · split by household" note="Thu Nov 26" />
 *
 * The amount stands at the end of the first line in tabular numerals, so a list of them reads
 * down the right edge. A long name wraps beside it, and an amount too wide to stand beside the
 * name goes under it; neither is ever cut.
 */
export function CostRow({ icon, lead, title, amount, sub, note, foot, quiet = false, as: Tag = "li", className, ...rest }: CostOwn & Partial<PressableProps>) {
  const pressable = rest.href !== undefined || ("onClick" in rest && rest.onClick !== undefined);
  const inner = (
    <>
      {lead ?? <Bubble icon={icon} />}
      <span className="flex min-w-0 flex-1 flex-col">
        {/* The name wraps beside the amount, which keeps the right edge. When there is no room
            for both (a very large amount, or large text) the amount goes under the name, still
            at the right edge. */}
        <span className="flex flex-wrap items-baseline gap-x-3">
          <b className="min-w-0 flex-[1_1_8rem] text-17 leading-[1.3] [overflow-wrap:anywhere]">{tidy(title)}</b>
          <span className={cx("tabular ml-auto text-17 leading-[1.3] whitespace-nowrap", quiet ? "font-semibold text-ink-2" : "font-bold")}>{amount}</span>
        </span>
        {sub ? <span className="text-15 text-ink-2">{tidy(sub)}</span> : null}
        {note ? <span className="text-15 text-ink-2">{tidy(note)}</span> : null}
        {foot ? <span className="mt-[5px] flex flex-wrap items-center gap-x-3 gap-y-1">{foot}</span> : null}
      </span>
      {pressable ? <ChevronRight className="size-5 flex-none self-center text-ink-3" strokeWidth={2} aria-hidden="true" /> : null}
    </>
  );
  const classes = "flex min-h-[72px] w-full items-start gap-3.5 py-3.5 text-left";
  return (
    <Tag className={className}>
      {pressable ? (
        <Pressable {...(rest as PressableProps)} className={classes}>
          {inner}
        </Pressable>
      ) : (
        <div className={classes}>{inner}</div>
      )}
    </Tag>
  );
}

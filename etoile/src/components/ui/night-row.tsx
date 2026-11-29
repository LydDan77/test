import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { DateBlock } from "./rows";
import { tidy } from "./text";

// A night of the plan that can be opened (Food's "Which night"): a day of the plan (the same
// 60 by 56 date block as <DayRow>) as one link, with what the night is called, where it stands
// as a <Status>, and a chevron. It sits inside a <RowList as="ul">, a hairline between nights.
//
//   <RowList as="ul" aria-labelledby="h-nights">
//     <NightRow weekday="Sat" date="Dec 19" title="Arrival night" href={…}
//       status={<Status kind="wait">Nothing planned yet</Status>} />
//   </RowList>
//
// The status is always a word plus a shape: a tick when dinner is sorted, a half circle while
// an order is planned, a dashed circle when nothing is. Never colour alone.

type NightOwn = {
  /** "Sat" */
  weekday: string;
  /** "Dec 19" */
  date: string;
  /** What the night is called: "Arrival night", "Sun, Dec 20". */
  title: ReactNode;
  /** A <Status>: "Dinner from Luigi's Kitchen", "Groceries (planned)", "Nothing planned yet". */
  status: ReactNode;
  className?: string;
};

export function NightRow({ weekday, date, title, status, className, ...rest }: NightOwn & PressableProps) {
  return (
    <li className={cx("list-none", className)}>
      <Pressable {...rest} className="flex min-h-20 w-full items-center gap-3.5 rounded-chip py-3 text-left">
        <DateBlock weekday={weekday} date={date} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="text-17 leading-[1.3]">{tidy(title)}</b>
          {status}
        </span>
        <ChevronRight className="size-5 flex-none text-ink-3" strokeWidth={2} aria-hidden="true" />
      </Pressable>
    </li>
  );
}

import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { RoundButton } from "./button";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { tidy } from "./text";

// What is inside a sheet: its paper, and its answers. The dialog around them is <Sheet>
// (./sheet), a client component. These are plain components, so an answer can be given an icon
// from a server component as well.

/**
 * The paper of a sheet, without the dialog around it: the grabber, the kicker, the question,
 * the sentence, the answers, and the round Close button in its top corner. <Sheet> renders it;
 * it is exported for the gallery, which shows a sheet standing still.
 *
 * The Close button is always in reach: it is pinned to the paper's corner while the words
 * scroll under it (large text, a short screen). It comes last for the keyboard and a screen
 * reader, after the answers: the question is heard first. `onClose` makes it work; the gallery
 * shows it standing still with `closable`.
 *
 * A sheet that holds a place or airport field (<PlaceField>, <AirportField>) stands tall from
 * the moment it opens, so the field is near the top and the list of places has the screen
 * under it, above a phone's keyboard.
 */
export function SheetPaper({
  kicker,
  title,
  sub,
  titleId,
  subId,
  onClose,
  closable = onClose !== undefined,
  className,
  children,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  titleId?: string;
  subId?: string;
  /** Closes the sheet without answering. With it, the paper has its Close button. */
  onClose?: () => void;
  /** Show the Close button even with nothing to call (a sheet standing still in the gallery). */
  closable?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cx(
        "relative flex max-h-[calc(100dvh-24px)] w-full max-w-[430px] flex-col overflow-hidden rounded-t-sheet bg-surface shadow-float motion:animate-rise rail:rounded-sheet rail:motion:animate-pop",
        // a sheet with a place field in it: tall, so the list has room under the field
        "has-[[data-lookup]]:min-h-[calc(100dvh-24px)] rail:has-[[data-lookup]]:min-h-[min(38rem,calc(100dvh-48px))]",
        className,
      )}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2.5 pb-[calc(30px+env(safe-area-inset-bottom))] rail:pt-7 rail:pb-[30px]">
        <span aria-hidden="true" className="mx-auto mb-[18px] block h-[5px] w-10 rounded-[3px] bg-surface-3 rail:hidden" />
        {/* the words keep clear of the Close button in the corner */}
        {kicker ? <p className={cx("text-15 font-semibold text-ink-2", closable && "pr-12")}>{kicker}</p> : null}
        <h2 id={titleId} tabIndex={-1} data-sheet-title="" className={cx("moment mt-1 text-32 outline-none", closable && !kicker && "pr-12")}>
          {title}
        </h2>
        {sub ? (
          <p id={subId} className="mt-2 text-17 text-ink-2">
            {tidy(sub)}
          </p>
        ) : null}
        <div data-sheet-body="" className="mt-5 flex flex-col gap-2.5">
          {children}
        </div>
      </div>
      {closable ? <RoundButton kind="quiet" icon={X} label="Close" onClick={onClose} className="absolute top-2 right-2" /> : null}
    </div>
  );
}

type AnswerOwn = {
  icon: LucideIcon;
  /** A bold line: "Yes, I booked it". */
  title: ReactNode;
  /** A helper line: "Next: paste the confirmation". */
  sub?: ReactNode;
  /** The likely answer: first, and filled with ink. Its icon is a tick. One per sheet. */
  likely?: boolean;
  className?: string;
};

/** One answer in a sheet: at least 72 tall, radius 20, a 44px icon circle, a bold line and a helper line. */
export function Answer({ icon: Icon, title, sub, likely = false, className, ...rest }: AnswerOwn & PressableProps) {
  return (
    <Pressable
      {...rest}
      className={cx(
        "flex min-h-[72px] w-full items-center gap-3.5 rounded-tile py-3 pr-4 pl-3.5 text-left motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97]",
        likely ? "bg-primary text-on-primary" : "bg-surface-2 text-ink",
        className,
      )}
    >
      <span className={cx("grid size-11 flex-none place-items-center rounded-full", likely ? "bg-on-primary text-primary" : "bg-surface text-ink")}>
        <Icon className="size-6" strokeWidth={likely ? 2.8 : 2} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <b className="block text-18 leading-[1.25]">{tidy(title)}</b>
        {sub ? <span className={cx("block text-15", likely ? "text-on-primary opacity-[0.84]" : "text-ink-2")}>{tidy(sub)}</span> : null}
      </span>
    </Pressable>
  );
}

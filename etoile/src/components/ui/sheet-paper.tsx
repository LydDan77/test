import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { tidy } from "./text";

// What is inside a sheet: its paper, and its answers. The dialog around them is <Sheet>
// (./sheet), a client component. These are plain components, so an answer can be given an icon
// from a server component as well.

/**
 * The paper of a sheet, without the dialog around it: the grabber, the kicker, the question,
 * the sentence and the answers. <Sheet> renders it; it is exported for the gallery, which shows
 * a sheet standing still.
 */
export function SheetPaper({
  kicker,
  title,
  sub,
  titleId,
  subId,
  className,
  children,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  titleId?: string;
  subId?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cx(
        "max-h-[calc(100dvh-24px)] w-full max-w-[430px] overflow-y-auto rounded-t-sheet bg-surface px-5 pt-2.5 pb-[calc(30px+env(safe-area-inset-bottom))] shadow-float motion:animate-rise rail:rounded-sheet rail:pt-7 rail:pb-[30px] rail:motion:animate-pop",
        className,
      )}
    >
      <span aria-hidden="true" className="mx-auto mb-[18px] block h-[5px] w-10 rounded-[3px] bg-surface-3 rail:hidden" />
      {kicker ? <p className="text-15 font-semibold text-ink-2">{kicker}</p> : null}
      <h2 id={titleId} className="moment mt-1 text-32">
        {title}
      </h2>
      {sub ? (
        <p id={subId} className="mt-2 text-17 text-ink-2">
          {tidy(sub)}
        </p>
      ) : null}
      <div className="mt-5 flex flex-col gap-2.5">{children}</div>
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

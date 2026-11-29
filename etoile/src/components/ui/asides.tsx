import { ChevronDown, CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { tidy } from "./text";

// Asides: three small things said beside a screen's main content. None of them is drawn in
// DESIGN.md; each is built from parts that are (the "More" pill, a field's mistake line, the
// 13px "as of" line). See them at /dev/kit/plans.
//
//   <MoreFold>   the rest of a long list, folded behind one quiet pill ("See all 9")
//   <Problem>    an action that did not work, as a sentence under its button
//   <FinePrint>  a 13px line: where a fact came from, or what could not be reached

/**
 * The rest of a long list, folded away so a screen opens short ("don't be overwhelming"): show
 * the first few yourself, and put the others in here.
 *
 *   {cards.slice(0, 3)}
 *   <MoreFold more="See the other 6" fewer="Show fewer">{cards.slice(3)}</MoreFold>
 *
 * It is a native <details>, so it opens before the page's scripts arrive, by keyboard (Enter or
 * Space on the pill) and for a screen reader (which says whether it is open). The pill is the
 * system's "More" pill: 52 tall, the quiet fill, with a chevron that turns when it is open.
 */
export function MoreFold({
  more,
  fewer = "Show fewer",
  open = false,
  className,
  children,
}: {
  /** The words on the pill while the rest is folded away: "See the other 6". */
  more: ReactNode;
  /** The words once it is open. */
  fewer?: ReactNode;
  /** Start with the rest showing. */
  open?: boolean;
  className?: string;
  /** What is folded away. It appears under the pill, where the list continues, in the order it is read. */
  children: ReactNode;
}) {
  return (
    <details open={open || undefined} className={cx("group", className)}>
      <summary
        className={cx(
          "flex min-h-[52px] w-full cursor-pointer list-none items-center justify-center gap-1 rounded-pill bg-surface-2 px-4 py-2 text-center text-17 font-bold text-ink select-none",
          "motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97] [&::-webkit-details-marker]:hidden",
        )}
      >
        {/* Its own open state only (details[open] > summary): a fold inside an open fold must not read as open too. */}
        <span className="[details[open]>summary>&]:hidden">{tidy(more)}</span>
        <span className="hidden [details[open]>summary>&]:inline">{tidy(fewer)}</span>
        <ChevronDown className="size-[18px] flex-none motion:transition-transform motion:duration-[160ms] [details[open]>summary>&]:rotate-180" strokeWidth={2} aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}

/**
 * An action that did not work, said as a sentence right under the button that was pressed: an
 * alert icon and plain ink words, exactly as a field says a mistake. Never red, never a toast.
 * It is announced when it appears. Render it only while there is something to say.
 *
 *   {failed ? <Problem>{failed.error}</Problem> : null}
 */
export function Problem({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p role="alert" className={cx("mt-2 flex items-start gap-2 text-15 text-ink", className)}>
      <CircleAlert className="mt-px size-5 flex-none" strokeWidth={2} aria-hidden="true" />
      <span className="min-w-0">{tidy(children)}</span>
    </p>
  );
}

/**
 * Fine print: one quiet 13px line under a card or a list, for where a fact came from and when
 * ("Weather data by Open-Meteo.com"), or what could not be reached just now. Links inside it are
 * underlined; give them a 44px target with `min-h-11` only when they stand alone.
 */
export function FinePrint({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cx("mt-2.5 px-1 text-13 font-semibold text-ink-3 [&_a]:underline [&_a]:underline-offset-2", className)}>{tidy(children)}</p>;
}

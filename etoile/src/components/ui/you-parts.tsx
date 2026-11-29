import { ArrowDown, ArrowUp } from "lucide-react";
import type { ComponentProps, ReactNode, Ref } from "react";
import { cx } from "./cx";
import { Status } from "./status";
import { tidy } from "./text";

// You and the world clock. Neither screen is drawn in DESIGN.md; both are described in words
// (sections 9 and 10) and built from parts that are. Two things they need are not in the system
// yet, and are here. See them at /dev/kit/you.
//
//   <SavedNote>             a change, said in words beside the thing that changed ("Saved. …")
//   <OrderList> <OrderRow>  the clocks as rows with up, down and Remove (never drag alone)

/**
 * A change says it was saved, in words, beside the thing that changed: a tick and one plain
 * sentence, the way a status is always a word plus a shape. Never a toast (a toast is for a
 * star coming on).
 *
 * It is a live region, so keep it on the screen and change what is inside it: with nothing to
 * say it takes no room, and a screen reader hears the words when they arrive.
 *
 *   <SavedNote>{saved ? "Saved. Times show as 14:41 now." : null}</SavedNote>
 */
export function SavedNote({ className, children }: { className?: string; /** The sentence, or nothing yet. */ children?: ReactNode }) {
  return (
    <p role="status" className={cx(children ? "mt-2.5 px-1" : undefined, className)}>
      {children ? <Status kind="done">{children}</Status> : null}
    </p>
  );
}

/** The card that holds the rows of a list being put in order. An ordered list: the order is the point. */
export function OrderList({ className, children, ...rest }: { className?: string; children: ReactNode; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <ol {...rest} className={cx("divide-y divide-line rounded-card bg-surface px-4 py-0.5 shadow-card", className)}>
      {children}
    </ol>
  );
}

const ROUND =
  "grid size-11 flex-none place-items-center rounded-full bg-surface-2 text-ink motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97] " +
  // At the end of the list a button has nothing to do. It stays where it is and keeps the
  // keyboard's focus (a disabled button would drop it); it only says so, and looks it.
  "aria-disabled:cursor-not-allowed aria-disabled:bg-surface-3 aria-disabled:text-ink-3 aria-disabled:active:scale-100";

type RoundRest = Omit<ComponentProps<"button">, "className" | "children" | "type" | "aria-label" | "aria-disabled">;

/**
 * One row of a list being put in order: its name and one quiet line, then up, down and Remove.
 * Three real buttons, 44px each, so it works by touch, by keyboard and for a screen reader;
 * nothing is ever dragged. When the name is long the buttons take the next line.
 *
 *   <OrderList aria-label="Your places, in order">
 *     <OrderRow name="Minneapolis" sub="Home. Always first." fixed />
 *     <OrderRow name="London" sub="Megan" canUp={false} canDown up={{ onClick: … }} down={{ onClick: … }} remove={{ onClick: … }} />
 *   </OrderList>
 *
 * `canUp` and `canDown` say whether the row can move that way: when it cannot, the button says
 * so (aria-disabled) and ignores the press; do nothing in its handler either.
 */
export function OrderRow({
  name,
  sub,
  fixed = false,
  canUp = true,
  canDown = true,
  up,
  down,
  remove,
  upRef,
  downRef,
  className,
}: {
  /** What the row is: "London". Shown as typed; a long one wraps. */
  name: string;
  /** One quiet line: who is there, or why it cannot move. */
  sub?: ReactNode;
  /** A row that stays where it is and cannot be removed (home): it has no buttons. */
  fixed?: boolean;
  canUp?: boolean;
  canDown?: boolean;
  up?: RoundRest;
  down?: RoundRest;
  /** Left out, the row cannot be removed. */
  remove?: RoundRest;
  upRef?: Ref<HTMLButtonElement>;
  downRef?: Ref<HTMLButtonElement>;
  className?: string;
}) {
  return (
    <li className={cx("flex min-h-[72px] flex-wrap items-center justify-end gap-x-3 gap-y-2 py-3.5", className)}>
      {/* As wide as its words: a short name shares the line with the buttons, a long one takes its own. */}
      <span className="flex min-w-[5.5rem] flex-[1_1_auto] flex-col">
        <b className="text-17 leading-[1.3] [overflow-wrap:anywhere]">{name}</b>
        {sub ? <span className="text-15 text-ink-2 [overflow-wrap:anywhere]">{tidy(sub)}</span> : null}
      </span>
      {fixed ? null : (
        <span className="flex flex-none items-center gap-2">
          <button {...up} ref={upRef} type="button" aria-label={`Move ${name} up`} aria-disabled={canUp ? undefined : "true"} className={ROUND}>
            <ArrowUp className="size-5" strokeWidth={2} aria-hidden="true" />
          </button>
          <button {...down} ref={downRef} type="button" aria-label={`Move ${name} down`} aria-disabled={canDown ? undefined : "true"} className={ROUND}>
            <ArrowDown className="size-5" strokeWidth={2} aria-hidden="true" />
          </button>
          {remove ? (
            <button
              {...remove}
              type="button"
              aria-label={`Remove ${name}`}
              className="inline-flex min-h-11 min-w-[76px] flex-none items-center justify-center rounded-pill bg-surface-2 px-3 text-15 font-bold text-ink motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97]"
            >
              Remove
            </button>
          ) : null}
        </span>
      )}
    </li>
  );
}

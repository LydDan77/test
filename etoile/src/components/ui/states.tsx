import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Bubble } from "./bubble";
import { cx } from "./cx";
import { Lead } from "./section";
import { tidy } from "./text";

// Empty states, loading and errors (DESIGN.md section 7).

type StateOwn = {
  /** The 56px icon circle. */
  icon: LucideIcon;
  /** What is so, in the moment face at 28px: "No trips yet." / "We couldn't open Kayak just now." */
  title: ReactNode;
  /** One sentence: what will be here, or what is safe and what happens next. */
  children?: ReactNode;
  /** The one filled button: <Button kind="primary" size="main" …>. */
  action?: ReactNode;
  /** A soft alternative under it. */
  second?: ReactNode;
  headingLevel?: "h1" | "h2";
  className?: string;
};

function StateBlock({ icon, title, children, action, second, headingLevel: Heading = "h2", className, alert }: StateOwn & { alert: boolean }) {
  return (
    <div className={cx("flex flex-col items-stretch", className)}>
      <div role={alert ? "alert" : undefined}>
        <Bubble icon={icon} size="l" className="mb-3.5" />
        <Heading className="moment text-28">{tidy(title)}</Heading>
        {children ? <Lead className="mt-1.5">{children}</Lead> : null}
      </div>
      {action ? <div className="mt-5 flex">{action}</div> : null}
      {second ? <div className="mt-2.5 flex">{second}</div> : null}
    </div>
  );
}

/**
 * Nothing here yet. Say what will be here and offer the one thing to do about it.
 * No star, no gold: an empty list is not something that needs you.
 *
 *   <EmptyState icon={Luggage} title="Nothing planned yet."
 *     action={<Button kind="primary" size="main" href="/plans/new">Plan something new</Button>}>
 *     A trip, a family get-together or work travel: it shows up here once you start one.
 *   </EmptyState>
 */
export function EmptyState(props: StateOwn) {
  return <StateBlock {...props} alert={false} />;
}

/**
 * Something went wrong. What happened, what is safe and what happens next in one sentence, a
 * filled "Try again", a soft alternative. Under it, list "What we're holding for you" with a
 * LookList so the person can see nothing was lost. No star, no gold, no red; nothing shakes.
 * It is announced when it appears.
 *
 *   <ErrorState icon={CloudOff} title="We couldn't open Kayak just now."
 *     action={<Button kind="primary" size="main" icon={RotateCw} onClick={retry}>Try again</Button>}
 *     second={<Button size="main" href={…} external iconEnd={ArrowUpRight}>Try Expedia instead</Button>}>
 *     Your search is saved and nothing was lost. It's usually back within a minute.
 *   </ErrorState>
 */
export function ErrorState(props: StateOwn) {
  return <StateBlock {...props} alert />;
}

// --- loading ---------------------------------------------------------------------------------
// Paper first: each card at its real size with quiet blocks where its lines will be. No shimmer,
// no spinner. (A sky needs no network, so it is drawn at once; a constellation is drawn at once
// from its seed with every star as a faint point. Neither has a skeleton.)

/** One quiet block where a line or a picture will be. Size it with classes: `h-4 w-40`. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cx("block rounded-[8px] bg-surface-2", className)} />;
}

/**
 * Wraps the skeletons of a screen or a section, and tells a screen reader that it is loading.
 * Use it as a <Suspense> fallback.
 */
export function Loading({ label = "Loading", className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}…</span>
      {children}
    </div>
  );
}

/** A screen's title and its sentence, loading. */
export function SkeletonTitle({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cx("pt-0.5", className)}>
      <Skeleton className="h-9 w-3/5" />
      <Skeleton className="mt-3 h-5 w-11/12" />
    </div>
  );
}

/** A card with an icon circle and a few lines (an ItemCard, loading). */
export function SkeletonCard({ lines = 2, action = false, className }: { lines?: number; action?: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={cx("flex gap-3.5 rounded-card bg-surface p-4 shadow-card", className)}>
      <Skeleton className="size-11 flex-none rounded-full" />
      <div className="min-w-0 flex-1 pt-1">
        <Skeleton className="h-[18px] w-4/5" />
        {Array.from({ length: Math.max(0, lines - 1) }, (_, index) => (
          <Skeleton key={index} className={cx("mt-2.5 h-4", index % 2 === 0 ? "w-11/12" : "w-3/5")} />
        ))}
        {action ? <Skeleton className="mt-4 h-[52px] w-40 rounded-pill" /> : null}
      </div>
    </div>
  );
}

/** A card of rows, loading: each row at its real height (72), with a lead and two lines. */
export function SkeletonRows({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cx("divide-y divide-line rounded-card bg-surface px-4 py-1 shadow-card", className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex min-h-[72px] items-center gap-3.5 py-3.5">
          <Skeleton className="size-11 flex-none rounded-full" />
          <div className="min-w-0 flex-1">
            <Skeleton className={cx("h-[18px]", index % 2 === 0 ? "w-3/5" : "w-2/5")} />
            <Skeleton className={cx("mt-2 h-4", index % 2 === 0 ? "w-4/5" : "w-3/5")} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A grid of tiles, loading: each tile at its real size (132 tall). */
export function SkeletonTiles({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cx("grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] gap-3", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex min-h-[132px] flex-col rounded-tile bg-surface pt-3.5 pr-3 pb-3.5 pl-3.5 shadow-card">
          <Skeleton className="mb-3 size-11 rounded-full" />
          <Skeleton className="h-[18px] w-3/5" />
          <Skeleton className="mt-2.5 h-4 w-4/5" />
        </div>
      ))}
    </div>
  );
}

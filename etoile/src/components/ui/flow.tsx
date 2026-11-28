import type { LucideIcon } from "lucide-react";
import { ArrowLeft, Check, X } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { StandaloneScreen } from "@/components/shell/page";
import { Bubble } from "./bubble";
import { RoundButton } from "./button";
import { cx } from "./cx";
import { Lead } from "./section";
import { StarGlyph } from "./star-glyph";
import { tidy } from "./text";

// A guided flow (DESIGN.md section 7): one question per screen. Top to bottom:
//
//   1. the flow bar: back, a square of night, the tool's name over the trip's name, close
//   2. the steps: numbered, in one row, three or four at most
//   3. the question, in the moment face at 28px, with one sentence under it
//   4. what this will change, as the trip's own small constellation (the `after` slot)
//   5. what we already know, filled in, each with its reason and a Change pill (LookList, LookRow)
//   6. the choices or the field (WhereRow, ChoiceRow, RadioCards, a field)
//   7. one sentence of reassurance where it helps (Assure)
//   8. a way out that loses no work (PasteCard)
//
// The tab bar is hidden: a flow stands alone, 430 wide, at every width.
//
//   <FlowScaffold tool="Rental car" trip={plan.title} backHref={hub} mark="next"
//     steps={["Your trip", "Search", "Save it"]} step={2}
//     title="Ready to search for your minivan."
//     lead="We filled this in from your flights. Change anything that looks off."
//     after={<AfterCard … />}>
//     …sections…
//   </FlowScaffold>

/**
 * The bar at the top of a flow, at least 64 tall: with large text the two lines wrap and the
 * bar grows, so nothing is cut. The square of night holds the ringed star when this
 * tool holds the plan's next thing, the lit star when everything in this tool is settled, and
 * otherwise the tool's own icon in white.
 */
export function FlowBar({
  tool,
  trip,
  mark,
  backHref,
  backLabel = "Back to the trip",
  closeHref,
  closeLabel = "Close",
  className,
}: {
  /** The tool's name: "Rental car", "World clock". */
  tool: string;
  /** The trip's name, small, under it. */
  trip?: string;
  /** "next", "lit", or the tool's icon. Left out, there is no square. */
  mark?: "next" | "lit" | LucideIcon;
  backHref: Route;
  backLabel?: string;
  /** Where close goes: the trip. Left out, the bar has no close button. */
  closeHref?: Route;
  closeLabel?: string;
  className?: string;
}) {
  const Icon = typeof mark === "string" || mark === undefined ? null : mark;
  return (
    <header className={cx("flex min-h-16 items-center justify-between gap-2 py-2", className)}>
      <RoundButton href={backHref} icon={ArrowLeft} label={backLabel} />
      <div className="flex min-w-0 items-center gap-2.5 leading-[1.25]">
        {mark === undefined ? null : (
          <span aria-hidden="true" className="grid size-11 flex-none place-items-center rounded-chip bg-plate text-on-plate">
            {Icon ? <Icon className="size-[22px]" strokeWidth={2} /> : <StarGlyph kind={mark as "next" | "lit"} onNight className="size-[26px]" />}
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-17 font-bold [overflow-wrap:anywhere]">{tool}</span>
          {trip ? <span className="block text-13 text-ink-2 [overflow-wrap:anywhere]">{trip}</span> : null}
        </span>
      </div>
      {closeHref ? <RoundButton href={closeHref} icon={X} label={closeLabel} /> : <span aria-hidden="true" className="size-11 flex-none" />}
    </header>
  );
}

/**
 * Where you are in a flow: numbered steps in one row, a tick for what is done. They wrap to a
 * second row when the text is large. A 2px line joins them, ink up to the current step.
 */
export function Steps({ names, step, className }: { names: readonly string[]; /** The current step, counting from 1. */ step: number; className?: string }) {
  return (
    <ol aria-label={`Step ${step} of ${names.length}`} className={cx("mt-1.5 flex flex-wrap items-center gap-2 px-0.5", className)}>
      {names.map((name, index) => {
        const number = index + 1;
        const done = number < step;
        const now = number === step;
        return (
          <li
            key={name}
            aria-current={now ? "step" : undefined}
            className={cx(
              "flex items-center gap-[7px] text-15 whitespace-nowrap",
              index > 0 && "flex-1",
              now ? "font-bold text-ink" : done ? "font-semibold text-ink-2" : "font-semibold text-ink-3",
            )}
          >
            {index > 0 ? <span aria-hidden="true" className={cx("mr-px h-0.5 min-w-2.5 flex-1 rounded-[1px]", done || now ? "bg-ink" : "bg-surface-3")} /> : null}
            {/* 1.5rem, not 24px: the circle grows with its number */}
            <span data-mark="" className={cx("grid size-[1.5rem] flex-none place-items-center rounded-full text-13 font-bold", done || now ? "bg-primary text-on-primary" : "edge")}>
              {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : number}
            </span>
            <span>
              {done ? <span className="sr-only">Done: </span> : null}
              {name}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The question of a step: the moment face at 28px, with one sentence under it at 18px.
 * For a failure, lead with a 56px icon circle and say what happened ("We couldn't open Kayak
 * just now."); see <ErrorState>.
 */
export function FlowIntro({ icon, title, className, children }: { icon?: LucideIcon; title: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <section className={cx("mt-[22px]", className)}>
      {icon ? <Bubble icon={icon} size="l" className="mb-3.5" /> : null}
      <h1 className="moment text-28">{tidy(title)}</h1>
      {children ? <Lead className="mt-1.5">{children}</Lead> : null}
    </section>
  );
}

/** One sentence of reassurance, led by a small gold-brown icon ("The search opens already filled in."). */
export function Assure({ icon: Icon, className, children }: { icon: LucideIcon; className?: string; children: ReactNode }) {
  return (
    <p className={cx("mt-3.5 flex items-start gap-2.5 px-1 text-15 text-ink-2", className)}>
      <Icon className="size-5 flex-none text-star-ink" strokeWidth={2} aria-hidden="true" />
      <span>{tidy(children)}</span>
    </p>
  );
}

/** A way out that loses no work: a dashed card ("Already booked it? Paste your confirmation"). */
export function PasteCard({ title, id, action, className, children }: { title: ReactNode; id?: string; action: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <div className={cx("flex flex-col items-start gap-3.5 rounded-card border-[1.5px] border-dashed border-ink-3 p-[18px]", className)}>
      <div>
        <h2 id={id} className="text-18 font-bold">
          {title}
        </h2>
        {children ? <p className="mt-0.5 text-15 text-ink-2">{tidy(children)}</p> : null}
      </div>
      {action}
    </div>
  );
}

/**
 * The whole screen of one step. Give it the bar, the steps and the question; put the rest of
 * the step inside. `action` is the step's one main button, pinned to the bottom of the screen
 * so it is always in reach; leave it out when the step's choices are themselves the way on
 * (a list of places to search).
 */
export function FlowScaffold({
  tool,
  trip,
  mark,
  backHref,
  backLabel,
  closeHref,
  closeLabel,
  steps,
  step = 1,
  icon,
  title,
  lead,
  after,
  action,
  className,
  children,
}: {
  tool: string;
  trip?: string;
  mark?: "next" | "lit" | LucideIcon;
  backHref: Route;
  backLabel?: string;
  closeHref?: Route;
  closeLabel?: string;
  /** The names of the steps, three or four at most. Left out (the world clock), there is no step line. */
  steps?: readonly string[];
  step?: number;
  /** A failure: the 56px icon circle above the question. */
  icon?: LucideIcon;
  /** The question. */
  title: ReactNode;
  /** One sentence under it. */
  lead?: ReactNode;
  /** What this will change, as the trip's own small constellation on a plate. The only star on the screen. */
  after?: ReactNode;
  /** The one main button, pinned to the bottom: <Button kind="primary" size="main" …>. */
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    // With a pinned button the screen is at least as tall as the window, so the button sits at
    // the foot of the screen when the step is short and stays in reach when it is long.
    <StandaloneScreen flushBottom={Boolean(action)} className={cx(action ? "flex min-h-dvh flex-col" : undefined, className)}>
      <FlowBar tool={tool} trip={trip} mark={mark} backHref={backHref} backLabel={backLabel} closeHref={closeHref} closeLabel={closeLabel} />
      {steps && steps.length > 0 ? <Steps names={steps} step={step} /> : null}
      <FlowIntro icon={icon} title={title}>
        {lead}
      </FlowIntro>
      {after ? <div className="mt-4">{after}</div> : null}
      {children}
      {action ? (
        <div className="sticky bottom-0 z-10 -mx-4 mt-auto bg-[linear-gradient(to_top,var(--bg)_78%,transparent)] px-4 pt-7 pb-[calc(16px+env(safe-area-inset-bottom))]">{action}</div>
      ) : null}
    </StandaloneScreen>
  );
}

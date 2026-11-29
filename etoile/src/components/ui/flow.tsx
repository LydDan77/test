import type { LucideIcon } from "lucide-react";
import { ArrowLeft, Check, X } from "lucide-react";
import type { Route } from "next";
import type { CSSProperties, ReactNode } from "react";
import { StandaloneScreen, type ScreenLayout } from "@/components/shell/page";
import { TabTitle } from "@/components/shell/tab-title";
import { Bubble } from "./bubble";
import { RoundButton } from "./button";
import { cx } from "./cx";
import { FlowHeading } from "./flow-heading";
import { Lead } from "./section";
import { StarGlyph } from "./star-glyph";
import { tidy } from "./text";
import { figtreeWidth } from "./text-width";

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
// On a phone the tab bar is hidden: a flow stands alone. On a computer (from 960 wide) there
// are two layouts, and the screen says which it is with `layout`:
//
//   "step"  (the default) a guided step: one question, 430 wide, standing on a card in the
//           middle of the window, with no rail. Searching, pasting, a short form.
//   "list"  a tool that is a list she reads and comes back to (Schedule, Who's coming, Money,
//           a booking's own screen): it keeps the rail and lays out in the 720 column, like
//           the tabs do.
//
// The bar names the browser's tab from what it shows: "Rental car · Hartley Family Christmas ·
// Étoile". A page's static `metadata` title is only the name while it loads.
//
//   <FlowScaffold tool="Rental car" trip={plan.title} backHref={hub} mark="next"
//     steps={["Your trip", "Search", "Save it"]} step={2}
//     title="Ready to search for your minivan."
//     lead="We filled this in from your flights. Change anything that looks off."
//     after={<AfterCard … />}>
//     …sections…
//   </FlowScaffold>
//
//   <FlowScaffold layout="list" tool="Schedule" trip={plan.title} backHref={hub} title="Nine days, hour by hour.">…</FlowScaffold>

/**
 * The bar at the top of a flow, at least 64 tall: with large text the two lines wrap and the
 * bar grows, so nothing is cut. The square of night holds the ringed star when this
 * tool holds the plan's next thing, the lit star when everything in this tool is settled, and
 * otherwise the tool's own icon in white.
 *
 * Back, then the square and the two lines straight after it, then close at the far end: the
 * names start at the same place on every screen, however long they are.
 *
 * It also names the browser's tab: the tool, then the trip, then the app. `tab={false}` for a
 * bar that is not its page's own (a specimen in the gallery); `tab="Change a cost"` when the
 * tab should say more than the tool's name.
 */
export function FlowBar({
  tool,
  trip,
  mark,
  backHref,
  backLabel = "Back to the trip",
  closeHref,
  closeLabel = "Close",
  tab = true,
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
  /** The browser tab's name: true (the tool and the trip), false (leave it alone), or the words to say instead of the tool's name. */
  tab?: boolean | string;
  className?: string;
}) {
  const Icon = typeof mark === "string" || mark === undefined ? null : mark;
  return (
    <header className={cx("flex min-h-16 items-center gap-3 py-2", className)}>
      {tab === false ? null : <TabTitle parts={[typeof tab === "string" ? tab : tool, trip]} />}
      <RoundButton href={backHref} icon={ArrowLeft} label={backLabel} />
      <div className="flex min-w-0 flex-1 items-center gap-2.5 leading-[1.25]">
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
      {closeHref ? <RoundButton href={closeHref} icon={X} label={closeLabel} /> : null}
    </header>
  );
}

// What the step line needs to stand in one row, so it can tell before it is drawn whether its
// names fit. The words are measured from the font (./text-width) at 15px; the circles grow
// with the text (rem), the gaps and the joining lines do not (px).
const STEP_NAME_REM = 15 / 16; // a name is set at 15px
const STEP_CIRCLE_REM = 1.5;
const STEP_NAME_GAP = 7; // between a circle and its name
const STEP_JOIN = 8 + 10 + 8; // between two steps: the row's gap, the shortest line, the line's own margin
const STEP_EDGE = 4 + 6; // the row's own padding, and a little room for kerning

function stepsNeed(names: readonly string[]): string {
  const rem = names.reduce((sum, name) => sum + STEP_CIRCLE_REM + figtreeWidth(name) * STEP_NAME_REM, 0);
  const px = names.length * STEP_NAME_GAP + Math.max(0, names.length - 1) * STEP_JOIN + STEP_EDGE;
  return `calc(${rem.toFixed(3)}rem + ${px}px)`;
}

/**
 * Where you are in a flow: numbered steps in one row, a tick for what is done. A 2px line
 * joins them, ink up to the current step.
 *
 * The row stays one row. When the names would not all fit (long names on a phone, or large
 * text), only the current step keeps its name and the others stand as their circles; a screen
 * reader still hears every name. With very large text the row may still wrap to a second one.
 * Nothing here is measured in the browser: the row knows what its names need (`--steps-need`)
 * and one rule (`step-name-fit`, globals.css) compares that with the room it has.
 */
export function Steps({ names, step, className }: { names: readonly string[]; /** The current step, counting from 1. */ step: number; className?: string }) {
  return (
    <ol
      aria-label={`Step ${step} of ${names.length}`}
      className={cx("mt-1.5 flex flex-wrap items-center gap-2 px-0.5 [container-type:inline-size]", className)}
      style={{ "--steps-need": stepsNeed(names) } as CSSProperties}
    >
      {names.map((name, index) => {
        const number = index + 1;
        const done = number < step;
        const now = number === step;
        return (
          <li
            key={name}
            aria-current={now ? "step" : undefined}
            className={cx(
              "flex min-w-0 items-center text-15 whitespace-nowrap",
              index > 0 && "flex-auto",
              now ? "font-bold text-ink" : done ? "font-semibold text-ink-2" : "font-semibold text-ink-3",
            )}
          >
            {index > 0 ? <span aria-hidden="true" className={cx("mr-2 h-0.5 min-w-2.5 flex-1 rounded-[1px]", done || now ? "bg-ink" : "bg-surface-3")} /> : null}
            {/* 1.5rem, not 24px: the circle grows with its number */}
            <span data-mark="" className={cx("grid size-[1.5rem] flex-none place-items-center rounded-full text-13 font-bold", done || now ? "bg-primary text-on-primary" : "edge")}>
              {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : number}
            </span>
            {/* the name gives up its room when the row would not fit; the current step's never does */}
            <span className={cx("overflow-hidden", !now && "step-name-fit")}>
              <span className="block pl-[7px]">
                {done ? <span className="sr-only">Done: </span> : null}
                {name}
              </span>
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
 *
 * The question is the page's <h1>. When its words change in place (the flow moved to its next
 * step without the address changing) the keyboard is put on it and it is read out: see
 * ./flow-heading.
 */
export function FlowIntro({ icon, title, className, children }: { icon?: LucideIcon; title: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <section className={cx("mt-[22px]", className)}>
      {icon ? <Bubble icon={icon} size="l" className="mb-3.5" /> : null}
      <FlowHeading>{tidy(title)}</FlowHeading>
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
 *
 * `layout="list"` for a tool that is a list (Schedule, Who's coming, Money, a booking's own
 * screen): from 960 wide it keeps the rail and the 720 column. Give the same `layout` to the
 * screen's loading skeleton (<StandaloneScreen layout="list">), or the rail arrives late.
 */
export function FlowScaffold({
  tool,
  trip,
  mark,
  backHref,
  backLabel,
  closeHref,
  closeLabel,
  tab,
  layout = "step",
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
  /** The browser tab's name, when it should say more than the tool's ("Change a cost"); false to leave it to the page. */
  tab?: boolean | string;
  /** On a computer: `step` stands on a card with no rail (the default); `list` keeps the rail and the 720 column. */
  layout?: ScreenLayout;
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
    <StandaloneScreen layout={layout} flushBottom={Boolean(action)} className={cx(action ? "flex flex-col" : undefined, className)}>
      <FlowBar tool={tool} trip={trip} mark={mark} backHref={backHref} backLabel={backLabel} closeHref={closeHref} closeLabel={closeLabel} tab={tab} />
      {steps && steps.length > 0 ? <Steps names={steps} step={step} /> : null}
      <FlowIntro icon={icon} title={title}>
        {lead}
      </FlowIntro>
      {after ? <div className="mt-4">{after}</div> : null}
      {children}
      {action ? (
        // data-flow-action: the pinned button's place (<FlowHeading> and the forced-colours rules know it by this)
        <div
          data-flow-action=""
          className={cx(
            "sticky bottom-0 z-10 -mx-4 mt-auto bg-[linear-gradient(to_top,var(--bg)_78%,transparent)] px-4 pt-7 pb-[calc(16px+env(safe-area-inset-bottom))]",
            layout === "step" && "rail:-mx-8 rail:px-8 rail:pb-8",
          )}
        >
          {action}
        </div>
      ) : null}
    </StandaloneScreen>
  );
}

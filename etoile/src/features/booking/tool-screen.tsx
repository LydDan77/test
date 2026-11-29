import "server-only";

import { ArrowRight, CalendarClock, Check, ClipboardPaste, CloudOff, Info, ListChecks, PencilLine, WandSparkles } from "lucide-react";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { StandaloneScreen } from "@/components/shell/page";
import { AfterCard } from "@/components/sky";
import { Button, MoreButton } from "@/components/ui/button";
import { Assure, FlowScaffold, PasteCard } from "@/components/ui/flow";
import { ChoiceRow, LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { EmptyState, Loading, Skeleton, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import { toolMeta } from "@/components/ui/tools";
import { loadPlanView, type PlanViewPart, type PlanViewParts } from "@/features/plans/view";
import { sayName } from "@/features/plans/words";
import { requireUser, type SessionUser } from "@/lib/auth";
import type { BookingKind } from "@/lib/domain";
import type { NextStep, SearchKind } from "@/lib/booking";
import { seedFromId } from "@/lib/constellation";
import { requestNow } from "@/lib/request";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { TOOL_FOR_KIND } from "@/lib/templates";
import { AskButton, AskFields, AskFlow } from "./ask-step";
import { BookedWord } from "./booked-word";
import { KindNeededButton } from "./kind-needed";
import { iconFor } from "./icons";
import { flowContext, kindSpec } from "./kinds";
import { upperFirst } from "./kinds/shared";
import { findBooked, findTarget, flowModel, toolHref } from "./model";
import { NextSteps, type StepCard } from "./next-steps";
import { SaveButton, SaveCheck, SaveFailure, SaveFlow, SavePaste, SavePasteButton } from "./save-step";
import { SearchStep, type Seller } from "./search-step";
import { TheirOwnButtons } from "./their-own";
import { curly, curlyOrNot, inPlanWords } from "./words";
import { NEW_TARGET, type AskSpec, type BookingView, type FlowContext, type FlowModel, type FlowTarget, type IconName, type KindSpec, type RowSpec } from "./types";

// A booking tool's whole screen: the shared flow that Flights, Stay, Car, Rides and Food stand
// on. It reads the plan once (loadPlanView), decides which step the person is on from what is
// on record and from the address, and draws that step from the kind's spec (./kinds).
//
//   /plans/<id>/car                       the search (one thing to book), or what is booked
//   /plans/<id>/flights                   the list of who is flying (several things to book)
//   …?for=<target>                        the search for one of them
//   …?step=save&for=<target>              paste the confirmation, check it, save it
//   …?step=save&booking=<id>              change a booking that is already on record
//   …?booked=<id>                         just saved: the quiet word, and what to do next

/**
 * "Not needed" is a real answer for Flights, Stay and Car (decision 13; Rides and Send ahead
 * have their own): the words that ask it, say it, and bring the tool back.
 */
const NOT_NEEDED: Partial<Record<SearchKind, { ask: string; said: string; back: string }>> = {
  flight: { ask: "We don’t need flights for this trip", said: "No flights needed for this trip.", back: "We need flights after all" },
  lodging: { ask: "We don’t need a place to stay for this trip", said: "No stay needed for this trip.", back: "We need a place to stay after all" },
  car: { ask: "We don’t need a car for this trip", said: "No car needed for this trip.", back: "We need a car after all" },
};

const STEP_ICON: Record<BookingKind, IconName> = { flight: "plane", lodging: "bed", car: "car", ride: "taxi", meal: "utensils", shipment: "luggage" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The parts of the plan view a tool may ask for besides "booking" (never Heads up: it waits on outside sources). */
export type ToolPart = Exclude<PlanViewPart, "booking" | "headsUp">;
export type ToolView = BookingView & { [K in ToolPart]?: PlanViewParts[K] | null };

/**
 * What a tool adds to the shared screens, drawn by the server from the same frame (and so from
 * the same one load of the plan). Each is a section, or null.
 *
 *   settled   under what is booked: Stay's "Who sleeps where"
 *   search    under the search step's sellers
 *   root      the tool's own first screens, drawn instead of the list of things to book and of
 *             what is booked (Food's nights). It is handed the address's own answers
 *             (?night=…), and is not asked when the address names a thing to search for or
 *             the save step: those stay the shared flow's.
 */
export type ToolExtra = {
  settled?: (frame: ToolFrame) => ReactNode;
  search?: (frame: ToolFrame, target: FlowTarget) => ReactNode;
  root?: (frame: ToolFrame, query: Record<string, string | undefined>) => ReactNode;
};

type ToolOptions = {
  /** More parts of the plan view to load in the same call ("people" for beds and diets). Read them from `frame.view`. */
  include?: readonly ToolPart[];
  extra?: ToolExtra;
};

/** The page of a booking tool. See ./index.ts for what a tool's page.tsx looks like. */
export function BookingToolPage({ kind, params, searchParams, include, extra }: { kind: SearchKind; params: Promise<{ planId: string }>; searchParams: SearchParams } & ToolOptions) {
  return (
    <Suspense fallback={<BookingToolLoading />}>
      <BookingToolScreen kind={kind} params={params} searchParams={searchParams} include={include} extra={extra} />
    </Suspense>
  );
}

/** Paper first: the bar, the question and the rows at their real sizes. No shimmer, no spinner. */
export function BookingToolLoading({ layout = "step" }: { /** "list" for a booking's own screen, so the rail is there from the first frame. */ layout?: "step" | "list" }) {
  return (
    <StandaloneScreen layout={layout}>
      <Loading label="Loading">
        <div aria-hidden="true" className="flex min-h-16 items-center justify-between gap-2 py-2">
          <Skeleton className="size-11 rounded-full" />
          <Skeleton className="h-10 w-44" />
          <Skeleton className="size-11 rounded-full" />
        </div>
        <Skeleton className="mt-2 h-6 w-full" />
        <SkeletonTitle className="mt-[22px]" />
        <Skeleton className="mt-4 h-[104px] w-full rounded-card" />
        <SkeletonRows rows={3} className="mt-[18px]" />
      </Loading>
    </StandaloneScreen>
  );
}

/**
 * What every screen of a tool is drawn from: the person, the plan view (loaded once), the
 * kind's spec and the tool as the flow sees it. A tool that draws a screen of its own inside
 * the flow (Food's nights) gets the same one from loadToolFrame().
 */
export type ToolFrame = {
  planId: string;
  kind: SearchKind;
  spec: KindSpec;
  /** The plan view: "booking" always, and the parts the tool asked for with `include` (undefined or null otherwise). */
  view: ToolView;
  ctx: FlowContext;
  model: FlowModel;
  user: SessionUser;
  now: Date;
  /** The trip's own screen. */
  hub: Route;
  /** This tool with no step: the list, or what is booked. */
  root: string;
  steps: readonly [string, string, string];
  mark: "next" | "lit" | "tool";
  extra: ToolExtra;
};
type Frame = ToolFrame;

const first = (value: string | string[] | undefined): string | undefined => (typeof value === "string" ? value : undefined);

/**
 * Signs the person in, loads the plan once and lines the tool up. For a tool's own screen
 * inside the flow; the shared screens call it themselves. Ends in the not-found page for a
 * plan that is not hers, and for a kind with no spec.
 */
export async function loadToolFrame(kind: SearchKind, planId: string, options: ToolOptions = {}): Promise<ToolFrame> {
  const spec = kindSpec(kind);
  if (!spec) notFound();
  const tool = TOOL_FOR_KIND[kind];
  const user = await requireUser(`/plans/${planId}/${tool}`);
  const now = await requestNow();
  // One call: the plan must be hers, and every screen of the plan is drawn from this.
  const view: ToolView = await loadPlanView(user, planId, { now, include: ["booking", ...(options.include ?? [])] });
  const model = flowModel(view, kind);
  return {
    planId: view.plan.id,
    kind,
    spec,
    view,
    ctx: flowContext(view, user),
    model,
    user,
    now,
    hub: view.plan.href as Route,
    root: toolHref(view.plan.id, tool),
    steps: [spec.firstStep, spec.searchStep ?? "Search", "Save it"],
    mark: view.thingsLeft.next?.kind === tool ? "next" : model.open.length === 0 && model.booked.length > 0 ? "lit" : "tool",
    extra: options.extra ?? {},
  };
}

async function BookingToolScreen({ kind, params, searchParams, include, extra }: { kind: SearchKind; params: Promise<{ planId: string }>; searchParams: SearchParams } & ToolOptions) {
  const { planId } = await params;
  const query = await searchParams;
  const tool = TOOL_FOR_KIND[kind];
  const frame = await loadToolFrame(kind, planId, { include, extra });
  const { spec, view, model } = frame;

  const step = first(query.step);
  const target = findTarget(model, first(query.for));

  if (step === "save") {
    const editing = findBooked(model, first(query.booking))?.booking ?? null;
    if (first(query.booking) && !editing) notFound();
    // "Already booked it?" with one thing waiting is about that thing; otherwise it is a new booking.
    const about = editing ? null : (target ?? (first(query.for) !== NEW_TARGET && model.open.length === 1 ? model.open[0] : null));
    const handoffId = first(query.handoff);
    const handoff = handoffId ? view.data.handoffs.find((row) => row.id === handoffId && row.bookingId === about?.booking?.id) : undefined;
    const several = model.open.length + model.booked.length > 1;
    const back = (editing ? `${frame.root}/${editing.id}` : about ? toolHref(frame.planId, tool, { for: about.key }) : several ? toolHref(frame.planId, tool, { step: "who" }) : frame.root) as Route;
    // The step has four faces; each is a whole scaffold, drawn here, and <SaveFlow> shows the
    // one that matches what has been pasted, read and typed.
    const bar = { ...barOf(frame), backHref: back, backLabel: "Back", ...(editing ? {} : { steps: frame.steps, step: 3 }) };
    const typedWords = spec.record.typedWords?.(about, editing, frame.ctx) ?? null;
    return (
      <SaveFlow
        key={`${editing?.id ?? about?.key ?? NEW_TARGET}`}
        planId={frame.planId}
        kind={kind}
        target={editing ? "" : (about?.key ?? NEW_TARGET)}
        bookingId={editing?.id ?? null}
        handoffId={handoff?.id ?? null}
        form={spec.record.form(about, editing, frame.ctx)}
        startTyping={editing !== null || first(query.type) === "1"}
        paste={
          <FlowScaffold {...bar} title="Paste your confirmation." lead={spec.record.pasteLead} action={<SavePasteButton />}>
            <SavePaste />
          </FlowScaffold>
        }
        found={
          <FlowScaffold {...bar} title="Check what we found." lead="We filled in what the confirmation says. Fix anything that looks off, then save." action={<SaveButton />}>
            <SaveCheck />
          </FlowScaffold>
        }
        typed={
          <FlowScaffold
            {...bar}
            title={typedWords?.title ?? (editing ? "Change this booking." : "Tell us what you booked.")}
            lead={typedWords?.lead ?? (editing ? "Fix what changed, then save." : "Fill in what’s on your confirmation. Only the confirmation number is a must.")}
            action={<SaveButton label={typedWords?.save} />}
          >
            <SaveCheck noPaste={typedWords?.noPaste} />
          </FlowScaffold>
        }
        failure={
          <FlowScaffold {...bar} icon={CloudOff} title="We couldn’t save your booking just now." lead="Nothing was lost: everything you entered is still here. It usually works on the second try.">
            <SaveFailure />
          </FlowScaffold>
        }
      />
    );
  }

  // "We don't need a car for this trip": the tool says so until she brings it back or books one.
  if (!target && NOT_NEEDED[kind] && view.data.plan.kindsNotNeeded.includes(kind) && model.booked.length === 0) return <NotNeededScreen frame={frame} />;
  if (target) return <SearchScreen frame={frame} target={target} />;
  if (frame.extra.root) return <>{frame.extra.root(frame, Object.fromEntries(Object.entries(query).map(([name, value]) => [name, first(value)])))}</>;
  if (step !== "who" && model.open.length === 1 && model.booked.length === 0) return <SearchScreen frame={frame} target={model.open[0]} />;
  const changed = first(query.changed) ?? null;
  if (model.open.length === 0) return <SettledScreen frame={frame} justBooked={first(query.booked) ?? null} justChanged={changed} />;
  return <ChooseScreen frame={frame} justBooked={first(query.booked) ?? null} justChanged={changed} />;
}

/** The flow bar of a tool: its name, the trip's, the square of night, and close. */
export function toolBar(frame: ToolFrame) {
  const { spec, view, mark, kind } = frame;
  return { tool: spec.toolName, trip: view.plan.title, mark: mark === "tool" ? toolMeta(TOOL_FOR_KIND[kind]).icon : mark, closeHref: frame.hub } as const;
}
const barOf = toolBar;

/** The trip's own screen, told which star she has just lit there: its cover and its tile bloom as she arrives. */
export function hubLit(frame: ToolFrame): Route {
  return `${frame.hub}?lit=${TOOL_FOR_KIND[frame.kind]}` as Route;
}

/** True when this tool's star is lit: its tile on the trip shows a tick. */
export function toolIsLit(frame: ToolFrame): boolean {
  return frame.view.tools.find((entry) => entry.tool === TOOL_FOR_KIND[frame.kind])?.tone === "done";
}

/**
 * What this step will change, as the trip's own small constellation: "This lights the car’s
 * star." It makes no promise about the count. With `fresh`, on the screen she lands on after
 * booking, the same card shows it done: the star blooms, and the count is said now that it is
 * known ("The car’s star is lit. 8 things left."). The only star on the screen.
 */
export function ToolAfter({ frame, fresh = false }: { frame: ToolFrame; fresh?: boolean }) {
  const { view, user, now, spec, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const place = skyPlace(view.plan.destination ?? user.home, { date: view.plan.startDate ?? undefined });
  const name = view.tools.find((entry) => entry.tool === tool)?.label ?? spec.toolName;
  const left = view.thingsLeft;
  const count = left.count === 0 ? "Nothing left to do." : `${left.headline}.`;
  // The card's link is named by its own words: a label would take their place for a screen reader.
  return (
    <AfterCard
      place={place}
      night={firstNightAt(place, view.plan.startDate, now)}
      seed={seedFromId(view.plan.id)}
      stars={view.figure.stars}
      href={fresh ? hubLit(frame) : frame.hub}
      tool={name}
      fresh={fresh ? tool : null}
    >
      {fresh ? count : null}
    </AfterCard>
  );
}
const After = ToolAfter;

/** The next steps that follow from this tool, to offer on its own screen: two at most. */
export function toolNextSteps(frame: ToolFrame): StepCard[] {
  return stepsFor(frame.view, frame.kind);
}

const NOT_NEEDED_WORDS: Partial<Record<BookingKind, string>> = { car: "No car needed", lodging: "No stay needed", flight: "No flights needed" };

/**
 * What follows from this tool, and only that (findings D10, P21: the same three cards sat
 * under every settled tool, some about other people's flights). Two at most:
 *
 *   Flights   what her own flights lead to: the car to pick up (or her ride from the airport),
 *             then check-in for a flight she is on
 *   Stay      a stay whose dates and the flights disagree
 *   Rides     a planned car still to reserve
 *   Car, Food nothing: they end with the plan's next thing alone
 *
 * A step for the tool the plan's next thing already points at is left to that one button, so
 * nothing is offered twice under two names.
 */
function stepsFor(view: BookingView, kind: SearchKind): StepCard[] {
  const steps = view.booking.nextSteps;
  const nextTool = view.thingsLeft.next?.kind ?? null;
  const elsewhere = (step: NextStep) => TOOL_FOR_KIND[step.bookingKind] !== nextTool;
  let chosen: Array<NextStep | undefined> = [];
  if (kind === "flight") {
    const follows = steps.find((step) => step.type === "book" && step.bookingKind === "car" && elsewhere(step)) ?? steps.find((step) => step.type === "book" && step.bookingKind === "ride" && step.own !== false && elsewhere(step));
    const checkIn = steps.filter((step) => step.bookingKind === "flight" && step.type === "remind" && step.own !== false).sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))[0];
    chosen = [follows, checkIn];
  } else if (kind === "lodging") {
    chosen = steps.filter((step) => step.bookingKind === "lodging" && step.type === "check").slice(0, 2);
  } else if (kind === "ride") {
    chosen = steps.filter((step) => step.bookingKind === "ride" && step.type === "remind").slice(0, 2);
  }
  return chosen
    .filter((step): step is NextStep => step !== undefined)
    .map((step) => ({
      ruleKey: step.ruleKey,
      icon: STEP_ICON[step.bookingKind],
      sentence: curly(inPlanWords(step.sentence, view.words)),
      actionLabel: curly(step.actionLabel),
      stays: step.type === "remind",
      // "No car needed" is a real answer, and it is kept (decision 13). A reminder has no such button.
      notNeeded: step.type === "book" ? NOT_NEEDED_WORDS[step.bookingKind] : undefined,
    }));
}

// --- the search ------------------------------------------------------------------------------------

/**
 * The one thing to ask before the search: one question, its answer on the page, one button.
 * It makes no promise about a star: nothing is booked on this step.
 */
function AskScreen({ frame, target, ask }: { frame: Frame; target: FlowTarget; ask: AskSpec }) {
  const { spec, view, model, planId, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const several = model.open.length + model.booked.length > 1;
  const say = (text: string) => curly(inPlanWords(text, view.words));
  const worded: AskSpec = { ...ask, title: say(ask.title), lead: say(ask.lead), suggestions: ask.suggestions.map((suggestion) => ({ ...suggestion, title: curly(suggestion.title), sub: curlyOrNot(suggestion.sub) })) };
  return (
    <AskFlow planId={planId} kind={kind} target={target.key} ask={worded}>
      <FlowScaffold
        {...barOf(frame)}
        backHref={(several ? toolHref(planId, tool, { step: "who" }) : frame.hub) as Route}
        backLabel={several ? `Back to ${spec.toolName.toLowerCase()}` : "Back to the trip"}
        steps={frame.steps}
        step={1}
        title={worded.title}
        lead={worded.lead}
        action={<AskButton />}
      >
        <AskFields />
        <Section gap="tight" aria-labelledby="h-already">
          <PasteCard
            id="h-already"
            title="Already booked it?"
            action={
              <Button kind="outline" href={toolHref(planId, tool, { step: "save", for: target.key }) as Route} icon={ClipboardPaste}>
                Paste confirmation
              </Button>
            }
          >
            Paste your confirmation and we’ll fill in the rest.
          </PasteCard>
        </Section>
      </FlowScaffold>
    </AskFlow>
  );
}

function SearchScreen({ frame, target }: { frame: Frame; target: FlowTarget }) {
  const { spec, ctx, view, model, planId, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const ask = spec.ask?.(target, ctx) ?? null;
  if (ask) return <AskScreen frame={frame} target={target} ask={ask} />;
  const ready = spec.ready(target, ctx);
  const question = spec.question(target, ctx);
  const several = model.open.length + model.booked.length > 1;
  const noun = spec.noun({ search: target.search, booking: target.booking });

  // When to book it by, in the words "things left" uses for this very booking where it has them.
  const thing = view.tools.find((entry) => entry.tool === tool)?.thing;
  // The trip's list says it one way ("Book by Dec 5. Holiday rentals sell out."): say it that
  // way here too whenever the thing it names is this one, or this tool's only one (finding F51).
  const own = thing && (thing.target.bookingId === undefined ? model.open.length === 1 : thing.target.bookingId === target.booking?.id) ? thing.detail : null;
  // "You were looking on Kayak. Book by Dec 5. Holiday rentals sell out." gives its last two sentences.
  const said = own?.match(/\b(?:Book|Order|Reserve|Confirm) (?:by|today)\b.*$/)?.[0];
  // The way out that loses no work: pasting the confirmation, unless the kind says this search has another.
  const out = spec.pasteOut?.(target, ctx) ?? null;
  // A stay with family has nothing to book: no book-by day, and none of the sellers' small print.
  const nothingToBook = out?.type === true;
  const bookBy = nothingToBook ? null : spec.bookBy ? spec.bookBy(target, ctx) : target.actBy.line && !target.actBy.passed ? (said ?? `${target.actBy.line}.`) : null;

  const sellers: Seller[] = target.links.map((link) => ({ provider: link.provider, name: link.name, blurb: curly(link.blurb), url: link.url, unfilled: link.unfilled, note: curlyOrNot(link.note) }));
  // While the search is not ready its first gap is the sentence under the question.
  // The booking logic's own sentences, in this plan's words and with the drawn apostrophe.
  const say = (text: string) => curly(inPlanWords(text, view.words));
  const notes = nothingToBook ? [] : (spec.notes ? spec.notes(target, ctx).filter((note) => ready || note !== target.search.missing[0]) : [...target.search.missing.slice(ready ? 0 : 1), ...target.search.notes]).map(say);
  const rows = spec.rows(target, ctx).map((row) => ({ ...row, value: curly(row.value), sub: curlyOrNot(row.sub), because: row.because ? say(row.because) : undefined }));
  const who = spec.theirOwn?.(target, ctx) ?? null;
  const share = sellers[0] ? { url: sellers[0].url, words: `${target.search.summary}. The search is already filled in:` } : null;
  const assure = spec.assure?.(target, ctx) ?? null;
  const allFilled = sellers.every((seller) => seller.unfilled.length === 0);
  const pick = noun.plural ? `pick your ${noun.word}` : `pick a ${noun.word}`;
  const saveHref = toolHref(planId, tool, { step: "save", for: target.key });
  const sellersLine =
    spec.sellersLine?.(target, ctx, allFilled) ??
    (allFilled ? `The search opens already filled in. Just ${pick} and book it there.` : `The search opens with everything a link can carry filled in. Check the dates on their page, then ${pick} and book it there.`);
  const notNeeded = NOT_NEEDED[kind];

  return (
    <FlowScaffold
      {...barOf(frame)}
      backHref={(several ? toolHref(planId, tool, { step: "who" }) : frame.hub) as Route}
      backLabel={several ? `Back to ${spec.toolName.toLowerCase()}` : "Back to the trip"}
      steps={frame.steps}
      step={ready ? 2 : 1}
      title={say(question.title)}
      lead={say(question.lead)}
      after={ready && !nothingToBook ? <After frame={frame} /> : undefined}
    >
      <SearchStep
        planId={planId}
        kind={kind}
        target={target.key}
        rows={rows}
        underRows={
          <>
            {notes.map((note) => (
              <Assure key={note} icon={Info}>
                {note}
              </Assure>
            ))}
            {assure ? <Assure icon={iconFor(assure.icon) ?? Info}>{curly(assure.text)}</Assure> : null}
            {bookBy ? <Assure icon={CalendarClock}>{curly(bookBy)}</Assure> : null}
          </>
        }
        sellers={sellers}
        ready={ready}
        underSellers={<Assure icon={WandSparkles}>{curly(sellersLine)}</Assure>}
        paste={
          <Section gap="tight" aria-labelledby="h-already">
            <PasteCard
              id="h-already"
              title={out?.title ?? "Already booked it?"}
              action={
                // With nothing to book (a stay with family) this is the step's one thing to do: it is the filled button.
                <Button kind={nothingToBook ? "primary" : "outline"} href={(out?.type ? toolHref(planId, tool, { step: "save", for: target.key, type: "1" }) : saveHref) as Route} icon={out?.type ? PencilLine : ClipboardPaste}>
                  {out?.label ?? "Paste confirmation"}
                </Button>
              }
            >
              {out?.text ?? "Paste your confirmation and we’ll fill in the rest."}
            </PasteCard>
          </Section>
        }
        asking={target.asking}
        lookedAt={target.lookedAt}
        saveHref={saveHref}
        asked={spec.asked}
      />
      {frame.extra.search?.(frame, target) ?? null}
      {notNeeded && !several && !target.asking ? (
        <Section gap="tight" aria-label={notNeeded.ask}>
          <KindNeededButton planId={planId} kind={kind} needed={false}>
            {notNeeded.ask}
          </KindNeededButton>
        </Section>
      ) : null}
      {who ? (
        <Section gap="tight" aria-labelledby="h-own">
          <PasteCard id="h-own" title={target.theirOwn ? "They’re booking their own." : "Booking their own?"} action={<TheirOwnButtons planId={planId} kind={kind} target={target.key} marked={target.theirOwn} share={ready ? share : null} />}>
            {target.theirOwn
              ? `Send ${who} the search, already filled in. When they’ve booked, paste their confirmation above.`
              : `If ${who} would rather book it themselves, say so and send them this search, already filled in.`}
          </PasteCard>
        </Section>
      ) : null}
    </FlowScaffold>
  );
}

// --- several things to book: the list ---------------------------------------------------------------

/** Said once, with a tick, after a booking on record was changed: nothing was lit, so no star is played. */
const CHANGES_SAVED = "Your changes are saved.";

function ChooseScreen({ frame, justBooked, justChanged = null }: { frame: Frame; /** The booking saved a moment ago: the screen opens by saying so. */ justBooked: string | null; /** A booking on record whose details were changed a moment ago. */ justChanged?: string | null }) {
  const { spec, ctx, model, planId, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const Icon = toolMeta(tool).icon;
  const words = spec.choose?.(model, ctx) ?? { title: "What would you like to book?", lead: "Each one opens with its search already filled in." };
  // Back from saving one of several: say it is saved before asking about the rest (finding F22).
  const saved = justBooked ? (findBooked(model, justBooked) ?? null) : null;
  const noun = spec.noun({ booking: saved?.booking });
  const title = saved ? (spec.onRecord?.(saved.booking, ctx)?.said ?? `Your ${noun.word} ${noun.plural ? "are" : "is"} saved.`) : words.title;
  const notNeeded = NOT_NEEDED[kind];
  return (
    <FlowScaffold {...barOf(frame)} backHref={frame.hub} steps={frame.steps} step={1} title={title} lead={words.lead}>
      {justChanged && findBooked(model, justChanged) ? <BookedWord text={CHANGES_SAVED} href={frame.root} /> : null}
      <Section gap="tight" aria-labelledby="h-open">
        <SectionHead id="h-open" title="Still to book" note={`${model.open.length}`} />
        <div className="flex flex-col gap-2.5">
          {model.open.map((target) => (
            <ChoiceRow
              key={target.key}
              href={toolHref(planId, tool, { for: target.key }) as Route}
              icon={Icon}
              title={curly(inPlanWords(target.title, frame.view.words))}
              sub={`${target.theirOwn ? "Booking their own. " : target.status === "looking" ? `Still looking${target.lookedAt ? ` on ${target.lookedAt.name}` : ""}. ` : ""}${target.search.summary}`}
            />
          ))}
        </div>
      </Section>
      <BookedList frame={frame} title="Booked" />
      <Section gap="tight" aria-labelledby="h-already">
        <PasteCard
          id="h-already"
          title="Already booked one?"
          action={
            <Button kind="outline" href={toolHref(planId, tool, { step: "save", for: NEW_TARGET }) as Route} icon={ClipboardPaste}>
              Paste confirmation
            </Button>
          }
        >
          Paste the confirmation and we’ll fill in the rest.
        </PasteCard>
      </Section>
      {notNeeded && model.booked.length === 0 ? (
        <Section gap="tight" aria-label={notNeeded.ask}>
          <KindNeededButton planId={planId} kind={kind} needed={false}>
            {notNeeded.ask}
          </KindNeededButton>
        </Section>
      ) : null}
    </FlowScaffold>
  );
}

/** What is booked, one row per booking: each opens the booking's own screen, where it is changed. */
function BookedList({ frame, title }: { frame: Frame; title: string }) {
  const { spec, ctx, model } = frame;
  const Icon = toolMeta(TOOL_FOR_KIND[frame.kind]).icon;
  if (model.booked.length === 0) return null;
  return (
    <Section gap="tight" aria-labelledby="h-booked">
      <SectionHead id="h-booked" title={title} />
      <div className="flex flex-col gap-2.5">
        {model.booked.map((item) => (
          <ChoiceRow key={item.booking.id} href={`${frame.root}/${item.booking.id}` as Route} icon={Icon} title={item.title} sub={`${item.statusLabel} · ${spec.bookedLine(item.booking, ctx)}`} />
        ))}
      </div>
    </Section>
  );
}

// --- nothing left to ask: what is booked -----------------------------------------------------------

/** What is booked, as plain rows. One "Change what’s booked" stands under them: six pills that opened the same form said less (finding D20). */
function Rows({ rows }: { rows: RowSpec[] }) {
  return (
    <LookList>
      {rows.map((row) => (
        <LookRow key={row.key} icon={iconFor(row.icon) ?? Check} label={row.label} value={row.value} sub={row.sub} />
      ))}
    </LookList>
  );
}

/** "We don't need a car for this trip" was said: the tool says so, and offers the way back. */
function NotNeededScreen({ frame }: { frame: Frame }) {
  const { planId, kind } = frame;
  const words = NOT_NEEDED[kind];
  if (!words) return null;
  return (
    <FlowScaffold
      {...barOf(frame)}
      backHref={frame.hub}
      title={words.said}
      lead="You said so. If that changes, bring it back and the search is ready."
      action={
        <Button kind="primary" size="main" href={frame.hub} icon={ListChecks}>
          Back to the trip
        </Button>
      }
    >
      <Section gap="tight" aria-label="If that changes">
        <KindNeededButton planId={planId} kind={kind} needed>
          {words.back}
        </KindNeededButton>
      </Section>
    </FlowScaffold>
  );
}

function SettledScreen({ frame, justBooked, justChanged = null }: { frame: Frame; justBooked: string | null; /** A booking on record whose details were changed a moment ago. */ justChanged?: string | null }) {
  const { spec, ctx, view, model, planId, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const only = model.booked.length === 1 ? model.booked[0] : null;
  const saved = justBooked ? (findBooked(model, justBooked) ?? null) : null;
  const noun = spec.noun({ booking: (saved ?? model.booked[0])?.booking });
  const spoken = (saved ?? model.booked[0])?.booking;
  const booked = (spoken ? spec.onRecord?.(spoken, ctx)?.said : undefined) ?? `Your ${noun.word} ${noun.plural ? "are" : "is"} booked.`;
  const left = view.thingsLeft;
  const addHref = toolHref(planId, tool, { step: "save", for: NEW_TARGET }) as Route;

  if (model.booked.length === 0) {
    // Nothing to book and nothing booked: everyone drives, or the plan covers it another way.
    const note = view.booking[kind].proposals[0]?.notes[0] ?? view.booking[kind].proposals[0]?.coveredBy ?? "Nothing to book here for this trip.";
    return (
      <FlowScaffold {...barOf(frame)} backHref={frame.hub} title={`No ${noun.word} needed.`} lead={note}>
        <Section>
          <EmptyState
            icon={toolMeta(tool).icon}
            title="Booked one anyway?"
            action={
              <Button kind="primary" size="main" href={addHref} icon={ClipboardPaste}>
                Paste confirmation
              </Button>
            }
          >
            Paste its confirmation and we’ll add it to the trip.
          </EmptyState>
        </Section>
      </FlowScaffold>
    );
  }

  // The trip's own answer about this tool (finding P3): with something of this tool's still
  // left ("Add how you are getting home."), the screen says that, not "all booked".
  const tile = view.tools.find((entry) => entry.tool === tool);
  const more = tile?.thing && !tile.thing.waiting ? tile.thing : null;
  // The star she has just lit is seen coming on, once: the address keeps "?booked=", so a
  // reload shows it again, and the way back tells the trip which star it was (finding D3).
  const fresh = saved !== null && toolIsLit(frame);
  const hub = fresh ? hubLit(frame) : frame.hub;
  // The plan's next thing, said the way the trip says it. A to-do is done on the trip itself.
  const next = left.next && left.next.kind !== tool && left.next.kind !== "task" ? left.next : null;
  const plan = sayName(view.plan);
  const lead = more ? curly([more.sentence, more.detail].filter(Boolean).join(" ")) : fresh ? undefined : left.count === 0 ? `Nothing left to do. ${upperFirst(plan)} is all set.` : `${left.headline} for ${plan}.`;
  // Where that thing is done. One that points back at this very screen is done on the form:
  // the booking it names is changed, or the missing one (the flight home) is added.
  const moreHere = more ? more.target.href.split("?")[0] === frame.root : false;
  const moreBooking = more && moreHere && more.target.bookingId ? findBooked(model, more.target.bookingId) : null;
  const moreHref = !more ? null : !moreHere ? (more.target.href as Route) : moreBooking ? (toolHref(planId, tool, { step: "save", booking: moreBooking.booking.id }) as Route) : addHref;
  const changeHref = only ? (toolHref(planId, tool, { step: "save", booking: only.booking.id }) as Route) : null;

  return (
    <FlowScaffold
      {...barOf(frame)}
      backHref={hub}
      closeHref={hub}
      title={booked}
      lead={lead}
      after={fresh ? <After frame={frame} fresh /> : undefined}
      action={
        more && moreHref ? (
          <Button kind="primary" size="main" href={moreHref} iconEnd={ArrowRight}>
            {more.actionLabel}
          </Button>
        ) : undefined
      }
    >
      {justChanged && findBooked(model, justChanged) ? <BookedWord text={CHANGES_SAVED} href={frame.root} /> : null}
      {only ? (
        <Section gap="tight" aria-labelledby="h-booked">
          <SectionHead id="h-booked" title={only.title} />
          <Rows rows={spec.bookedRows(only.booking, ctx)} />
          <div className="mt-3 flex flex-col gap-2.5">
            <Button kind="soft" block href={changeHref as Route} icon={PencilLine}>
              Change what’s booked
            </Button>
            <MoreButton href={`${frame.root}/${only.booking.id}` as Route}>Confirmation, calendar and more</MoreButton>
          </div>
        </Section>
      ) : (
        <BookedList frame={frame} title="What’s booked" />
      )}

      {frame.extra.settled?.(frame) ?? null}

      <NextSteps planId={planId} steps={stepsFor(view, kind)} />

      <Section gap="tight" aria-label="What to do now">
        <div className="flex flex-col gap-2.5">
          {next ? (
            <Button kind="soft" size="main" href={next.target.href as Route} iconEnd={ArrowRight}>
              {next.actionLabel}
            </Button>
          ) : (
            <Button kind="soft" size="main" href={hub} icon={ListChecks}>
              Back to the trip
            </Button>
          )}
        </div>
      </Section>

      {moreHref === addHref ? null : (
        <Section gap="tight" aria-labelledby="h-another">
          <PasteCard
            id="h-another"
            title="Booked another one?"
            action={
              <Button kind="outline" href={addHref} icon={ClipboardPaste}>
                Paste confirmation
              </Button>
            }
          >
            Paste its confirmation and we’ll add it to the trip.
          </PasteCard>
        </Section>
      )}
    </FlowScaffold>
  );
}

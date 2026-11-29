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
import { countWord, seedFromId } from "@/lib/constellation";
import { requestNow } from "@/lib/request";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { TOOL_FOR_KIND } from "@/lib/templates";
import { BookedWord } from "./booked-word";
import { iconFor } from "./icons";
import { flowContext, kindSpec } from "./kinds";
import { upperFirst } from "./kinds/shared";
import { findBooked, findTarget, flowModel, toolHref } from "./model";
import { NextSteps, type StepCard } from "./next-steps";
import { SaveButton, SaveCheck, SaveFailure, SaveFlow, SavePaste, SavePasteButton } from "./save-step";
import { SearchStep, type Seller } from "./search-step";
import { TheirOwnButtons } from "./their-own";
import { curly, curlyOrNot, inPlanWords } from "./words";
import { NEW_TARGET, type BookingView, type FlowContext, type FlowModel, type FlowTarget, type IconName, type KindSpec, type RowSpec } from "./types";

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
export function BookingToolLoading() {
  return (
    <StandaloneScreen>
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
    return (
      <SaveFlow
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
            title={editing ? "Change this booking." : "Tell us what you booked."}
            lead={editing ? "Fix what changed, then save." : "Fill in what’s on your confirmation. Only the confirmation number is a must."}
            action={<SaveButton />}
          >
            <SaveCheck />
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

  if (target) return <SearchScreen frame={frame} target={target} />;
  if (frame.extra.root) return <>{frame.extra.root(frame, Object.fromEntries(Object.entries(query).map(([name, value]) => [name, first(value)])))}</>;
  if (step !== "who" && model.open.length === 1 && model.booked.length === 0) return <SearchScreen frame={frame} target={model.open[0]} />;
  if (model.open.length === 0) return <SettledScreen frame={frame} justBooked={first(query.booked) ?? null} />;
  return <ChooseScreen frame={frame} />;
}

/** The flow bar of a tool: its name, the trip's, the square of night, and close. */
export function toolBar(frame: ToolFrame) {
  const { spec, view, mark, kind } = frame;
  return { tool: spec.toolName, trip: view.plan.title, mark: mark === "tool" ? toolMeta(TOOL_FOR_KIND[kind]).icon : mark, closeHref: frame.hub } as const;
}
const barOf = toolBar;

/** What this step will change: the trip's own small constellation, and one sentence. The only star on the screen. */
export function ToolAfter(props: { frame: ToolFrame; booking: boolean }) {
  return <After {...props} />;
}

function After({ frame, booking }: { frame: Frame; /** True on a step that books something: it says what booking it will do. */ booking: boolean }) {
  const { view, user, now, spec, model } = frame;
  const place = skyPlace(view.plan.destination ?? user.home, { date: view.plan.startDate ?? undefined });
  const left = view.thingsLeft.count;
  const things = (n: number) => `${countWord(n).toLowerCase()} ${n === 1 ? "thing" : "things"}`;
  const noun = spec.noun({ search: model.open[0]?.search, booking: model.open[0]?.booking });
  // Booking the last thing this tool has left lights its star. With several left it only brings it nearer.
  const lights = booking && model.lastOne && left > 0;
  const title = lights ? `When ${noun.plural ? "they’re" : "it’s"} booked, ${spec.star} comes on.` : "Each thing you book lights a star.";
  const rest = lights ? left - 1 : left;
  // "Christmas" when the plan's name is short enough to say; "the get-together", "the trip" otherwise.
  const plan = sayName(view.plan);
  const words = lights
    ? rest === 0
      ? `That’s the last thing for ${plan}.`
      : `That leaves ${things(rest)} for ${plan}.`
    : rest === 0
      ? "Every star is lit."
      : `${countWord(rest)} ${rest === 1 ? "thing is" : "things are"} left for ${plan}.`;
  return (
    <AfterCard place={place} night={firstNightAt(place, view.plan.startDate, now)} seed={seedFromId(view.plan.id)} stars={view.figure.stars} href={frame.hub} label={`${view.plan.title}: ${view.thingsLeft.headline}. Opens the trip.`} title={title}>
      {words}
    </AfterCard>
  );
}

/** The plan's next steps to offer on a tool's own screen: the same ones, in the same order, as the shared screens offer. */
export function toolNextSteps(frame: ToolFrame, justBooked: string | null): StepCard[] {
  return stepsFor(frame.view, frame.kind, justBooked);
}

/** The plan's next steps to offer on a tool: not the tool's own search, the newest booking's first, three at most. */
function stepsFor(view: BookingView, kind: SearchKind, justBooked: string | null): StepCard[] {
  const rank = (step: NextStep) => (justBooked && step.bookingId === justBooked ? 0 : step.type === "book" ? 1 : step.type === "check" ? 2 : 3);
  const sorted = view.booking.nextSteps
    .filter((step) => !(step.type === "book" && step.bookingKind === kind))
    .map((step, index) => ({ step, index }))
    .sort((a, b) => rank(a.step) - rank(b.step) || (a.step.dueDate ?? "").localeCompare(b.step.dueDate ?? "") || a.index - b.index);
  // Three at most, and no more than two of a kind (six check-in reminders are one idea, not six).
  const seen = new Map<string, number>();
  const chosen: NextStep[] = [];
  for (const { step } of sorted) {
    const sort = `${step.bookingKind}:${step.type}`;
    if ((seen.get(sort) ?? 0) >= 2 || chosen.length >= 3) continue;
    seen.set(sort, (seen.get(sort) ?? 0) + 1);
    chosen.push(step);
  }
  return chosen.map((step) => ({ ruleKey: step.ruleKey, icon: STEP_ICON[step.bookingKind], sentence: curly(inPlanWords(step.sentence, view.words)), actionLabel: curly(step.actionLabel), stays: step.type === "remind" }));
}

// --- the search ------------------------------------------------------------------------------------

function SearchScreen({ frame, target }: { frame: Frame; target: FlowTarget }) {
  const { spec, ctx, view, model, planId, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const ready = spec.ready(target, ctx);
  const question = spec.question(target, ctx);
  const several = model.open.length + model.booked.length > 1;
  const noun = spec.noun({ search: target.search, booking: target.booking });

  // When to book it by, in the words "things left" uses for this very booking where it has them.
  const thing = view.tools.find((entry) => entry.tool === tool)?.thing;
  const own = thing && thing.target.bookingId !== undefined && thing.target.bookingId === target.booking?.id ? thing.detail : null;
  // "You were looking on Kayak. Book by Dec 5. Holiday rentals sell out." gives its last two sentences.
  const said = own?.match(/\b(?:Book|Order|Reserve|Confirm) (?:by|today)\b.*$/)?.[0];
  const bookBy = spec.bookBy ? spec.bookBy(target, ctx) : target.actBy.line && !target.actBy.passed ? (said ?? `${target.actBy.line}.`) : null;

  const sellers: Seller[] = target.links.map((link) => ({ provider: link.provider, name: link.name, blurb: curly(link.blurb), url: link.url, unfilled: link.unfilled, note: curlyOrNot(link.note) }));
  // While the search is not ready its first gap is the sentence under the question.
  // The booking logic's own sentences, in this plan's words and with the drawn apostrophe.
  const say = (text: string) => curly(inPlanWords(text, view.words));
  const notes = (spec.notes ? spec.notes(target, ctx).filter((note) => ready || note !== target.search.missing[0]) : [...target.search.missing.slice(ready ? 0 : 1), ...target.search.notes]).map(say);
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
  // The way out that loses no work: pasting the confirmation, unless the kind says this search has another.
  const out = spec.pasteOut?.(target, ctx) ?? null;

  return (
    <FlowScaffold
      {...barOf(frame)}
      backHref={(several ? toolHref(planId, tool, { step: "who" }) : frame.hub) as Route}
      backLabel={several ? `Back to ${spec.toolName.toLowerCase()}` : "Back to the trip"}
      steps={frame.steps}
      step={ready ? 2 : 1}
      title={say(question.title)}
      lead={say(question.lead)}
      after={<After frame={frame} booking />}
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
                <Button kind="outline" href={(out?.type ? toolHref(planId, tool, { step: "save", for: target.key, type: "1" }) : saveHref) as Route} icon={out?.type ? PencilLine : ClipboardPaste}>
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

function ChooseScreen({ frame }: { frame: Frame }) {
  const { spec, ctx, model, planId, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const Icon = toolMeta(tool).icon;
  const words = spec.choose?.(model, ctx) ?? { title: "What would you like to book?", lead: "Each one opens with its search already filled in." };
  return (
    <FlowScaffold {...barOf(frame)} backHref={frame.hub} steps={frame.steps} step={1} title={words.title} lead={words.lead} after={<After frame={frame} booking />}>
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

function Rows({ rows, changeHref }: { rows: RowSpec[]; changeHref: Route }) {
  return (
    <LookList>
      {rows.map((row) => (
        <LookRow key={row.key} icon={iconFor(row.icon) ?? Check} label={row.label} value={row.value} sub={row.sub} change={{ href: changeHref }} />
      ))}
    </LookList>
  );
}

function SettledScreen({ frame, justBooked }: { frame: Frame; justBooked: string | null }) {
  const { spec, ctx, view, model, planId, kind } = frame;
  const tool = TOOL_FOR_KIND[kind];
  const only = model.booked.length === 1 ? model.booked[0] : null;
  const saved = justBooked ? (findBooked(model, justBooked) ?? null) : null;
  const noun = spec.noun({ booking: (saved ?? model.booked[0])?.booking });
  const spoken = (saved ?? model.booked[0])?.booking;
  const booked = (spoken ? spec.onRecord?.(spoken, ctx)?.said : undefined) ?? `Your ${noun.word} ${noun.plural ? "are" : "is"} booked.`;
  const left = view.thingsLeft;
  const next = left.next && left.next.kind !== tool ? left.next : null;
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

  return (
    <FlowScaffold {...barOf(frame)} backHref={frame.hub} title={booked} lead={left.count === 0 ? `Nothing left to do. ${upperFirst(sayName(view.plan))} is all set.` : `${left.headline} for ${sayName(view.plan)}.`}>
      {saved ? <BookedWord text={booked} href={frame.root} /> : null}
      {only ? (
        <Section gap="tight" aria-labelledby="h-booked">
          <SectionHead id="h-booked" title={only.title} />
          <Rows rows={spec.bookedRows(only.booking, ctx)} changeHref={toolHref(planId, tool, { step: "save", booking: only.booking.id }) as Route} />
          <MoreButton href={`${frame.root}/${only.booking.id}` as Route} className="mt-3">
            Confirmation, calendar and more
          </MoreButton>
        </Section>
      ) : (
        <BookedList frame={frame} title="What’s booked" />
      )}

      {frame.extra.settled?.(frame) ?? null}

      <NextSteps planId={planId} steps={stepsFor(view, kind, justBooked)} />

      <Section gap="tight" aria-label="What to do now">
        <div className="flex flex-col gap-2.5">
          {next ? (
            <Button kind="soft" size="main" href={next.target.href as Route} iconEnd={ArrowRight}>
              {next.actionLabel}
            </Button>
          ) : (
            <Button kind="soft" size="main" href={frame.hub} icon={ListChecks}>
              Back to the trip
            </Button>
          )}
        </div>
      </Section>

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
    </FlowScaffold>
  );
}

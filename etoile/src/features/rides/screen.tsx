import "server-only";

import { ArrowRight, CalendarClock, Car, CarTaxiFront, CircleHelp, ClipboardPaste, CloudOff, Info, KeyRound, Plus, Route as RouteIcon, Send, ThumbsUp, WandSparkles, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AfterCard } from "@/components/sky";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { Button, MoreButton } from "@/components/ui/button";
import { Card, ItemCard } from "@/components/ui/card";
import { Assure, FlowScaffold, PasteCard } from "@/components/ui/flow";
import { GroupLabel, MessageBlock, TimeGap } from "@/components/ui/people-parts";
import { BringRow, LookList, LookRow, RowList, StopRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import { toolMeta } from "@/components/ui/tools";
import { BookingToolLoading } from "@/features/booking";
import { BookedWord } from "@/features/booking/booked-word";
import { flowContext, kindSpec } from "@/features/booking/kinds";
import { peopleChoices } from "@/features/booking/kinds/shared";
import { findBooked, findTarget, flowModel } from "@/features/booking/model";
import { SaveButton, SaveCheck, SaveFailure, SaveFlow, SavePaste, SavePasteButton } from "@/features/booking/save-step";
import { SearchStep, type Seller } from "@/features/booking/search-step";
import type { FieldSpec, FlowContext } from "@/features/booking/types";
import { curly, curlyOrNot, inPlanWords } from "@/features/booking/words";
import { peopleRoutes } from "@/features/people/routes";
import { loadPlanView } from "@/features/plans/view";
import type { PlanView } from "@/features/plans/view-types";
import { sayName } from "@/features/plans/words";
import { requireUser, type SessionUser } from "@/lib/auth";
import { countWord, seedFromId } from "@/lib/constellation";
import { durationWords } from "@/lib/people/text";
import { requestNow } from "@/lib/request";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { localDateOf, utcToZoned } from "@/lib/time";
import { addRide, choosePickup } from "./actions";
import { OrphanAnswers, RideChoices, RideFields, RideForm, RideSubmit, SettleRidesButton, type RideChoice } from "./forms";
import { driverChoices, findSubject, likelyDriver, ridersText, ridesModel, stayPlaceOf, type RideHow, type RideSubject, type RidesModel } from "./model";
import { airportWords, chooseQuestion, dayWords, detailOf, flightsLine, headline, orphanWords, statusOf, tellLines, togetherLine, type Clock, type TellLine } from "./words";

// Rides: "Who lands · Rides · Tell them" (short names: the step line stays on one row at ordinary text size). One screen at a time:
//
//   /plans/<id>/rides                        who lands when (while a landing has no ride chosen),
//                                            otherwise every ride in words, each with Change
//   …?ride=<key>                             choose a ride for one landing (or landings that share one)
//   …?ride=<key>&how=pickup                  "We'll pick them up": who drives, which door, when
//   …?ride=new                               a ride for any other moment
//   …?step=tell                              each person's own line, ready to send
//   …?for=b-<bookingId>                      "Book them a car": the shared booking flow's search (Uber, Lyft)
//   …?step=save&for=…  /  …&booking=<id>     the shared flow's save step
//
// Everything is drawn from one load of the plan (loadPlanView with "people" and "booking"):
// the arrivals board says who lands when and how each is met, the ride proposals say when to
// be there and where, and ./model lines the two up.

const STEPS = ["Who lands", "Rides", "Tell them"] as const;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type RidesPlanView = PlanView<"people" | "booking">;

const first = (value: string | string[] | undefined): string | undefined => (typeof value === "string" ? value : undefined);

function hrefsOf(planId: string) {
  const base = `/plans/${planId}/rides`;
  const q = (query: Record<string, string>) => `${base}?${new URLSearchParams(query).toString()}` as Route;
  return {
    list: base as Route,
    choose: (key: string) => q({ ride: key }),
    pickup: (key: string) => q({ ride: key, how: "pickup" }),
    another: q({ ride: "new" }),
    tell: q({ step: "tell" }),
    book: (target: string) => q({ for: target }),
    save: (target: string) => q({ step: "save", for: target }),
    booking: (bookingId: string) => `${base}/${bookingId}` as Route,
  };
}

type Frame = {
  planId: string;
  view: RidesPlanView;
  model: RidesModel;
  user: SessionUser;
  now: Date;
  ctx: FlowContext;
  clock: Clock;
  hub: Route;
  hrefs: ReturnType<typeof hrefsOf>;
  /** The flow bar every screen of the tool carries. */
  bar: { tool: string; trip: string; mark: "next" | "lit" | LucideIcon; closeHref: Route };
  /** True when the Rides tile would show a tick. */
  done: boolean;
};

/** The page of Rides. The page function stays synchronous: this brings its own boundary and skeleton. */
export function RidesPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<BookingToolLoading />}>
      <RidesScreen params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function RidesScreen({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: SearchParams }) {
  const { planId } = await params;
  const query = await searchParams;
  const user = await requireUser(`/plans/${planId}/rides`);
  const now = await requestNow();
  // One call: the plan must be hers, and every screen of the plan is drawn from this.
  const view = await loadPlanView(user, planId, { now, include: ["people", "booking"] });
  const model = ridesModel(view);
  const ctx = flowContext(view, user);
  const tile = view.tools.find((tool) => tool.tool === "rides");
  const hub = view.plan.href as Route;
  const frame: Frame = {
    planId: view.plan.id,
    view,
    model,
    user,
    now,
    ctx,
    clock: (at, tz) => ctx.clock(at, tz),
    hub,
    hrefs: hrefsOf(view.plan.id),
    bar: { tool: view.words.tools.rides, trip: view.plan.title, mark: tile?.isNext ? "next" : tile?.tone === "done" ? "lit" : toolMeta("rides").icon, closeHref: hub },
    done: tile?.tone === "done",
  };

  const step = first(query.step);
  const rideKey = first(query.ride);
  const target = first(query.for);

  if (step === "save") return <SaveScreen frame={frame} forKey={target ?? null} bookingId={first(query.booking) ?? null} handoffId={first(query.handoff) ?? null} typing={first(query.type) === "1"} />;
  if (target) return <BookScreen frame={frame} targetKey={target} />;
  if (rideKey === "new") return <AnotherScreen frame={frame} />;
  if (rideKey) {
    const subject = findSubject(view, model, rideKey);
    // A ride that is no longer on the board (a flight was changed in another tab): back to the list.
    if (!subject) redirect(frame.hrefs.list);
    return first(query.how) === "pickup" ? <PickupScreen frame={frame} subject={subject} /> : <ChooseScreen frame={frame} subject={subject} />;
  }
  if (step === "tell") return <TellScreen frame={frame} justChosen={first(query.chosen) === "1"} />;
  return <ListScreen frame={frame} justBooked={first(query.booked) !== undefined} justChanged={first(query.changed) !== undefined} />;
}

// --- shared small parts ----------------------------------------------------------------------------

/** The trip's own screen, told that the rides' star has just been lit: its cover and the Rides tile bloom as she arrives. */
const hubLit = (frame: Frame): Route => `${frame.hub}?lit=rides` as Route;

/**
 * What settling the last ride will change, as the trip's own small constellation: "This lights
 * the star for Rides." No promise about the count. With `fresh`, on the screen she lands on
 * once every ride is settled, the same card shows it done: the star blooms and the count is
 * said ("The star for Rides is lit. 6 things left."). The only star on the screen.
 */
function After({ frame, fresh = false }: { frame: Frame; fresh?: boolean }) {
  const { view, user, now } = frame;
  const place = skyPlace(view.plan.destination ?? user.home, { date: view.plan.startDate ?? undefined });
  const name = view.tools.find((tool) => tool.tool === "rides")?.label ?? view.words.tools.rides;
  const count = view.thingsLeft.count === 0 ? "Nothing left to do." : `${view.thingsLeft.headline}.`;
  // The card's link is named by its own words: a label would take their place for a screen reader.
  return (
    <AfterCard
      place={place}
      night={firstNightAt(place, view.plan.startDate, now)}
      seed={seedFromId(view.plan.id)}
      stars={view.figure.stars}
      href={fresh ? hubLit(frame) : frame.hub}
      tool={name}
      fresh={fresh ? "rides" : null}
    >
      {fresh ? count : null}
    </AfterCard>
  );
}

/**
 * Rides arranged for people who no longer count on them (they said they have their own ride,
 * or their flight is gone): each asks whether to take it off the schedule or keep it. The
 * first is the screen's one filled button (finding F5).
 */
function Orphans({ frame }: { frame: Frame }) {
  const { view, model, clock, planId } = frame;
  if (model.orphans.length === 0) return null;
  return (
    <Section gap="tight" aria-labelledby="h-orphans">
      <SectionHead id="h-orphans" title={model.orphans.length === 1 ? "A ride to look at" : "Rides to look at"} />
      <div className="flex flex-col gap-2.5">
        {model.orphans.map((subject, index) => {
          const words = orphanWords(view, subject, clock);
          return <ItemCard key={subject.key} icon={Car} headingLevel="h3" next={index === 0} title={words.title} sub={words.sub} action={<OrphanAnswers planId={planId} rideKey={subject.key} who={words.who} first={index === 0} />} />;
        })}
      </div>
    </Section>
  );
}

const HOW_ICON: Record<RideHow, LucideIcon> = { undecided: CircleHelp, pickup: Car, car: CarTaxiFront, own: ThumbsUp, rental: KeyRound };

/** The day and airport a ride belongs under, when a list runs over several. */
function groupOf(subject: RideSubject): { key: string; label: string } {
  const at = subject.moments[0]?.at ?? subject.pickupAt;
  const day = at ? dayWords(localDateOf(at.at, at.tz)) : "No time yet";
  const where = subject.airport ? airportWords(subject.airport, { code: true }) : null;
  return { key: `${day}:${where ?? ""}`, label: where ? `${day} · ${where}` : day };
}

/** Lists of rides, under a quiet label per day and airport when there is more than one. */
function Grouped({ subjects, children }: { subjects: readonly RideSubject[]; children: (group: RideSubject[]) => ReactNode }) {
  const groups: { key: string; label: string; subjects: RideSubject[] }[] = [];
  for (const subject of subjects) {
    const { key, label } = groupOf(subject);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.subjects.push(subject);
    else groups.push({ key, label, subjects: [subject] });
  }
  if (groups.length <= 1) return <>{children(groups[0]?.subjects ?? [])}</>;
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.key}>
          <GroupLabel>{group.label}</GroupLabel>
          {children(group.subjects)}
        </div>
      ))}
    </div>
  );
}

/** Households with nothing on record for the way there: said plainly, with a way to add it. */
function FlightNotKnown({ frame }: { frame: Frame }) {
  const { model, planId } = frame;
  if (model.missing.length === 0) return null;
  const routes = peopleRoutes(planId);
  const row = (missing: (typeof model.missing)[number]) => (
    <BringRow
      key={missing.partyId}
      title={missing.label}
      status={<Status kind="wait">Flight not known yet</Status>}
      action={
        <Button href={routes.arrive(missing.partyId)} aria-label={`Add how ${missing.names.join(", ")} ${missing.names.length === 1 ? "arrives" : "arrive"}`}>
          Add it
        </Button>
      }
    />
  );
  const shown = model.missing.slice(0, 4);
  const rest = model.missing.slice(4);
  return (
    <div className="mt-5">
      <GroupLabel>No flight yet</GroupLabel>
      <RowList as="ul">{shown.map(row)}</RowList>
      {rest.length > 0 ? (
        <MoreFold className="mt-3" more={`See the other ${rest.length}`} fewer="Show fewer">
          <RowList as="ul" className="mt-3">
            {rest.map(row)}
          </RowList>
        </MoreFold>
      ) : null}
    </div>
  );
}

function ByRoad({ model }: { model: RidesModel }) {
  if (model.byRoad.length === 0) return null;
  const names = model.byRoad.length > 6 ? `${model.byRoad.length} people` : model.byRoad.length === 1 ? model.byRoad[0] : `${model.byRoad.slice(0, -1).join(", ")} and ${model.byRoad[model.byRoad.length - 1]}`;
  return (
    <FinePrint className="mt-3 px-1">
      {names} {model.byRoad.length === 1 ? "is" : "are"} coming by road or already there, so there’s no ride to arrange.
    </FinePrint>
  );
}

// --- who lands when --------------------------------------------------------------------------------

const ROWS_SHOWN = 10;

/** One landing as a stop: its time both ways, who is on it, the flight, and where its ride stands. */
function ArrivalStop({ frame, subject }: { frame: Frame; subject: RideSubject }) {
  const { view, user, clock, hrefs } = frame;
  const status = statusOf(view, subject, clock);
  const at = subject.moments[0]?.at ?? null;
  const names = ridersText(view, subject);
  return (
    <StopRow
      href={hrefs.choose(subject.key)}
      time={at ? <Time at={at.at} tz={at.tz} user={user} variant="lockup" size="s" /> : <TimeGap>No time yet</TimeGap>}
      title={names}
      sub={flightsLine(subject, clock)}
      tag={<Status kind={status.kind}>{status.words}</Status>}
    />
  );
}

function ListScreen({ frame, justBooked, justChanged = false }: { frame: Frame; /** A booking was saved a moment ago: say so once, if it settled the rides. */ justBooked: boolean; /** A ride on record was changed a moment ago: said quietly. */ justChanged?: boolean }) {
  const { model } = frame;
  if (!model.hasArrivals && model.departures.length === 0 && model.others.length === 0) return <EmptyScreen frame={frame} />;
  return model.openCount > 0 ? <WhoLandsScreen frame={frame} /> : <SettledScreen frame={frame} justBooked={justBooked} justChanged={justChanged} />;
}

/** Step 1: who lands when, earliest first, and which of them still have no ride. */
function WhoLandsScreen({ frame }: { frame: Frame }) {
  const { view, model, hrefs } = frame;
  const words = headline(view, model);
  const next = model.nextOpen as RideSubject;
  const label = model.openCount > 1 ? "Choose rides" : next.yours ? "Choose your ride" : "Choose their ride";
  const stops = (subjects: RideSubject[]) => (
    <RowList>
      {subjects.map((subject) => (
        <ArrivalStop key={subject.key} frame={frame} subject={subject} />
      ))}
    </RowList>
  );
  const shown = model.arrivals.slice(0, ROWS_SHOWN);
  const rest = model.arrivals.slice(ROWS_SHOWN);
  return (
    <FlowScaffold
      {...frame.bar}
      backHref={frame.hub}
      steps={STEPS}
      step={1}
      title={words.title}
      lead={words.lead}
      action={
        <Button kind="primary" size="main" href={hrefs.choose(next.key)} iconEnd={ArrowRight}>
          {label}
        </Button>
      }
    >
      <Orphans frame={frame} />
      <Section gap="tight" aria-labelledby="h-arrivals">
        <SectionHead id="h-arrivals" title="Who lands when" note={model.openCount === 1 ? "1 to choose" : `${model.openCount} to choose`} />
        <Grouped subjects={shown}>{stops}</Grouped>
        {rest.length > 0 ? (
          <MoreFold className="mt-3" more={`See the other ${rest.length}`} fewer="Show fewer">
            <div className="mt-3">
              <Grouped subjects={rest}>{stops}</Grouped>
            </div>
          </MoreFold>
        ) : null}
        <FlightNotKnown frame={frame} />
        <ByRoad model={model} />
      </Section>
      {/* A ride added for another moment stays in sight while the landings are being settled. */}
      {model.others.length > 0 ? <OtherRides frame={frame} /> : null}
    </FlowScaffold>
  );
}

/** Nothing on the board that could need a ride. */
function EmptyScreen({ frame }: { frame: Frame }) {
  const { view, model, planId, hrefs } = frame;
  const flights = `/plans/${planId}/flights` as Route;
  // She said this trip needs no rides: say so, and leave the way back in.
  if (view.data.plan.kindsNotNeeded.includes("ride")) {
    return (
      <FlowScaffold {...frame.bar} backHref={frame.hub} title="No rides needed for this trip." lead="You said so. If that changes, add one here and Rides is back on.">
        <Section gap="tight" aria-label="What to do now">
          <Button kind="primary" size="main" href={hrefs.another} icon={Plus}>
            Add a ride
          </Button>
        </Section>
      </FlowScaffold>
    );
  }
  // Flights are still to come (or nobody has any on record): rides wait for them.
  const waiting = model.missing.length > 0 || view.data.people.length === 0 || model.byRoad.length === 0;
  return (
    <FlowScaffold
      {...frame.bar}
      backHref={frame.hub}
      title={waiting ? "Rides come after flights." : "Nobody needs a ride from the airport."}
      lead={waiting ? "Once flights are in, you’ll see who lands when and who needs a ride." : "Everyone is coming by road or is already there."}
    >
      <Section gap="tight" aria-label="What to do now">
        <div className="flex flex-col gap-2.5">
          {waiting ? (
            <Button kind="primary" size="main" href={flights} iconEnd={ArrowRight}>
              Add flights
            </Button>
          ) : null}
          <Button kind="soft" size="main" href={hrefs.another} icon={Plus}>
            Add a ride for another time
          </Button>
          <SettleRidesButton planId={planId} none kind={waiting ? "soft" : "primary"}>
            No rides needed for this trip
          </SettleRidesButton>
        </div>
        <FlightNotKnown frame={frame} />
      </Section>
    </FlowScaffold>
  );
}

// --- the settled screen: every ride in words --------------------------------------------------------

function RideRow({ frame, subject }: { frame: Frame; subject: RideSubject }) {
  const { view, clock, hrefs } = frame;
  const status = statusOf(view, subject, clock);
  const other = subject.direction === "other";
  const label = other ? (subject.title ?? "A ride") : ridersText(view, subject);
  const expected = view.data.people.filter((person) => person.rsvpStatus !== "no").length;
  // A ride for another moment says when and who as well: its heading is only what it is for.
  const when = other && subject.pickupAt ? `${dayWords(localDateOf(subject.pickupAt.at, subject.pickupAt.tz))}${subject.how === "undecided" ? `, ${clock(subject.pickupAt.at, subject.pickupAt.tz)}` : ""}.` : null;
  const who = other && subject.personIds.length > 0 ? `${subject.personIds.length > 2 && subject.personIds.length >= expected ? "Everyone" : ridersText(view, subject)}.` : null;
  const sub = [when, who, detailOf(view, subject, clock)].filter(Boolean).join(" ");
  // A car that is booked is changed on its own screen, where its confirmation is.
  const href = subject.how === "car" && subject.settled && subject.ride && other ? hrefs.booking(subject.ride.id) : hrefs.choose(subject.key);
  return (
    <LookRow
      icon={HOW_ICON[subject.how]}
      label={label}
      // A very long name (a place typed in, a long first name) wraps inside the row.
      value={<span className="[overflow-wrap:anywhere]">{status.words}.</span>}
      sub={sub ? <span className="[overflow-wrap:anywhere]">{sub}</span> : undefined}
      change={{ href, children: subject.how === "undecided" ? "Choose" : "Change" }}
    />
  );
}

function SettledScreen({ frame, justBooked, justChanged = false }: { frame: Frame; justBooked: boolean; justChanged?: boolean }) {
  const { view, model, hrefs, clock } = frame;
  const left = view.thingsLeft;
  const reserve = model.toReserve[0] ?? null;
  const solo = view.data.people.length <= 1;
  // A new plan starts out waiting for a ride to be arranged. With every landing covered another way, it still is.
  const stillWaiting = model.placeholders.length > 0;
  // The headline is true of the whole screen (finding F48: "Everyone has a ride." stood over
  // "No ride chosen yet" for the way back). A ride nobody counts on any more comes first; then
  // a car to reserve; then the way there; and once everyone has landed, the way back.
  const back = model.backToChoose;
  const landed = model.arrivals.length > 0 && model.arrivals.every((subject) => subject.over);
  const backWords = back.length === 1 ? "One ride back" : `${countWord(back.length)} rides back`;
  const orphan = model.orphans[0] ?? null;
  const title = orphan
    ? model.orphans.length === 1
      ? `One ${orphan.how === "pickup" ? "pickup" : "ride"} to look at.`
      : `${countWord(model.orphans.length)} rides to look at.`
    : reserve
      ? model.toReserve.length === 1
        ? "One car still to reserve."
        : `${countWord(model.toReserve.length)} cars still to reserve.`
      : model.arrivalsChosen
        ? stillWaiting
          ? solo
            ? "Your landing is covered."
            : "Every landing is covered."
          : back.length > 0
            ? landed
              ? solo
                ? "Your ride back is still to choose."
                : `${backWords} still to choose.`
              : solo
                ? "Your ride there is settled."
                : "Everyone has a ride there."
            : solo
              ? "Your ride is settled."
              : "Everyone has a ride."
        : "Rides for this trip.";
  // Every ride settled by the choice she has just made: the star is seen coming on, once.
  const fresh = justBooked && frame.done && !orphan;
  const hub = fresh ? hubLit(frame) : frame.hub;
  const reserveThing = reserve?.ride ? left.items.find((item) => item.target.bookingId === reserve.ride?.id) : undefined;
  const whoFor = (subject: RideSubject) => (subject.direction === "other" ? (subject.title ?? "this ride") : subject.yours && subject.alone ? "you" : ridersText(view, subject, { you: false }) || "them");
  const lead = orphan
    ? `${orphanWords(view, orphan, clock).title} Take it off the schedule, or keep it.`
    : reserve && model.toReserve.length === 1
      ? `It’s for ${whoFor(reserve)}. ${reserveThing?.detail ? curly(reserveThing.detail) : "Uber and Lyft take reservations up to 90 days ahead."}`
      : back.length > 0 && !reserve && !stillWaiting && model.arrivalsChosen
        ? landed
          ? detailOf(view, back[0], clock) || "Choose it below."
          : `${backWords} still to choose. It can wait until you’re there.`
        : fresh
          ? undefined
          : left.count === 0
            ? `Nothing left to do. ${sayName(view.plan).replace(/^./, (letter) => letter.toUpperCase())} is all set.`
            : `${left.headline} for ${sayName(view.plan)}.`;
  const dayNote = (subjects: RideSubject[]) => {
    const days = [...new Set(subjects.flatMap((subject) => subject.moments.map((moment) => localDateOf(moment.at.at, moment.at.tz))))];
    return days.length === 1 ? dayWords(days[0]) : undefined;
  };
  const lines = model.hasArrivals && tellLines(view, model, clock).length > 0;
  const rows = (subjects: RideSubject[]) => (
    <LookList>
      {subjects.map((subject) => (
        <RideRow key={subject.key} frame={frame} subject={subject} />
      ))}
    </LookList>
  );
  const folded = (subjects: RideSubject[]) => {
    const shown = subjects.slice(0, ROWS_SHOWN);
    const rest = subjects.slice(ROWS_SHOWN);
    return (
      <>
        <Grouped subjects={shown}>{rows}</Grouped>
        {rest.length > 0 ? (
          <MoreFold className="mt-3" more={`See the other ${rest.length}`} fewer="Show fewer">
            <div className="mt-3">
              <Grouped subjects={rest}>{rows}</Grouped>
            </div>
          </MoreFold>
        ) : null}
      </>
    );
  };

  return (
    <FlowScaffold
      {...frame.bar}
      backHref={hub}
      closeHref={hub}
      title={title}
      lead={lead}
      after={fresh ? <After frame={frame} fresh /> : undefined}
      action={
        orphan ? undefined : reserve && reserve.ride && model.toReserve.length === 1 ? (
          <Button kind="primary" size="main" href={hrefs.book(`b-${reserve.ride.id}`)} iconEnd={ArrowRight}>
            {reserve.yours ? "Reserve your car" : "Reserve their car"}
          </Button>
        ) : !reserve && !stillWaiting && lines ? (
          <Button kind="primary" size="main" href={hrefs.tell} icon={Send}>
            Tell everyone
          </Button>
        ) : undefined
      }
    >
      {justChanged && !fresh ? <BookedWord text="Your changes are saved." href={hrefs.list} /> : null}
      <Orphans frame={frame} />
      {model.hasArrivals ? (
        <Section gap="tight" aria-labelledby="h-there">
          <SectionHead id="h-there" title={solo ? "From the airport" : "Getting there"} note={dayNote(model.arrivals)} />
          {folded(model.arrivals)}
          <FlightNotKnown frame={frame} />
          <ByRoad model={model} />
        </Section>
      ) : null}

      {model.toReserve.length > 1 ? (
        <Section gap="tight" aria-label="Still to reserve">
          <div className="flex flex-col gap-2.5">
            {model.toReserve.map((subject, index) => {
              const thing = subject.ride ? left.items.find((item) => item.target.bookingId === subject.ride?.id) : undefined;
              const who = whoFor(subject);
              return (
                <ItemCard
                  key={subject.key}
                  icon={CarTaxiFront}
                  headingLevel="h2"
                  title={who === "you" ? "Your car isn’t reserved yet." : `The car for ${who} isn’t reserved yet.`}
                  sub={thing?.detail ? curly(thing.detail) : "Uber and Lyft take reservations up to 90 days ahead."}
                  action={
                    subject.ride ? (
                      <Button kind={index === 0 ? "primary" : "soft"} href={hrefs.book(`b-${subject.ride.id}`)} iconEnd={ArrowRight} aria-label={`Reserve the car for ${who}`}>
                        Reserve it
                      </Button>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        </Section>
      ) : null}
      {stillWaiting ? (
        <Section gap="tight" aria-label="Anything else">
          <ItemCard
            icon={CircleHelp}
            headingLevel="h2"
            title="Anything else to arrange?"
            sub="The plan was still waiting for a ride to be planned. If that’s everything, say so and Rides is done."
            action={
              <SettleRidesButton planId={frame.planId} kind={reserve ? "soft" : "primary"} size="mid">
                That’s everything
              </SettleRidesButton>
            }
          />
        </Section>
      ) : null}
      {(reserve || stillWaiting) && lines ? (
        <Section gap="tight" aria-label="Tell everyone">
          <Button kind="soft" size="main" href={hrefs.tell} icon={Send}>
            Tell everyone
          </Button>
        </Section>
      ) : null}

      {model.departures.length > 0 ? (
        <Section aria-labelledby="h-back">
          <SectionHead id="h-back" title="The way back" note={dayNote(model.departures)} />
          <SectionSub>Each leave-by time is worked out from the flight.</SectionSub>
          {folded(model.departures)}
        </Section>
      ) : null}

      <OtherRides frame={frame} />
    </FlowScaffold>
  );
}

/** Rides that meet no flight (dinner out), each in words with Change, and the way to add one. */
function OtherRides({ frame }: { frame: Frame }) {
  const { model, hrefs } = frame;
  return (
    <Section aria-labelledby="h-other">
      <SectionHead id="h-other" title="Other rides" />
      {model.others.length > 0 ? (
        <LookList>
          {model.others.map((subject) => (
            <RideRow key={subject.key} frame={frame} subject={subject} />
          ))}
        </LookList>
      ) : (
        <SectionSub>Dinner out, a day at the park: add a ride for any other moment.</SectionSub>
      )}
      <Button kind="soft" href={hrefs.another} icon={Plus} className={model.others.length > 0 ? "mt-3" : undefined}>
        Add another ride
      </Button>
    </Section>
  );
}

// --- choose rides ----------------------------------------------------------------------------------

function choicesFor(frame: Frame, subject: RideSubject): RideChoice[] {
  const { view, clock, hrefs } = frame;
  const drivers = driverChoices(view, subject);
  const likely = drivers.find((choice) => choice.personId === likelyDriver(subject, drivers)) ?? null;
  const you = subject.yours;
  const time = subject.pickupAt ? clock(subject.pickupAt.at, subject.pickupAt.tz) : null;
  const stay = stayPlaceOf(view);
  const out: RideChoice[] = [];

  if (subject.direction === "other") {
    if (drivers.length > 0) out.push({ how: "pickup", title: "One of us will drive", sub: subject.how === "pickup" && subject.driver ? `${subject.driver.name} is driving${time ? `, leaving at ${time}` : ""}.` : "Choose who drives. It goes on the schedule.", href: hrefs.pickup(subject.key) });
    out.push({ how: "car", title: "Book a car", sub: subject.how === "car" ? (subject.settled ? "It’s booked. See it." : "It’s planned. Go on and reserve it.") : "Opens Uber or Lyft, with the details to copy in." });
    if (!(subject.how === "car" && subject.settled)) out.push({ how: "remove", title: "We don’t need it", sub: "Takes it off the list." });
    return out;
  }

  const landing = subject.direction === "arrival";
  // A rental car that is booked for them is the plain answer: it comes first.
  if (subject.canHoldAnswer && (subject.rental || subject.how === "rental")) {
    out.push({ how: "rental", title: you ? "We’ll take the rental car" : "They’ll ride in the rental car", sub: subject.rental ? `${subject.rental.title} is booked. Nothing more to arrange.` : "The car isn’t booked yet. Car has the search ready." });
  }
  if (drivers.length > 0) {
    const fits = likely && likely.seats !== null ? `${likely.firstName}’s car seats ${likely.seats}.` : null;
    const pickupSub =
      subject.how === "pickup" && subject.driver
        ? `${subject.driver.name} is driving${time ? `, ${landing ? "there at" : "leaving at"} ${time}` : ""}. Change who or when.`
        : `${fits ? `${fits} ` : ""}Choose who drives. It goes on the schedule.`;
    out.push({ how: "pickup", title: landing ? (you ? "Someone’s picking us up" : "We’ll pick them up") : you ? "Someone’s driving us" : "We’ll drive them", sub: pickupSub, href: hrefs.pickup(subject.key) });
  }
  const lodging = stay && stay.kind !== "city" ? stay.name : null;
  const ends = lodging ? (landing ? `${airportWords(subject.airport)} and ${lodging}` : `${lodging} and ${airportWords(subject.airport)}`) : airportWords(subject.airport);
  // Only what the link will really do (finding F9): a link carries both ends when both are on
  // the map. Otherwise the app opens and the lines are there to copy in.
  const sellers = (subject.proposal?.links ?? []).filter((link) => CAR_SELLERS.includes(link.provider));
  const names = sellers.length > 0 ? sellers.map((link) => link.name).join(" or ") : "Uber or Lyft";
  const carries = sellers.some((link) => link.prefilled);
  out.push({
    how: "car",
    title: you ? "Book a car" : "Book them a car",
    sub: subject.how === "car" ? (subject.settled ? "It’s booked. See the details." : "It’s planned. Go on and reserve it.") : carries ? `Opens ${names} with ${ends} filled in.` : `Opens ${names}, with the details to copy in.`,
  });
  if (subject.canHoldAnswer) out.push({ how: "own", title: you ? "I’ve got it" : "They’ve got it", sub: you ? "A shuttle, a friend, the train: nothing for us to arrange." : "They’ll make their own way. Nothing for us to arrange." });
  return out;
}

function ChooseScreen({ frame, subject }: { frame: Frame; subject: RideSubject }) {
  const { view, clock, hrefs, planId } = frame;
  const question = chooseQuestion(view, subject, clock);
  const choices = choicesFor(frame, subject);
  const current = subject.how === "undecided" ? null : subject.how;
  const together = subject.direction === "arrival" && subject.rows.length > 1;
  return (
    <FlowScaffold {...frame.bar} backHref={hrefs.list} backLabel="Back to rides" steps={STEPS} step={2} title={question.title} lead={question.lead}>
      <Section gap="tight" aria-label="Choose one">
        <RideChoices planId={planId} rideKey={subject.key} choices={choices} current={current} />
        {subject.seatNote ? <Assure icon={Info}>{subject.seatNote}</Assure> : null}
        {!subject.canHoldAnswer ? <Assure icon={Info}>They’re on a second flight for their {view.words.party}, so a pickup or a car are the two ways we can keep track of.</Assure> : null}
      </Section>
      {subject.ride && subject.settled && (subject.how === "pickup" || subject.how === "car") ? (
        <Section gap="tight" aria-label="More about this ride">
          <MoreButton href={hrefs.booking(subject.ride.id)}>Calendar, directions and more</MoreButton>
        </Section>
      ) : null}
      {together ? (
        <Section gap="tight" aria-labelledby="h-apart">
          <SectionHead id="h-apart" as="h2" title="Rather choose for each landing?" />
          <div className="flex flex-col gap-2.5">
            {subject.rows.map((row) => (
              <Button key={row.key} kind="soft" block href={hrefs.choose(row.key)} iconEnd={ArrowRight}>
                {row.firstNames.length > 0 ? `Only ${row.firstNames.length > 3 ? row.partyName : row.firstNames.length > 2 ? `${row.firstNames.slice(0, -1).join(", ")} and ${row.firstNames[row.firstNames.length - 1]}` : row.firstNames.join(" and ")}` : row.who}
              </Button>
            ))}
          </div>
        </Section>
      ) : null}
    </FlowScaffold>
  );
}

// --- "We'll pick them up": who drives, which door, when ---------------------------------------------

function PickupScreen({ frame, subject }: { frame: Frame; subject: RideSubject }) {
  const { view, clock, hrefs, planId } = frame;
  const drivers = driverChoices(view, subject);
  // Nobody who could drive: the choice is not on offer, so neither is its form.
  if (drivers.length === 0) redirect(hrefs.choose(subject.key));
  const landing = subject.direction === "arrival";
  const other = subject.direction === "other";
  const names = ridersText(view, subject, { you: false });
  const few = subject.personIds.length <= 2 && names;
  const whom = subject.yours ? "you" : few ? names : "them";
  const title = landing ? `Who’s picking ${whom} up?` : other ? "Who’s driving?" : `Who’s driving ${whom} to the airport?`;
  const airport = airportWords(subject.airport, { code: true });
  const firstMoment = subject.moments[0];
  const lastMoment = subject.moments[subject.moments.length - 1];
  const lead = other
    ? "Pick the driver and when to leave. It goes on the schedule."
    : landing
      ? firstMoment
        ? subject.moments.length > 1
          ? firstMoment.at.at === lastMoment.at.at
            ? `${subject.yours ? "You all land" : "They all land"} at ${clock(firstMoment.at.at, firstMoment.at.tz)} at ${airport}, so one trip meets everyone.`
            : `They land at ${clock(firstMoment.at.at, firstMoment.at.tz)} and ${clock(lastMoment.at.at, lastMoment.at.tz)} at ${airport}. ${togetherLine(subject) ?? ""}`.trim()
          : `${subject.yours ? "You land" : "They land"} at ${clock(firstMoment.at.at, firstMoment.at.tz)} at ${airport}.`
        : "Pick the driver and when to be there."
      : firstMoment
        ? `${firstMoment.flight ?? "The flight"} leaves ${airport} at ${clock(firstMoment.at.at, firstMoment.at.tz)}.`
        : "Pick the driver and when to leave.";

  const pickup = subject.pickupAt;
  const local = pickup ? { date: localDateOf(pickup.at, pickup.tz), time: clock24(pickup) } : { date: view.plan.startDate ?? view.today, time: "" };
  const place = subject.from ?? subject.to;
  const city = place?.locality ?? (place?.kind === "airport" ? null : place?.name) ?? null;
  const because = subject.pickupBecause ? `${curly(subject.pickupBecause).replace(/^./, (letter) => letter.toUpperCase())}.` : null;
  const fields: FieldSpec[] = [
    {
      type: "choice",
      name: "driver",
      label: landing ? "Who drives to the airport?" : "Who drives?",
      options: drivers.slice(0, 12).map((driver) => ({
        value: driver.personId,
        title: driver.name,
        sub: driver.seats !== null ? (driver.fits === false ? `Car seats ${driver.seats}: not enough for ${subject.personIds.length}` : `Car seats ${driver.seats}`) : driver.canDrive ? "Drives" : undefined,
      })),
    },
    ...(landing ? [{ type: "text" as const, name: "door", label: "Which door?", optional: true, placeholder: "Door 4", hint: "Where to meet at the airport, if you know. You can add it later." }] : []),
    { type: "time", name: "time", label: landing ? "Be there at" : "Leave at", hint: [because, city ? `${city} time.` : null].filter(Boolean).join(" ") || undefined },
  ];
  const values = { planId, ride: subject.key, date: local.date, driver: likelyDriver(subject, drivers), door: subject.door ?? "", time: local.time };
  const drive = subject.driveMinutes;
  const stay = stayPlaceOf(view);

  return (
    <RideForm action={choosePickup}>
      <FlowScaffold
        {...frame.bar}
        backHref={hrefs.choose(subject.key)}
        backLabel="Back to the choices"
        steps={STEPS}
        step={2}
        title={title}
        lead={lead}
        action={<RideSubmit busyLabel="Saving…">{landing ? "Save the pickup" : "Save the ride"}</RideSubmit>}
      >
        <RideFields label={landing ? "The pickup" : "The ride"} fields={fields} values={values} />
        {landing && subject.leaveAt && drive ? (
          <Assure icon={RouteIcon}>
            It’s about {durationWords(drive)} from {stay?.name ?? "where you’re staying"} to {airportWords(subject.airport)}. To be there at {pickup ? clock(pickup.at, pickup.tz) : "that time"}, leave by {clock(subject.leaveAt.at, subject.leaveAt.tz)}.
          </Assure>
        ) : null}
        {!landing && !other && subject.pickupBecause ? <Assure icon={CalendarClock}>{curly(inPlanWords(`We worked the time out ${subject.pickupBecause}.`, view.words))}</Assure> : null}
      </FlowScaffold>
    </RideForm>
  );
}

/** "19:15": an instant as a time field holds it, at the place where it happens. */
function clock24(at: { at: string; tz: string }): string {
  return utcToZoned(at.at, at.tz).time;
}

// --- a ride for any other moment --------------------------------------------------------------------

function AnotherScreen({ frame }: { frame: Frame }) {
  const { view, hrefs, planId } = frame;
  const stay = stayPlaceOf(view);
  const people = peopleChoices(view);
  const start = view.plan.startDate && view.plan.startDate > view.today ? view.plan.startDate : view.today;
  const city = stay?.locality ?? view.plan.destination?.name ?? null;
  const fields: FieldSpec[] = [
    { type: "text", name: "to", label: "Where to?", placeholder: "Dockside Pizza, Windermere" },
    { type: "date", name: "date", label: "Day", half: true },
    { type: "time", name: "time", label: "Leaving at", half: true, hint: city ? `${city} time` : undefined },
    { type: "text", name: "what", label: "What’s it for?", optional: true, placeholder: "Dinner out" },
    { type: "text", name: "from", label: "Leaving from", optional: true, placeholder: stay?.name ?? "Where you’re staying", hint: stay ? `Leave it empty to start from ${stay.name}.` : undefined },
    ...(people.length > 1 ? [{ type: "people" as const, name: "people", label: "Who’s riding?", people }] : []),
  ];
  const values = { planId, to: "", date: start, time: "18:00", what: "", from: "", people: people.map((person) => person.id).join(",") };
  return (
    <RideForm action={addRide}>
      <FlowScaffold
        {...frame.bar}
        backHref={hrefs.list}
        backLabel="Back to rides"
        title="Where are you going, and when?"
        lead="Dinner out, a day at the park: any ride that isn’t to or from the airport."
        action={<RideSubmit busyLabel="Adding it…">Add this ride</RideSubmit>}
      >
        <RideFields label="Another ride" fields={fields} values={values} />
      </FlowScaffold>
    </RideForm>
  );
}

// --- tell everyone ---------------------------------------------------------------------------------

const LINES_SHOWN = 10;

function TellCards({ title, lines }: { title: string; lines: TellLine[] }) {
  const shown = lines.slice(0, LINES_SHOWN);
  const rest = lines.slice(LINES_SHOWN);
  return (
    <>
      <TellList title={title} lines={shown} />
      {rest.length > 0 ? (
        <MoreFold className="mt-3" more={`See the other ${rest.length} lines`} fewer="Show fewer">
          <div className="mt-3">
            <TellList title={title} lines={rest} />
          </div>
        </MoreFold>
      ) : null}
    </>
  );
}

function TellList({ title, lines }: { title: string; lines: TellLine[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {lines.map((line) => (
        <Card key={line.key} as="li">
          <MessageBlock
            label={`The words for ${line.name}`}
            actions={
              <ShareOrCopyButton title={title} text={line.text} icon="send" copied="Copied">
                Send to {line.name}
              </ShareOrCopyButton>
            }
          >
            {line.text}
          </MessageBlock>
        </Card>
      ))}
    </ul>
  );
}

function TellScreen({ frame, justChosen }: { frame: Frame; justChosen: boolean }) {
  const { view, model, clock, hrefs } = frame;
  const lines = tellLines(view, model, clock);
  const there = lines.filter((line) => line.direction === "arrival");
  const back = lines.filter((line) => line.direction === "departure");
  // Before the trip the way there is what people need; the way back waits behind a fold until it is all that is left.
  const main = there.length > 0 ? there : back;
  const everything = main.map((line) => line.text).join("\n");
  const title = view.plan.title;
  const undecided = model.openCount;

  // Nobody but her to tell (she travels alone): a choice that was just made goes straight to the list.
  if (lines.length === 0 && justChosen) redirect(`${hrefs.list}?booked=1` as Route);
  if (lines.length === 0) {
    return (
      <FlowScaffold
        {...frame.bar}
        backHref={hrefs.list}
        backLabel="Back to rides"
        steps={STEPS}
        step={3}
        title="Nobody to tell yet."
        lead={model.hasArrivals ? "Once a ride is chosen for someone other than you, their line shows up here, ready to send." : "Once flights are in and rides are chosen, each person’s line shows up here."}
        action={
          <Button kind="primary" size="main" href={hrefs.list} iconEnd={ArrowRight}>
            Back to rides
          </Button>
        }
      />
    );
  }

  return (
    <FlowScaffold
      {...frame.bar}
      backHref={hrefs.list}
      backLabel="Back to rides"
      steps={STEPS}
      step={3}
      title={there.length > 0 ? "Tell everyone how they’re getting there." : "Tell everyone how they’re getting home."}
      lead={main.length === 1 ? "The line is ready to send." : "Each line is ready to send. Send them one by one, or all at once to the group."}
      after={justChosen && frame.done ? <After frame={frame} fresh /> : undefined}
      action={
        <ShareOrCopyButton kind="primary" size="main" icon="send" title={title} text={everything} copied="Copied, ready to paste">
          {main.length === 1 ? `Send it to ${main[0].name}` : `Send all ${main.length} lines`}
        </ShareOrCopyButton>
      }
    >
      {undecided > 0 ? (
        <Assure icon={Info}>
          {undecided === 1 ? "One landing still has no ride chosen" : `${undecided} landings still have no ride chosen`}, so {undecided === 1 ? "it isn’t" : "they aren’t"} here yet.
        </Assure>
      ) : null}
      <Section gap="tight" aria-labelledby="h-tell">
        <SectionHead id="h-tell" title={there.length > 0 ? "Getting there" : "Getting home"} note={main.length === 1 ? "1 line" : `${main.length} lines`} />
        <TellCards title={title} lines={main} />
      </Section>
      {there.length > 0 && back.length > 0 ? (
        <Section gap="tight" aria-label="The way back">
          <MoreFold more={back.length === 1 ? "See the line for the way back" : `See the ${back.length} lines for the way back`} fewer="Hide the way back">
            <div className="mt-3">
              <TellCards title={title} lines={back} />
            </div>
          </MoreFold>
        </Section>
      ) : null}
      <Section gap="tight" aria-label="When you’re done">
        <Button kind="soft" size="main" href={justChosen && frame.done ? hubLit(frame) : hrefs.list}>
          {justChosen && frame.done ? "Back to the trip" : "Done"}
        </Button>
      </Section>
    </FlowScaffold>
  );
}

// --- "Book them a car": the shared booking flow ------------------------------------------------------

const CAR_SELLERS = ["uber", "lyft"];

function BookScreen({ frame, targetKey }: { frame: Frame; targetKey: string }) {
  const { view, model, ctx, hrefs, planId } = frame;
  const spec = kindSpec("ride");
  const flow = flowModel(view, "ride");
  const target = findTarget(flow, targetKey);
  // Only a ride that is on record and still to book has a search: anything else is on the list.
  if (!spec || !target || !target.booking) redirect(hrefs.list);
  const booking = target.booking;
  const subject = [...model.arrivals, ...model.departures, ...model.others].find((entry) => entry.ride?.id === booking.id) ?? null;
  // A family pickup has nothing to reserve: it is settled by naming the driver.
  if (booking.details.kind === "ride" && booking.details.rideType === "personal_pickup") redirect(subject ? hrefs.choose(subject.key) : hrefs.list);

  const say = (text: string) => curly(inPlanWords(text, view.words));
  const ready = spec.ready(target, ctx);
  const question = spec.question(target, ctx);
  const rows = spec.rows(target, ctx).map((row) => ({ ...row, value: curly(row.value), sub: curlyOrNot(row.sub), because: row.because ? say(row.because) : undefined }));
  const links = target.links.filter((link) => CAR_SELLERS.includes(link.provider));
  const sellers: Seller[] = links.map((link) => ({ provider: link.provider, name: link.name, blurb: curly(link.blurb), url: link.url, unfilled: link.unfilled, note: curlyOrNot(link.note) }));
  const filled = links.some((link) => link.prefilled);
  // Each seller says for itself that the time is set in its app; the search's own note would say it a third time.
  const hasRiders = target.search.kind === "ride" && target.search.query.passengers > 0;
  const missing = target.search.missing.slice(ready ? 0 : 1).filter((note) => !(hasRiders && /who is on this flight/i.test(note)));
  const notes = [...missing, ...target.search.notes.filter((note) => !/can't take a time/i.test(note))].map(say);
  const thing = view.thingsLeft.items.find((item) => item.target.bookingId === booking.id);
  const bookBy = target.actBy.line && !target.actBy.passed ? (thing?.detail?.match(/\b(?:Book|Order|Reserve|Confirm) (?:by|today)\b.*$/)?.[0] ?? `${target.actBy.line}.`) : null;
  const saveHref = hrefs.save(target.key);

  return (
    <FlowScaffold
      {...frame.bar}
      backHref={subject ? hrefs.choose(subject.key) : hrefs.list}
      backLabel={subject ? "Back to the choices" : "Back to rides"}
      steps={STEPS}
      step={2}
      title={say(question.title)}
      lead={say(question.lead)}
      // Only where booking this car is the last thing Rides is waiting for: otherwise the line would promise a star that does not come on.
      after={ready && view.thingsLeft.items.filter((item) => item.kind === "rides").length === 1 && model.openCount === 0 ? <After frame={frame} /> : undefined}
    >
      <SearchStep
        planId={planId}
        kind="ride"
        target={target.key}
        rows={rows}
        underRows={
          <>
            {notes.map((note) => (
              <Assure key={note} icon={Info}>
                {note}
              </Assure>
            ))}
            {bookBy ? <Assure icon={CalendarClock}>{curly(bookBy)}</Assure> : null}
          </>
        }
        sellers={sellers}
        ready={ready}
        underSellers={
          <Assure icon={WandSparkles}>
            {filled
              ? "It opens with the pick-up and the drop-off filled in. The time is the one thing to set in their app. Then come back here."
              : "A link can’t carry this one. Copy the lines below into their app, then come back here."}
          </Assure>
        }
        paste={
          <Section gap="tight" aria-labelledby="h-already">
            <PasteCard
              id="h-already"
              title="Already booked it?"
              action={
                <Button kind="outline" href={saveHref} icon={ClipboardPaste}>
                  Save the booking
                </Button>
              }
            >
              Paste the confirmation, or type in the time, and it’s on the schedule.
            </PasteCard>
          </Section>
        }
        asking={target.asking}
        lookedAt={target.lookedAt}
        saveHref={saveHref}
      />
    </FlowScaffold>
  );
}

function SaveScreen({ frame, forKey, bookingId, handoffId, typing }: { frame: Frame; forKey: string | null; bookingId: string | null; handoffId: string | null; typing: boolean }) {
  const { view, model, ctx, hrefs, planId } = frame;
  const spec = kindSpec("ride");
  const flow = flowModel(view, "ride");
  if (!spec) redirect(hrefs.list);
  const editing = findBooked(flow, bookingId)?.booking ?? null;
  const about = editing ? null : findTarget(flow, forKey);
  // Nothing to save for: the ride was booked or taken away in the meantime.
  if ((bookingId && !editing) || (!editing && (!about || !about.booking))) redirect(hrefs.list);
  // Who drives is changed where it was chosen, not on the form for a booked car.
  const row = editing ?? about?.booking ?? null;
  if (row?.details.kind === "ride" && row.details.rideType === "personal_pickup") {
    const subject = [...model.arrivals, ...model.departures, ...model.others].find((entry) => entry.ride?.id === row.id);
    redirect(subject ? hrefs.pickup(subject.key) : hrefs.list);
  }

  const handoff = handoffId ? view.data.handoffs.find((entry) => entry.id === handoffId && entry.bookingId === about?.booking?.id) : undefined;
  const back = editing ? hrefs.booking(editing.id) : about ? hrefs.book(about.key) : hrefs.list;
  const bar = { ...frame.bar, backHref: back, backLabel: "Back", ...(editing ? {} : { steps: STEPS, step: 2 }) };
  return (
    <SaveFlow
      planId={planId}
      kind="ride"
      target={editing ? "" : (about?.key ?? "")}
      bookingId={editing?.id ?? null}
      handoffId={handoff?.id ?? null}
      form={spec.record.form(about, editing, ctx)}
      startTyping={editing !== null || typing}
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
        <FlowScaffold {...bar} title={editing ? "Change this ride." : "Tell us what you booked."} lead={editing ? "Fix what changed, then save." : "Who it’s with and the pick-up time are all we need."} action={<SaveButton />}>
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

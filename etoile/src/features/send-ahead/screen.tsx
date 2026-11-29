import "server-only";

import {
  ArrowRight,
  ArrowUpRight,
  BedDouble,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Check,
  CircleAlert,
  ClipboardPaste,
  Clock,
  Eye,
  Forward,
  Hourglass,
  Info,
  ListChecks,
  Mail,
  Mailbox,
  MapPin,
  PackageCheck,
  PencilLine,
  Plus,
  Receipt,
  RotateCw,
  Send,
  Tag as TagIcon,
  TriangleAlert,
  Truck,
  Undo2,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AfterCard } from "@/components/sky";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Card, ItemCard } from "@/components/ui/card";
import { CopyBlock } from "@/components/ui/copy-block";
import { CopyChip } from "@/components/ui/copy-chip";
import { Assure, FlowScaffold, PasteCard } from "@/components/ui/flow";
import { GroupLabel } from "@/components/ui/people-parts";
import { ChoiceRow, DayRow, LookList, LookRow, NoteRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { EmptyState } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { toolMeta } from "@/components/ui/tools";
import { BookingToolLoading } from "@/features/booking";
import { BookedWord } from "@/features/booking/booked-word";
import type { FieldSpec } from "@/features/booking/types";
import { curly } from "@/features/booking/words";
import { loadPlanView } from "@/features/plans/view";
import type { PlanView } from "@/features/plans/view-types";
import { sayName, sayNameFirst } from "@/features/plans/words";
import { requireUser, type SessionUser } from "@/lib/auth";
import { seedFromId } from "@/lib/constellation";
import { requestNow } from "@/lib/request";
import {
  SHIPPING_DATA_AS_OF,
  carrierName,
  destinationLabel,
  isStaffedProperty,
  mailtoUrl,
  pickupPointOptions,
  type MailOptionKey,
  type PickupPointKey,
  type ShipByStepKey,
  type ShipByWarning,
} from "@/lib/shipping";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { compareDates, formatDate, weekdayName, type LocalDate } from "@/lib/time";
import { changeDay, changeWhat, choosePlace, chooseSpeed, notSending, planWayHome, remindAboutMail, reworkDates, saveAddress, saveAnswer, saveLabel, saveTracking, setStanding, startSending, type InsideWarning } from "./actions";
import { OTHER_PLACES } from "./details";
import { KIND_ICON, STAGE_ICON, placeIcon, sendIcon } from "./icons";
import {
  KIND_WORDS,
  SEND_KINDS,
  STAGES,
  STAGE_WORDS,
  addressLines,
  carriersOf,
  detailsToCopy,
  findThing,
  gapsOf,
  isSendKind,
  labelOf,
  labelReminders,
  mailFor,
  noteOf,
  otherStaysOf,
  returnFor,
  sendHrefs,
  serviceName,
  shipDay,
  speedsOf,
  thingsOf,
  visitsOf,
  warningsOf,
  wayHomeAgrees,
  wayHomeOf,
  whoToAsk,
  type MailChoice,
  type StepName,
  type Thing,
} from "./model";
import { CarrierRows, InsideField, InsideWarnings, MailButton, RemoveButton, SendFields, SendForm, SendSubmit, TapButton, TapChoice, TrackingFields } from "./parts";

// Send ahead: "What you're sending · Where and when · Get the label". One screen at a time:
//
//   /plans/<id>/send-ahead                  the first question (nothing sent yet), the one thing
//                                           being sent, or the list of them
//   …?step=what                             "What are you sending?"
//   …?step=what&kind=gift                   "What's going in the box?" for a new thing
//   …?step=mail                             her own mail while she is away
//   …?box=<bookingId>                       one thing: where it stands, its days, its tracking
//   …?box=<id>&step=where                   "Where should the box be waiting?" and when to send it
//   …?box=<id>&step=place | address | day | speed | answer      one answer of that step, changed
//   …?box=<id>&step=label                   what to write on it, and who to send it with
//   …?box=<id>&step=name                    the name and the number on the label
//   …?box=<id>&step=track                   the tracking number
//   …&edit=1                                the step was opened to change one answer: it goes back to the thing
//
// Everything is drawn from one load of the plan (loadPlanView with "sendAhead"): the dates, the
// status and the tracking links are the view's own; ./model adds the label, the note and the
// carriers from the shipping module.

// Short names, so the step line stays one row on a phone at ordinary text size (finding D23):
// what she is sending, where it waits and when to send it, and getting the label.
const STEPS = ["What", "Where", "Label"] as const;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined): string | undefined => (typeof value === "string" ? value : undefined);
const upperFirst = (text: string): string => (text ? text[0].toUpperCase() + text.slice(1) : text);
/** "Thu, Dec 10": a date as the shipping module's own sentences write it. */
const day = (date: LocalDate): string => formatDate(date, { weekday: true });
/** The same, as the two halves of a date block. */
const dayParts = (date: LocalDate): { weekday: string; date: string } => {
  return { weekday: weekdayName(date), date: formatDate(date) };
};

type Frame = {
  planId: string;
  view: PlanView<"sendAhead">;
  user: SessionUser;
  now: Date;
  /** Today where a parcel ships from. */
  today: LocalDate;
  things: Thing[];
  /** The trip's own screen. */
  hub: Route;
  hrefs: ReturnType<typeof sendHrefs>;
  /** The flow bar every screen of the tool carries. */
  bar: { tool: string; trip: string; mark: "next" | "lit" | LucideIcon; closeHref: Route };
};

/** The page of Send ahead. The page function stays synchronous: this brings its own boundary and skeleton. */
export function SendAheadPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<BookingToolLoading />}>
      <SendAheadScreen params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function SendAheadScreen({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: SearchParams }) {
  const { planId } = await params;
  const query = await searchParams;
  const user = await requireUser(`/plans/${planId}/send-ahead`);
  const now = await requestNow();
  // One call: the plan must be hers, and every screen of the plan is drawn from this.
  const view = await loadPlanView(user, planId, { now, include: ["sendAhead"] });
  const tile = view.tools.find((tool) => tool.tool === "send-ahead");
  const hub = view.plan.href as Route;
  const frame: Frame = {
    planId: view.plan.id,
    view,
    user,
    now,
    today: shipDay(view, user),
    things: thingsOf(view),
    hub,
    hrefs: sendHrefs(view.plan.id),
    bar: { tool: view.words.tools["send-ahead"], trip: view.plan.title, mark: tile?.isNext ? "next" : tile?.tone === "done" ? "lit" : toolMeta("send-ahead").icon, closeHref: hub },
  };

  const step = first(query.step);
  const editing = first(query.edit) === "1";
  const boxId = first(query.box);

  if (step === "mail") return <MailScreen frame={frame} />;

  if (boxId) {
    const thing = findThing(view, boxId);
    // A thing that is no longer there (taken off in another tab): back to what is.
    if (!thing) redirect(frame.hrefs.root as Route);
    switch (step) {
      case "what":
        return <InsideScreen frame={frame} thing={thing} editing={editing} />;
      case "where":
        return thing.returning ? <ThingScreen frame={frame} thing={thing} arrived={false} /> : <WhereScreen frame={frame} thing={thing} editing={editing} />;
      case "place":
        return <PlaceScreen frame={frame} thing={thing} editing={editing} saidNo={first(query.said) === "no"} />;
      case "address":
        return <AddressScreen frame={frame} thing={thing} editing={editing} own={first(query.to) === "other"} />;
      case "day":
        return <DayScreen frame={frame} thing={thing} editing={editing} />;
      case "speed":
        return <SpeedScreen frame={frame} thing={thing} editing={editing} />;
      case "answer":
        return <AnswerScreen frame={frame} thing={thing} editing={editing} />;
      case "label":
        return <LabelScreen frame={frame} thing={thing} editing={editing} />;
      case "name":
        return <NameScreen frame={frame} thing={thing} editing={editing} />;
      case "track":
        return <TrackScreen frame={frame} thing={thing} />;
      default:
        return <ThingScreen frame={frame} thing={thing} arrived={first(query.arrived) === "1"} />;
    }
  }

  if (step === "what") {
    const kind = first(query.kind);
    return isSendKind(kind) ? <InsideScreen frame={frame} kind={kind} to={first(query.to) ?? null} editing={false} /> : <WhatScreen frame={frame} />;
  }
  if (frame.things.length === 0) return <WhatScreen frame={frame} />;
  if (frame.things.length === 1) return <ThingScreen frame={frame} thing={frame.things[0]} arrived={false} />;
  return <ListScreen frame={frame} />;
}

/** The address of one step of one thing, keeping "opened to change one answer" along the way. */
function stepHref(frame: Frame, thing: Thing, step: StepName, editing: boolean, extra: Record<string, string | undefined> = {}): Route {
  return frame.hrefs.step(thing.booking.id, step, { ...extra, ...(editing ? { edit: "1" } : {}) }) as Route;
}

/**
 * What this step will change, as the trip's own small constellation with its one fixed line
 * ("This lights the star for Send ahead."). It stands only on the step where she is about to
 * act (the label, and who to send it with), and promises nothing about what will be left.
 */
function After({ frame }: { frame: Frame }) {
  const { view, user, now } = frame;
  const place = skyPlace(view.plan.destination ?? user.home, { date: view.plan.startDate ?? undefined });
  return <AfterCard place={place} night={firstNightAt(place, view.plan.startDate, now)} seed={seedFromId(view.plan.id)} stars={view.figure.stars} href={frame.hub} tool={frame.bar.tool} />;
}

/** The warnings of what is on record, in the shape the cards take. */
function insideWarnings(thing: Thing): InsideWarning[] {
  return warningsOf(thing.details).map((warning) => ({ title: warning.title, text: curly(warning.text), instead: curly(warning.instead), blocked: warning.level === "block" }));
}

// --- step 1: what she is sending -------------------------------------------------------------------

function WhatScreen({ frame }: { frame: Frame }) {
  const { hrefs, things } = frame;
  const some = things.length > 0;
  const tone = frame.view.tools.find((tool) => tool.tool === "send-ahead")?.tone ?? "off";
  const waiting = !some && tone !== "off";
  return (
    <FlowScaffold
      {...frame.bar}
      backHref={(some ? hrefs.root : frame.hub) as Route}
      backLabel={some ? "Back to what you’re sending" : "Back to the trip"}
      steps={STEPS}
      step={1}
      title="What are you sending?"
      lead="It can be waiting when you arrive. We’ll work out the last safe day to send it."
    >
      <Section gap="tight" aria-labelledby="h-kinds">
        <SectionHead id="h-kinds" title="Pick one" />
        <div className="flex flex-col gap-2.5">
          {SEND_KINDS.map((kind) => (
            <ChoiceRow key={kind} href={hrefs.kind(kind) as Route} icon={sendIcon(KIND_ICON[kind])} title={KIND_WORDS[kind].title} sub={KIND_WORDS[kind].sub} />
          ))}
          <ChoiceRow href={hrefs.mail as Route} icon={Mail} title="My mail" sub="Hold it or forward it while you’re away." />
        </div>
      </Section>
      {waiting ? (
        // The plan is waiting to hear about this tool: saying "nothing" is an answer too.
        <Section gap="tight" aria-label="Nothing to send">
          <TapButton action={notSending} fields={{ planId: frame.planId }} size="main">
            Not sending anything ahead
          </TapButton>
        </Section>
      ) : null}
    </FlowScaffold>
  );
}

function InsideScreen({ frame, thing, kind, to, editing }: { frame: Frame; thing?: Thing; kind?: string; to?: string | null; editing: boolean }) {
  const { hrefs, view } = frame;
  const sort = thing?.kind ?? (isSendKind(kind) ? kind : "box");
  const words = KIND_WORDS[sort];
  const [one, many] = [thing?.noun.one ?? (sort === "luggage" || sort === "gear" ? "bag" : sort === "mail" ? "package" : "box"), thing?.noun.many ?? (sort === "luggage" || sort === "gear" ? "bags" : sort === "mail" ? "packages" : "boxes")];
  const abroad = thing ? thing.details.international : (view.sendAhead.defaults?.international ?? false);
  const fields: FieldSpec[] = [{ type: "stepper", name: "count", label: `How many ${many}?`, min: 1, max: 10, unit: [one, many] }];
  const back = (thing ? hrefs.thing(thing.booking.id) : hrefs.what) as Route;
  return (
    <SendForm action={thing ? changeWhat : startSending}>
      <FlowScaffold
        {...frame.bar}
        backHref={back}
        backLabel="Back"
        {...(editing ? {} : { steps: STEPS, step: 1 })}
        title={words.inside}
        lead="We’ll say so if anything in it shouldn’t travel this way."
        action={<SendSubmit>{editing ? "Save what’s inside" : "Next: where and when"}</SendSubmit>}
      >
        <SendFields
          label="What you’re sending"
          hidden={{ planId: frame.planId, box: thing?.booking.id, kind: thing ? undefined : sort, to: thing ? undefined : (to ?? undefined), edit: editing ? "1" : undefined }}
          fields={fields}
          values={{ count: String(thing?.count ?? 1) }}
          first={<InsideField label="What’s inside?" example={words.example} value={thing?.inside ?? ""} abroad={abroad} warnings={thing ? insideWarnings(thing) : []} />}
        />
      </FlowScaffold>
    </SendForm>
  );
}

// --- step 2: where it waits, and when to send it ---------------------------------------------------

const ASK_CODES: readonly ShipByWarning["code"][] = ["host_consent_needed", "ask_property_first", "property_declined"];
const STEP_ICONS: Record<ShipByStepKey, LucideIcon> = {
  arrival: CalendarCheck,
  window: Clock,
  target: MapPin,
  transit: Truck,
  padding: Hourglass,
  count_back: CalendarClock,
  carrier_cutoff: CalendarClock,
  cutting_close: Hourglass,
  drop_off: Clock,
};

/** The first sentence of "UPS Ground, 5 business days plus 2 for peak season. Arrives …". */
function howItTravels(summary: string): string {
  const cut = summary.indexOf(". Arrives ");
  return cut > 0 ? `${summary.slice(0, cut)}.` : summary;
}

/**
 * The days of one thing, as a short timeline: the day to send it by, the "cutting it close"
 * day, the day it lands. They are the dates on record. How they were worked out is shown only
 * while the arithmetic still agrees with them; otherwise the screen offers to work them out again.
 */
function Days({ frame, thing, explain }: { frame: Frame; thing: Thing; explain: boolean }) {
  const { item } = thing;
  const gone = thing.stage !== "planned";
  const plan = !thing.returning && item.plan && item.planAgrees ? item.plan : null;
  const homeward = thing.returning ? wayHomeOf(thing.details) : null;
  const home = wayHomeAgrees(item, homeward) ? homeward : null;
  const stale = thing.returning ? homeward !== null && home === null : item.plan !== null && !item.planAgrees;
  const rows: { key: string; at: LocalDate; title: string; sub?: string; icon: LucideIcon }[] = [];

  // It cannot be there first (a rental with a weekend check-in): said plainly, before the days.
  const late = !gone && plan?.lateBy ? plan.lateBy : null;

  if (!gone && item.shipByDate) {
    rows.push({
      key: "send",
      at: item.shipByDate,
      // The way home is handed over while she is still there: on the day she leaves, or before it.
      title: thing.returning ? (item.shipByDate === thing.details.arrivalDate ? "Hand it over this day" : "Hand it over by this day") : "Send it by this day",
      sub: thing.returning ? home?.steps.find((step) => step.key === "ship_on")?.text : plan ? howItTravels(plan.summary) : undefined,
      icon: Send,
    });
  }
  if (!gone && !thing.returning && item.latestRiskyDate) {
    rows.push({ key: "close", at: item.latestRiskyDate, title: "Cutting it close", sub: "The last day it can still make it, if nothing goes wrong.", icon: Hourglass });
  }
  if (item.targetDeliveryDate && thing.stage !== "waiting") {
    const pastItsDay = gone && compareDates(frame.today, item.targetDeliveryDate) > 0;
    rows.push({
      key: "lands",
      at: item.targetDeliveryDate,
      title: thing.returning
        ? gone
          ? "It should be home by"
          : "Back home by"
        : gone
          ? pastItsDay
            ? // Nothing is "due" or "overdue" (decision 4): the same words as the trip and Heads up.
              "It should have arrived"
            : "It should arrive"
          : late
            ? `It arrives ${late.days} ${late.days === 1 ? "day" : "days"} after you`
            : "It arrives",
      sub: thing.returning ? home?.steps.find((step) => step.key === "transit")?.text : gone ? (thing.destination.name ? `At ${thing.destination.name}` : undefined) : plan?.steps.find((step) => step.key === "target")?.text,
      icon: PackageCheck,
    });
  }
  if (rows.length === 0) return null;

  const others = plan ? plan.warnings.filter((warning) => !ASK_CODES.includes(warning.code)) : [];
  return (
    <>
      {late ? <SectionSub>{curly(late.text)}</SectionSub> : null}
      <RowList>
        {rows.map((row) => (
          <DayRow key={row.key} as="div" {...dayParts(row.at)} title={row.title} sub={row.sub ? curly(row.sub) : undefined} icon={row.icon} />
        ))}
      </RowList>
      {explain && !gone && stale ? (
        <>
          <Assure icon={RotateCw}>Something about this changed after these days were worked out. They may be off.</Assure>
          <TapButton action={reworkDates} fields={{ planId: frame.planId, box: thing.booking.id }} icon="again" className="mt-3 flex flex-col items-start">
            Work the days out again
          </TapButton>
        </>
      ) : null}
      {explain && !gone && plan ? (
        <>
          {others.map((warning) => (
            <Assure key={warning.code} icon={warning.level === "info" ? Info : TriangleAlert}>
              {curly(warning.text)}
            </Assure>
          ))}
          {plan.fee ? <Assure icon={Receipt}>{curly(plan.fee.text)}</Assure> : null}
          <MoreFold more="How we worked this out" fewer="Hide how we worked this out" className="mt-3.5">
            <RowList as="ol" className="mt-2.5" aria-label="How the days were worked out">
              {plan.steps.map((step) => (
                <li key={step.key}>
                  <NoteRow icon={STEP_ICONS[step.key]}>{curly(step.text)}</NoteRow>
                </li>
              ))}
            </RowList>
            <FinePrint>These are planning estimates, not a carrier’s promise.</FinePrint>
          </MoreFold>
        </>
      ) : null}
      {explain && !gone && home ? <Assure icon={Truck}>{curly(home.steps.find((step) => step.key === "arrives")?.text ?? home.headline)}</Assure> : null}
    </>
  );
}

function staySub(type: string | null): string {
  if (type === "vacation_rental") return "Only if your host says yes";
  if (type === "relative_home") return "Someone there can take it in";
  return "The front desk holds it for you";
}

function WhereScreen({ frame, thing, editing }: { frame: Frame; thing: Thing; editing: boolean }) {
  const { view, hrefs, user } = frame;
  const { item, details, destination } = thing;
  const id = booking(thing);
  const known = view.sendAhead.defaults;
  const go = (step: StepName, extra: Record<string, string | undefined> = {}) => stepHref(frame, thing, step, editing, extra);
  const bar = {
    ...frame.bar,
    backHref: (editing ? hrefs.thing(id) : hrefs.step(id, "what")) as Route,
    backLabel: "Back",
    ...(editing ? {} : { steps: STEPS, step: 2 }),
    title: `Where should ${thing.the} be waiting?`,
  };

  // Nobody has said where it is going yet.
  if (!destination.type) {
    if (known) {
      const name = known.propertyName ?? "where you’re staying";
      return (
        <FlowScaffold {...bar} lead={`Tell us what kind of place ${name} is, so we know how early it can arrive.`}>
          <Section gap="tight" aria-labelledby="h-kind">
            <SectionHead id="h-kind" title="What kind of place is it?" />
            <div className="flex flex-col gap-2.5">
              {(["hotel", "vacation_rental", "relative_home"] as const).map((as) => (
                <TapChoice key={as} action={choosePlace} fields={{ planId: frame.planId, box: id, to: "stay", as, edit: editing ? "1" : undefined }} icon={placeIcon(as)} title={destinationLabel(as)} sub={staySub(as)} />
              ))}
              <ChoiceRow href={go("place")} icon={sendIcon("elsewhere")} title="Send it somewhere else" sub="A carrier’s counter, the post office or another address" />
            </div>
          </Section>
        </FlowScaffold>
      );
    }
    return (
      <FlowScaffold {...bar} title="We don’t know where you’re staying yet." lead="Add your stay and we’ll fill in its address and the day you arrive. Or send it somewhere that will hold it.">
        <Section gap="tight" aria-label="What to do now">
          <div className="flex flex-col gap-2.5">
            <Button kind="primary" size="main" href={`${view.plan.href}/stay` as Route} icon={BedDouble}>
              Add where you’re staying
            </Button>
            <Button size="main" href={go("place")}>
              Send it somewhere else
            </Button>
          </div>
        </Section>
      </FlowScaffold>
    );
  }

  const label = labelOf(view.data, details, user);
  const note = noteOf(thing, user, label, view.data);
  const who = whoToAsk(destination.type);
  const confirmed = details.propertyAnswers?.confirmed === true;
  const asks = item.plan && item.planAgrees ? item.plan.warnings.filter((warning) => ASK_CODES.includes(warning.code)) : [];
  const fromStay = destination.stay !== null;
  const checkIn = destination.stay?.details.checkInDate ?? null;
  const pickup = destination.pickup;
  const service = serviceName(details);
  const lateBy = thing.stage === "planned" && item.plan && item.planAgrees ? item.plan.lateBy : null;
  const elsewhere = lateBy ? otherStaysOf(view).filter((stay) => stay.bookingId !== destination.stay?.id) : [];

  return (
    <FlowScaffold
      {...bar}
      // Said first when it cannot be there before her: the screen's own question promises "waiting".
      lead={
        lateBy
          ? `Sent ${destination.name ? `to ${destination.name}` : "there"}, ${thing.it === "it" ? "it" : "they"} will arrive ${lateBy.days} ${lateBy.days === 1 ? "day" : "days"} after you do. To have ${thing.it} waiting, send ${thing.it} somewhere that can take ${thing.it} in.`
          : fromStay
            ? "We filled this in from your stay. Change anything that looks off."
            : "Change anything that looks off."
      }
      action={
        <Button kind="primary" size="main" href={editing ? (hrefs.thing(id) as Route) : (hrefs.step(id, "label") as Route)} iconEnd={editing ? undefined : ArrowRight} icon={editing ? Check : undefined}>
          {editing ? "Done" : "Next: get the label"}
        </Button>
      }
    >
      <Section gap="tight" aria-labelledby="h-plan">
        <SectionHead id="h-plan" title="Here’s the plan" />
        <LookList>
          <LookRow
            icon={sendIcon(placeIcon(destination.type))}
            label="Waiting at"
            value={destination.name ?? destinationLabel(destination.type)}
            sub={destination.lines.length > 0 ? destination.lines.join(", ") : pickup ? "We don’t know which one yet" : undefined}
            because={fromStay ? "Where you’re staying" : pickup ? `${pickup.holdLimit}` : undefined}
            becauseIcon={fromStay ? BedDouble : pickup ? Clock : undefined}
            change={{ href: go("place") }}
          />
          {details.arrivalDate ? (
            <LookRow icon={CalendarCheck} label="You arrive" value={day(details.arrivalDate)} because={fromStay && checkIn === details.arrivalDate ? "Your stay’s check-in day" : undefined} becauseIcon={BedDouble} change={{ href: go("day") }} />
          ) : (
            <LookRow icon={CalendarCheck} label="You arrive" value="Not set yet" sub="Add the day and we’ll work out when to send it" change={{ href: go("day") }} />
          )}
          {service ? <LookRow icon={Truck} label="Going by" value={service} sub="Slower costs less; faster buys you days" change={{ href: go("speed") }} /> : null}
        </LookList>
        {pickup && destination.lines.length === 0 && pickup.carrier !== "amazon" ? (
          <PasteCard
            className="mt-3.5"
            title={`Which ${pickup.name}?`}
            action={
              <Button kind="outline" href={go("address")} icon={PencilLine}>
                Add its name and address
              </Button>
            }
          >
            Find the one nearest where you’re staying, then add it here so it can go on the label.
          </PasteCard>
        ) : null}
      </Section>

      {lateBy ? (
        // It cannot be waiting here. Somewhere that can take it in early comes first: a place she already saved, then a counter.
        <Section gap="tight" aria-labelledby="h-instead">
          <SectionHead id="h-instead" title="To have it waiting when you arrive" />
          <div className="flex flex-col gap-2.5">
            {elsewhere.map((stay) => (
              <TapChoice
                key={stay.bookingId}
                action={choosePlace}
                fields={{ planId: frame.planId, box: id, to: `stay:${stay.bookingId}`, edit: editing ? "1" : undefined }}
                icon={placeIcon(stay.type ?? "relative_home")}
                title={`Send it to ${stay.name}`}
                sub={`${stay.line}. ${staySub(stay.type ?? "relative_home")}.`}
              />
            ))}
            <ChoiceRow href={go("place", { said: "no" })} icon={sendIcon("elsewhere")} title="Have it held nearby" sub="A carrier’s counter or the post office keeps it until you come" />
          </div>
        </Section>
      ) : null}

      {item.shipByDate ? (
        <Section gap="tight" aria-labelledby="h-when">
          <SectionHead id="h-when" title="When to send it" />
          <Days frame={frame} thing={thing} explain />
        </Section>
      ) : null}

      {note ? (
        <Section gap="tight" id="ask" aria-labelledby="h-ask">
          <SectionHead id="h-ask" title={confirmed ? `${upperFirst(who)} said yes` : `Ask ${who} first`} />
          {confirmed ? (
            <LookList>
              <LookRow
                icon={Check}
                label="What they said"
                value="Yes, send it"
                sub={[
                  details.propertyAnswers?.holdDays !== undefined ? (details.propertyAnswers.holdDays === 0 ? "Only once you’ve checked in" : `They’ll hold it ${details.propertyAnswers.holdDays} ${details.propertyAnswers.holdDays === 1 ? "day" : "days"} ahead`) : null,
                  details.propertyAnswers?.notes ?? null,
                ]
                  .filter(Boolean)
                  .join(". ") || undefined}
                change={{ href: go("answer") }}
              />
            </LookList>
          ) : (
            <>
              <SectionSub>{asks[0] ? curly(asks[0].text) : `Here’s a note you can send ${who}. It asks the few things worth knowing before it goes.`}</SectionSub>
              <CopyBlock label={`A note to ${who}`} text={note.short} copy="Copy the note" actions={<MailButton href={mailtoUrl(note)}>Open as an email</MailButton>} />
              <GroupLabel className="mt-5">When they answer</GroupLabel>
              <div className="flex flex-wrap gap-2.5">
                <TapButton action={saveAnswer} fields={{ planId: frame.planId, box: id, answer: "yes" }} icon="yes">
                  They said yes
                </TapButton>
                <Button href={go("place", { said: "no" })}>They said no</Button>
                <Button href={go("answer")}>Add what they told you</Button>
              </div>
            </>
          )}
        </Section>
      ) : null}
    </FlowScaffold>
  );
}

const booking = (thing: Thing): string => thing.booking.id;

const PICKUP_TITLES: Record<PickupPointKey, string> = {
  ups_access_point: "A UPS counter",
  fedex_hold_at_location: "A FedEx counter",
  usps_general_delivery: "The post office",
  amazon_locker: "An Amazon Locker",
  amazon_counter: "An Amazon Counter",
};

function PlaceScreen({ frame, thing, editing, saidNo }: { frame: Frame; thing: Thing; editing: boolean; saidNo: boolean }) {
  const { view } = frame;
  const id = booking(thing);
  const known = view.sendAhead.defaults;
  const current = thing.destination;
  const common = { planId: frame.planId, box: id, edit: editing ? "1" : undefined };
  const stayKinds = known ? (known.destination ? [null] : (["hotel", "vacation_rental", "relative_home"] as const)) : [];
  const stayLine = known ? addressLines(known.place).join(", ") : "";
  const saved = otherStaysOf(view);
  const points = [...pickupPointOptions(), ...pickupPointOptions({ retailOrder: true })];
  return (
    <FlowScaffold
      {...frame.bar}
      backHref={stepHref(frame, thing, "where", editing)}
      backLabel="Back"
      title={saidNo ? "It can wait somewhere nearby instead." : `Where should ${thing.the} wait?`}
      lead={saidNo ? "A carrier’s counter or the post office will hold it until you arrive. Bring photo ID to collect it." : "Pick the place it should be waiting when you get there."}
    >
      {!saidNo ? (
        <Section gap="tight" aria-labelledby="h-stay">
          <SectionHead id="h-stay" title="Where you’re staying" />
          <div className="flex flex-col gap-2.5">
            {known ? (
              stayKinds.map((as) => {
                const type = as ?? known.destination;
                return (
                  <TapChoice
                    key={as ?? "stay"}
                    action={choosePlace}
                    fields={{ ...common, to: "stay", as: as ?? undefined }}
                    icon={placeIcon(type)}
                    title={as ? `${known.propertyName ?? "Your stay"}: ${destinationLabel(as).toLowerCase()}` : (known.propertyName ?? "Your stay")}
                    sub={`${[stayLine, staySub(type)].filter(Boolean).join(". ")}.`}
                    selected={current.type ? current.stay !== null && current.stay.id === view.sendAhead.stayBookingId && current.type === type : undefined}
                  />
                );
              })
            ) : (
              <ChoiceRow href={`${view.plan.href}/stay` as Route} icon={BedDouble} title="Add where you’re staying" sub="We’ll fill in its address and the day you arrive" />
            )}
            {/* Every other place saved under Stay: Grandma's house can take a box in when a rental cannot. */}
            {saved.map((stay) => (
              <TapChoice
                key={stay.bookingId}
                action={choosePlace}
                fields={{ ...common, to: `stay:${stay.bookingId}` }}
                icon={placeIcon(stay.type ?? "relative_home")}
                title={stay.name}
                sub={`${stay.line}. ${staySub(stay.type ?? "relative_home")}.`}
                selected={current.type ? current.stay?.id === stay.bookingId : undefined}
              />
            ))}
          </div>
        </Section>
      ) : null}

      <Section gap="tight" aria-labelledby="h-hold">
        <SectionHead id="h-hold" title="Somewhere that will hold it" />
        <div className="flex flex-col gap-2.5">
          {points.map((point) => (
            <TapChoice
              key={point.key}
              action={choosePlace}
              fields={{ ...common, to: point.key }}
              icon={placeIcon(point.key)}
              title={PICKUP_TITLES[point.key]}
              sub={point.carrier === "amazon" ? `Only for things you order from Amazon. ${point.holdLimit}.` : `${point.name}. ${point.holdLimit}.`}
              selected={current.type ? current.type === point.key : undefined}
            />
          ))}
        </div>
      </Section>

      <Section gap="tight" aria-labelledby="h-other">
        <SectionHead id="h-other" title="Another address" />
        <ChoiceRow href={stepHref(frame, thing, "address", editing, { to: "other" })} icon={sendIcon("elsewhere")} title="Somewhere else" sub="Another hotel, a rental or someone’s home" />
      </Section>
    </FlowScaffold>
  );
}

const WHICH: Record<PickupPointKey, string> = {
  ups_access_point: "Which UPS Access Point?",
  fedex_hold_at_location: "Which FedEx location?",
  usps_general_delivery: "Which post office?",
  amazon_locker: "Which Amazon Locker?",
  amazon_counter: "Which Amazon Counter?",
};

function AddressScreen({ frame, thing, editing, own }: { frame: Frame; thing: Thing; editing: boolean; own: boolean }) {
  const { destination, details } = thing;
  const pickup = own ? null : destination.pickup;
  // A place of her own on record: its answers come back to be changed.
  const hers = !destination.stay && !destination.pickup && destination.type !== null;
  const address: FieldSpec = { type: "textarea", name: "address", label: "Address", placeholder: "200 Harbor Street\nPortland, ME 04101", hint: "The street first; the city, state and ZIP code on the last line." };
  const fields: FieldSpec[] = pickup
    ? [{ type: "text", name: "name", label: "Its name", placeholder: pickup.carrier === "usps" ? "Main Post Office" : "The UPS Store, Main Street", hint: "As the carrier’s own site lists it." }, address]
    : [
        { type: "select", name: "type", label: "What kind of place is it?", options: OTHER_PLACES.map((type) => ({ value: type, label: destinationLabel(type) })), placeholder: "Choose one" },
        { type: "text", name: "name", label: "Name of the place", placeholder: "Hotel Aurora" },
        address,
      ];
  const filled = pickup || hers;
  const values = {
    ...(pickup ? {} : { type: hers ? (destination.type ?? "") : "" }),
    name: filled ? (details.propertyName ?? "") : "",
    address: filled ? (details.propertyAnswers?.receivingAddress ?? "") : "",
  };
  return (
    <SendForm action={saveAddress}>
      <FlowScaffold
        {...frame.bar}
        backHref={stepHref(frame, thing, pickup ? "where" : "place", editing)}
        backLabel="Back"
        title={pickup ? WHICH[pickup.key] : "Where is it going?"}
        lead={pickup ? "Find the one nearest where you’re staying, then add its name and address. They go on the label." : "Add the place and its address. We’ll write the label from it."}
        action={<SendSubmit>Save this place</SendSubmit>}
      >
        {pickup ? (
          <Section gap="tight" aria-label={pickup.name}>
            <Button href={pickup.url} external iconEnd={ArrowUpRight}>
              {pickup.linkLabel}
            </Button>
            <Assure icon={Info}>{curly(pickup.rules)}</Assure>
          </Section>
        ) : null}
        <SendFields label="The place it is going" hidden={{ planId: frame.planId, box: booking(thing), edit: editing ? "1" : undefined, ...(pickup ? { type: "" } : { own: "1" }) }} fields={fields} values={values} />
      </FlowScaffold>
    </SendForm>
  );
}

function DayScreen({ frame, thing, editing }: { frame: Frame; thing: Thing; editing: boolean }) {
  const fields: FieldSpec[] = [{ type: "date", name: "day", label: thing.returning ? "The day you leave" : "The day you arrive" }];
  return (
    <SendForm action={changeDay}>
      <FlowScaffold
        {...frame.bar}
        backHref={thing.returning ? (frame.hrefs.thing(booking(thing)) as Route) : stepHref(frame, thing, "where", editing)}
        backLabel="Back"
        title={thing.returning ? "What day do you leave?" : "What day do you arrive?"}
        lead={thing.returning ? "We count back from this day to the last day the carrier collects, so it goes while you’re still there." : "We count back from this day to find the last safe day to send it."}
        action={<SendSubmit>Save this day</SendSubmit>}
      >
        <SendFields label="The day" hidden={{ planId: frame.planId, box: booking(thing), edit: editing || thing.returning ? "1" : undefined }} fields={fields} values={{ day: thing.details.arrivalDate ?? "" }} />
      </FlowScaffold>
    </SendForm>
  );
}

function SpeedScreen({ frame, thing, editing }: { frame: Frame; thing: Thing; editing: boolean }) {
  const options = speedsOf(thing, frame.today);
  const calculator = thing.item.plan?.calculatorUrl ?? null;
  const carrier = options[0] ? options[0].serviceName.split(" ")[0] : null;
  return (
    <FlowScaffold {...frame.bar} backHref={stepHref(frame, thing, "where", editing)} backLabel="Back" title="How fast should it go?" lead="Slower costs less. Each one shows the last safe day to send it.">
      <Section gap="tight" aria-label="The speeds">
        {options.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="First, where is it going?"
            action={
              <Button kind="primary" size="main" href={stepHref(frame, thing, "where", editing)}>
                Choose where it waits
              </Button>
            }
          >
            Once we know where it is going and the day you arrive, we can work out the day for each speed.
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-2.5">
            {options.map((option) => (
              <TapChoice
                key={option.service}
                action={chooseSpeed}
                fields={{ planId: frame.planId, box: booking(thing), service: option.service, edit: editing ? "1" : undefined }}
                icon="truck"
                title={option.serviceName}
                sub={`Send by ${day(option.plan.shipByDate)}, arrives ${day(option.plan.targetDeliveryDate)}.${option.stillPossible ? "" : " That day has passed."}`}
                selected={thing.details.serviceKey === option.service}
              />
            ))}
          </div>
        )}
        {options.length > 0 ? <FinePrint>These are planning estimates, not a carrier’s promise.</FinePrint> : null}
        {calculator && carrier ? (
          <Button href={calculator} external iconEnd={ArrowUpRight} className="mt-3">
            Check the exact time with {carrier}
          </Button>
        ) : null}
      </Section>
    </FlowScaffold>
  );
}

const HOLD_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "", label: "They didn’t say" },
  { value: "0", label: "Only once I’ve checked in" },
  { value: "1", label: "1 day before I arrive" },
  { value: "2", label: "2 days before" },
  { value: "3", label: "3 days before" },
  { value: "5", label: "5 days before" },
  { value: "7", label: "A week before" },
  { value: "14", label: "2 weeks before" },
  { value: "30", label: "A month before" },
];

/** An amount as a person would type it into a money field: "10.00". */
function typedAmount(money: { amount: number; currency: string } | undefined): string {
  if (!money) return "";
  let digits = 2;
  try {
    digits = new Intl.NumberFormat("en-US", { style: "currency", currency: money.currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    // An unknown currency code: two decimals is the common case.
  }
  return (money.amount / 10 ** digits).toFixed(digits);
}

function AnswerScreen({ frame, thing, editing }: { frame: Frame; thing: Thing; editing: boolean }) {
  const answers = thing.details.propertyAnswers;
  const who = thing.destination.type ? whoToAsk(thing.destination.type) : "they";
  const hold = answers?.holdDays !== undefined && HOLD_OPTIONS.some((option) => option.value === String(answers.holdDays)) ? String(answers.holdDays) : "";
  const fields: FieldSpec[] = [
    { type: "select", name: "hold", label: "How early will they hold it?", options: HOLD_OPTIONS },
    { type: "money", name: "fee", label: "Their fee for each one", optional: true, currency: frame.view.plan.currency },
    { type: "textarea", name: "address", label: "The address they gave you", optional: true, placeholder: "Package Room\n200 Harbor Street\nPortland, ME 04101", hint: "Only if it differs from the one we have." },
  ];
  return (
    <SendForm action={saveAnswer}>
      <FlowScaffold
        {...frame.bar}
        backHref={stepHref(frame, thing, "where", editing)}
        backLabel="Back"
        title={`What did ${who} tell you?`}
        lead="Add what you know. It replaces our usual guesses in the days and on the label."
        action={<SendSubmit>Save what they said</SendSubmit>}
      >
        <SendFields
          label="What they said"
          hidden={{ planId: frame.planId, box: booking(thing), answer: "details", edit: editing ? "1" : undefined }}
          fields={fields}
          values={{ hold, fee: typedAmount(answers?.feePerBox), address: answers?.receivingAddress ?? "" }}
        />
        {answers?.confirmed ? (
          <Section gap="tight" aria-label="Take the answer back">
            <TapButton action={saveAnswer} fields={{ planId: frame.planId, box: booking(thing), answer: "undo" }} icon="back">
              They haven’t said yes after all
            </TapButton>
          </Section>
        ) : null}
      </FlowScaffold>
    </SendForm>
  );
}

// --- step 3: the label, and who to send it with ----------------------------------------------------

function LabelScreen({ frame, thing, editing }: { frame: Frame; thing: Thing; editing: boolean }) {
  const { view, user, hrefs } = frame;
  const id = booking(thing);
  const label = labelOf(view.data, thing.details, user);
  const { carriers, note } = carriersOf(thing);
  const visits = visitsOf(view, thing);
  const copy = detailsToCopy(thing, user);
  const gaps = label ? gapsOf(label) : [];
  const reminders = label ? labelReminders(label).slice(0, 3) : [];
  const bar = { ...frame.bar, backHref: (editing || thing.returning ? hrefs.thing(id) : hrefs.step(id, "where")) as Route, backLabel: "Back", ...(editing || thing.returning ? {} : { steps: STEPS, step: 3 }) };
  const track = hrefs.step(id, "track");

  // Nobody has said where it is going: there is nothing to write yet.
  if (!label && !thing.returning) {
    return (
      <FlowScaffold {...bar} title="First, where is it going?" lead="The label is written from the place it waits and the day you arrive.">
        <Section gap="tight" aria-label="What to do now">
          <Button kind="primary" size="main" href={stepHref(frame, thing, "where", editing)}>
            Choose where it waits
          </Button>
        </Section>
      </FlowScaffold>
    );
  }

  const noLabel = label !== null && label.lines.length === 0;
  return (
    <FlowScaffold
      {...bar}
      title={thing.returning ? `Sending ${thing.the} home.` : noLabel ? "No label to write for this one." : `Here’s what to write on ${thing.the}.`}
      lead={thing.returning ? "Address it to yourself at home. Ask where you’re staying whether they’ll hold a labeled box for the carrier to collect." : label ? curly(label.howTo) : undefined}
      after={editing || thing.returning ? undefined : <After frame={frame} />}
    >
      {label && !noLabel ? (
        <Section gap="tight" aria-labelledby="h-label">
          <SectionHead id="h-label" title="The label" link={{ href: stepHref(frame, thing, "name", editing), label: "Change" }} />
          <CopyBlock label="The label" text={label.text} lines copy="Copy the label" />
          {thing.count > 1 ? <Assure icon={TagIcon}>{`On the others, change the last line: BOX 2 OF ${thing.count}, and so on.`}</Assure> : null}
          {gaps.map((gap) => (
            <Assure key={gap.field} icon={CircleAlert}>
              {curly(gap.ask)}
            </Assure>
          ))}
          {gaps.some((gap) => gap.field === "recipientName" || gap.field === "reservationNumber") ? (
            <Button kind="outline" href={stepHref(frame, thing, "name", editing)} icon={PencilLine} className="mt-3">
              Add what’s missing
            </Button>
          ) : null}
          {gaps.some((gap) => gap.field === "address" || gap.field === "propertyName" || gap.field === "postalCode") ? (
            <Button kind="outline" href={stepHref(frame, thing, thing.destination.pickup ? "address" : "place", editing)} icon={PencilLine} className="mt-3">
              Add the place
            </Button>
          ) : null}
          {reminders.map((reminder) => (
            <Assure key={reminder} icon={Info}>
              {curly(reminder)}
            </Assure>
          ))}
        </Section>
      ) : label ? (
        <Section gap="tight" aria-label="Good to know">
          {reminders.map((reminder) => (
            <Assure key={reminder} icon={Info}>
              {curly(reminder)}
            </Assure>
          ))}
        </Section>
      ) : null}

      <Section gap="tight" aria-labelledby="h-carriers">
        <SectionHead id="h-carriers" title="Who to send it with" />
        {carriers.length > 0 ? (
          <CarrierRows planId={frame.planId} box={id} carriers={carriers.map((carrier) => ({ provider: carrier.provider, name: carrier.name, line: curly(carrier.line), url: carrier.url }))} asking={visits.asking} lookedAt={visits.lookedAt} trackHref={track} />
        ) : null}
        {note ? <Assure icon={Info}>{curly(note)}</Assure> : null}
        {carriers.length > 0 ? <Assure icon={WandSparkles}>Their site opens in a new tab. Nothing can be filled in for you there, so what it asks for is below, ready to copy.</Assure> : null}
      </Section>

      {copy.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-copy">
          <SectionHead id="h-copy" title="To type in on their site" />
          <Card>
            <ul className="flex flex-col items-start gap-2">
              {copy.map((field) => (
                <li key={field.label} className="max-w-full">
                  <CopyChip label={field.label} value={field.value} />
                </li>
              ))}
            </ul>
          </Card>
        </Section>
      ) : null}

      <Section gap="tight" aria-labelledby="h-sent">
        <PasteCard
          id="h-sent"
          title="Already sent it?"
          action={
            <Button kind="outline" href={track as Route} icon={ClipboardPaste}>
              Add the tracking number
            </Button>
          }
        >
          Paste its tracking number and we’ll link you to the carrier’s page.
        </PasteCard>
      </Section>
    </FlowScaffold>
  );
}

function NameScreen({ frame, thing, editing }: { frame: Frame; thing: Thing; editing: boolean }) {
  const { details, destination } = thing;
  const staffed = destination.type !== null && isStaffedProperty(destination.type);
  const homeLike = destination.type === "vacation_rental" || destination.type === "relative_home";
  const stay = destination.stay;
  const fields: FieldSpec[] = [
    { type: "text", name: "recipient", label: "Name on the label", hint: staffed ? "Exactly as it is on the reservation." : destination.pickup ? "As it is on your photo ID." : undefined },
    ...(staffed ? [{ type: "text", name: "confirmation", label: "Confirmation number", optional: true, upper: true, hint: "So the front desk can match it to your booking." } as const] : []),
    ...(homeLike ? [{ type: "text", name: "contact", label: "In care of", optional: true, placeholder: "Marisol Vega", hint: "Your host’s name, if they asked for it on the label." } as const] : []),
  ];
  const values = {
    recipient: details.recipientName ?? frame.user.name,
    confirmation: details.reservationNumber ?? (staffed ? (stay?.confirmationCode ?? "") : ""),
    contact: details.propertyAnswers?.contact ?? "",
  };
  return (
    <SendForm action={saveLabel}>
      <FlowScaffold {...frame.bar} backHref={stepHref(frame, thing, "label", editing)} backLabel="Back" title="Whose name goes on it?" lead="The label is written from this. We keep it only for you." action={<SendSubmit>Save the label</SendSubmit>}>
        <SendFields
          label="What goes on the label"
          hidden={{
            planId: frame.planId,
            box: booking(thing),
            edit: editing ? "1" : undefined,
            // What this kind of place does not ask for stays as it is on record.
            ...(staffed ? {} : { confirmation: details.reservationNumber ?? "" }),
            ...(homeLike ? {} : { contact: details.propertyAnswers?.contact ?? "" }),
          }}
          fields={fields}
          values={values}
        />
      </FlowScaffold>
    </SendForm>
  );
}

// --- afterwards: the tracking number ---------------------------------------------------------------

function TrackScreen({ frame, thing }: { frame: Frame; thing: Thing }) {
  const numbers = thing.details.parcels.map((parcel) => parcel.trackingNumber ?? "").filter(Boolean);
  const several = thing.count > 1;
  return (
    <SendForm action={saveTracking}>
      <FlowScaffold
        {...frame.bar}
        backHref={frame.hrefs.thing(booking(thing)) as Route}
        backLabel="Back"
        title={several ? "Paste the tracking numbers." : "Paste the tracking number."}
        lead="It’s on your receipt and in the carrier’s email. We’ll work out who’s carrying it and link you to their page."
        action={<SendSubmit>{several ? "Save the tracking numbers" : "Save the tracking number"}</SendSubmit>}
      >
        <SendFields label="Tracking" hidden={{ planId: frame.planId, box: booking(thing) }} first={<TrackingFields count={thing.count} nouns={thing.noun.many} value={numbers.join("\n")} carrier="" />} />
        {thing.stage === "planned" ? <Assure icon={Truck}>{`Saving it marks ${thing.the} as on ${thing.count === 1 ? "its" : "their"} way.`}</Assure> : null}
      </FlowScaffold>
    </SendForm>
  );
}

// --- one thing: where it stands, its days, its tracking --------------------------------------------

/** The title and the sentence under it: the trip's own words for this thing while it has them. */
function thingWords(frame: Frame, thing: Thing): { title: string; lead: string } {
  const { item, left } = thing;
  const { view } = frame;
  const one = thing.count === 1;
  const The = upperFirst(thing.the);
  const nudge = item.status.nudge ? curly(item.status.nudge) : null;
  if (thing.stage === "waiting") {
    const rest = view.thingsLeft.count === 0 ? `Nothing left to do. ${sayNameFirst(view.plan)} is all set.` : `${view.thingsLeft.headline} for ${sayName(view.plan)}.`;
    return { title: thing.returning ? `${The} ${one ? "is" : "are"} back home.` : `${The} ${one ? "is" : "are"} waiting for you.`, lead: thing.returning ? rest : (nudge ?? rest) };
  }
  // The trip's sentence calls every parcel but a suitcase "the box"; the shipping module calls
  // gear a bag. Where the two differ, this screen keeps to one word: its own.
  const sameWord = (text: string) => thing.noun.one === "box" || !/\bbox(es)?\b/.test(text);
  // The nudge adds something only when it is not already the detail's own point (a late day, a
  // problem, a thing still to finish planning).
  const adds = item.status.level !== "alert" && item.status.action?.key !== "finish_planning";
  if (left && sameWord(left.sentence)) {
    return { title: curly(left.sentence), lead: [left.detail ? curly(left.detail) : null, adds || !left.detail ? nudge : null].filter(Boolean).join(" ") };
  }
  const detail = left?.detail && sameWord(left.detail) ? curly(left.detail) : null;
  // Past the days "things left" follows it for: plain words of its own.
  const title =
    thing.stage === "problem"
      ? `Check on ${thing.the}.`
      : thing.stage === "on_its_way"
        ? `${The} ${one ? "is on its" : "are on their"} way${thing.returning ? " home" : ""}.`
        : !item.shipByDate
          ? `Finish planning ${thing.the}.`
          : thing.returning
            ? `Send ${thing.the} home ${item.shipByDate === thing.details.arrivalDate ? "on" : "by"} ${formatDate(item.shipByDate)}.`
            : compareDates(frame.today, item.shipByDate) > 0
              ? `Send ${thing.the} as soon as you can.`
              : frame.today === item.shipByDate
                ? `Send ${thing.the} today.`
                : `Send ${thing.the} by ${formatDate(item.shipByDate)}.`;
  return { title, lead: [detail, adds || !detail ? nudge : null].filter(Boolean).join(" ") };
}

/** What to do next with a thing that has not gone yet: the words on the one button, and where it leads. */
function nextMove(frame: Frame, thing: Thing): { label: string; href: Route } {
  const { item } = thing;
  const id = booking(thing);
  const to = (step: StepName, edit = false) => frame.hrefs.step(id, step, edit ? { edit: "1" } : {}) as Route;
  if (thing.returning) {
    if (!item.shipByDate) return { label: "Add the day you leave", href: to("day") };
    return thing.booking.status === "booked" ? { label: "Add the tracking number", href: to("track") } : { label: "Choose how to send it", href: to("label") };
  }
  if (!item.shipByDate) return { label: "Finish planning", href: to("where") };
  const action = item.status.action?.key;
  if (action === "see_faster_options") return { label: "See faster ways to send it", href: to("speed", true) };
  if (action === "message_property" && item.status.action) return { label: curly(item.status.action.label), href: `${frame.hrefs.step(id, "where")}#ask` as Route };
  if (thing.booking.status === "booked") return { label: "Add the tracking number", href: to("track") };
  return { label: "Get the label", href: to("label") };
}

function StandingChoices({ frame, thing }: { frame: Frame; thing: Thing }) {
  return (
    <div className="flex flex-col gap-2.5">
      {STAGES.map((stage) => (
        <TapChoice
          key={stage}
          action={setStanding}
          fields={{ planId: frame.planId, box: booking(thing), stage }}
          icon={STAGE_ICON[stage]}
          title={STAGE_WORDS[stage].title}
          sub={stage === "waiting" && thing.returning ? "It’s back home" : STAGE_WORDS[stage].sub}
          selected={thing.stage === stage}
        />
      ))}
    </div>
  );
}

function ThingScreen({ frame, thing, arrived }: { frame: Frame; thing: Thing; arrived: boolean }) {
  const { view, hrefs, things, user } = frame;
  const { item, details, destination } = thing;
  const id = booking(thing);
  const words = thingWords(frame, thing);
  const label = labelOf(view.data, details, user);
  const warnings = insideWarnings(thing);
  const home = returnFor(things, thing);
  const edit = (step: StepName) => hrefs.step(id, step, { edit: "1" }) as Route;
  const several = things.length > 1;
  const planned = thing.stage === "planned";
  const numbers = details.parcels.map((parcel) => parcel.trackingNumber).filter((number): number is string => Boolean(number));
  const carrierKey = thing.booking.provider ?? details.parcels.map((parcel) => parcel.carrierDetected).find(Boolean) ?? null;
  const carrierWords = carrierKey && carrierName(carrierKey) !== carrierName(null) ? carrierName(carrierKey) : null;
  const service = serviceName(details);
  const canGoHome = !thing.returning && !home && item.shipByDate !== null && Boolean(destination.stay?.details.checkOutDate ?? view.sendAhead.defaults?.departureDate ?? view.plan.endDate);
  const leftNext = view.thingsLeft.next && view.thingsLeft.next.kind !== "send-ahead" ? view.thingsLeft.next : null;
  const what = thing.count === 1 ? `Your ${thing.noun.one}` : `Your ${thing.count} ${thing.noun.many}`;
  const arrivedWords = thing.returning ? `${what} ${thing.count === 1 ? "is" : "are"} back home.` : `${what} ${thing.count === 1 ? "has" : "have"} arrived.`;

  let pinned: ReactNode;
  if (planned) {
    const next = nextMove(frame, thing);
    pinned = (
      <Button kind="primary" size="main" href={next.href} iconEnd={ArrowRight}>
        {next.label}
      </Button>
    );
  } else if (thing.stage === "on_its_way") {
    pinned = (
      <TapButton action={setStanding} fields={{ planId: frame.planId, box: id, stage: "waiting" }} kind="primary" size="main" icon="arrived">
        It arrived
      </TapButton>
    );
  } else if (thing.stage === "problem") {
    pinned = item.tracking[0] ? (
      <Button kind="primary" size="main" href={item.tracking[0].url} external iconEnd={ArrowUpRight}>
        Check tracking
      </Button>
    ) : (
      <Button kind="primary" size="main" href={hrefs.step(id, "track") as Route} icon={ClipboardPaste}>
        Add the tracking number
      </Button>
    );
  }

  return (
    <FlowScaffold
      {...frame.bar}
      backHref={(several ? hrefs.root : frame.hub) as Route}
      backLabel={several ? "Back to everything you’re sending" : "Back to the trip"}
      title={words.title}
      lead={words.lead || undefined}
      action={pinned}
    >
      {arrived && thing.stage === "waiting" ? <BookedWord text={arrivedWords} href={hrefs.thing(id)} /> : null}

      {!planned && (thing.stage !== "waiting" || numbers.length > 0) ? (
        <Section gap="tight" aria-labelledby="h-follow">
          <SectionHead id="h-follow" title="Follow it" />
          {item.tracking.length > 0 ? (
            <Card>
              <ul className="flex flex-col gap-4">
                {item.tracking.map((entry) => (
                  <li key={`${entry.parcel}:${entry.number}`} className="flex max-w-full flex-col items-start gap-2.5">
                    <Button href={entry.url} external iconEnd={ArrowUpRight}>
                      {thing.count > 1 ? `${entry.label} (${thing.noun.one} ${entry.parcel + 1})` : entry.label}
                    </Button>
                    <CopyChip label="Tracking number" value={entry.number} mono />
                  </li>
                ))}
              </ul>
            </Card>
          ) : numbers.length > 0 ? (
            <Card>
              <ul className="flex flex-col items-start gap-2">
                {numbers.map((number) => (
                  <li key={number} className="max-w-full">
                    <CopyChip label="Tracking number" value={number} mono />
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <PasteCard
              title="Have a tracking number?"
              action={
                <Button kind="outline" href={hrefs.step(id, "track") as Route} icon={ClipboardPaste}>
                  Add the tracking number
                </Button>
              }
            >
              Paste it and we’ll link you to the carrier’s page.
            </PasteCard>
          )}
          <FinePrint>We can’t see where a parcel is ourselves. The carrier’s page has the latest; here, you say where it stands.</FinePrint>
        </Section>
      ) : null}

      {item.shipByDate || item.targetDeliveryDate ? (
        thing.stage === "waiting" ? null : (
          <Section gap="tight" aria-labelledby="h-days">
            <SectionHead id="h-days" title={planned ? (thing.returning ? "When to hand it over" : "When to send it") : "When it lands"} />
            <Days frame={frame} thing={thing} explain />
          </Section>
        )
      ) : null}

      <Section gap="tight" aria-labelledby="h-stands">
        <SectionHead id="h-stands" title="Where it stands" />
        <SectionSub>Choose the one that’s true now.</SectionSub>
        <StandingChoices frame={frame} thing={thing} />
      </Section>

      <Section gap="tight" aria-labelledby="h-what">
        <SectionHead id="h-what" title={thing.booking.title} />
        <LookList>
          <LookRow
            icon={sendIcon(KIND_ICON[thing.kind])}
            label="What"
            value={thing.count === 1 ? KIND_WORDS[thing.kind].name[0] : `${thing.count} ${KIND_WORDS[thing.kind].name[1]}`}
            sub={thing.inside || "You didn’t say what’s inside"}
            change={{ href: edit("what") }}
          />
          {thing.returning ? (
            <LookRow icon={CalendarDays} label="You leave" value={details.arrivalDate ? day(details.arrivalDate) : "Not set yet"} sub={destination.stay?.details.propertyName ? `From ${destination.stay.details.propertyName}` : undefined} change={planned ? { href: edit("day") } : undefined} />
          ) : (
            <LookRow
              icon={sendIcon(placeIcon(destination.type))}
              label={thing.stage === "waiting" ? "Waiting at" : "Going to"}
              value={destination.name ?? (destination.type ? destinationLabel(destination.type) : "Not chosen yet")}
              sub={destination.lines.length > 0 ? destination.lines.join(", ") : undefined}
              change={{ href: edit("where") }}
            />
          )}
          {carrierWords || service ? (
            <LookRow icon={Truck} label="Going by" value={carrierWords && !planned ? carrierWords : (service ?? carrierWords ?? "")} sub={carrierWords && planned && service ? `Booked with ${carrierWords}` : undefined} change={planned && !thing.returning ? { href: edit("speed") } : undefined} />
          ) : null}
          {label && label.lines.length > 0 ? <LookRow icon={TagIcon} label="The label" value={label.lines[0]} sub={label.lines.slice(1).join(" · ")} change={{ href: edit("label") }} /> : null}
          {numbers.length > 0 ? <LookRow icon={ClipboardPaste} label={numbers.length === 1 ? "Tracking number" : "Tracking numbers"} value={numbers.join(", ")} change={{ href: hrefs.step(id, "track") as Route }} /> : null}
        </LookList>
      </Section>

      {warnings.length > 0 && planned ? (
        <Section gap="tight" aria-labelledby="h-care">
          <SectionHead id="h-care" title="Before you pack" />
          <InsideWarnings warnings={warnings} />
        </Section>
      ) : null}

      {home ? (
        <Section gap="tight" aria-labelledby="h-home">
          <SectionHead id="h-home" title="The way home" />
          <ChoiceRow href={hrefs.thing(booking(home)) as Route} icon={Undo2} title={home.booking.title} sub={upperFirst(curly(home.item.status.line))} />
        </Section>
      ) : canGoHome ? (
        <Section gap="tight" aria-labelledby="h-home">
          <PasteCard
            id="h-home"
            title="Sending it home again?"
            action={
              <TapButton action={planWayHome} fields={{ planId: frame.planId, box: id }} kind="outline" icon="back">
                Plan the way home
              </TapButton>
            }
          >
            We’ll work out the day to hand it over and when to expect it back.
          </PasteCard>
        </Section>
      ) : null}

      <Section gap="tight" aria-label="More">
        <div className="flex flex-col gap-2.5">
          {thing.stage === "waiting" ? (
            leftNext ? (
              <Button size="main" href={leftNext.target.href as Route} iconEnd={ArrowRight}>
                {curly(leftNext.actionLabel)}
              </Button>
            ) : (
              <Button size="main" href={frame.hub} icon={ListChecks}>
                Back to the trip
              </Button>
            )
          ) : null}
          <Button size="main" href={hrefs.what as Route} icon={Plus}>
            Send something else
          </Button>
          <RemoveButton planId={frame.planId} box={id} what={thing.the} />
        </div>
      </Section>
    </FlowScaffold>
  );
}

// --- several things: the list ----------------------------------------------------------------------

function ListScreen({ frame }: { frame: Frame }) {
  const { view, hrefs, things } = frame;
  const tile = view.tools.find((tool) => tool.tool === "send-ahead");
  const firstLeft = tile?.thing ?? null;
  const target = firstLeft?.target.bookingId ? things.find((thing) => booking(thing) === firstLeft.target.bookingId) : undefined;
  const left = view.thingsLeft;
  return (
    <FlowScaffold
      {...frame.bar}
      backHref={frame.hub}
      // The first thing left, in the words its own screen opens with.
      title={target ? thingWords(frame, target).title : firstLeft ? curly(firstLeft.sentence) : "Everything you sent has arrived."}
      lead={firstLeft?.detail ? curly(firstLeft.detail) : left.count === 0 ? `Nothing left to do. ${sayNameFirst(view.plan)} is all set.` : `${left.headline} for ${sayName(view.plan)}.`}
      action={
        target && firstLeft && !firstLeft.waiting ? (
          <Button kind="primary" size="main" href={hrefs.thing(booking(target)) as Route} iconEnd={ArrowRight}>
            {curly(firstLeft.actionLabel)}
          </Button>
        ) : undefined
      }
    >
      <Section gap="tight" aria-labelledby="h-things">
        <SectionHead id="h-things" title="What you’re sending" note={`${things.length} ${things.length === 1 ? "thing" : "things"}`} />
        <LookList>
          {things.map((thing) => (
            <LookRow
              key={booking(thing)}
              icon={sendIcon(KIND_ICON[thing.kind])}
              // The thing's own name is the row's label, so each Change says which thing it changes.
              label={thing.booking.title}
              value={thing.returning && thing.stage === "waiting" ? "Back home" : STAGE_WORDS[thing.stage].title}
              sub={[upperFirst(curly(thing.item.status.line)), thing.returning || !thing.destination.name ? null : `${thing.stage === "waiting" ? "At" : "Going to"} ${thing.destination.name}`].filter(Boolean).join(". ")}
              change={{ href: hrefs.thing(booking(thing)) as Route }}
            />
          ))}
        </LookList>
      </Section>

      <Section gap="tight" aria-label="More">
        <div className="flex flex-col gap-2.5">
          <Button size="main" href={hrefs.what as Route} icon={Plus}>
            Send something else
          </Button>
          <Button size="main" href={hrefs.mail as Route} icon={Mail}>
            Your mail while you’re away
          </Button>
        </div>
      </Section>
    </FlowScaffold>
  );
}

// --- her own mail ----------------------------------------------------------------------------------

const MAIL_ICONS: Record<MailOptionKey, LucideIcon> = { hold_mail: Mailbox, premium_forwarding: Forward, general_delivery: Mail, informed_delivery: Eye };

function MailCard({ frame, choice, best }: { frame: Frame; choice: MailChoice; best: boolean }) {
  return (
    <ItemCard
      icon={MAIL_ICONS[choice.key]}
      title={choice.name}
      sub={curly(best ? choice.how : (choice.forThisTrip ?? choice.suits))}
      why={best ? undefined : curly(choice.how)}
      from={`${choice.cost} · ${choice.limit}`}
      action={
        <div className="flex max-w-full flex-wrap gap-2.5">
          <Button kind={best ? "primary" : "soft"} href={choice.url} external iconEnd={ArrowUpRight}>
            {choice.linkLabel}
          </Button>
          {choice.remindOn ? (
            choice.reminder ? (
              <Status kind="done" className="min-h-[52px] items-center" center>
                {choice.reminder.done ? "Ticked off your to-do list" : `On your to-do list for ${formatDate(choice.reminder.dueDate ?? choice.remindOn)}`}
              </Status>
            ) : (
              <TapButton action={remindAboutMail} fields={{ planId: frame.planId, option: choice.key }} icon="bell">
                Remind me {formatDate(choice.remindOn)}
              </TapButton>
            )
          ) : null}
          {choice.key === "general_delivery" ? <Button href={frame.hrefs.kind("mail", "usps_general_delivery") as Route}>Send something there</Button> : null}
        </div>
      }
    />
  );
}

function MailScreen({ frame }: { frame: Frame }) {
  const { view, user, hrefs } = frame;
  const { choices, leaveOn, returnOn } = mailFor(view, user);
  const best = choices.find((choice) => choice.recommended) ?? null;
  const settings = `${view.plan.href}/settings` as Route;
  return (
    <FlowScaffold
      {...frame.bar}
      mark={Mail}
      backHref={(frame.things.length > 0 ? hrefs.root : hrefs.what) as Route}
      backLabel="Back"
      title="Your mail while you’re away."
      lead={best?.forThisTrip ? curly(best.forThisTrip) : leaveOn && returnOn ? "Here’s what the post office can do while you’re gone." : "Add your trip’s dates and we’ll say which of these fits."}
    >
      {leaveOn && returnOn ? (
        <Section gap="tight" aria-labelledby="h-away">
          <SectionHead id="h-away" title="Your trip" />
          <LookList>
            <LookRow icon={CalendarDays} label="You leave" value={day(leaveOn)} because="The first day of your trip" becauseIcon={CalendarCheck} change={{ href: settings }} />
            <LookRow icon={CalendarCheck} label="You’re back" value={day(returnOn)} change={{ href: settings }} />
          </LookList>
        </Section>
      ) : (
        <Section gap="tight" aria-label="Your trip">
          <Button kind="outline" href={settings} icon={CalendarDays}>
            Add your trip’s dates
          </Button>
        </Section>
      )}

      <Section gap="tight" aria-labelledby="h-mail">
        <SectionHead id="h-mail" title={best ? "What fits this trip" : "What you can do"} />
        <div className="flex flex-col gap-2.5">
          {(best ? [best] : choices).map((choice) => (
            <MailCard key={choice.key} frame={frame} choice={choice} best={choice === best} />
          ))}
        </div>
        {best ? (
          // One thing to do first; the rest is there for whoever wants it.
          <MoreFold more="Other things the post office can do" fewer="Show fewer" className="mt-2.5">
            <div className="mt-2.5 flex flex-col gap-2.5">
              {choices
                .filter((choice) => choice !== best)
                .map((choice) => (
                  <MailCard key={choice.key} frame={frame} choice={choice} best={false} />
                ))}
            </div>
          </MoreFold>
        ) : null}
        <FinePrint>From USPS, as checked {formatDate(SHIPPING_DATA_AS_OF, { year: true })}. Prices change each January and July.</FinePrint>
      </Section>
    </FlowScaffold>
  );
}

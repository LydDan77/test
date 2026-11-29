import "server-only";

// Home, in one call.
//
//   const user = await requireUser("/");
//   const home = await loadHomeView(user, { now: await requestNow() });
//
//   home.greeting.words        // "Good afternoon, Lydia"
//   home.needsYou.sentence     // "Just one thing needs you: find the minivan."
//   home.needsYou.action       // { label: "Find a minivan", href: "/plans/<id>/car" }
//   home.next                  // the next plan: its things left, its ten tiles, its figure
//   home.alsoComingUp          // the other plans, one line each
//   home.clocks                // the world clock: place, time, who is there, the sky to draw
//   home.headsUp.items         // the top Heads up notes across plans
//   home.sharePage             // the next plan's page
//   home.firstRun              // set when there are no plans at all
//
//   home.travelDay             // set on the day she travels: Home becomes Travel day
//   home.example               // the example plan, while it is on Home
//
// The example plan is a demonstration, never hers (decision 1). Her own plans come first: the
// example takes the plate only while she has nothing of her own coming up, it is never counted
// in what "needs you" (the sentence, the badge), and it is never Travel day.
//
// Everything about a plan comes from planViewFrom() in @/features/plans/view, the same wiring
// each plan's own screens use, so Home and a plan's hub can never disagree about a count, a
// date or a sentence. Reads the database and may wait briefly on the weather and Heads up
// sources, so call it inside <Suspense>. It never fails because an outside source did.
//
// Home's screen does not wait for all of it at once. The same view comes in three pieces, so
// the greeting and the plate never wait on an outside source:
//
//   const base = await loadHomeBase(user, { now });                        // her plans and clocks: the database only
//   const headsUp = await loadHomeHeadsUpPart(user, { now });              // waits on the Heads up sources
//   const readings = await loadClockReadings(user, base.clocks, { now });  // waits on the weather
//
// loadHomeView() is those three put together.

import { listClocks, type ClockListItem } from "@/features/clock/queries";
import { isSameClockPlace } from "@/features/clock/rules";
import { loadHomeHeadsUp, type HomeHeadsUp } from "@/features/heads-up/queries";
import { findPlanData, listPlans, type PlanListItem } from "@/features/plans/queries";
import { NEEDS_YOU_PLAN_LIMIT, plansThatCanNeedYou } from "@/features/plans/status";
import { planViewFrom, type PlanSharePage, type PlanSummary, type PlanView, type PlanViewer } from "@/features/plans/view";
import { travelDayFrom, type TravelDayView } from "@/features/travel-day/view";
import type { SessionUser } from "@/lib/auth";
import { getCurrentConditions } from "@/lib/intel/providers";
import { clockSky, type ClockSky, type CurrentConditionsSignal, type SourceResult } from "@/lib/intel/signals";
import { isExpected } from "@/lib/people";
import { firstNameOf, firstNames, listOf } from "@/lib/people/text";
import type { PlanData } from "@/lib/plan-data";
import type { ThingLeft } from "@/lib/readiness";
import {
  clockOptionsFor,
  compareDates,
  dayRelation,
  formatClock,
  formatDate,
  localDateOf,
  offsetFromHome,
  utcToZoned,
  type ClockReading,
  type DayRelation,
  type HomeOffset,
  type LocalDate,
} from "@/lib/time";

// --- what comes back ------------------------------------------------------------------------------

/** What loadHomeView needs to know about the person. A SessionUser fits. */
export type HomeViewer = PlanViewer & Pick<SessionUser, "name" | "show24hEverywhere" | "clockShowsWeather" | "exampleState">;

export type HomeOptions = {
  /** The request's time: `await requestNow()`. A fixed date in a test. */
  now: Date;
};

export type PartOfDay = "morning" | "afternoon" | "evening" | "night";

export type HomeGreeting = {
  /** The person's name as they gave it, and its first word. */
  name: string;
  firstName: string;
  /** By the clock at their home: morning from 5, afternoon from noon, evening from 5 PM, night from 10 PM. */
  partOfDay: PartOfDay;
  /** "Good morning, Lydia", "Good afternoon, Lydia", "Good evening, Lydia"; at night "Hello, Lydia". */
  words: string;
  /** Today at their home, and the same as words: "Thursday, November 26". */
  today: LocalDate;
  dateText: string;
  /** Their home zone, where all of the above is read. */
  tz: string;
};

/** One plan's next thing, with the plan it belongs to. */
export type NeedsYouItem = {
  planId: string;
  planTitle: string;
  /** The plan's one next thing: the same object as that plan's `thingsLeft.next`. */
  thing: ThingLeft;
};

/**
 * What needs her, across her plans (DESIGN.md section 1 and 12). Each plan has at most one
 * thing that "needs you": its next thing, the one with the ringed star. This counts those.
 */
export type HomeNeedsYou = {
  /** How many plans have a thing that needs her. */
  count: number;
  /**
   * Home's one sentence. It says how many, then names the first:
   *   "Nothing needs you today."
   *   "Just one thing needs you: find the minivan."
   *   "Two things need you. First, for Hartley Family Christmas: find the minivan."
   * (The plan is named when she has more than one.)
   */
  sentence: string;
  /** The one that most needs her: the most pressing, then the soonest due. Null when nothing does. */
  first: NeedsYouItem | null;
  /** Its button: the words and where it goes. Null when nothing needs her. */
  action: { label: string; href: string } | null;
  /** Every one of them, most pressing first. `items[0]` is `first`. */
  items: NeedsYouItem[];
};

/** The next plan as Home shows it: the same facts as its hub (see PlanHub in the plan's view types). */
export type HomeNextPlan = Pick<PlanView, "plan" | "words" | "holiday" | "thingsLeft" | "progress" | "tools" | "figure" | "whosComing">;

/** One of the other plans, as a row. */
export type HomePlanRow = {
  plan: PlanSummary;
  /** Its one line: the next thing ("Book the flights."), or "All set" / "Nothing needs you right now". */
  stateLine: string;
  /** Its next thing, when one needs her: this row carries the ringed star. */
  next: ThingLeft | null;
  /** "3 things left", "All set". */
  thingsLeftHeadline: string;
  /** Its constellation, for the row's small picture: the same figure its own screens draw. */
  figure: PlanView["figure"];
};

/** Who a clock is on her screen for. */
export type ClockPeople = {
  /** "You, Rob and Theo", "Ruth and Walt", "All 9 of you, Dec 19". */
  line: string;
  /** First names, the organizer as "You". */
  names: string[];
  /**
   * "live_there": people in her plans who come from this place.
   * "going_there": a plan is headed here; `from` is its first day.
   * "there_now": a plan is here today.
   * "said": she said who is there herself, on the world-clock screen. `line` is her own words,
   *   `names` is empty and there is no plan.
   */
  why: "live_there" | "going_there" | "there_now" | "said";
  /** The plan they are from. Null when she said it herself. */
  planId: string | null;
  /** The day they get there, while it is still ahead. */
  from: LocalDate | null;
};

/** One clock of the world clock. `id`, `place`, `name`, `tz`, `isHome`, `plan` (its tag) come from the clock itself. */
export type HomeClock = ClockListItem & {
  /**
   * The time there at `now`, in her style: `time.primary` ("2:41 PM"), `time.secondary`
   * ("1441 PST": always present on a clock unless she chose a style without it), `time.h12`,
   * `time.h24`. A clock that ticks re-reads the time in the browser; this is its first frame.
   */
  time: ClockReading;
  /** How far ahead of home it is: `offset.label` is "+1h". Null on the home clock. */
  offset: HomeOffset | null;
  /** "Tomorrow" or "Yesterday" when the calendar day there differs from home's; otherwise null. */
  dayRelation: DayRelation;
  /** Who is there, from her plans. Null when nobody is linked to the place: leave the line out. */
  who: ClockPeople | null;
  /**
   * The sky to draw behind the clock, always something truthful: `sky.basis` is "live" or
   * "last_known" when a weather source has a reading (then `sky.conditions` has the
   * temperature and the words), and "estimated" when none has: plain day or night by the sun,
   * with no temperature and no weather words.
   */
  sky: ClockSky;
  /**
   * The reading behind it, to hand to clockSky(reading, clock.place, tickTime) from
   * "@/lib/intel/signals" in the browser as the clock ticks. Null when none was asked for (she
   * turned the clocks' weather off, the place has no coordinates, or it is past the first four
   * clocks, the ones Home shows).
   */
  reading: SourceResult<CurrentConditionsSignal> | null;
};

/** The top Heads up notes across her plans. It always comes back: see `failed` and `unavailable`. */
export type HomeHeadsUpPart = HomeHeadsUp & {
  /** True when Heads up could not be worked out at all: show "Heads up is not available right now", not "All clear". */
  failed: boolean;
};

/** The next plan's page, for the card on Home. */
export type HomeSharePage = Pick<PlanSharePage, "slug" | "path" | "title" | "status" | "statusLabel" | "isLive" | "repliesOpen" | "replyDeadline" | "viewCount" | "counts"> & {
  planId: string;
  /** What to call it in a heading: "The family's page", "The team's page", "The trip's page". */
  name: string;
  /** Where she manages it: `/plans/<id>/page`. */
  manageHref: string;
};

/** The example plan every account starts with, while it is one of the plans Home shows. */
export type HomeExample = {
  planId: string;
  /** Its own screen: `/plans/<id>`. */
  href: string;
  /**
   * True when nothing of her own is coming up, so the example is on the plate: Home says what
   * it is ("Here's an example to look around") and offers the two ways on.
   */
  onlyPlan: boolean;
};

export type HomeView = {
  /** The moment everything here was worked out for. */
  now: Date;
  greeting: HomeGreeting;
  /**
   * Set when she has no plans at all: show the first-run screen instead of the rest.
   * `canShowExample` is true when she removed the example and can have it back.
   */
  firstRun: { canShowExample: boolean } | null;
  /** The example plan, while it is on Home: mark it "Example". Null once it is removed or over. */
  example: HomeExample | null;
  /**
   * Set on a day she travels (the day a trip starts, the day she goes home): Home becomes
   * Travel day, in the same place. It is about the first of her own plans that has one today,
   * which is `next` unless two trips overlap. Null on every other day, and never the example's.
   */
  travelDay: TravelDayView | null;
  /** How many of her plans are over: the number of trips kept in Your sky. */
  keptCount: number;
  needsYou: HomeNeedsYou;
  /**
   * The plan on the plate: her own plan that is happening now, or the soonest one coming up, or
   * failing those her newest plan without dates. The example only when none of those exists.
   * Null with no plans.
   */
  next: HomeNextPlan | null;
  /** Her other plans that are under way, coming up or not dated yet, in that order, the example last (at most HOME_PLAN_LIMIT - 1). */
  alsoComingUp: HomePlanRow[];
  /** Plans like those that did not fit: for "See all trips". */
  morePlans: number;
  /** Home first, then her order. Home shows the first four. */
  clocks: HomeClock[];
  headsUp: HomeHeadsUpPart;
  /** The next plan's page. Null when there is no next plan or it has no page. */
  sharePage: HomeSharePage | null;
};

/** A clock before its weather has been asked for: everything a clock shows except its sky's weather. */
export type HomeClockNow = Omit<HomeClock, "sky" | "reading">;

/**
 * Home without the two parts that wait on outside sources: her plans, the greeting, what needs
 * her, travel day, and the clocks with their times and who is there (no weather yet).
 */
export type HomeBase = Omit<HomeView, "clocks" | "headsUp"> & { clocks: HomeClockNow[] };

/** The most plans Home reads in full: the next one and the rows under "Also coming up". The same plans Heads up counts under "Needs you". */
export const HOME_PLAN_LIMIT = NEEDS_YOU_PLAN_LIMIT;
/** How many clocks Home shows, and so how many get a weather reading. */
export const HOME_CLOCKS_SHOWN = 4;
/** How long Home waits for one clock's weather before drawing the estimate instead. */
const SKY_TIME_LIMIT_MS = 4_000;

// --- the greeting ---------------------------------------------------------------------------------

/** The part of the day at an hour of the clock (0 to 23). */
export function partOfDay(hour: number): PartOfDay {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}

const GREETINGS: Record<PartOfDay, string> = { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening", night: "Hello" };

function greetingFor(user: Pick<HomeViewer, "name" | "home">, now: Date): HomeGreeting {
  const tz = user.home.tz;
  const part = partOfDay(utcToZoned(now, tz).hour);
  const firstName = firstNameOf(user.name) || user.name;
  const today = localDateOf(now, tz);
  return {
    name: user.name,
    firstName,
    partOfDay: part,
    words: firstName ? `${GREETINGS[part]}, ${firstName}` : GREETINGS[part],
    today,
    dateText: formatDate(today, { weekday: "long", month: "long" }),
    tz,
  };
}

// --- what needs her -------------------------------------------------------------------------------

const NUMBER_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** Words a sentence of "things left" or a to-do opens with when it tells her to do something. */
const OPENING_VERBS = new Set([
  "Add", "Arrange", "Ask", "Book", "Bring", "Buy", "Call", "Check", "Confirm", "Decide", "Did", "Download", "Email", "Find", "Finish", "Get",
  "Hold", "Invite", "Make", "Note", "Order", "Pack", "Pay", "Pick", "Plan", "Print", "Publish", "Put", "Record", "Renew", "Reserve", "Return",
  "Send", "Sort", "Submit", "Tell", "Text", "Wrap",
]);

/** A thing's sentence as the end of Home's sentence: "find the minivan." A sentence that opens with a name keeps its capital. */
function asClause(sentence: string): string {
  const text = sentence.trim();
  const first = text.split(/\s/, 1)[0] ?? "";
  return OPENING_VERBS.has(first) ? text[0].toLowerCase() + text.slice(1) : text;
}

/**
 * Home's one sentence and its button, from each plan's next thing.
 *
 *   needsYouFrom([{ planId, planTitle, thing }], 1).sentence   // "Just one thing needs you: find the minivan."
 *
 * `planCount` is how many plans she has on Home: with more than one, the sentence names the plan.
 */
export function needsYouFrom(found: readonly NeedsYouItem[], planCount: number): HomeNeedsYou {
  const items = [...found].sort(
    (a, b) =>
      b.thing.urgency - a.thing.urgency ||
      (a.thing.dueBy && b.thing.dueBy ? compareDates(a.thing.dueBy, b.thing.dueBy) : a.thing.dueBy ? -1 : b.thing.dueBy ? 1 : 0),
  );
  const first = items[0] ?? null;
  if (!first) return { count: 0, sentence: "Nothing needs you today.", first: null, action: null, items: [] };
  const what = planCount > 1 ? `for ${first.planTitle}: ${asClause(first.thing.sentence)}` : asClause(first.thing.sentence);
  const sentence =
    items.length === 1
      ? planCount > 1
        ? `Just one thing needs you, ${what}`
        : `Just one thing needs you: ${what}`
      : `${NUMBER_WORDS[items.length] ?? String(items.length)} things need you. First, ${what}`;
  return { count: items.length, sentence, first, action: { label: first.thing.actionLabel, href: first.thing.target.href }, items };
}

// --- the plans ------------------------------------------------------------------------------------

const ON_HOME = new Set<PlanListItem["status"]>(["in_progress", "upcoming", "draft"]);

type LoadedPlan = { data: PlanData; view: PlanView<"sharePage"> };

/** Her plans that Home shows, read in full, in the order lists show them. */
async function loadHomePlans(user: HomeViewer, now: Date): Promise<{ loaded: LoadedPlan[]; total: number; list: PlanListItem[] }> {
  const list = await listPlans(user, { now });
  const wanted = list.filter((plan) => ON_HOME.has(plan.status));
  // The one selection Heads up makes too (plansThatCanNeedYou), so both count the same plans.
  const rows = await Promise.all(plansThatCanNeedYou(list).map((plan) => findPlanData(user, plan.id)));
  const read = rows
    .filter((data): data is PlanData => data !== null)
    .map((data) => ({ data, view: planViewFrom(data, user, { now, include: ["sharePage"] }) }));
  // Real plans first (decision 1): the example never takes the plate from a plan of her own.
  const loaded = [...read.filter(({ view }) => !view.plan.isExample), ...read.filter(({ view }) => view.plan.isExample)];
  return { loaded, total: wanted.length, list };
}

/** Her own plans among those Home read: everything but the made-up example. */
const ownOnly = (loaded: readonly LoadedPlan[]) => loaded.filter(({ view }) => !view.plan.isExample);

function rowOf(view: PlanView<"sharePage">): HomePlanRow {
  const { thingsLeft } = view;
  return {
    plan: view.plan,
    stateLine: thingsLeft.next?.sentence ?? (thingsLeft.count === 0 ? "All set" : "Nothing needs you right now"),
    next: thingsLeft.next,
    thingsLeftHeadline: thingsLeft.headline,
    figure: view.figure,
  };
}

const PAGE_NAMES = { family_event: "The family's page", trip: "The trip's page", work: "The team's page" } as const;

function sharePageOf(view: PlanView<"sharePage">): HomeSharePage | null {
  const page = view.sharePage;
  if (!page) return null;
  return {
    planId: view.plan.id,
    name: PAGE_NAMES[view.plan.template],
    manageHref: `${view.plan.href}/page`,
    slug: page.slug,
    path: page.path,
    title: page.title,
    status: page.status,
    statusLabel: page.statusLabel,
    isLive: page.isLive,
    repliesOpen: page.repliesOpen,
    replyDeadline: page.replyDeadline,
    viewCount: page.viewCount,
    counts: page.counts,
  };
}

// --- the clocks -----------------------------------------------------------------------------------

function namesLine(names: readonly string[]): string {
  return names.length <= 3 ? listOf(names) : `${names[0]} and ${names.length - 1} others`;
}

/** Who a clock is for: a plan headed there (or there now) first, else the people of her plans who come from there. */
function peopleAt(clock: ClockListItem, plans: readonly LoadedPlan[], now: Date): ClockPeople | null {
  // The organizer is the person looking: "You".
  const named = (data: PlanData, ids: readonly string[]) => {
    const people = data.people.filter((person) => ids.includes(person.id));
    const firsts = firstNames(people);
    const names = people.map((person, index) => (person.role === "organizer" ? "You" : firsts[index]));
    return names.sort((a, b) => Number(b === "You") - Number(a === "You"));
  };

  for (const { data, view } of plans) {
    const { plan } = data;
    const here = clock.plan?.id === plan.id || (plan.destination !== null && isSameClockPlace(clock.place, plan.destination));
    if (!here || clock.isHome || (view.plan.status !== "upcoming" && view.plan.status !== "in_progress")) continue;
    const expected = data.people.filter(isExpected);
    if (expected.length === 0) continue;
    // The example's nine are not "all 9 of you": nobody she knows is going (decision 1).
    if (plan.isExample) {
      const ahead = plan.startDate !== null && compareDates(localDateOf(now, plan.tz), plan.startDate) < 0;
      return { line: ahead ? `The example trip, ${formatDate(plan.startDate as LocalDate)}` : "The example trip", names: [], why: "going_there", planId: plan.id, from: ahead ? plan.startDate : null };
    }
    const names = named(data, expected.map((person) => person.id));
    const everyone = expected.length === 1 ? names[0] : `All ${expected.length} of you`;
    const upcoming = view.plan.status === "upcoming" && plan.startDate !== null && compareDates(localDateOf(now, plan.tz), plan.startDate) < 0;
    return {
      line: upcoming ? `${everyone}, ${formatDate(plan.startDate as LocalDate)}` : everyone,
      names,
      why: upcoming ? "going_there" : "there_now",
      planId: plan.id,
      from: upcoming ? plan.startDate : null,
    };
  }

  for (const { data } of plans) {
    // Made-up people live nowhere on her clocks.
    if (data.plan.isExample) continue;
    const parties = data.parties.filter((party) => party.origin && isSameClockPlace(clock.place, party.origin));
    // Her own household lives where the plan sets out from, when it says nothing else.
    const fromHome = clock.isHome && isSameClockPlace(clock.place, data.plan.origin);
    const members = data.people.filter(
      (person) => isExpected(person) && (parties.some((party) => party.id === person.partyId) || (fromHome && person.role === "organizer")),
    );
    if (members.length === 0) continue;
    const names = named(data, members.map((person) => person.id));
    return { line: namesLine(names), names, why: "live_there", planId: data.plan.id, from: null };
  }
  return null;
}

/** One clock's weather, without ever holding Home up or breaking it. */
async function readingFor(clock: Pick<ClockListItem, "place">, user: HomeViewer, now: Date): Promise<SourceResult<CurrentConditionsSignal> | null> {
  if (!user.clockShowsWeather || clock.place.lat === undefined || clock.place.lon === undefined) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SKY_TIME_LIMIT_MS);
  });
  try {
    return await Promise.race([getCurrentConditions(clock.place, { units: user.units, now }).catch(() => null), slow]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The clocks as they stand before any weather is asked for: the database only. */
async function loadClocksNow(user: HomeViewer, plans: readonly LoadedPlan[], now: Date): Promise<HomeClockNow[]> {
  const clocks = await listClocks(user, { now });
  const options = clockOptionsFor(user, "clock");
  return clocks.map((clock): HomeClockNow => ({
    ...clock,
    time: formatClock(now, clock.tz, options),
    offset: clock.isHome ? null : offsetFromHome(clock.tz, user.home.tz, now),
    dayRelation: clock.isHome ? null : dayRelation(clock.tz, user.home.tz, now),
    // Her own words for who is there come first; otherwise it is read off her plans.
    who: clock.note ? { line: clock.note, names: [], why: "said", planId: null, from: null } : peopleAt(clock, plans, now),
  }));
}

/**
 * The weather behind the clocks Home shows: one reading per clock, in the order given, for the
 * first four. Null for a clock that was not asked about (she turned the clocks' weather off,
 * the place has no coordinates, or it is past the fourth). Waits on the weather sources for at
 * most a few seconds each and never throws: stream it in its own <Suspense>.
 *
 *   const readings = await loadClockReadings(user, base.clocks, { now });
 *   <ClockPane reading={readings[index]} … />
 */
export async function loadClockReadings(user: HomeViewer, clocks: readonly Pick<ClockListItem, "place">[], options: HomeOptions): Promise<(SourceResult<CurrentConditionsSignal> | null)[]> {
  return Promise.all(clocks.map((clock, index) => (index < HOME_CLOCKS_SHOWN ? readingFor(clock, user, options.now) : null)));
}

// --- Heads up -------------------------------------------------------------------------------------

/**
 * The top Heads up notes across her plans. The one part of Home that waits on the Heads up
 * sources (weather, airports, news): stream it in its own <Suspense>. It always comes back; if
 * all of it fails, `failed` is true and the list is empty.
 */
export async function loadHomeHeadsUpPart(user: HomeViewer, options: HomeOptions): Promise<HomeHeadsUpPart> {
  const { now } = options;
  try {
    return { ...(await loadHomeHeadsUp(user, { now })), failed: false };
  } catch (error) {
    console.error("[home] Heads up could not be worked out:", error instanceof Error ? error.message : error);
    // Not "All clear": nothing was looked at.
    return { items: [], mostUrgent: null, needsYouCount: 0, openCount: 0, allClear: null, unavailable: ["Heads up"], credits: [], asOf: now.toISOString(), failed: true };
  }
}

// --- the whole thing ------------------------------------------------------------------------------

function nextOf(view: PlanView<"sharePage">): HomeNextPlan {
  const { plan, words, holiday, thingsLeft, progress, tools, figure, whosComing } = view;
  return { plan, words, holiday, thingsLeft, progress, tools, figure, whosComing };
}

/** Travel day is looked for in a plan that is under way, or starts today or tomorrow (a flight the evening before). */
function mayTravelToday(view: PlanView<"sharePage">): boolean {
  const { status, daysToGo } = view.plan;
  return status === "in_progress" || (status === "upcoming" && daysToGo !== null && daysToGo <= 1);
}

/**
 * Home, from the database alone: everything but Heads up and the clocks' weather.
 *
 *   const base = await loadHomeBase(user, { now: await requestNow() });
 *   if (base.firstRun) return <FirstRun … />;
 *   if (base.travelDay) return <TravelDay … />;
 *
 * Reads her plans and her clocks and touches no network, so the greeting and the plate are on
 * screen at once. The parts that wait come from loadHomeHeadsUpPart() and loadClockReadings().
 */
export async function loadHomeBase(user: HomeViewer, options: HomeOptions): Promise<HomeBase> {
  const { now } = options;
  const { loaded, total, list } = await loadHomePlans(user, now);
  const clocks = await loadClocksNow(user, loaded, now);

  // What needs her is counted over her own plans only: the example's things are never hers.
  const own = ownOnly(loaded);
  const found: NeedsYouItem[] = [];
  for (const { view } of own) {
    if (view.thingsLeft.next) found.push({ planId: view.plan.id, planTitle: view.plan.title, thing: view.thingsLeft.next });
  }
  // Travel day is a real day of a real trip: a made-up plan never has one.
  let travel: TravelDayView | null = null;
  for (const { data, view } of own) {
    if (!mayTravelToday(view)) continue;
    travel = travelDayFrom(data, user, now);
    if (travel) break;
  }
  const example = loaded.find(({ view }) => view.plan.isExample);
  const [first, ...rest] = loaded;
  return {
    now,
    greeting: greetingFor(user, now),
    // A plan that is put away or over is still a plan: the first run is for someone with none.
    firstRun: list.length > 0 ? null : { canShowExample: user.exampleState === "removed" },
    example: example ? { planId: example.view.plan.id, href: example.view.plan.href, onlyPlan: own.length === 0 } : null,
    travelDay: travel,
    keptCount: list.filter((plan) => plan.status === "past").length,
    needsYou: needsYouFrom(found, own.length),
    next: first ? nextOf(first.view) : null,
    alsoComingUp: rest.map(({ view }) => rowOf(view)),
    morePlans: Math.max(0, total - loaded.length),
    clocks,
    sharePage: first ? sharePageOf(first.view) : null,
  };
}

/**
 * Everything Home shows.
 *
 *   const home = await loadHomeView(user, { now: await requestNow() });
 *   if (home.firstRun) return <FirstRun canShowExample={home.firstRun.canShowExample} />;
 *
 * - `needsYou` counts each plan's one next thing; its sentence and button are ready to show.
 * - `next` is the plan to put on the plate, with the same things left, tiles and figure as its
 *   own hub; `alsoComingUp` has the others, one line each.
 * - Each clock has the people from her plans who are in that place and a sky to draw: a real
 *   reading when a weather source has one, the estimate (plain day or night) when not.
 * - `headsUp` has the top notes across plans. A source that is down is named in
 *   `headsUp.unavailable`; if all of it fails, `headsUp.failed` is true and the rest of Home is whole.
 *
 * This is the whole view in one call, which waits for the outside sources too. Home's screen
 * asks for the same three pieces one by one so that nothing waits on them: loadHomeBase(),
 * loadHomeHeadsUpPart() and loadClockReadings().
 */
export async function loadHomeView(user: HomeViewer, options: HomeOptions): Promise<HomeView> {
  const { now } = options;
  const [base, headsUp] = await Promise.all([loadHomeBase(user, options), loadHomeHeadsUpPart(user, options)]);
  const readings = await loadClockReadings(user, base.clocks, options);
  const clocks = base.clocks.map((clock, index): HomeClock => ({ ...clock, sky: clockSky(readings[index], clock.place, now), reading: readings[index] }));
  return { ...base, clocks, headsUp };
}

/**
 * How many things need her, for the badge on the Heads up tab: the same number as
 * `loadHomeView().needsYou.count` and as the "Needs you" group of the Heads up page
 * (`loadHeadsUp().counts.needsYou`), without the clocks, the weather or the Heads up sources.
 * Reads her plans from the database and nothing else.
 *
 * The example plan never counts (decision 1): a new account, whose only plan is the example,
 * has no badge, and a made-up minivan is never added to what her own plans need.
 */
export async function loadNeedsYouCount(user: HomeViewer, options: HomeOptions): Promise<number> {
  const { loaded } = await loadHomePlans(user, options.now);
  return ownOnly(loaded).filter(({ view }) => view.thingsLeft.next !== null).length;
}

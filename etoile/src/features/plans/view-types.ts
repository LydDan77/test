// What a plan's screens get: the shapes loadPlanView() returns. Read this file alone and you
// know what is on offer; nothing in it needs working out again.
//
//   // src/app/(app)/plans/[planId]/page.tsx (the hub), inside <Suspense>:
//   const user = await requireUser(`/plans/${planId}`);
//   const view = await loadPlanView(user, planId, { now: await requestNow(), include: ["headsUp"] });
//   view.thingsLeft.headline            // "9 things left"
//   view.thingsLeft.next                // "Find the minivan." with its button
//   view.tools                          // the ten tiles, in order
//   view.headsUp.top                    // this plan's top Heads up notes
//
//   // a tool screen asks for its own part and gets it typed, not null:
//   const view = await loadPlanView(user, planId, { now, include: ["booking"] });
//   view.booking.car.proposals[0].links // "See cars on Kayak" …
//
// One rule holds everything together: every part is worked out from the SAME rows (`view.data`)
// at the SAME moment (`view.now`) with the SAME settings, so two screens can never disagree
// about a count, a date or who is coming. Do not recompute any of it in a screen: if a screen
// needs something that is not here, add it to loadPlanView.
//
// Every string here is finished wording: show it as it is. Types only (and three small lists
// of names): safe to import anywhere.

import type { PlanHeadsUp } from "@/features/heads-up/queries";
import type { SessionUser } from "@/lib/auth";
import type { ActByDates, HandoffLink, HolidayPeriod, NextStep, Proposal, SearchKind } from "@/lib/booking";
import type { ThingStars } from "@/lib/constellation";
import type { BookingKind, PlaceRef, PlanStatus, PlanTemplate, SiteAccess, SiteStatus, WorkMode } from "@/lib/domain";
import type { PublicPlanData } from "@/lib/guest";
import type { Conflict, TimelineDay, TimelineItem } from "@/lib/itinerary";
import type { Balances, MoneySummary, SettleUpPlan } from "@/lib/money";
import type { ArrivalsBoard, DietaryRollup, SleepingPlan, TravelStatus, Whereabouts, WhosComing } from "@/lib/people";
import type { PlanData } from "@/lib/plan-data";
import type { BreakdownRow, Pace, ThingLeft, ToolKey, ToolState } from "@/lib/readiness";
import type { SendAheadDefaults, ShipByPlan, ShipmentStatus } from "@/lib/shipping";
import type { TemplateConfig, TemplateWords } from "@/lib/templates";
import type { LocalDate } from "@/lib/time";
import type { OutOfStep } from "./out-of-step";

// --- what to ask for ------------------------------------------------------------------------------

/**
 * The parts of a plan view that are not always needed. The hub's own facts (the plan, things
 * left, the ten tiles, who's coming in one line) always come; ask for the rest by name:
 *
 *   "schedule"   the timeline by day, with gaps and conflicts            (Schedule; pure)
 *   "people"     the arrivals board, who's coming, travel, beds, diets   (Who's coming; pure)
 *   "money"      totals, by category and person, settling up             (Money; pure)
 *   "booking"    for Flights, Stay, Car, Rides and Food: what to search for, the provider
 *                buttons, each booking's book-by dates, and what to do next    (reads the airport table)
 *   "sendAhead"  each send-ahead with its dates, its status and its tracking   (Send ahead; pure)
 *   "sharePage"  the page's state, its links, and exactly what visitors hold   (Share page; pure)
 *   "headsUp"    this plan's Heads up notes   (the only part that waits on outside sources;
 *                it never fails the view: see PlanHeadsUpPart)
 */
export const PLAN_VIEW_PARTS = ["schedule", "people", "money", "booking", "sendAhead", "sharePage", "headsUp"] as const;
export type PlanViewPart = (typeof PLAN_VIEW_PARTS)[number];

export type PlanViewOptions<P extends PlanViewPart = never> = {
  /** The request's time: `await requestNow()` in a page, `new Date()` in an action, a fixed date in a test. */
  now: Date;
  /** The parts to work out besides the hub's own. Left out: the hub alone, which touches no network. */
  include?: readonly P[];
};

/** What loadPlanView needs to know about the person looking. A SessionUser fits. */
export type PlanViewer = Pick<SessionUser, "id" | "home" | "homeAirportIata" | "units" | "timeStyle" | "militaryStyle">;

// --- the hub: always there ------------------------------------------------------------------------

/** The plan in the few facts every screen's heading needs. */
export type PlanSummary = {
  id: string;
  title: string;
  template: PlanTemplate;
  workMode: WorkMode | null;
  /** True for the example every account starts with. Label it "Example" and offer to remove it. */
  isExample: boolean;
  /** The main place, or null while she has not decided. */
  destination: PlaceRef | null;
  /** "Orlando, Florida" inside the United States, "Lisbon, Portugal" elsewhere. Null with no destination. */
  placeText: string | null;
  /** Local dates at the plan's place. Both null for a plan without dates. */
  startDate: LocalDate | null;
  endDate: LocalDate | null;
  /** "Dec 19–27" (en dash). Null without dates. */
  datesText: string | null;
  /** The zone its dates are read in. */
  tz: string;
  /** Derived from the dates at `now`: "draft" (no dates), "upcoming", "in_progress", "past", "archived". */
  status: PlanStatus;
  /** "Coming up", "Happening now", "Draft", "Finished", "Archived". */
  statusLabel: string;
  /** Whole days until its first day: 23, 0 on the day, negative once begun. Null without dates. */
  daysToGo: number | null;
  /** "23 days to go", "Tomorrow", "Today", "Happening now", "Finished", "No dates yet". */
  countdown: string;
  /** How many people the plan is for: the larger of the count given at creation and the people added. */
  people: number;
  currency: string;
  /** `/plans/<id>`: the hub's own address. */
  href: string;
};

/**
 * "Things left" for one plan (DESIGN.md section 1; never a percentage as a headline).
 *
 * `items` is every thing that is not settled, each a plain sentence with its own button, in the
 * order to show them: what she can do now first (most worth doing first), then the things that
 * are only waiting (a box on its way, an order window not open yet).
 */
export type ThingsLeft = {
  /**
   * "9 things left", "1 thing left", or "All set" when nothing is left. It counts every item,
   * the waiting ones included: the same number as the hollow stars of `figure`.
   */
  headline: string;
  /** `items.length`. */
  count: number;
  /** How many of them she can act on today (the ones with `waiting: false`). */
  needsYouNow: number;
  items: ThingLeft[];
  /**
   * The one thing to do next: the ringed star, the card that says "needs you". It is
   * `items[0]` whenever anything needs her. Null when nothing does.
   */
  next: ThingLeft | null;
};

/** The quiet progress ring. Never show `score` as a headline or beside the word "ready". */
export type PlanProgress = {
  /** 0 to 100. The example plan is 68. */
  score: number;
  pace: Pace;
  /** "On track", "Needs attention", "At risk", "Ready". */
  paceLabel: string;
  /** The sentence of whatever set the pace when it is not on track: "Find the minivan." */
  paceReason: string | null;
  /** One row per thing that counts, the most to gain first: for a "why this number" sheet. */
  breakdown: BreakdownRow[];
};

/**
 * One of the ten tools as its tile shows it: `label` ("Car"), `state` ("Needs you"), `note`
 * (a quieter second fragment, or null), `tone` (which mark to draw) and `href`.
 */
export type PlanTool = ToolState & {
  /** The booking kind behind Flights, Stay, Car, Rides, Food and Send ahead. Null for the other four. */
  kind: BookingKind | null;
  /** The first thing left in this tool, when there is one: its sentence, the date that matters and its button. */
  thing: ThingLeft | null;
  /** True for the one tool that holds `thingsLeft.next`: it carries the ringed star and the words "needs you". */
  isNext: boolean;
  /**
   * For a booking tool with something still to arrange: when to do it by and why, from the
   * booking rules (`line`: "Book by Dec 5 (holiday week)"; `reason`: the sentence for a "why";
   * `level`: how loudly to say it today). It is about the booking `thing` names, or about the
   * kind when nothing is on record yet. Null when the tool has nothing to book.
   */
  actBy: ActByDates | null;
};

/** Who's coming in one line, for the hub. The full picture is the "people" part. */
export type WhosComingBrief = {
  /** "9 guests · 7 coming · 2 no reply · 4 with a ride to settle". */
  line: string;
  /** Everyone on the list. */
  total: number;
  /** Said yes. */
  coming: number;
  /** No answer yet. */
  noReply: number;
  notComing: number;
  /** Everyone who has not said no: the number beds, seats and food are planned for. */
  expected: number;
  /** Arriving, asked for a ride, and nothing is arranged. */
  needRide: number;
  /** Arriving with a ride that is planned but not settled yet: no driver named, or not reserved. */
  rideNotSettled: number;
};

export type PlanHub = {
  /** The moment everything in this view was worked out for. */
  now: Date;
  /** Today at the plan's place. */
  today: LocalDate;
  plan: PlanSummary;
  /**
   * The words this kind of plan uses: `words.people` ("guests"), `words.party` ("household"),
   * `words.timeline` ("Schedule" or "Agenda"), `words.tools.page` ("Share page") …
   */
  words: TemplateWords;
  /** Everything else the plan's template decides (money defaults, site defaults, seeded tasks). */
  template: TemplateConfig;
  /**
   * The holiday period the plan's dates touch, or null. One answer for the whole app: the
   * book-by dates, "things left" and Heads up all go by it.
   */
  holiday: HolidayPeriod | null;
  thingsLeft: ThingsLeft;
  progress: PlanProgress;
  /** The ten tiles in order: Flights, Stay, Car, Rides, Food, Send ahead, Who's coming, Schedule, Money, Share page. */
  tools: PlanTool[];
  /**
   * The plan's constellation, read by thing: pass `figure.stars` to layoutConstellation() with
   * `seedFromId(plan.id)`. Its hollow stars are `thingsLeft.items`, its ringed star is
   * `thingsLeft.next`; do not build another from the same data.
   */
  figure: ThingStars;
  whosComing: WhosComingBrief;
  /**
   * What is booked for days, or a place, the plan no longer has (after its dates or its place
   * were moved). Each is also one of `thingsLeft.items`, first in the list, and its tool's
   * tile shows no tick until the booking and the plan agree again. Empty almost always.
   */
  outOfStep: OutOfStep[];
  /**
   * The plan's rows, for a form that needs one (a booking to edit, the list of people).
   * The ORGANIZER's eyes only: it holds guest tokens, emails, phone numbers, private notes,
   * confirmation codes and prices. Never pass it to a share page or to a client component
   * whole; a share page holds `sharePage.asGuest` / `sharePage.asAnyone` and nothing else.
   */
  data: PlanData;
};

// --- "schedule" -----------------------------------------------------------------------------------

export type PlanSchedule = {
  /** Every day that has something on it, oldest first, plus the plan's own empty days so a day strip has no holes. */
  days: TimelineDay[];
  /** The same items as one flat list, in order. */
  timeline: TimelineItem[];
  /** Gaps and conflicts, most serious first: each a sentence and what to do. Show them inline on `date`. */
  conflicts: Conflict[];
  /** The next few things from `now`, soonest first (at most three). */
  comingUp: TimelineItem[];
};

// --- "people" -------------------------------------------------------------------------------------

export type PlanPeople = {
  /** Counts by reply and by household. `whosComing.line` is the same line as the hub's. */
  whosComing: WhosComing;
  /** The arrivals board, both directions, by day and airport, with pickup runs. */
  board: ArrivalsBoard;
  /** One row per person: reply, way there, bed, way home. */
  travel: TravelStatus;
  /** Where each person sleeps each night, and the nights nobody has arranged. */
  sleeping: SleepingPlan;
  /** Dietary and access needs among everyone expected. */
  dietary: DietaryRollup;
  /** On the day people travel: who is here and who is next. */
  whereabouts: Whereabouts;
  /**
   * Each household's own link to the share page, to copy into a text: `/hartley-christmas/g/<token>`.
   * Null when the plan has no page. The token is the permission: show the link only to the organizer.
   */
  householdLinks: { partyId: string; name: string; path: string }[] | null;
};

// --- "money" --------------------------------------------------------------------------------------

export type PlanMoney = {
  /** Totals, by category, by person and by day. `summary.line` is the Money tile's line. */
  summary: MoneySummary;
  /** The payments that settle the plan: by household for a family get-together, by person otherwise. */
  settleUp: SettleUpPlan;
  /**
   * The same for every currency the plan's shared costs and recorded payments use, the plan's
   * own first (so `settleUps[0]` is `settleUp`). There is no conversion: each currency settles
   * by itself.
   */
  settleUps: SettleUpPlan[];
  /**
   * Those currencies' balances, in the same order: who is owed and who owes, the shared costs
   * that could not be counted because nobody is down as having paid (`unassigned`), and the
   * splits that had to be repaired (`problems`).
   */
  balances: Balances[];
};

// --- "booking" ------------------------------------------------------------------------------------

/** A search the app proposes, with its provider buttons ready. */
export type ProposalWithLinks<K extends SearchKind = SearchKind> = Extract<Proposal, { kind: K }> & {
  /**
   * The provider buttons in the order to show them (the first three, then "More"). Each says
   * where it goes ("See cars on Kayak") and lists what it could not prefill. Safe to send to a
   * household: a link carries the search, never a name, a code or a price.
   */
  links: HandoffLink[];
};

/** One booking on record, as its tool lists it. */
export type ToolBooking = {
  bookingId: string;
  title: string;
  /** "Needs you", "Planned", "Still looking", "Booked", "Done", "Canceled", "Not needed". */
  statusLabel: string;
  /** True once a confirmation is on record (booked or done). */
  settled: boolean;
  /** When to do it by, and why. `level` is "none" once it is settled. */
  actBy: ActByDates;
  /** The provider buttons for this booking's own search. Empty once it is settled. */
  links: HandoffLink[];
  /**
   * This booking's own search, as lines to show and change: what the plan would propose, with
   * everything the booking already says laid over it (`links` are built from it). Its `key` is
   * the key of the proposal it grew from ("flight:from:SEA", "car:main"). Null once it is settled.
   */
  search: Proposal | null;
};

export type BookingTool<K extends SearchKind = SearchKind> = {
  kind: K;
  /** The tool it belongs to: "flights", "stay", "car", "rides", "food". */
  tool: ToolKey;
  /** What to search for, filled in from the plan: open ones first, then the ones already covered. Never empty. */
  proposals: ProposalWithLinks<K>[];
  /** The bookings of this kind that count (not canceled, not "not needed"), by time. */
  bookings: ToolBooking[];
  /** When this kind is best booked by on this plan, when nothing is on record yet. */
  actBy: ActByDates;
};

export type PlanBooking = {
  flight: BookingTool<"flight">;
  lodging: BookingTool<"lodging">;
  car: BookingTool<"car">;
  ride: BookingTool<"ride">;
  meal: BookingTool<"meal">;
  /**
   * What to offer next, already filled in (after a booking is saved, and on the hub): a ride
   * timed to each landing, the car after baggage claim, a stay on the flights' dates, food for
   * arrival night, the ship-by day, check-in reminders. Nothing here was suggested and taken
   * or waved away before.
   */
  nextSteps: NextStep[];
};

// --- "sendAhead" ----------------------------------------------------------------------------------

/** One thing being sent ahead (or home). */
export type SendAheadItem = {
  bookingId: string;
  title: string;
  /** "outbound": to the plan's place. "return": back home afterwards. */
  direction: "outbound" | "return";
  /**
   * The dates on record. These are THE dates: "things left", the Send ahead tile, the schedule
   * and Heads up all show these and no others.
   */
  shipByDate: LocalDate | null;
  targetDeliveryDate: LocalDate | null;
  /** The "cutting it close" date. Null when there is none later than `shipByDate`. */
  latestRiskyDate: LocalDate | null;
  /**
   * How those dates were worked out, re-run from what the shipment has on record: the headline
   * ("Ship by Thu, Dec 10 so it arrives Mon, Dec 21"), each step as a sentence, the things to
   * know, the fee, a faster service once the day has passed. Null when the shipment does not
   * say enough yet (`status.action` then says what to finish).
   */
  plan: ShipByPlan | null;
  /**
   * False when re-running the arithmetic gives different dates from the ones on record
   * (something about the shipment changed after it was planned). Show `plan` as the
   * explanation only while this is true; when it is false, offer to work the dates out again
   * and keep showing the dates on record until she does.
   */
  planAgrees: boolean;
  /** Where it stands in plain words, the next nudge and its one button, and the status track. */
  status: ShipmentStatus;
  /** "Ship by Dec 10", with the reason and today's level. */
  actBy: ActByDates;
  /** One entry per box or bag that has a tracking number the app can link to. */
  tracking: { parcel: number; number: string; url: string; label: string }[];
};

export type PlanSendAhead = {
  /** Everything being sent that counts (not canceled), soonest ship-by first. */
  items: SendAheadItem[];
  /**
   * The starting answers for a new send-ahead, read from the plan's stay: where it is going,
   * the day she arrives, the property's name and what it said about packages. Null when no
   * stay is on record yet.
   */
  defaults: SendAheadDefaults | null;
  /** The stay those defaults came from. */
  stayBookingId: string | null;
};

// --- "sharePage" ----------------------------------------------------------------------------------

/** The share page as its organizer manages it. Null (the whole part) when the plan has no page row. */
export type PlanSharePage = {
  slug: string;
  /** `/hartley-christmas`: the page's address on this site. */
  path: string;
  status: SiteStatus;
  /** "Live", "Draft", "Taken down": the Share page tile's line. */
  statusLabel: string;
  /** True when anyone with the address can open it right now. */
  isLive: boolean;
  title: string;
  access: SiteAccess;
  /** True when a passcode is set. The passcode itself is never held anywhere. */
  hasPasscode: boolean;
  repliesOpen: boolean;
  replyDeadline: LocalDate | null;
  /** How many times the page has been opened. For the organizer only. */
  viewCount: number;
  /** The day it comes down by itself, when one is set. */
  unpublishOn: LocalDate | null;
  /** How many people the page counts, and how they replied: the same people as `whosComing`. */
  counts: { people: number; yes: number; maybe: number; no: number; noReply: number };
  /** Each household's own link: `/hartley-christmas/g/<token>`. For the organizer to copy; never shown to guests. */
  householdLinks: { partyId: string; name: string; path: string }[];
  /**
   * Exactly what a guest holds (someone who opened a personal link or entered the passcode),
   * for a preview. Built by toPublicPlanData(): no confirmation codes, prices, emails, phone
   * numbers of people, private notes or access notes. This, never `data`, goes to a preview.
   */
  asGuest: PublicPlanData;
  /** Exactly what anyone with only the address holds: no names, no arrivals, no contact phone numbers. */
  asAnyone: PublicPlanData;
};

// --- "headsUp" ------------------------------------------------------------------------------------

/**
 * This plan's Heads up notes. It always comes back, whatever the weather, airport and news
 * sources do:
 *  - a source that is down or slow simply has no say, and is named in `unavailable` (say so on
 *    the screen: never let an empty list read as "no delays");
 *  - if the whole thing fails, `failed` is true, the lists are empty and `allClear` is null:
 *    show "Heads up is not available right now", not "All clear".
 *
 * `top` is the hub's three; `items` is everything open for this plan, ranked.
 */
export type PlanHeadsUpPart = PlanHeadsUp & {
  /** True when Heads up could not be worked out at all. */
  failed: boolean;
};

// --- the whole view -------------------------------------------------------------------------------

/** What each part holds when it was asked for. */
export type PlanViewParts = {
  schedule: PlanSchedule;
  people: PlanPeople;
  money: PlanMoney;
  booking: PlanBooking;
  sendAhead: PlanSendAhead;
  /** Null when the plan has no page yet. */
  sharePage: PlanSharePage | null;
  headsUp: PlanHeadsUpPart;
};

/**
 * Everything loadPlanView() returns. `P` is the set of parts that were asked for: those are
 * there with their real types, and every part not asked for is `null`, so a screen cannot read
 * a part it forgot to include.
 *
 *   PlanView                          // the hub alone
 *   PlanView<"schedule" | "headsUp">  // the hub, the schedule and this plan's Heads up
 */
export type PlanView<P extends PlanViewPart = never> = PlanHub & {
  [K in PlanViewPart]: K extends P ? PlanViewParts[K] : null;
};

// What a heads-up rule takes and what it gives back.
//
// A rule is a small pure function: plain facts about one plan in, zero or more RuleItems out.
// It decides whether something is worth saying now (its window, product spec 10.3), how much it
// matters, and the words. It does not rank, cap, or remember: ../briefing does that.
//
//   const facts = planFacts(planData, { now });      // ./context: the plan, read once
//   holidayTravelRule(facts)                         // -> RuleItem[]
//   weatherRule(facts, signals)                      // rules about live data also take the signals
//
// Every rule takes `PlanFacts` (or the few fields of it that it names in its own input type, so
// a test can hand-build just those).

import type { Booking, Plan } from "@/db/schema";
import type { UnitSystem, ZonedInstant } from "@/lib/domain";
import type { ActByDates } from "@/lib/booking";
import type { HolidayPeriod } from "@/lib/booking";
import type { Conflict, TimelineItem } from "@/lib/itinerary";
import type { ArrivalsBoard } from "@/lib/people";
import type { Wording } from "@/lib/people/text";
import type { PlanData } from "@/lib/plan-data";
import type { Readiness, ToolKey } from "@/lib/readiness";
import type { ShipmentStatus } from "@/lib/shipping";
import type { ShipByPlan } from "@/lib/shipping";
import type { ShipmentDetails } from "@/lib/domain";
import type { LocalDate } from "@/lib/time";
import type {
  AirportLookup,
  BriefingAction,
  BriefingAffects,
  BriefingCategory,
  BriefingConfidence,
  BriefingSeverity,
  BriefingSource,
  RuleId,
} from "../briefing-types";

// --- what a rule returns ------------------------------------------------------------------------

/**
 * The value band of an item. `rank` only ever goes up as things get worse (a deadline crossed,
 * a delay band rising, an advisory level increasing), which is what brings a dismissed item
 * back. `label` says what the band is, for whoever reads the stored row.
 */
export type RuleBucket = { rank: number; label: string };

/** How directly an item touches the plan (product spec 10.6): a recorded booking or timed item, a place of the plan, or the wider region. */
export type Directness = "booking" | "place" | "region";

/** One thing a rule wants to say. ../briefing turns it into a BriefingItem. */
export type RuleItem = {
  ruleId: RuleId;
  /**
   * The fact it is about, unique within the plan: "car:<bookingId>", "road:2026-12-23",
   * "airport:MCO". Two rules that give the same subject are talking about the same fact, and
   * only the more serious one is shown. It is also what makes the item's key stable, so never
   * put a value that changes (a delay in minutes, a severity) in it: that goes in `bucket`.
   */
  subject: string;
  category: BriefingCategory;
  severity: BriefingSeverity;
  bucket: RuleBucket;
  /** One sentence, at most 110 characters. */
  headline: string;
  detail?: string | null;
  /** "For AS 1054, leaving SEA at 10:25 AM". Left out: "For <the plan's name>". */
  why?: string;
  /** For "Why am I seeing this?": the rule in plain words. */
  explain: string;
  affects?: BriefingAffects;
  /** The moment the thing it affects happens or is due. Decides nearness in the ranking. Null: nothing dated. */
  when: Date | string | null;
  directness: Directness;
  confidence: BriefingConfidence;
  /** The confidence factor of product spec 10.6 when it is not the usual one for `confidence`. */
  confidenceFactor?: number;
  action?: BriefingAction | null;
  source: BriefingSource;
  /** False keeps it to the Heads up page. Default true. */
  showOnHome?: boolean;
  /** Subjects of other items in the same plan that this one makes redundant (an official alert over a forecast heads-up). */
  replaces?: string[];
};

// --- the plan, read once ------------------------------------------------------------------------

/** One recorded flight segment that still counts. */
export type FlightLeg = {
  bookingId: string;
  segmentIndex: number;
  /** The key of its TimelineItem. */
  timelineKey: string;
  /** "AS 1054". */
  designator: string;
  airlineIata: string;
  flightNumber: string;
  /** "Alaska Airlines", when the booking recorded it. */
  airlineName: string | null;
  originIata: string;
  destinationIata: string;
  /** Take-off, in the origin airport's zone. */
  departs: ZonedInstant;
  /** Landing, in the destination airport's zone. */
  arrives: ZonedInstant;
  /** The local date it leaves on, at the origin. */
  departDate: LocalDate;
  /** The local date it lands on, at the destination. */
  arriveDate: LocalDate;
  /** Who is on it (may be empty when nobody was ticked). */
  personIds: string[];
  /** "there": on the way to the plan's place. "home": on the way back. Null when it cannot be told. */
  way: "there" | "home" | null;
  /** True when it follows another flight of the same booking through the origin airport (a change of planes). */
  isConnection: boolean;
  /** True when it leaves one country and lands in another. Null when either airport is unknown. */
  international: boolean | null;
  /** True once the booking has a confirmation. Planned flights are not watched for delays. */
  booked: boolean;
};

/** A day people are on the move, or (for `leg: "stay"`) a day at the plan's place. */
export type TravelDay = {
  /** The local date, at the place the day's travel starts from. */
  date: LocalDate;
  mode: "fly" | "drive";
  /** "there": on the way to the plan's place. "home": on the way back. "stay": a day in the middle, at the place itself. */
  leg: "there" | "home" | "stay";
  /** Where the day's travel starts: an airport code for a flying day. */
  airport: string | null;
  /** The country the day's travel starts in, when known. The holiday rules only speak for the United States. */
  countryCode: string | null;
  /** True when the place is in the United States (by country code, else by time zone). */
  inUnitedStates: boolean;
  /** The flights that leave that day (flying days only), earliest first. */
  flights: FlightLeg[];
  /** "your flights to Orlando", "the drive home", "Dana and Chris's drive". For after "For ". */
  what: string;
  personIds: string[];
  /** The earliest departure that day, when a time is known. */
  firstDeparture: ZonedInstant | null;
};

/** A shipment that counts, with where it stands today. */
export type ShipmentFacts = {
  booking: Booking;
  details: ShipmentDetails;
  /** The plain status line, the next nudge and its button (shipmentStatus). */
  status: ShipmentStatus;
  /** The ship-by arithmetic, when the shipment has enough on record to work it out and has not shipped yet. */
  shipBy: ShipByPlan | null;
  /**
   * The day that counts as today for this shipment: today where it ships from while it has not
   * gone (home for a box going out), today at the plan's place otherwise. The Send ahead screen
   * and "things left" read the same day.
   */
  today: LocalDate;
};

/**
 * Everything the rules read about one plan, worked out once from its PlanData and `now` by
 * planFacts() in ./context. Plain data: a test can build one by hand, or call planFacts() on a
 * hand-built PlanData.
 */
export type PlanFacts = {
  now: Date;
  /** Today at the plan's place. */
  today: LocalDate;
  data: PlanData;
  plan: Plan;
  /**
   * Where the plan is in time: "draft" (no dates), "upcoming", "during" (today is one of its
   * days), "after" (ended), "archived".
   */
  phase: "draft" | "upcoming" | "during" | "after" | "archived";
  /** Days from today until the first day: 23, 0 on the day, negative once begun. Null without dates. */
  daysToStart: number | null;
  /** Days since the last day: 1 the day after. Zero or negative until then. Null without dates. */
  daysAfterEnd: number | null;
  /** The whole schedule (deriveItinerary). */
  timeline: TimelineItem[];
  /** Gaps and conflicts in it (detectConflicts). */
  conflicts: Conflict[];
  /** Things left, with their sentences and buttons (computeReadiness). */
  readiness: Readiness;
  /** The arrivals board (resolveArrivals). */
  board: ArrivalsBoard;
  /** Act-by dates for each booking that counts, by booking id (actByFor). */
  actBy: Map<string, ActByDates>;
  /** Send-ahead bookings that count. */
  shipments: ShipmentFacts[];
  /** Recorded flight segments, earliest first. */
  flights: FlightLeg[];
  /** The days people are on the move, plus the days at the plan's place, oldest first. */
  travelDays: TravelDay[];
  /** The holiday period the plan's dates touch, if any. */
  holiday: HolidayPeriod | null;
  /** How times are written in sentences. */
  wording: Wording;
  /** The viewer's units, which the weather signals come in. */
  units: UnitSystem;
  airports: AirportLookup;
};

// --- helpers every rule uses --------------------------------------------------------------------

const TOOL_PATHS: Record<ToolKey | "hub", string> = {
  flights: "/flights",
  stay: "/stay",
  car: "/car",
  rides: "/rides",
  food: "/food",
  "send-ahead": "/send-ahead",
  people: "/people",
  schedule: "/schedule",
  money: "/money",
  page: "/page",
  hub: "",
};

/** The address of one of a plan's screens: planHref(plan.id, "car") is "/plans/<id>/car"; "hub" is the plan itself. */
export function planHref(planId: string, tool: ToolKey | "hub" = "hub"): string {
  return `/plans/${planId}${TOOL_PATHS[tool]}`;
}

/** A button that stays inside the app. */
export function appAction(label: string, href: string): BriefingAction {
  return { label, href, external: false };
}

/** A button that opens another site. */
export function outsideAction(label: string, href: string): BriefingAction {
  return { label, href, external: true };
}

/** The source of anything worked out from the plan's own dates and bookings. */
export function planSource(now: Date): BriefingSource {
  return { name: "Your plan", url: null, asOf: now.toISOString(), stale: false, credit: null };
}

/** The three levels as numbers: info 1, caution 2, alert 3. Handy as a bucket rank. */
export const SEVERITY_RANK: Record<BriefingSeverity, number> = { info: 1, caution: 2, alert: 3 };

/** One level down: alert to caution, caution to info. Info stays info. */
export function oneLevelDown(severity: BriefingSeverity): BriefingSeverity {
  return severity === "alert" ? "caution" : "info";
}

/** The more serious of two levels. */
export function moreSerious(a: BriefingSeverity, b: BriefingSeverity): BriefingSeverity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

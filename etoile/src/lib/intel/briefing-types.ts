// Heads up: the shapes of the list and of what goes into it.
//
// People see "Heads up": a short, calm, ranked list of things worth knowing or doing about
// their plans. Internally it is the "briefing" of product spec section 10; that word is never
// shown. Pure types and a few fixed words: safe to import anywhere, client components included.
//
//   buildBriefing(inputs)            ./briefing   pure: plan data and signals in, the list out
//   gatherBriefing(user, plans, …)   ./gather     fetches the signals, then calls buildBriefing
//   loadHomeHeadsUp(user) …          @/features/heads-up/queries   what a page calls
//
// Items are worked out fresh on every read. The only thing stored is what the person did with
// one (done, dismissed) and the value band it was in at the time: the briefing_states table.

import type { BriefingState, UnitSystem, ZonedInstant } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import type { MilitaryStyle, TimeStyle } from "@/lib/time/clock";
import type { LocalDate } from "@/lib/time/dates";
import type {
  AirportStatusSignal,
  ForecastSignal,
  HolidaysSignal,
  NewsSignal,
  SourceResult,
  TravelAdvisorySignal,
  TypicalWeatherSignal,
  WeatherAlertsSignal,
} from "./signals";

// --- the three levels, the kinds, the groups --------------------------------------------------

/**
 * How much an item matters. Three calm levels, never an alarm:
 *  - "alert": serious and close. Shown first everywhere.
 *  - "caution": wants a look or a decision.
 *  - "info": worth knowing; nothing to do.
 * Show the level with its word (SEVERITY_WORDS) and a shape, never by colour alone.
 */
export const BRIEFING_SEVERITIES = ["alert", "caution", "info"] as const;
export type BriefingSeverity = (typeof BRIEFING_SEVERITIES)[number];

/** The word people see for each level. */
export const SEVERITY_WORDS: Record<BriefingSeverity, string> = {
  alert: "Important",
  caution: "Worth a look",
  info: "Good to know",
};

/** What an item is about. "Mute this kind for this plan" works on these. */
export const BRIEFING_CATEGORIES = [
  "weather", "airport", "roads", "holiday", "advisory", "news", "deadline", "shipping", "people", "conflict",
] as const;
export type BriefingCategory = (typeof BRIEFING_CATEGORIES)[number];

/** The word people see for each kind, as a small label on an item or in "Mute …". */
export const CATEGORY_WORDS: Record<BriefingCategory, string> = {
  weather: "Weather",
  airport: "Airports",
  roads: "Roads",
  holiday: "Holidays",
  advisory: "Travel advisories",
  news: "News",
  deadline: "Bookings and to-dos",
  shipping: "Send ahead",
  people: "Who's coming",
  conflict: "Schedule",
};

/** Where an item's facts come from, which decides how far to trust it. */
export type BriefingConfidence = "official" | "forecast" | "rule" | "news" | "plan";

/** The three groups the list is shown in, in this order. */
export const BRIEFING_SECTIONS = ["needs_you", "good_to_know", "in_the_news"] as const;
export type BriefingSectionKey = (typeof BRIEFING_SECTIONS)[number];

/** The heading of each group. */
export const SECTION_TITLES: Record<BriefingSectionKey, string> = {
  needs_you: "Needs you",
  good_to_know: "Good to know",
  in_the_news: "In the news",
};

/**
 * The rule that produced an item (product spec 10.5): W weather, A airports, H holidays and
 * roads, G travel advisories, N news, D deadlines, C schedule conflicts, P people. A few are
 * this app's own: "D0" is a plan's next thing when no dated rule has spoken about it yet, "C9"
 * is a schedule problem the spec's list does not number, and "D17" to
 * "D20" are the Send ahead notes (ship-by day coming, on its way, waiting at a pickup point, a
 * problem with the parcel). For "Why am I seeing this?" and for tests; never shown as it is.
 */
export type RuleId = `${"W" | "A" | "H" | "G" | "N" | "D" | "C" | "P"}${number}`;

// --- one item -----------------------------------------------------------------------------------

/** The one button an item may carry. */
export type BriefingAction = {
  /** The words on the button: "Find a minivan", "Track AS 1054 on FlightAware". */
  label: string;
  /** Where it goes: a path in the app ("/plans/<id>/car") or a full address on another site. */
  href: string;
  /** True when `href` leaves the app: open it in a new tab. */
  external: boolean;
};

/** Where an item's facts came from, and as of when. Always present: show it. */
export type BriefingSource = {
  /** "FAA", "National Weather Service", "Open-Meteo", "Your plan", "Holiday travel patterns". */
  name: string;
  /** Where a person can check for themselves, when there is such a place. */
  url: string | null;
  /** When the facts were read (an ISO instant). Show as "as of 2:05 PM" in the person's own zone. */
  asOf: string;
  /** True when the source could not be refreshed and this is its last good answer: say "as of" plainly. */
  stale: boolean;
  /** A line that must be shown, linked to `url`, wherever this item is ("Weather data by Open-Meteo.com"). Null for most. */
  credit: string | null;
  /**
   * True when `asOf` is the day a table inside the app was last revised (the holiday travel
   * patterns), not a moment something was read. Say "last revised Nov 26", never "checked":
   * nothing was checked today (finding P30). Left out means false.
   */
  revised?: boolean;
};

/** What an item is about, for linking it to the thing on screen. Every field is optional. */
export type BriefingAffects = {
  bookingId?: string;
  /** The key of a TimelineItem (deriveItinerary), to show the item beside it on the schedule. */
  timelineKey?: string;
  taskId?: string;
  personIds?: string[];
  /** The local day it is about, at the place it is about. */
  date?: LocalDate;
  /** The moment it is about, in the zone of the place where it happens. */
  at?: ZonedInstant;
  /** An airport code. */
  airport?: string;
  /** A place name. */
  place?: string;
};

/** One thing worth knowing or doing. Text fields are finished sentences: show them as they are. */
export type BriefingItem = {
  /**
   * Stable for the same fact from one read to the next, and unique in the list. Pass it back to
   * markHeadsUpDone / dismissHeadsUp. Not a secret, and not for showing.
   */
  key: string;
  planId: string;
  /** The plan it belongs to, by name: "Hartley Family Christmas". */
  planTitle: string;
  ruleId: RuleId;
  category: BriefingCategory;
  severity: BriefingSeverity;
  /**
   * The group it is listed in. "needs_you" is one item per plan: the plan's next thing, the
   * same one Home's sentence and the tab's badge count. Everything else is "good_to_know" (the
   * serious ones first) or "in_the_news".
   */
  section: BriefingSectionKey;
  /** One sentence, at most 110 characters: "Find the minivan." */
  headline: string;
  /** A second, quieter line when there is more to say: "Book by Dec 5. Holiday rentals sell out." */
  detail: string | null;
  /** Why the person is seeing it: "For Hartley Family Christmas", "For AS 1054, leaving SEA at 10:25 AM". */
  why: string;
  /** For "Why am I seeing this?": the rule in plain words and the data behind it. One or two sentences. */
  explain: string;
  affects: BriefingAffects;
  /** At most one button. Null when there is nothing to do. */
  action: BriefingAction | null;
  source: BriefingSource;
  confidence: BriefingConfidence;
  /** The rank it was sorted by (product spec 10.6). Higher is more pressing. Not for showing. */
  score: number;
  /** The moment the thing it affects happens or is due (an ISO instant), when there is one. */
  when: string | null;
  /**
   * The value band it is in now ("2:past the best day"). Stored with a done or dismissed mark,
   * so the item can come back if things get worse. Not for showing.
   */
  bucket: string;
  /**
   * "new" for every item in the list. In `Briefing.putAway`, what the person did with it:
   * "done" or "dismissed".
   */
  state: "new" | BriefingState;
  /** True when the person had put it away and it came back because it got worse. Worth a "Back again" note. */
  reopened: boolean;
  /** False for items that belong on the Heads up page only (an early weather outlook, ordinary headlines). */
  showOnHome: boolean;
  /**
   * True when the plan it belongs to is the made-up example ("Hartley Family Christmas"). An
   * example's notes are never hers (decision 1): they are never under "Needs you", never
   * counted, and left out of the list altogether once she has a plan of her own. A row that
   * does show one names the trip (`planTitle`) and says it is the example. buildBriefing always
   * sets it; left out (an item made elsewhere) means false.
   */
  example?: boolean;
  /**
   * True when it is about today: a flight, an airport, the weather, the roads or the schedule
   * of a plan that is under way or starts within a day, happening within the next day; or an
   * official weather alert that is in force now (or begins within a day) for a place of a plan
   * she has not begun yet (finding P19). These are listed first (finding D8): on the day she
   * flies, a delay at her airport stands above every chore, and a wind watch where she is
   * going stands above every booking still to make. A screen puts them under a "Today"
   * heading. Left out means false.
   */
  today?: boolean;
  /**
   * True when it is one of the plan's own things to do (a booking to make, a to-do, a box to
   * send) and not news from outside. A screen may fold these away on a travel day. Left out
   * means false.
   */
  chore?: boolean;
};

// --- the list -----------------------------------------------------------------------------------

export type BriefingSection = {
  key: BriefingSectionKey;
  /** "Needs you", "Good to know", "In the news". */
  title: string;
  /** Ranked, most pressing first. May be empty. */
  items: BriefingItem[];
  /** How many to show before a "Show all" control: 7 for "Needs you", otherwise all of them. */
  showFirst: number;
  /** True for groups the Heads up page shows folded to their headlines ("Good to know", "In the news"). */
  startsFolded: boolean;
};

/** The one calm line for when nothing needs the person. */
export type AllClear = {
  /** "All clear" */
  headline: string;
  /** "Nothing needs you right now." With no plans, or none with dates: what Heads up watches and how to switch it on (ALL_CLEAR_WORDS). */
  detail: string;
  /** What will be looked at next and when: "Next look: the forecast for your dates, from Fri, Dec 4." Null when nothing is coming. */
  next: { text: string; on: LocalDate; planId: string } | null;
};

/** The words of the all-clear line, in one place. */
export const ALL_CLEAR_WORDS = {
  headline: "All clear",
  /** There are plans with dates, and nothing in them needs the person. */
  nothing: "Nothing needs you right now.",
  /** There are no plans at all. */
  noPlans: "Heads up watches weather, airports, holidays and deadlines for your plans. Make a plan to switch it on.",
  /** There are plans, but none has dates yet. */
  noDates: "Heads up starts watching once a plan has dates.",
} as const;

/** The Heads up items of one plan, for its hub. */
export type PlanBriefing = {
  planId: string;
  planTitle: string;
  /** Every open item of this plan, ranked, most pressing first. */
  items: BriefingItem[];
  /** The top few for the plan's hub (at most PLAN_HUB_LIMIT). */
  top: BriefingItem[];
  /** While the plan is under way: "Today in Orlando: 78° / 61°, showers." Not an item; show it with Today. Null otherwise. */
  todayLine: { text: string; source: BriefingSource } | null;
  /** Set when nothing in this plan needs the person. */
  allClear: AllClear | null;
};

/** Everything buildBriefing returns. */
export type Briefing = {
  /** When the list was worked out (an ISO instant): "Updated 2:38 PM". */
  asOf: string;
  /** The whole list in the three groups people see, always all three and in order. For the Heads up page. */
  sections: BriefingSection[];
  /** For Home: the top few across every plan (at most HOME_LIMIT), most pressing first. */
  home: BriefingItem[];
  /** For each plan's hub, in the order the plans were given. Find one with `plans.find((p) => p.planId === id)`. */
  plans: PlanBriefing[];
  /** The single most pressing item when a plan is under way or starts within a day, to show above "Now". Null otherwise. */
  mostUrgent: BriefingItem | null;
  /** Items the person marked done or dismissed that are still true. For an "undo" list; never shown among the open ones. */
  putAway: BriefingItem[];
  counts: {
    /** Open items in all three groups. */
    open: number;
    /**
     * Open items in "Needs you": one per plan of her own that has a next thing. The same number
     * as Home's sentence and the badge on the Heads up tab. The made-up example never counts.
     */
    needsYou: number;
  };
  /**
   * Set when "Needs you" is empty: show its one line instead of an empty group. When the only
   * plan is the made-up example this says there is nothing of hers to watch yet ("Make a plan
   * to switch it on"), and the example's notes, if any, are under "Good to know".
   */
  allClear: AllClear | null;
  /**
   * Sources that were asked and could not answer, in plain words ("Airport status", "Weather
   * alerts"). When this is not empty, say so: never let an empty list read as "no delays".
   */
  unavailable: string[];
  /** Credit lines to show, each linked to its address, wherever the list is shown (Open-Meteo requires one). */
  credits: { text: string; url: string }[];
  /**
   * What was read to make this list, and what was not, for the one honest line at the foot of
   * Heads up (decision 15): "Nothing in today's headlines names Orlando, your airports or your
   * airlines (BBC News, Skift and the CDC, read 8:02 PM)". buildBriefing always sets it; left
   * out (a list made elsewhere, or one that failed) means nothing can be said.
   */
  read?: BriefingRead;
};

/** What Heads up read, and when: facts only. The screen writes the sentence. */
export type BriefingRead = {
  /**
   * The headlines. Null when they were not read at all: no plan of hers is within a month, or
   * the news did not answer (then `Briefing.unavailable` says so).
   */
  headlines: {
    /** The publishers that answered, as people know them: "BBC News", "Skift", "CDC Travelers' Health". */
    publishers: string[];
    /** When they were read (an ISO instant). */
    at: string;
    /** How many headlines made it into the list. Zero is worth saying: nothing names her trip. */
    found: number;
    /** The places the headlines were searched for: each plan's destination, nearest trip first. */
    places: string[];
  } | null;
  /**
   * True when a plan of hers within a month has dates and a place, so headlines could be read
   * for it. False with `headlines` null means there is nothing close enough to read news for.
   */
  watchingNews: boolean;
  /**
   * Airport status (the FAA). "now": asked for these airports, because a flight of hers leaves
   * within a day. "later": she has a flight saved, further out. "no_flights": no flight is
   * saved, so there is nothing to ask about yet.
   */
  airports: { state: "now"; codes: string[]; at: string | null } | { state: "later" } | { state: "no_flights" };
};

/** How many items Home shows. */
export const HOME_LIMIT = 5;
/** How many items a plan's hub shows. */
export const PLAN_HUB_LIMIT = 3;
/** How many "Needs you" items the Heads up page shows before "Show all". */
export const NEEDS_YOU_FIRST = 7;
/** The most headlines "In the news" ever holds. */
export const NEWS_LIMIT = 3;

// --- what goes in -------------------------------------------------------------------------------

/** An airport's place on the map, for the rules that need one. `airportByIata` in @/lib/places gives exactly this shape. */
export type AirportInfo = {
  iata: string;
  name: string;
  city: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  lat: number;
  lon: number;
  /** IANA zone. */
  timeZone: string;
};

/** Looks an airport up by its three-letter code. Null or undefined when it is not known. */
export type AirportLookup = (iata: string) => AirportInfo | null | undefined;

/** A signal that was fetched for one place of a plan, with the place it is for. */
export type PlaceSignal<T> = {
  /** Which place: the same key the need was asked under (see signalNeeds). */
  key: string;
  /** The place as people call it: "Orlando", "DEN". */
  label: string;
  /** What the place is to the plan. */
  role: PlaceRole;
  /** The airport code, when the place is an airport. */
  airport: string | null;
  /** The place's own time zone. */
  tz: string;
  /** The local days the plan cares about at this place: its dates at the destination, the flight's day at an airport. */
  dates: { from: LocalDate; to: LocalDate };
  result: SourceResult<T>;
};

/** What a place is to a plan. */
export type PlaceRole = "destination" | "stop" | "departure_airport" | "connection_airport" | "arrival_airport";

/**
 * The live signals already fetched for one plan. Every field is optional, and a field left out
 * means "not asked" (too far out, nowhere to ask about). A result with `ok: false` means "asked,
 * and the source could not answer". Either way the rules say nothing about that signal: they
 * never show "no alerts" or "no delays" without a real answer.
 */
export type PlanSignals = {
  /** Daily forecasts, one per place asked about, in the viewer's units. */
  forecasts?: PlaceSignal<ForecastSignal>[];
  /** Usual weather at the destination for the plan's dates, for when the forecast cannot reach them yet. */
  typicalWeather?: SourceResult<TypicalWeatherSignal> | null;
  /** Official weather alerts, one per place asked about. */
  weatherAlerts?: PlaceSignal<WeatherAlertsSignal>[];
  /** FAA status for the plan's airports (one answer covers them all). */
  airportStatus?: SourceResult<AirportStatusSignal> | null;
  /** State Department advisories, one per country in the plan. */
  advisories?: { countryCode: string; result: SourceResult<TravelAdvisorySignal> }[];
  /** Public holidays, one per country in the plan, for dates that cover the plan. */
  holidays?: { countryCode: string; result: SourceResult<HolidaysSignal> }[];
  /** The current headlines (the raw list; the news rule picks the few that touch the plan). */
  news?: SourceResult<NewsSignal> | null;
};

/** One plan to work out Heads up for. */
export type BriefingPlanInput = {
  /** Everything about the plan (loadPlanData). */
  data: PlanData;
  /** The signals already fetched for it. Left out: the plan's own dates and the holiday rules still speak. */
  signals?: PlanSignals;
};

/** A row of briefing_states: what the person did with an item, and the band it was in then. */
export type BriefingStateInput = {
  itemKey: string;
  state: BriefingState;
  bucket: string;
};

/** How the person likes things written. All optional; the defaults are imperial units and "4:10 PM". */
export type BriefingViewer = {
  units?: UnitSystem;
  timeStyle?: TimeStyle;
  militaryStyle?: MilitaryStyle;
};

export type BriefingInputs = {
  /** The current time. Pass the request's `now`; tests pass a fixed date. */
  now: Date;
  /** The plans to cover. Archived plans and plans without dates produce nothing. */
  plans: readonly BriefingPlanInput[];
  /** The person's stored marks (rows of briefing_states). Mutes are stored there too: see muteKey(). */
  states?: readonly BriefingStateInput[];
  viewer?: BriefingViewer;
  /** Airport places, for flights (domestic or not, coordinates for sunset). Pass `airportByIata` on the server. */
  airports?: AirportLookup;
};

// --- stored marks -------------------------------------------------------------------------------

const MUTE_PREFIX = "mute:";

/**
 * The key a "mute this kind for this plan" mark is stored under in briefing_states (with state
 * "dismissed"). The schema has one table for what a person did with Heads up, so mutes live
 * there too, under a key no item can have.
 */
export function muteKey(planId: string, category: BriefingCategory): string {
  return `${MUTE_PREFIX}${planId}:${category}`;
}

/** Reads a stored key back as a mute, or null when it is an ordinary item's key. */
export function parseMuteKey(itemKey: string): { planId: string; category: BriefingCategory } | null {
  if (!itemKey.startsWith(MUTE_PREFIX)) return null;
  const [planId, category] = itemKey.slice(MUTE_PREFIX.length).split(":");
  if (!planId || !(BRIEFING_CATEGORIES as readonly string[]).includes(category)) return null;
  return { planId, category: category as BriefingCategory };
}

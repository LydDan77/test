// The shapes the booking flow passes around. Types only (and a few tiny pure helpers), so a
// client component may import this file.
//
//   FlowTarget   one thing to book: a booking row that is not settled yet, or a search the plan
//                proposes that has no row yet
//   RowSpec      one filled-in answer ("Pick up · Orlando airport (MCO)"), with the sheet that changes it
//   FieldSpec    one input, described as data, so a kind's questions need no component of their own
//   KindSpec     everything one kind (flight, lodging, car, ride, meal) adds to the shared flow

import type { Booking, Handoff, NewBooking } from "@/db/schema";
import type { PlanBooking, PlanHub } from "@/features/plans/view-types";
import type { ActByDates, HandoffLink, ParsedConfirmation, Proposal, SearchKind } from "@/lib/booking";
import type { BookingDetails, PlaceRef } from "@/lib/domain";
import type { ToolKey } from "@/lib/readiness";

/** The view every booking screen and action works from: any plan view that was asked for its "booking" part. */
export type BookingView = PlanHub & { booking: PlanBooking };

/** What a kind's spec is handed: the view, and how this person reads a time. */
export type FlowContext = {
  view: BookingView;
  /** "6:50 PM" (or "18:50" for someone who reads the 24-hour clock), at the place where it happens. */
  clock: (at: Date | string | number, tz: string) => string;
  /** The home airport on her account, or null while she has not chosen one. */
  homeAirportIata: string | null;
};

// --- icons ------------------------------------------------------------------------------------
// An icon is a function, and a function cannot cross from a server component to a client one.
// Specs name their icons; ./icons.ts (a client-safe module) turns a name into the component.

export const ICON_NAMES = [
  "map-pin", "calendar", "calendar-check", "calendar-clock", "car", "plane", "plane-takeoff", "plane-landing", "users", "armchair",
  "bed", "clock", "ticket", "wallet", "building", "baby", "sunset", "moon", "note", "utensils", "taxi", "home", "phone", "key", "luggage", "route", "shopping", "check",
  "chef", "gift", "bell",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

// --- fields -----------------------------------------------------------------------------------

/** What a form sends: every value a string, named as the field is. A repeated field is "legs.0.flight". */
export type FormValues = Record<string, string>;

type FieldCommon = {
  /** The form field's name. Inside a repeated group it becomes "<group>.<index>.<name>". */
  name: string;
  label: string;
  optional?: boolean;
  /** One quiet line under the field. */
  hint?: string;
  /** Sits beside the field after it (a date and its time) where there is room. */
  half?: boolean;
};

export type FieldSpec =
  | (FieldCommon & { type: "text" | "date" | "time" | "textarea"; placeholder?: string; /** Typed in capitals (a code, a flight number). */ upper?: boolean })
  | (FieldCommon & { type: "money"; currency: string })
  | (FieldCommon & { type: "stepper"; min: number; max: number; unit?: readonly [string, string] })
  | (FieldCommon & { type: "select"; options: readonly { value: string; label: string }[]; placeholder?: string })
  | (FieldCommon & { type: "choice"; options: readonly { value: string; title: string; sub?: string }[] })
  | (FieldCommon & { type: "segmented"; options: readonly { value: string; label: string }[] })
  /** Tick boxes, one per person. Sent as ids joined by commas. */
  | (FieldCommon & { type: "people"; people: readonly { id: string; name: string }[] })
  /** An airport or a place, looked up as it is typed. Sent as a PlaceRef in JSON, and what was typed in "<name>Text". */
  | (FieldCommon & { type: "airport" | "place"; placeholder?: string })
  /** One tick box. Sent as "on" when ticked. */
  | (FieldCommon & { type: "check"; sub?: string })
  /** A group that repeats: every flight of a booking. Its count is sent in "<name>.count". */
  | { type: "repeat"; name: string; itemLabel: string; addLabel: string; min: number; max: number; fields: readonly FieldSpec[] };

/** A form: its fields and what they start out holding. */
export type FormSpec = { fields: readonly FieldSpec[]; values: FormValues };

// --- rows -------------------------------------------------------------------------------------

/** One filled-in answer, as a <LookRow>. */
export type RowSpec = {
  key: string;
  icon: IconName;
  /** "Pick up" */
  label: string;
  /** "Orlando International Airport (MCO)" */
  value: string;
  sub?: string;
  /** Why the app chose it: "About 45 minutes after you land at 4:00 PM". */
  because?: string;
  becauseIcon?: IconName;
  /** The sheet that changes it: its question, and the fields already holding today's answer. */
  change?: { title: string; sub?: string } & FormSpec;
  /** Instead of a sheet: where Change goes (a booked row opens the booking's own screen). */
  href?: string;
  /** A value to copy rather than change: the confirmation code. */
  copy?: { label: string; value: string; mono?: boolean };
  /** True for a row that says a time `moments` also gives: the booking's own screen shows the moment instead. */
  moment?: boolean;
};

/** A time that stands on its own on a booking's screen: it is shown both ways, the 24-hour time beneath. */
export type Moment = {
  key: string;
  /** The instant, and the zone of the place where it happens. */
  at: string;
  tz: string;
  /** "Pick up", "AS 1054 · SEA to MCO". */
  title: string;
  /** "Sat, Dec 19 · Orlando International Airport (MCO)". */
  sub?: string;
};

// --- targets ----------------------------------------------------------------------------------

/** "b-<bookingId>", "p-<proposalKey>", or "new" (a booking recorded from nothing). */
export type TargetKey = string;

export const NEW_TARGET = "new";
export const bookingTarget = (bookingId: string): TargetKey => `b-${bookingId}`;
export const proposalTarget = (proposalKey: string): TargetKey => `p-${proposalKey}`;

/** One hand-off as the screen needs it. */
export type SellerVisit = {
  handoffId: string;
  provider: string;
  /** "Kayak" */
  name: string;
  /** What the link could not carry, each with the value to copy. */
  unfilled: { label: string; value: string }[];
};

/** One thing to book. */
export type FlowTarget = {
  key: TargetKey;
  /** The row, when there is one. Null for a search the plan proposes that nobody has touched. */
  booking: Booking | null;
  /** What to look for: the booking's own search, or the plan's proposal. */
  search: Proposal;
  /** The sellers, the best first. */
  links: HandoffLink[];
  status: "needed" | "planned" | "looking";
  /** "Needs you", "Planned", "Still looking". */
  statusLabel: string;
  /** "Your flights", "Flights for the Seattle Hartleys", "A car". */
  title: string;
  actBy: ActByDates;
  /** The seller she went to and has not said anything about yet (the newest such). */
  asking: SellerVisit | null;
  /** The seller she last said she was still looking on. */
  lookedAt: SellerVisit | null;
  /** True when the household said it is booking this itself. */
  theirOwn: boolean;
  handoffs: Handoff[];
};

/** A booking on record, settled. */
export type BookedItem = {
  booking: Booking;
  title: string;
  /** "Booked", "Done". */
  statusLabel: string;
};

/** A tool as the flow sees it. */
export type FlowModel<K extends SearchKind = SearchKind> = {
  kind: K;
  tool: ToolKey;
  /** What is still to book, in the order to show it. */
  open: FlowTarget[];
  /** What is booked, by time. */
  booked: BookedItem[];
  /** How many of the plan's things left belong to this tool (0 when the tool does not count on this plan). */
  left: number;
  /** True when booking the one open thing would settle the whole tool, and light its star. */
  lastOne: boolean;
};

// --- what a kind adds ---------------------------------------------------------------------------

/** What a kind's save form turns into. */
export type BookingDraft = {
  title: string;
  vendorName: string | null;
  /** Where it was booked, when the form says. The hand-off's seller is used otherwise. */
  provider?: string | null;
  confirmationCode: string | null;
  personIds: string[];
  price: { amount: number; currency: string } | null;
  /** Who paid, when the form asked: the cost under Money is theirs. Left out, the organizer. */
  paidByPersonId?: string | null;
  startsAt: Date | null;
  startTz: string | null;
  endsAt: Date | null;
  endTz: string | null;
  notes?: string | null;
  /** Unvalidated: the action passes it through parseBookingDetails(kind, …). */
  details: Record<string, unknown>;
};

export type DraftResult = { ok: true; draft: BookingDraft } | { ok: false; fieldErrors: Record<string, string> };

/**
 * A change to a search: what to lay over the booking. `details` is merged into what is there.
 * `homeAirportIata` is an airport she asked to have remembered as her own: it is saved on her
 * account, so her next trip starts from it.
 */
export type SearchPatch = { details?: Record<string, unknown>; personIds?: string[]; title?: string; homeAirportIata?: string };
export type PatchResult = { ok: true; patch: SearchPatch } | { ok: false; fieldErrors: Record<string, string> };

/**
 * One question to answer before a search can be shown at all, as one screen: its fields on
 * the page, answers offered as one tap, and one main button (finding D4: Flights opened on a
 * list of five "Change" pills and no button). Its answer is read by the kind's `change` as the
 * row `rowKey`.
 */
export type AskSpec = {
  rowKey: string;
  /** "Which airport are you flying from?" */
  title: string;
  lead: string;
  fields: readonly FieldSpec[];
  values: FormValues;
  /** Answers to take with one tap: the airports of the city she sets out from. */
  suggestions: { key: string; title: string; sub?: string; values: FormValues }[];
  /** The words over the suggestions: "Airports for Chicago". */
  suggestionsTitle?: string;
  /** A tick box sent as "remember": "Remember this as my home airport". */
  remember?: { label: string; sub?: string };
  /** The one button: "Next: the search". */
  button: string;
};

/** What a read confirmation fills in. */
export type ReadResult = {
  values: FormValues;
  /** The fields to mark "Check this". */
  unsure: string[];
  /** What could not be found, each a sentence. */
  notes: string[];
};

/**
 * Everything one kind adds to the shared flow. See ./index.ts for how a tool's page uses it,
 * and ./kinds/car.ts for the shortest whole example.
 */
export type KindSpec<K extends SearchKind = SearchKind> = {
  kind: K;
  /** The name in the flow's bar: "Rental car". */
  toolName: string;
  /** The first step's name: "Your trip", "Who's flying". The last is always "Save it". */
  firstStep: string;
  /** The middle step's name when it is not "Search": Food's "Where from". */
  searchStep?: string;
  /** "the car’s star", for the after-card. */
  star: string;
  /** How the thing is called in a sentence: "minivan", "flights". Singular or plural says which verb. */
  noun: (subject: { search?: Proposal | null; booking?: Booking | null }) => { word: string; plural: boolean };
  /** False while the search lacks what a seller cannot do without (a place, a date). The flow then stays on its first step. */
  ready: (target: FlowTarget, ctx: FlowContext) => boolean;
  /** The question of the search step and the sentence under it. */
  question: (target: FlowTarget, ctx: FlowContext) => { title: string; lead: string };
  /**
   * The one thing to ask first, while the search lacks what it cannot do without (Flights: the
   * airport she flies from). Null once there is nothing to ask: the search step follows.
   */
  ask?: (target: FlowTarget, ctx: FlowContext) => AskSpec | null;
  /** "Here's what we'll look for": the search as rows, each with its reason and its Change sheet. */
  rows: (target: FlowTarget, ctx: FlowContext) => RowSpec[];
  /** One sentence of reassurance where it helps (sunset before the drive). */
  assure?: (target: FlowTarget, ctx: FlowContext) => { icon: IconName; text: string } | null;
  /**
   * What the search could not work out and what is worth knowing first, when the kind shows
   * fewer of the plan's own notes than all of them (Food's sellers each say their own ordering
   * window). Left out: everything in `search.missing` and `search.notes`.
   */
  notes?: (target: FlowTarget, ctx: FlowContext) => string[];
  /**
   * The when-to-book sentence under the rows, when the kind has its own words for it ("Ordering
   * opens Mon, Dec 14. We'll remind you in Heads up."). Null for none; left out, the plan's
   * book-by line.
   */
  bookBy?: (target: FlowTarget, ctx: FlowContext) => string | null;
  /**
   * The sentence under the sellers, when "The search opens already filled in. Just pick a … and
   * book it there." does not fit the kind (a food order: no site takes an address in a link).
   * `allFilled` is true when no seller's link left anything to type in.
   */
  sellersLine?: (target: FlowTarget, ctx: FlowContext, allFilled: boolean) => string;
  /**
   * The question asked when she comes back from a seller, when "Did you book it?" does not fit
   * the kind: "Did you order it?" and its first answer.
   */
  asked?: { title: string; yes: string; yesSub: string };
  /**
   * The way out under the sellers, when "Already booked it? Paste your confirmation" does not
   * fit this search (a stay with family has no confirmation to paste). `type` opens the save
   * step on its form rather than on the paste field.
   */
  pasteOut?: (target: FlowTarget, ctx: FlowContext) => { title: string; text: string; label: string; type?: boolean } | null;
  /**
   * How a booking on record is spoken of, when "Your … is booked." and "Booked" do not fit it
   * (a night someone is cooking: "Dinner is sorted.", "Sorted"). `noCode` leaves the
   * confirmation code off its own screen: it never had one.
   */
  onRecord?: (booking: Booking, ctx: FlowContext) => { said?: string; status?: string; noCode?: boolean } | null;
  /** Reads a Change sheet's answer for one row. */
  change: (rowKey: string, values: FormValues, target: FlowTarget, ctx: FlowContext) => PatchResult;
  /**
   * Who could book this themselves, said for the middle of a sentence ("the Seattle Hartleys"),
   * or null when it is the organizer's own to book. With a name, the search step offers "They'll
   * book their own" and a link to send them.
   */
  theirOwn?: (target: FlowTarget, ctx: FlowContext) => string | null;
  /** The title of the list when a tool has several things to book: "Who are we booking flights for?" */
  choose?: (model: FlowModel, ctx: FlowContext) => { title: string; lead: string };
  /** The save step. */
  record: {
    /** Under "Paste your confirmation.": "The email from the rental company. We'll pull out the dates and the pick-up spot." */
    pasteLead: string;
    /**
     * The question and the sentence over the form when it is typed in, where "Tell us what you
     * booked. … Only the confirmation number is a must." does not fit (a stay with family has
     * no confirmation at all). Null, or left out, for the usual words.
     */
    typedWords?: (target: FlowTarget | null, booking: Booking | null, ctx: FlowContext) => { title: string; lead: string; /** The main button, when "Save the booking" does not fit. */ save?: string; /** True when there is no confirmation to paste instead. */ noPaste?: boolean } | null;
    /** The fields to check and save, already holding what the search knows (or the booking, when changing one). */
    form: (target: FlowTarget | null, booking: Booking | null, ctx: FlowContext) => FormSpec;
    /** A pasted confirmation, read, as values for those fields. */
    fromParsed: (parsed: ParsedConfirmation, form: FormSpec, ctx: FlowContext) => ReadResult;
    /** The form as a booking. Every mistake is a sentence under its field. */
    toDraft: (values: FormValues, target: FlowTarget | null, booking: Booking | null, ctx: FlowContext) => DraftResult;
  };
  /** A booking on record as plain rows, for the tool's settled screen and the booking's own screen. */
  bookedRows: (booking: Booking, ctx: FlowContext) => RowSpec[];
  /** The booking's times that stand on their own (a pick-up, each flight's departure), in order. */
  moments?: (booking: Booking, ctx: FlowContext) => Moment[];
  /** Somewhere to get directions to: the pick-up counter, the first airport. */
  place?: (booking: Booking, ctx: FlowContext) => { label: string; place: PlaceRef } | null;
  /** One line for a booking in a list: "Sat, Dec 19, 10:25 AM · lands 6:50 PM". */
  bookedLine: (booking: Booking, ctx: FlowContext) => string;
  /** Rows to write besides the booking once it is saved (a flight's arrivals). Runs inside the save. */
  afterSave?: (booking: Booking, ctx: FlowContext) => AfterSave;
};

/** What a kind asks the save to write besides the booking itself. */
export type AfterSave = {
  /** One per household and direction: linked to the flight they were read from. */
  arrivals?: { partyId: string; personIds: string[]; direction: "arrival" | "departure"; segmentIndex: number }[];
  /**
   * The people who sleep in the stay just saved. Each leaves any other stay on the same nights
   * (nobody sleeps in two places at once), and the stay becomes the one their own page names.
   */
  sleepers?: string[];
};

export type { Booking, BookingDetails, NewBooking };

// Food's own reading of the plan. Pure: plan view in, plain facts out; no database, no React.
//
//   sortOf(booking)        which of the ways a night can be fed this booking is
//   foodNights(view)       the nights of the trip, each with what is settled for it
//   windowFor(view, …)     when food for a night should arrive (arrival night: after everyone lands)
//   dietLine(rollup)       "9 people to feed: 2 vegetarians, 1 nut allergy."
//   homeForm / homeDraft   the short forms behind "A table booked", "We're cooking" and
//                          "Someone's bringing it", and how they become a booking
//
// How a night that is not a delivery is kept (the meal details know three kinds of delivery
// and nothing else, and the schema is frozen): a meal booking with no `mealType`, already
// settled. A restaurant's name makes it a table; `guestProvided` makes it something a guest
// brings (their name in `vendorName`, what they bring in `list`); neither means "we're cooking".
// Its `windowStart` is when dinner is, so the schedule and the plan's own suggestions see the
// night as answered.

import type { Booking } from "@/db/schema";
import { dayText, localParts, peopleChoices, readPeople } from "@/features/booking/kinds/shared";
import type { BookingDraft, BookingView, DraftResult, FieldSpec, FlowContext, FormSpec, FormValues } from "@/features/booking/types";
import { TIMINGS, type FoodProposal } from "@/lib/booking";
import type { MealDetails, MealType, PlaceRef } from "@/lib/domain";
import type { DietaryRollup } from "@/lib/people";
import { declinedBringerOf } from "@/lib/readiness";
import { addDays, compareDates, formatDate, isLocalDate, localDateOf, weekdayName, zonedToUtc, type LocalDate } from "@/lib/time";

// --- what a meal booking is ----------------------------------------------------------------------

/** The ways a night can be fed. The first three are deliveries, booked through the shared flow. */
export const MEAL_SORTS = ["delivered", "groceries", "catering", "table", "cooking", "bringing"] as const;
export type MealSort = (typeof MEAL_SORTS)[number];
export type DeliverySort = "delivered" | "groceries" | "catering";
export type HomeSort = "table" | "cooking" | "bringing";

export const MEAL_TYPE_OF: Record<DeliverySort, MealType> = { delivered: "restaurant_delivery", groceries: "groceries", catering: "catering" };

export function mealDetails(booking: Booking | null | undefined): MealDetails | null {
  return booking?.details.kind === "meal" ? booking.details : null;
}

export const isSettled = (booking: Pick<Booking, "status">) => booking.status === "booked" || booking.status === "done";
export const isDelivery = (sort: MealSort): sort is DeliverySort => sort === "delivered" || sort === "groceries" || sort === "catering";

export function sortOf(booking: Booking): MealSort {
  const details = mealDetails(booking);
  if (details?.mealType === "groceries") return "groceries";
  if (details?.mealType === "catering") return "catering";
  // Anything not settled is still an order to place: only a settled one can be a table or a cook's night.
  if (details?.mealType === "restaurant_delivery" || !isSettled(booking)) return "delivered";
  if (booking.guestProvided) return "bringing";
  return (details?.vendorName ?? booking.vendorName) ? "table" : "cooking";
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * What someone is bringing, said after "is bringing". A phone capitalises the first letter of
 * a field, so a plain first word is put back in lower case ("Lasagna" reads "lasagna"); a
 * name is hers and keeps its capital: a possessive ("Dan's famous chili"), capitals throughout
 * ("BBQ ribs") or a second capitalised word ("Caesar Salad") (finding F34).
 */
function inSentence(what: string): string {
  const [first, second] = what.split(/\s+/);
  const plain = /^[A-Z][a-z]+$/.test(first) && !(second && /^[A-Z]/.test(second));
  return plain ? first.charAt(0).toLocaleLowerCase("en-US") + what.slice(1) : what;
}

/**
 * What the booking is called: "Dinner from Luigi's Kitchen", "Table at Luigi's", "We're cooking",
 * "Ruth is bringing dinner". `vendor` is where it is from; for something a guest brings, their
 * name as it should be said ("Ruth", "Aunt Carol").
 */
export function mealTitle(sort: MealSort, vendor: string | null | undefined, what?: string | null): string {
  const from = vendor?.trim();
  switch (sort) {
    case "delivered":
      return from ? `Dinner from ${from}` : "Dinner delivered";
    case "groceries":
      return from ? `Groceries from ${from}` : "Groceries delivered";
    case "catering":
      return from ? `Catering from ${from}` : "Catering";
    case "table":
      return from ? `Table at ${from}` : "A table booked";
    case "cooking":
      return "We’re cooking";
    case "bringing": {
      const thing = what?.trim() ? inSentence(what.trim()) : "dinner";
      return from ? `${from} is bringing ${thing}` : `Someone’s bringing ${thing}`;
    }
  }
}

/** The same in two or three words, for a line that lists a night's things: what it is while it is planned, its own name once settled. */
function shortTitle(sort: MealSort, vendor: string | null | undefined): string {
  if (!vendor && sort === "groceries") return "Groceries";
  if (!vendor && sort === "delivered") return "Dinner delivery";
  return mealTitle(sort, vendor);
}

// --- the nights ----------------------------------------------------------------------------------

export type NightItem = {
  bookingId: string;
  sort: MealSort;
  /** "Dinner from Luigi's Kitchen". */
  title: string;
  /** "Groceries". */
  short: string;
  /** Ordered, booked or simply sorted. Not so once whoever was bringing it has said no. */
  settled: boolean;
  /**
   * Whoever was bringing it, by first name, when they have since said they can't make it
   * (decision 9). The booking is not rewritten: the night is open again and the screen says why.
   */
  declined: string | null;
  /** "Booked", "Planned", "Still looking". */
  statusLabel: string;
  /** For one that is still to order: "Order window opens Dec 14", "Order by Dec 20". Null when there is nothing to say. */
  actBy: string | null;
  /** The first day a seller takes the order, while that day is still ahead. */
  opensOn: LocalDate | null;
  /** True while no seller takes the order yet. */
  waiting: boolean;
  /** When it arrives (or when dinner is), with the zone of the place. Null when no time is set. */
  at: { at: string; tz: string } | null;
};

export type Night = {
  date: LocalDate;
  /** "Sat" and "Dec 19", for the date block. */
  weekday: string;
  day: string;
  /** "Arrival night", or the day: "Sun, Dec 20". */
  name: string;
  /** "Arrival night", or the night by its weekday, for a row that already shows the date: "Sunday night". */
  called: string;
  isArrival: boolean;
  items: NightItem[];
  /** True when dinner is answered: something for this night is settled. */
  sorted: boolean;
  /** One line of what is there: "Dinner from Luigi's Kitchen · Groceries (planned)". Empty when nothing is. */
  line: string;
};

export type FoodNights = {
  nights: Night[];
  /** The first evening, when the plan has dates. */
  arrival: LocalDate | null;
  /** How many nights have dinner answered. */
  sorted: number;
};

/**
 * The meal a new plan starts with ("Food: needs you"): no kind, no day, nothing chosen. It is
 * not something planned for any night; the first thing she plans takes its place.
 */
export function isUntouched(booking: Booking): boolean {
  const details = mealDetails(booking);
  return booking.kind === "meal" && booking.status === "needed" && !details?.mealType && !details?.windowStart;
}

/** The zone food is timed in: where people are staying, else the plan's place. */
export function foodZone(view: Pick<BookingView, "plan" | "booking">): string {
  return stayPlaceOf(view)?.tz ?? view.plan.destination?.tz ?? view.plan.tz;
}

/** Where deliveries go: the address the plan's own food search already carries (the stay's). */
export function stayPlaceOf(view: Pick<BookingView, "booking">): PlaceRef | null {
  return view.booking.meal.proposals.find((proposal) => proposal.query.deliverToPlace)?.query.deliverToPlace ?? null;
}

/** The first evening of the plan. */
export function arrivalNight(view: Pick<BookingView, "plan">): LocalDate | null {
  return view.plan.startDate;
}

/** "arrival night", or "Sun, Dec 20": a night inside a sentence. */
export function nightWords(date: LocalDate, view: Pick<BookingView, "plan">): string {
  return date === arrivalNight(view) ? "arrival night" : dayText(date);
}

function nightOfBooking(booking: Booking, tz: string): LocalDate | null {
  const start = mealDetails(booking)?.windowStart;
  if (start) return localDateOf(start.at, start.tz);
  return booking.startsAt ? localDateOf(booking.startsAt, booking.startTz ?? tz) : null;
}

/**
 * The nights of the trip, oldest first, each with what is settled or planned for it: every
 * evening from the first day to the last night, and any other day food is already on record
 * for. An order with no day yet belongs to arrival night.
 */
export function foodNights(view: BookingView): FoodNights {
  const { plan } = view;
  const tz = foodZone(view);
  const arrival = arrivalNight(view);
  const rows = new Map(view.data.bookings.map((booking) => [booking.id, booking]));
  const byDate = new Map<LocalDate, NightItem[]>();

  for (const entry of view.booking.meal.bookings) {
    const booking = rows.get(entry.bookingId);
    if (!booking || isUntouched(booking)) continue;
    const details = mealDetails(booking);
    const date = nightOfBooking(booking, tz) ?? arrival;
    if (!date) continue;
    const sort = sortOf(booking);
    const vendor = details?.vendorName ?? booking.vendorName;
    const gone = declinedBringerOf(booking, view.data.people);
    const declined = gone ? firstName(gone.name) : null;
    const settled = isSettled(booking) && !gone;
    const opens = entry.actBy.opensOn;
    // "Dan is bringing lasagna" is no longer true once Dan has said no.
    const was = gone ? booking.title.replace(/ is bringing /, " was bringing ") : null;
    const item: NightItem = {
      bookingId: booking.id,
      sort,
      title: was ?? (settled && !isDelivery(sort) ? booking.title : mealTitle(sort, settled ? vendor : null)),
      short: was ?? (settled && !isDelivery(sort) ? booking.title : shortTitle(sort, settled ? vendor : null)),
      settled,
      declined,
      statusLabel: declined ? `${declined} can’t make it now` : entry.statusLabel,
      actBy: settled ? null : entry.actBy.line,
      opensOn: !settled && opens && compareDates(opens, view.today) > 0 ? opens : null,
      waiting: !settled && Boolean(opens) && compareDates(opens as string, view.today) > 0,
      at: details?.windowStart ?? null,
    };
    byDate.set(date, [...(byDate.get(date) ?? []), item]);
  }

  const dates = new Set<LocalDate>(byDate.keys());
  if (plan.startDate) {
    const last = plan.endDate && compareDates(plan.endDate, plan.startDate) > 0 ? addDays(plan.endDate, -1) : plan.startDate;
    // A year of nights at most: a plan's dates are a person's to type, and a list has to end.
    for (let date = plan.startDate, n = 0; compareDates(date, last) <= 0 && n < 366; date = addDays(date, 1), n += 1) dates.add(date);
  }

  const nights = [...dates].sort(compareDates).map((date): Night => {
    const items = (byDate.get(date) ?? []).sort((a, b) => (a.at ? Date.parse(a.at.at) : 0) - (b.at ? Date.parse(b.at.at) : 0));
    const sorted = items.some((item) => item.settled);
    const [weekday, day] = [weekdayName(date), formatDate(date)];
    return {
      date,
      weekday,
      day,
      name: date === arrival ? "Arrival night" : dayText(date),
      called: date === arrival ? "Arrival night" : `${formatDate(date, { weekday: "long" }).split(", ")[0]} night`,
      isArrival: date === arrival,
      items,
      // Groceries alone still leave "what's for dinner" open only in the strictest reading: a
      // settled thing of any sort means the night was looked after.
      sorted,
      line: items
        .map((item) => (item.settled ? item.short : item.declined ? (sorted ? item.short : `${item.declined} can’t make it now, so dinner is open again`) : `${item.short} (planned)`))
        .join(" · "),
    };
  });
  return { nights, arrival, sorted: nights.filter((night) => night.sorted).length };
}

// --- when food arrives ---------------------------------------------------------------------------

/** The plan's own search for a kind of delivery (dinner, groceries, catering), or its first. */
export function proposalFor(view: Pick<BookingView, "booking">, type: MealType): FoodProposal {
  const proposals = view.booking.meal.proposals;
  return proposals.find((proposal) => proposal.query.mealType === type) ?? proposals[0];
}

const plusMinutes = (time: string, minutes: number): string => {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * When food for a night should arrive, as a local day and times. Arrival night takes the
 * plan's own answer (after everyone lands, after check-in, never before dinner time; the next
 * morning when they get in late). Any other night is dinner time, and groceries an hour or so
 * before it.
 */
export function windowFor(view: Pick<BookingView, "plan" | "booking">, night: LocalDate, sort: MealSort): { date: LocalDate; start: string; end: string } {
  const type = isDelivery(sort) ? MEAL_TYPE_OF[sort] : "restaurant_delivery";
  const planned = proposalFor(view, type).query;
  if (night === arrivalNight(view) && planned.date && planned.windowStart) {
    // A table or a cook's night stays on the night itself, even when a delivery would wait for morning.
    const sameDay = planned.date === night;
    if (isDelivery(sort) || sameDay) return { date: planned.date, start: planned.windowStart, end: planned.windowEnd ?? plusMinutes(planned.windowStart, TIMINGS.deliveryWindowMinutes) };
  }
  const start = sort === "groceries" ? "17:00" : sort === "table" ? "19:00" : TIMINGS.defaultDinnerTime;
  return { date: night, start, end: plusMinutes(start, TIMINGS.deliveryWindowMinutes) };
}

// --- who is eating -------------------------------------------------------------------------------

const MANY: Record<string, string> = {
  vegetarian: "vegetarians",
  vegan: "vegans",
  gluten_free: "gluten-free",
  nut_allergy: "nut allergies",
  shellfish_allergy: "shellfish allergies",
  kosher: "kosher",
  halal: "halal",
  other: "other needs",
};
const ONE: Record<string, string> = { ...MANY, vegetarian: "vegetarian", vegan: "vegan", nut_allergy: "nut allergy", shellfish_allergy: "shellfish allergy", other: "other need" };

/** "2 vegetarians, 1 nut allergy": what people can and cannot eat, from who is coming. Empty when nobody has said. */
export function dietWords(rollup: Pick<DietaryRollup, "tags">): string {
  return rollup.tags.map((entry) => `${entry.count} ${(entry.count === 1 ? ONE : MANY)[entry.tag] ?? entry.label}`).join(", ");
}

/**
 * "9 people to feed: 2 vegetarians, 1 nut allergy." `plannedFor` is the number the plan was made
 * for when not everyone is on its list yet: the larger of the two is said.
 */
export function dietLine(rollup: Pick<DietaryRollup, "tags" | "headcount">, plannedFor = 0): string {
  const count = Math.max(rollup.headcount, plannedFor);
  const people = `${count} ${count === 1 ? "person" : "people"} to feed`;
  const needs = dietWords(rollup);
  if (count === 0) return "Add who’s coming and we’ll count who to feed.";
  return needs ? `${people}: ${needs}.` : `${people}. Nobody has mentioned anything they can’t eat.`;
}

// --- a table, a cook's night, something a guest brings ---------------------------------------------

function cityOf(view: Pick<BookingView, "plan" | "booking">): string | null {
  const place = stayPlaceOf(view);
  return place?.locality ?? view.plan.destination?.locality ?? view.plan.destination?.name ?? null;
}

/** The people who could be bringing something: everyone grown-up who has not said no. */
function bringers(view: BookingView): { value: string; label: string }[] {
  const expected = new Set(peopleChoices(view).map((person) => person.id));
  return view.data.people.filter((person) => expected.has(person.id) && person.ageGroup === "adult").map((person) => ({ value: person.id, label: person.name }));
}

/**
 * The form behind one of the three: what it asks, already holding the night's own answers (or
 * the booking's, when one on record is being changed, which also lets the day be moved).
 */
export function homeForm(sort: HomeSort, view: BookingView, from: { night: LocalDate; booking?: Booking | null }): FormSpec {
  const booking = from.booking ?? null;
  const details = mealDetails(booking);
  const when = details?.windowStart ? localParts(details.windowStart.at, details.windowStart.tz) : null;
  const usual = windowFor(view, from.night, sort);
  const city = cityOf(view);
  // A plan made for six with one name on its list is a table for six (finding P1).
  const count = details?.headcount ?? Math.max(peopleChoices(view).length, view.plan.people);
  const dayField: FieldSpec[] = booking ? [{ type: "date", name: "date", label: "Day", half: true }] : [];
  const timeField: FieldSpec = { type: "time", name: "time", label: sort === "table" ? "Time of the table" : "Dinner time", half: Boolean(booking), hint: city ? `${city} time` : undefined };
  const base = { date: when?.date ?? usual.date, time: when?.time ?? usual.start };

  if (sort === "table") {
    return {
      fields: [
        { type: "text", name: "name", label: "Restaurant", placeholder: "Luigi’s Trattoria" },
        ...dayField,
        timeField,
        { type: "stepper", name: "headcount", label: "How many", min: 1, max: 200, unit: ["person", "people"] },
        { type: "text", name: "code", label: "Confirmation number", optional: true, placeholder: "K7QX2M", upper: true },
      ],
      values: { ...base, name: details?.vendorName ?? booking?.vendorName ?? "", headcount: String(Math.max(1, count || view.plan.people || 2)), code: booking?.confirmationCode ?? "" },
    };
  }
  if (sort === "bringing") {
    const people = bringers(view);
    const named = details?.vendorName ?? "";
    return {
      fields: [
        // A list of one (her own name) is no list to choose from.
        ...(people.length > 1 ? [{ type: "select" as const, name: "who", label: "Who’s bringing it?", optional: true, options: people, placeholder: "Someone not on the list" }] : []),
        { type: "text", name: "whoName", label: people.length > 1 ? "Or type a name" : "Who’s bringing it?", optional: true, placeholder: "Aunt Carol" },
        { type: "text", name: "what", label: "What are they bringing?", optional: true, placeholder: "Lasagna" },
        ...dayField,
        timeField,
      ],
      values: {
        ...base,
        who: view.data.people.find((person) => person.name === named)?.id ?? "",
        whoName: view.data.people.some((person) => person.name === named) ? "" : named,
        what: details?.list[0]?.name ?? "",
      },
    };
  }
  return { fields: [...dayField, timeField], values: base };
}

/** A home form as a booking, or a sentence under each field that needs one. */
export function homeDraft(sort: HomeSort, values: FormValues, view: BookingView, from: { night: LocalDate; booking?: Booking | null }): DraftResult {
  const booking = from.booking ?? null;
  const existing = mealDetails(booking);
  const errors: Record<string, string> = {};
  const tz = existing?.windowStart?.tz ?? foodZone(view);

  const date = booking ? (values.date ?? "").trim() : from.night;
  if (!isLocalDate(date)) errors.date = "Choose the day.";
  const usual = windowFor(view, from.night, sort);
  const time = (values.time ?? "").trim() || usual.start;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) errors.time = "Add the time, like 7:00 PM.";

  let vendor: string | null = null;
  let code: string | null = null;
  let headcount = existing?.headcount ?? (Math.max(peopleChoices(view).length, view.plan.people) || undefined);
  let what = "";
  if (sort === "table") {
    vendor = (values.name ?? "").replace(/\s+/g, " ").trim();
    if (!vendor) errors.name = "Add the restaurant’s name, like Luigi’s Trattoria.";
    else if (vendor.length > 200) errors.name = "Use a shorter name.";
    const typed = Number(values.headcount);
    if (!Number.isInteger(typed) || typed < 1 || typed > 200) errors.headcount = "Choose between 1 and 200 people.";
    else headcount = typed;
    code = (values.code ?? "").trim().replace(/\s+/g, " ").slice(0, 40) || null;
  }
  if (sort === "bringing") {
    const [picked] = readPeople(values.who, view.data.people);
    const person = picked ? view.data.people.find((candidate) => candidate.id === picked) : undefined;
    vendor = person?.name ?? ((values.whoName ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null);
    what = (values.what ?? "").replace(/\s+/g, " ").trim();
    if (what.length > 120) errors.what = "Keep it short, like Lasagna.";
  }
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };

  let startsAt: Date;
  try {
    startsAt = zonedToUtc(`${date}T${time}`, tz);
  } catch {
    return { ok: false, fieldErrors: { time: "Add the time, like 7:00 PM." } };
  }
  const everyone = peopleChoices(view).map((person) => person.id);
  // Someone on the list is called by their first name; a name she typed is said as she typed it.
  const said = sort === "bringing" && vendor && view.data.people.some((person) => person.name === vendor) ? firstName(vendor) : vendor;
  const draft: BookingDraft = {
    title: mealTitle(sort, said, what),
    vendorName: sort === "table" ? vendor : null,
    confirmationCode: code,
    personIds: booking?.personIds.length ? readPeople(booking.personIds.join(","), view.data.people) : everyone,
    price: null,
    startsAt,
    startTz: tz,
    endsAt: null,
    endTz: null,
    details: {
      kind: "meal",
      vendorName: vendor || undefined,
      windowStart: { at: startsAt.toISOString(), tz },
      headcount,
      dietarySummary: existing?.dietarySummary ?? proposalFor(view, "restaurant_delivery").query.dietarySummary,
      list: sort === "bringing" && what ? [{ name: what }] : [],
    },
  };
  return { ok: true, draft };
}

/** The same forms for the shared save step, when a booking on record is being changed. */
export function homeFormFor(booking: Booking, ctx: FlowContext): FormSpec | null {
  const sort = sortOf(booking);
  if (isDelivery(sort)) return null;
  const night = nightOfBooking(booking, foodZone(ctx.view)) ?? arrivalNight(ctx.view) ?? ctx.view.today;
  return homeForm(sort, ctx.view, { night, booking });
}

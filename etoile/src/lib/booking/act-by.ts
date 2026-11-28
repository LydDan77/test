// Act-by dates (product spec 10.4): for each kind of booking, the day it is wise to have it
// done by, the day after which it is too late, and the first day a provider will take it.
// Shared by the booking tools, "what's left" and the heads-up list, so they always agree.
//
// These are design defaults, not provider rules, except the ordering and reservation windows.

import type { Booking, BookingOf } from "@/db/schema";
import { parcelsHaveGone, type ActBy, type BookingKind } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import { addDays, compareDates, formatDate, localDateOf } from "@/lib/time";
import { isBooked, isDead } from "./context";
import { holidayDatesPhrase, planHolidayPeriod, type HolidayPeriod } from "./holiday-periods";
import { CATERING_NOTICE_DAYS, FOOD_ORDER_WINDOW_DAYS, PROVIDERS, RIDE_RESERVATION_WINDOW_DAYS } from "./providers";

/** How loudly to say it today: nothing, a quiet note, a nudge, or "this is the last moment". */
export type ActByLevel = "none" | "info" | "caution" | "alert";

/** The three dates (the shape stored in bookings.actBy) with the words to show beside them. */
export type ActByDates = ActBy & {
  /** Why these dates, in plain words. Always present, even when there are no dates yet. */
  reason: string;
  /** The short line for a list: "Book by Dec 5 (holiday week)", "Order window opens Dec 12", "Ship by Dec 10". Null when there is nothing to say. */
  line: string | null;
  /** The holiday period that pulled the dates forward, when one did. */
  holiday: HolidayPeriod | null;
  /**
   * Today's level (product spec 10.4): "none" before the last week, "info" in the 7 days before
   * the recommended date, "caution" once it has passed, "alert" from the hard date on.
   * Always "none" for a booking that is booked, done, cancelled or not needed, and once the day
   * it was for has gone by (`passed`). A send-ahead is different: "booked" only means the label
   * is arranged, so it keeps its level until every parcel has been sent.
   */
  level: ActByLevel;
  /**
   * True when the day this was for has gone by (the flight's day, the pick-up, the delivery
   * day, the day a box had to be there): nothing can be done by a date any more, so `line` is
   * null and `level` is "none". The dates stay, as a record.
   */
  passed: boolean;
};

/**
 * A narrow view of the send-ahead arithmetic in src/lib/shipping, passed in so this folder never
 * imports it. Given a shipment booking, return its ship-by date and its "cutting it close" date.
 * Left out, the dates stored on the booking are used.
 */
export type ShipByLookup = (
  shipment: Booking & BookingOf<"shipment">,
  data: PlanData,
) => { shipByDate?: string | null; latestRiskyDate?: string | null } | null | undefined;

export type ActByOptions = {
  /**
   * Replaces the built-in holiday calendar: given the plan's first and last day, return the
   * holiday period they touch, or null. Use it to make this agree with the heads-up engine.
   */
  holidayPeriod?: (start: string, end: string) => HolidayPeriod | null;
  shipBy?: ShipByLookup;
};

const LEAD_DAYS = {
  flight: { recommended: 45, hard: 14, holidayRecommended: 60, holidayHard: 21 },
  lodging: { recommended: 45, hard: 14, holidayRecommended: 60, holidayHard: 21 },
  car: { recommended: 30, hard: 7, holidayRecommended: 45, holidayHard: 14 },
} as const;

const RIDE_RECOMMENDED_DAYS = 2;
const RIDE_HOLIDAY_RECOMMENDED_DAYS = 7;
const RIDE_HARD_HOURS = 3;
const CATERING_RECOMMENDED_DAYS = 7;
const PROPERTY_MESSAGE_DAYS = 5;

const day = (date: string) => formatDate(date);

/**
 * True when nothing is left to do by a date: the booking is booked, done, cancelled or not
 * needed. For a send-ahead "booked" means a label is arranged and the box is still at home, so
 * it is settled only when it is done or every parcel has been sent.
 */
function isSettledForDates(booking: Booking | null | undefined): boolean {
  if (!booking) return false;
  if (isDead(booking)) return true;
  if (booking.details.kind === "shipment") return booking.status === "done" || parcelsHaveGone(booking.details.parcels);
  return isBooked(booking);
}

/** "Order today", or "Order by Dec 18". */
function byDay(verb: string, date: string, today: string): string {
  return date === today ? `${verb} today` : `${verb} by ${day(date)}`;
}

function levelFor(dates: ActBy, today: string, booking: Booking | null | undefined): ActByLevel {
  if (isSettledForDates(booking)) return "none";
  if (dates.hard && compareDates(today, dates.hard) >= 0) return "alert";
  if (dates.recommended && compareDates(today, dates.recommended) > 0) return "caution";
  if (dates.recommended && compareDates(today, addDays(dates.recommended, -7)) >= 0) return "info";
  return "none";
}

function planHoliday(data: PlanData, opts: ActByOptions): HolidayPeriod | null {
  const { startDate, endDate } = data.plan;
  if (!startDate) return null;
  if (opts.holidayPeriod) return opts.holidayPeriod(startDate, endDate ?? startDate);
  // The one answer every screen shares (see planHolidayPeriod).
  return planHolidayPeriod(data);
}

type Dated = Omit<ActByDates, "passed">;

function noDates(reason: string): Dated {
  return { reason, line: null, holiday: null, level: "none" };
}

const WHAT = {
  flight: { noun: "flights", normal: "about 6 weeks before you leave", late: "there is little left to choose from" },
  lodging: { noun: "a place to stay", normal: "about 6 weeks ahead", late: "there is little left to choose from" },
  car: { noun: "the car", normal: "about a month ahead", late: "prices climb and choice shrinks" },
} as const;

/** The day a flight, a stay or a car is for: its own day when it has one, else the day the plan starts. */
function travelDay(data: PlanData, booking: Booking | null | undefined): string | undefined {
  let t = data.plan.startDate ?? undefined;
  if (booking?.details.kind === "flight") {
    const first = booking.details.segments[0];
    t = booking.details.search?.departDate ?? (first ? localDateOf(first.departsAt, first.originTz) : t);
  } else if (booking?.details.kind === "lodging") {
    t = booking.details.checkInDate ?? t;
  } else if (booking?.details.kind === "car" && booking.details.pickupAt) {
    t = localDateOf(booking.details.pickupAt.at, booking.details.pickupAt.tz);
  }
  return t;
}

function travelDates(kind: "flight" | "lodging" | "car", data: PlanData, booking: Booking | null | undefined, today: string, holiday: HolidayPeriod | null): Dated {
  const t = travelDay(data, booking);
  if (!t) return noDates("Pick your dates and we'll work out when to book.");

  const lead = LEAD_DAYS[kind];
  const dates: ActBy = {
    recommended: addDays(t, -(holiday ? lead.holidayRecommended : lead.recommended)),
    hard: addDays(t, -(holiday ? lead.holidayHard : lead.hard)),
  };
  const words = WHAT[kind];
  const reason = holiday
    ? `${holidayDatesPhrase(holiday)}, when everything goes early. Book ${words.noun} by ${day(dates.recommended as string)}; after ${day(dates.hard as string)} ${words.late}.`
    : `Book ${words.noun} by ${day(dates.recommended as string)}, ${words.normal}. After ${day(dates.hard as string)} ${words.late}.`;
  const tag = holiday ? ` (${holiday.tag})` : "";
  const pastHard = compareDates(today, dates.hard as string) > 0;
  const pastRecommended = compareDates(today, dates.recommended as string) > 0;
  const line = pastHard ? `Book as soon as you can${tag}` : `Book by ${day((pastRecommended ? dates.hard : dates.recommended) as string)}${tag}`;
  return { ...dates, reason, line, holiday, level: levelFor(dates, today, booking) };
}

function rideDates(data: PlanData, booking: Booking | null | undefined, today: string, holiday: HolidayPeriod | null): Dated {
  const details = booking?.details.kind === "ride" ? booking.details : undefined;
  const pickup = details?.pickupAt;
  const rideDay = pickup ? localDateOf(pickup.at, pickup.tz) : booking?.startsAt && booking.startTz ? localDateOf(booking.startsAt, booking.startTz) : (data.plan.startDate ?? undefined);
  if (!rideDay) return noDates("Pick your dates and we'll work out when to reserve the ride.");

  const recommended = addDays(rideDay, -(holiday ? RIDE_HOLIDAY_RECOMMENDED_DAYS : RIDE_RECOMMENDED_DAYS));
  // Three hours before pick-up. That is the same day unless the ride is in the small hours.
  const hard = pickup ? localDateOf(Date.parse(pickup.at) - RIDE_HARD_HOURS * 3_600_000, pickup.tz) : rideDay;
  const driving = details?.rideType === "personal_pickup";
  // The line moves on with the days, as the flight, stay and car lines do: the recommended day,
  // then the last day, then "as soon as you can".
  const pastRecommended = compareDates(today, recommended) > 0;
  const pastHard = compareDates(today, hard) > 0;
  if (driving) {
    const dates: ActBy = { recommended, hard };
    return {
      ...dates,
      reason: `Confirm the pick-up with whoever is driving by ${day(recommended)}.`,
      line: pastHard ? "Confirm as soon as you can" : byDay("Confirm", pastRecommended ? hard : recommended, today),
      holiday,
      level: levelFor(dates, today, booking),
    };
  }
  const opensOn = addDays(rideDay, -RIDE_RESERVATION_WINDOW_DAYS);
  const dates: ActBy = { recommended, hard, opensOn };
  const notOpen = compareDates(today, opensOn) < 0;
  const reason = holiday
    ? `Uber and Lyft take reservations ${RIDE_RESERVATION_WINDOW_DAYS} days ahead, from ${day(opensOn)}. ${holidayDatesPhrase(holiday)}, so reserve a week ahead, by ${day(recommended)}.`
    : `Uber and Lyft take reservations ${RIDE_RESERVATION_WINDOW_DAYS} days ahead, from ${day(opensOn)}. Reserve by ${day(recommended)}; the last moment is about ${RIDE_HARD_HOURS} hours before pick-up.`;
  const line = notOpen ? `Reservations open ${day(opensOn)}` : pastHard ? "Reserve as soon as you can" : byDay("Reserve", pastRecommended ? hard : recommended, today);
  return { ...dates, reason, line, holiday, level: levelFor(dates, today, booking) };
}

function mealDates(data: PlanData, booking: Booking | null | undefined, today: string, holiday: HolidayPeriod | null): Dated {
  const details = booking?.details.kind === "meal" ? booking.details : undefined;
  const start = details?.windowStart;
  const deliveryDay = start ? localDateOf(start.at, start.tz) : (data.plan.startDate ?? undefined);
  if (!deliveryDay) return noDates("Pick your dates and we'll work out when the order window opens.");

  const chosen = booking?.provider && booking.provider in FOOD_ORDER_WINDOW_DAYS ? (booking.provider as keyof typeof FOOD_ORDER_WINDOW_DAYS) : undefined;
  const provider = chosen ?? (details?.mealType === "groceries" ? "instacart" : details?.mealType === "catering" ? "ezcater" : "uber_eats");
  const name = PROVIDERS[provider].name;
  const days = FOOD_ORDER_WINDOW_DAYS[provider];

  if (days === null || details?.mealType === "catering") {
    const dates: ActBy = { recommended: addDays(deliveryDay, -CATERING_RECOMMENDED_DAYS), hard: addDays(deliveryDay, -CATERING_NOTICE_DAYS) };
    return {
      ...dates,
      reason: `Caterers need notice. Order by ${day(dates.recommended as string)} to be comfortable, and no later than ${day(dates.hard as string)}, ${CATERING_NOTICE_DAYS} days before.`,
      line:
        compareDates(today, dates.hard as string) > 0
          ? "Order as soon as you can"
          : byDay("Order", (compareDates(today, dates.recommended as string) > 0 ? dates.hard : dates.recommended) as string, today),
      holiday,
      level: levelFor(dates, today, booking),
    };
  }
  const usual = addDays(deliveryDay, -days);
  // A day the order itself records wins over the provider's usual window: it is what "things left" goes by too.
  const own = details?.orderOpensOn;
  const opensOn = own ?? usual;
  const dates: ActBy = { recommended: opensOn, hard: addDays(deliveryDay, -1), opensOn };
  const notOpen = compareDates(today, opensOn) < 0;
  return {
    ...dates,
    reason:
      opensOn === usual
        ? `${name} takes orders ${days} days ahead, so the window opens ${day(opensOn)}. Order by ${day(dates.hard as string)}, the day before.`
        : `The order window opens ${day(opensOn)}. Order by ${day(dates.hard as string)}, the day before.`,
    line: notOpen ? `Order window opens ${day(opensOn)}` : compareDates(today, dates.hard as string) > 0 ? "Order as soon as you can" : byDay("Order", dates.hard as string, today),
    holiday,
    level: levelFor(dates, today, booking),
  };
}

function shipmentDates(data: PlanData, booking: Booking | null | undefined, today: string, opts: ActByOptions): Dated {
  if (!booking || booking.details.kind !== "shipment") return noDates("Add what you're sending and where, and we'll work out the last safe day to ship.");
  const looked = opts.shipBy?.(booking as Booking & BookingOf<"shipment">, data);
  const shipBy = looked?.shipByDate ?? booking.details.shipByDate;
  const risky = looked?.latestRiskyDate ?? booking.details.latestRiskyDate;
  if (!shipBy) return noDates("Add where it's going and when you arrive, and we'll work out the last safe day to ship.");
  const dates: ActBy = { recommended: addDays(shipBy, -PROPERTY_MESSAGE_DAYS), hard: shipBy };
  const close = risky && compareDates(risky, shipBy) > 0 ? ` ${day(risky)} is cutting it close.` : "";
  return {
    ...dates,
    // Peak-season padding is already inside the ship-by date, so a holiday changes nothing here.
    reason: `Ask the property by ${day(dates.recommended as string)} whether it will hold a parcel. Ship by ${day(shipBy)}.${close}`,
    // Once it has gone there is no ship-by day to show.
    line: isSettledForDates(booking) ? null : `Ship by ${day(shipBy)}`,
    holiday: null,
    level: levelFor(dates, today, booking),
  };
}

/**
 * The recommended-by, hard-by and opens-on dates for one kind of booking, with the reason in
 * plain words (product spec 10.4, holiday adjustments included).
 *
 *   const dates = actByFor("car", planData, carBooking, now);
 *   dates.line    // "Book by Dec 5 (holiday week)"
 *   dates.reason  // "Your dates include Christmas, when everything goes early. Book the car by …"
 *   dates.level   // "caution"
 *
 * `booking` may be left out to ask about the kind in general; with it, the booking's own day is
 * used (a ride's pick-up, a delivery's window) instead of the plan's first day. To store the
 * dates on the booking, pass the result through `actBySchema.parse(...)`, which keeps the three
 * dates and drops the words.
 *
 * Never throws: a plan with no dates gets no dates and a reason that says what to do.
 */
export function actByFor(kind: BookingKind, data: PlanData, booking: Booking | null | undefined, now: Date, opts: ActByOptions = {}): ActByDates {
  const own = booking && booking.kind === kind ? booking : null;
  // A parcel is shipped from where the plan sets out, so its "today" is today there (the same
  // "today" the Send ahead screen, things left and Heads up use). Everything else, and a parcel
  // sent home, goes by today at the plan's place.
  const outbound = own?.details.kind === "shipment" && own.details.direction === "outbound";
  const today = localDateOf(now, outbound ? data.plan.origin.tz : data.plan.tz);
  const holiday = planHoliday(data, opts);
  let dates: Dated;
  switch (kind) {
    case "flight":
    case "lodging":
    case "car":
      dates = travelDates(kind, data, own, today, holiday);
      break;
    case "ride":
      dates = rideDates(data, own, today, holiday);
      break;
    case "meal":
      dates = mealDates(data, own, today, holiday);
      break;
    case "shipment":
      dates = shipmentDates(data, own, today, opts);
      break;
    default:
      return { ...noDates("There is nothing to book for this."), passed: false };
  }
  // Once the day it was for has gone by there is nothing left to do by a date: no line, no level.
  if (!isSettledForDates(own) && momentHasPassed(kind, data, own, now, today)) {
    return { ...dates, line: null, level: "none", reason: "The day this was for has passed.", passed: true };
  }
  return { ...dates, passed: false };
}

/**
 * True when the day a booking (or, with no booking, its kind on this plan) is for has gone by:
 *   flight, stay, car   the day after its own day (the flight's, check-in, pick-up), else the plan's first day
 *   ride                the pick-up time itself, else the day after its day
 *   food                the day after the delivery day
 *   send ahead          the day after the box had to be there (the day she arrives); a box
 *                       being sent home is never "passed" by the plan's dates
 * "Things left" drops a thing on the same days, so a tile and its sentence go quiet together.
 */
function momentHasPassed(kind: BookingKind, data: PlanData, booking: Booking | null, now: Date, today: string): boolean {
  const after = (date: string | null | undefined) => Boolean(date) && compareDates(today, date as string) > 0;
  switch (kind) {
    case "flight":
    case "lodging":
    case "car":
      return after(travelDay(data, booking));
    case "ride": {
      const pickup = booking?.details.kind === "ride" ? booking.details.pickupAt : undefined;
      if (pickup) return Date.parse(pickup.at) < now.getTime();
      return after(booking?.startsAt && booking.startTz ? localDateOf(booking.startsAt, booking.startTz) : data.plan.startDate);
    }
    case "meal": {
      const start = booking?.details.kind === "meal" ? booking.details.windowStart : undefined;
      return after(start ? localDateOf(start.at, start.tz) : data.plan.startDate);
    }
    case "shipment": {
      if (booking?.details.kind !== "shipment" || booking.details.direction !== "outbound") return false;
      return after(booking.details.arrivalDate ?? data.plan.startDate);
    }
    default:
      return false;
  }
}

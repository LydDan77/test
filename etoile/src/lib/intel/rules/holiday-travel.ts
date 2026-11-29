// Holiday roads and airports (product spec 10.5: H2, H3, H5, H7 and A10).
//
// For the days people are actually on the move, by car or by air, the holiday rules say how busy
// the day usually is, which hours to avoid, which are better, and one sentence of advice.
//
// When it speaks (product spec 10.3, counted to the travel day itself):
//   a severe day     from 30 days out as a quiet note; "worth a look" from 14 days
//   a heavy day      from 7 days
//   a moderate day   from 3 days, as a note
//   a calm day       from 7 days, as a note ("an easy day on the roads")
//   an unbooked flight on a peak day, with a much calmer day next to it: at any distance
//
// How sure it sounds follows the evidence (./holiday-words). A rule that is only inferred or
// background knowledge never rises above a note, however busy the day.
//
// On a day in the middle of the stay (nobody is travelling, but there is a car), only a severe
// road day is mentioned: that is the "Wed, Dec 23" of the product spec's own example.
//
// The rules are for the United States. A day that starts anywhere else produces nothing.

import { dayText } from "@/lib/people/text";
import { counts, isSettled } from "@/lib/people/shared";
import { addDays, compareDates, diffDays, zonedToUtc, type LocalDate } from "@/lib/time";
import type { BriefingSeverity } from "../briefing-types";
import { isUnitedStates } from "./context";
import { HOLIDAY_RULES_VERSION, severityGap, type Evidence } from "./holiday-engine";
import { holidayTravelAdvice, type HolidayDayAdvice } from "./holiday-overrides";
import { betterDayHeadline, describeHolidayDay, holidayName, weaker } from "./holiday-words";
import { appAction, planHref, SEVERITY_RANK, type PlanFacts, type RuleItem, type TravelDay } from "./types";

export type HolidayTravelInput = Pick<PlanFacts, "plan" | "data" | "today" | "travelDays" | "wording">;

/** Days ahead from which each kind of day is mentioned, and from which it becomes "worth a look". */
export const HOLIDAY_WINDOWS = {
  severe: { mention: 30, caution: 14 },
  heavy: { mention: 7, caution: 7 },
  moderate: { mention: 3 },
  calm: { mention: 7 },
} as const;

/** The confidence factor of product spec 10.6 for a holiday rule. */
function confidenceFactor(advice: HolidayDayAdvice): number {
  if (advice.published || advice.evidence === "multi-year") return 0.9;
  return advice.evidence === "single-year" ? 0.8 : 0.7;
}

/** Inferred and background rules are capped at a note (product spec 10.5). */
function mayCaution(advice: HolidayDayAdvice): boolean {
  return advice.published !== null || advice.evidence === "multi-year" || advice.evidence === "single-year";
}

// The day the table was last revised, at noon UTC so that it is that same day wherever it is
// read (midnight UTC is the evening before in the Americas: "Nov 25" for a table of Nov 26).
// It is a revision, not a reading: sources that use it say so (`revised`).
const RULES_AS_OF = `${HOLIDAY_RULES_VERSION}T12:00:00.000Z`;
const CALM_ROLES = new Set(["holiday", "eve", "mid-weekend"]);

type Candidate = { advice: HolidayDayAdvice; ruleId: RuleItem["ruleId"]; severity: BriefingSeverity; travelling: boolean };

/** What, if anything, to say about one way of travelling on one day. */
function candidate(day: TravelDay, mode: "drive" | "fly", daysAway: number): Candidate | null {
  const advice = holidayTravelAdvice(day.date, mode);
  if (!advice.period) return null; // ordinary days never become items
  const travelling = day.leg !== "stay";
  const fly = mode === "fly";

  if (advice.severity === "severe" || advice.severity === "heavy") {
    const window = HOLIDAY_WINDOWS[advice.severity];
    if (daysAway > window.mention) return null;
    // In the middle of the stay only the very worst road day earns a line.
    if (!travelling && advice.severity !== "severe") return null;
    const caution = daysAway <= window.caution && mayCaution(advice) && travelling;
    return { advice, ruleId: fly ? "A10" : "H2", severity: caution ? "caution" : "info", travelling };
  }
  if (!travelling) return null;
  if (advice.severity === "moderate") {
    if (fly || daysAway > HOLIDAY_WINDOWS.moderate.mention) return null;
    return { advice, ruleId: "H3", severity: "info", travelling };
  }
  // A calm day worth knowing: the holiday itself, or the quiet middle of a long weekend.
  if (daysAway > HOLIDAY_WINDOWS.calm.mention || !CALM_ROLES.has(advice.role)) return null;
  return { advice, ruleId: "H7", severity: "info", travelling };
}

/**
 * The holiday road and airport items for a plan's travel days.
 *
 *   holidayTravelRule(planFacts(data, { now }))
 *   // [{ ruleId: "H2", headline: "Wed, Dec 23 is typically the hardest day on the roads around Christmas.",
 *   //    detail: "Roads are typically slowest noon–7 PM. If you are driving that day, go before 10 AM.", … }]
 *
 * At most one item per day: on a day with flights the flying item (A10) wins unless only the
 * roads are busy, in which case the item is about the drive to the airport.
 */
export function holidayTravelRule(facts: HolidayTravelInput): RuleItem[] {
  const { plan, today, wording } = facts;
  const byDate = new Map<LocalDate, { item: RuleItem; rank: number }>();

  for (const day of facts.travelDays) {
    if (!day.inUnitedStates || compareDates(day.date, today) < 0) continue;
    const daysAway = diffDays(today, day.date);
    const flying = day.mode === "fly" ? candidate(day, "fly", daysAway) : null;
    const driving = candidate(day, "drive", daysAway);
    // On a day with flights, a busy day in the air leads and a busy road joins it as one more
    // sentence. When only the roads are busy, the item is about the drive to the airport.
    const pick = flying?.ruleId === "A10" ? flying : (driving ?? flying);
    if (!pick) continue;
    const { advice } = pick;
    const roadToo = pick === flying && driving?.ruleId === "H2" ? driving : null;
    const severity = roadToo && SEVERITY_RANK[roadToo.severity] > SEVERITY_RANK[pick.severity] ? roadToo.severity : pick.severity;

    const international = day.flights.some((leg) => leg.international === true);
    const words = describeHolidayDay(advice, { wording, travelling: pick.travelling, airport: day.airport, international });
    const roadWords = roadToo ? describeHolidayDay(roadToo.advice, { wording }) : null;
    const tz = day.firstDeparture?.tz ?? plan.tz;
    const when = day.firstDeparture?.at ?? zonedToUtc(`${day.date}T12:00`, tz).toISOString();
    const toAirport = day.mode === "fly" && advice.mode === "drive";
    const item: RuleItem = {
      ruleId: pick.ruleId,
      subject: `holiday-travel:${day.date}`,
      category: advice.mode === "fly" ? "airport" : "roads",
      severity,
      bucket: { rank: SEVERITY_RANK[severity], label: `${advice.severity} ${advice.mode} day` },
      headline: words.headline,
      detail: [words.windows, words.advice, roadWords?.windows].filter(Boolean).join(" ") || null,
      why: toAirport ? `For the drive to the airport on ${dayText(day.date)}` : `For ${day.what} on ${dayText(day.date)}`,
      explain: words.explain,
      affects: { date: day.date, ...(day.airport ? { airport: day.airport } : {}), ...(day.flights[0] ? { bookingId: day.flights[0].bookingId, timelineKey: day.flights[0].timelineKey } : {}) },
      when,
      directness: day.flights.length > 0 ? "booking" : "place",
      confidence: "rule",
      confidenceFactor: confidenceFactor(advice),
      source: { name: words.sourceName, url: null, asOf: RULES_AS_OF, stale: false, credit: null, revised: true },
    };
    const rank = SEVERITY_RANK[severity] * 10 + (day.leg === "stay" ? 0 : 1);
    const seen = byDate.get(day.date);
    if (!seen || rank > seen.rank) byDate.set(day.date, { item, rank });
  }
  return [...byDate.values()].map((entry) => entry.item);
}

export type BetterDayInput = Pick<PlanFacts, "plan" | "data" | "today">;

/**
 * H5: while flights are not booked, say so when the day they are planned for is a peak flying
 * day and the day before or after is at least two levels calmer.
 *
 *   "Flying Mon, Nov 30 instead of Sun, Nov 29 is forecast to avoid the busiest day."
 */
export function betterFlightDayRule(facts: BetterDayInput): RuleItem[] {
  const { plan, data, today } = facts;
  if (!plan.startDate || plan.kindsNotNeeded.includes("flight")) return [];
  const flightBookings = data.bookings.filter((booking) => booking.kind === "flight" && counts(booking));
  const open = flightBookings.filter((booking) => !isSettled(booking) && booking.details.kind === "flight" && booking.details.segments.length === 0);
  // Something to book: an open flight booking, or flights in use with nothing on record yet.
  if (open.length === 0 && !(flightBookings.length === 0 && plan.kindsInUse.includes("flight"))) return [];

  const search = open.map((booking) => (booking.details.kind === "flight" ? booking.details.search : undefined)).find((s) => s?.departDate) ?? undefined;
  const legs: { which: "out" | "back"; date: LocalDate | null | undefined; from: Parameters<typeof isUnitedStates>[0] }[] = [
    { which: "out", date: search?.departDate ?? plan.startDate, from: plan.origin },
    { which: "back", date: search?.returnDate ?? plan.endDate, from: plan.destination ?? { tz: plan.tz } },
  ];

  const items: RuleItem[] = [];
  for (const leg of legs) {
    if (!leg.date || compareDates(leg.date, today) <= 0 || !isUnitedStates(leg.from)) continue;
    const planned = holidayTravelAdvice(leg.date, "fly");
    if (!planned.period) continue;
    const neighbours = [addDays(leg.date, -1), addDays(leg.date, 1)]
      .filter((date) => compareDates(date, today) > 0)
      .map((date) => holidayTravelAdvice(date, "fly"))
      .filter((other) => severityGap(planned.severity, other.severity) >= 2)
      // The calmest first; between equals, the earlier day on the way out and the later on the way back.
      .sort((a, b) => severityGap(a.severity, b.severity) || (leg.which === "out" ? compareDates(a.date, b.date) : compareDates(b.date, a.date)));
    const calmer = neighbours[0];
    if (!calmer) continue;
    const evidence: Evidence = weaker(planned.evidence, calmer.evidence);
    const holiday = holidayName(planned.period, planned.offset);
    items.push({
      ruleId: "H5",
      subject: `better-flight-day:${leg.which}`,
      category: "airport",
      severity: "info",
      bucket: { rank: 1, label: `${planned.severity} planned, ${calmer.severity} next to it` },
      headline: betterDayHeadline(planned, calmer),
      detail: "Flights are not booked yet, so there is still time to choose.",
      why: `For your ${leg.which === "out" ? "flights there" : "flights home"}, which are not booked yet`,
      explain: `${dayText(leg.date)} falls on a peak flying day around ${holiday}, and the day next to it is usually much quieter. This comes from the usual holiday pattern, not from fares or seats.`,
      affects: { date: leg.date },
      when: zonedToUtc(`${leg.date}T12:00`, plan.tz).toISOString(),
      directness: "place",
      confidence: "rule",
      confidenceFactor: planned.published || evidence === "multi-year" ? 0.9 : evidence === "single-year" ? 0.8 : 0.7,
      action: appAction("Look at flights", planHref(plan.id, "flights")),
      source: { name: planned.published?.label ?? "Holiday travel patterns", url: null, asOf: RULES_AS_OF, stale: false, credit: null, revised: true },
    });
  }
  return items;
}

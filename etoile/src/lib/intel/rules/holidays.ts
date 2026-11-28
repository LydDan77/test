// Public holidays and closures at the destination (product spec 10.5: H1 and H6).
//
//   H6  a public holiday falls inside the stay    from 30 days before the plan starts, and again
//                                                 (if it was put away) from 3 days before the holiday;
//                                                 on the day itself it reads "Today is …"
//   H1  the dates touch a holiday period          once, in the first days after the plan is made, while
//                                                 flights, a stay or a car are still to book
//
// Where the holidays come from: the public-holiday signal for the destination's country when it
// was fetched and has an answer. For a destination in the United States there is also a built-in
// calendar of the federal holidays, so the note about Christmas Day does not depend on a network.
// For any other country with no answer, nothing is said: "we do not know" is never "no holidays".

import { federalHolidays } from "@/lib/shipping";
import { holidayDatesPhrase } from "@/lib/booking";
import { dayText } from "@/lib/people/text";
import { compareDates, diffDays, parseLocalDate, zonedToUtc, type LocalDate } from "@/lib/time";
import type { BriefingSource, PlanSignals } from "../briefing-types";
import { DATA_SOURCES } from "../sources";
import { isUnitedStates } from "./context";
import { planSource, type PlanFacts, type RuleItem } from "./types";
import { clip, joinWords } from "./words";

export type HolidaysInput = Pick<PlanFacts, "plan" | "now" | "today" | "phase" | "daysToStart" | "holiday" | "readiness">;

type Closure = { date: LocalDate; name: string };

const US_NAMES: Record<keyof ReturnType<typeof federalHolidays>, string> = {
  newYear: "New Year's Day",
  mlk: "Martin Luther King Jr. Day",
  presidents: "Presidents' Day",
  memorial: "Memorial Day",
  juneteenth: "Juneteenth",
  independence: "Independence Day",
  labor: "Labor Day",
  columbus: "Columbus Day",
  veterans: "Veterans Day",
  thanksgiving: "Thanksgiving Day",
  christmas: "Christmas Day",
};

/** The US federal holidays that fall between two local dates, oldest first. */
export function usHolidaysBetween(from: LocalDate, to: LocalDate): Closure[] {
  const found: Closure[] = [];
  for (let year = parseLocalDate(from).year; year <= parseLocalDate(to).year; year++) {
    const dates = federalHolidays(year);
    for (const key of Object.keys(dates) as (keyof typeof dates)[]) {
      const date = dates[key];
      if (compareDates(date, from) >= 0 && compareDates(date, to) <= 0) found.push({ date, name: US_NAMES[key] });
    }
  }
  return found.sort((a, b) => compareDates(a.date, b.date));
}

/** Days when a good deal shuts almost everywhere they are kept. */
const BIG_CLOSURE = /christmas day|thanksgiving|new year's day|easter sunday|good friday/i;

function closureWords(holidays: Closure[], unitedStates: boolean): string {
  if (holidays.some((holiday) => BIG_CLOSURE.test(holiday.name))) return "Many shops and restaurants close. Check the hours of anything you are counting on.";
  return unitedStates ? "Banks, post offices and government offices close. Most shops stay open." : "Expect some shops, banks and offices to be closed.";
}

/**
 * The public-holiday note for a plan's stay, and the "your dates include a holiday" note for a
 * plan that has just been made.
 *
 *   holidaysRule(facts, signals.holidays)
 *   // [{ ruleId: "H6", headline: "Fri, Dec 25 is Christmas Day, a public holiday.",
 *   //    detail: "Many shops and restaurants close. Check the hours of anything you are counting on.", … }]
 */
export function holidaysRule(facts: HolidaysInput, holidays: PlanSignals["holidays"]): RuleItem[] {
  const { plan, now, today } = facts;
  if (!plan.startDate || facts.daysToStart === null || facts.phase === "after" || facts.phase === "archived" || facts.phase === "draft") return [];
  const items: RuleItem[] = [];
  const start = plan.startDate;
  const end = plan.endDate ?? start;
  const country = plan.destination?.countryCode?.toUpperCase() ?? null;
  const unitedStates = isUnitedStates(plan.destination ?? { tz: plan.tz });

  // --- H6 ---
  if (facts.daysToStart <= 30) {
    let found: Closure[] | null = null;
    let source: BriefingSource | null = null;
    const answer = (holidays ?? []).find((entry) => entry.result.ok && entry.result.data.coverage === "covered" && (!country || entry.countryCode.toUpperCase() === country));
    if (answer && answer.result.ok && answer.result.data.coverage === "covered") {
      const inStay = (date: LocalDate) => compareDates(date, start) >= 0 && compareDates(date, end) <= 0;
      const byDate = new Map<LocalDate, string>();
      for (const holiday of answer.result.data.holidays) {
        const date = inStay(holiday.date) ? holiday.date : inStay(holiday.observedOn) ? holiday.observedOn : null;
        if (date && !byDate.has(date)) byDate.set(date, holiday.date === date ? holiday.name : `${holiday.name} (observed)`);
      }
      found = [...byDate].map(([date, name]) => ({ date, name })).sort((a, b) => compareDates(a.date, b.date));
      source = { name: DATA_SOURCES.holidays.name, url: DATA_SOURCES.holidays.url, asOf: answer.result.fetchedAt.toISOString(), stale: answer.result.stale, credit: null };
    } else if (unitedStates) {
      found = usHolidaysBetween(start, end);
      source = { name: "US federal holiday calendar", url: null, asOf: now.toISOString(), stale: false, credit: null };
    }

    const ahead = (found ?? []).filter((holiday) => compareDates(holiday.date, today) >= 0);
    if (ahead.length > 0 && source) {
      const first = ahead[0];
      const isToday = first.date === today;
      const near = diffDays(today, first.date) <= 3;
      const headline =
        ahead.length === 1
          ? isToday
            ? `Today is ${first.name}, a public holiday here.`
            : `${dayText(first.date)} is ${first.name}, a public holiday.`
          : `Your dates include ${ahead.length} public holidays: ${joinWords(ahead.slice(0, 3).map((holiday) => `${holiday.name} (${dayText(holiday.date)})`), "and")}.`;
      items.push({
        ruleId: "H6",
        subject: "holiday:closures",
        category: "holiday",
        severity: "info",
        // Told once a month out; put away, it comes back three days before the holiday.
        bucket: { rank: near ? 2 : 1, label: near ? "holiday within three days" : "holiday during the stay" },
        headline: clip(headline, 110),
        detail: closureWords(ahead, unitedStates),
        explain: `${plan.destination?.name ?? "The place you are going"} keeps ${ahead.length === 1 ? "a public holiday" : "public holidays"} while you are there.`,
        affects: { date: first.date, ...(plan.destination ? { place: plan.destination.name } : {}) },
        when: zonedToUtc(`${first.date}T09:00`, plan.tz),
        directness: "place",
        confidence: "official",
        source,
      });
    }
  }

  // --- H1 ---
  const madeDaysAgo = Math.floor((now.getTime() - plan.createdAt.getTime()) / 86_400_000);
  const toBook = facts.readiness.thingsLeft.some((thing) => !thing.waiting && (thing.kind === "stay" || thing.kind === "car" || (thing.kind === "flights" && !thing.key.startsWith("flights:missing"))));
  if (facts.holiday && facts.phase === "upcoming" && madeDaysAgo <= 3 && toBook) {
    items.push({
      ruleId: "H1",
      subject: "holiday-dates",
      category: "holiday",
      severity: "info",
      bucket: { rank: 1, label: "dates touch a holiday period" },
      headline: `${holidayDatesPhrase(facts.holiday)}, when flights, cars and places to stay go early.`,
      detail: "The book-by dates on this plan are earlier because of it.",
      explain: "Around the big holidays the good options sell out sooner, so this plan asks you to book earlier than usual.",
      affects: { date: facts.holiday.anchor },
      when: zonedToUtc(`${start}T12:00`, plan.tz),
      directness: "place",
      confidence: "rule",
      confidenceFactor: 0.9,
      source: planSource(now),
    });
  }
  return items;
}

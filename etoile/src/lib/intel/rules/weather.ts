// Weather (product spec 10.5: W1 to W5, W7, W8, W9).
//
//   W1  typical weather for the dates       while the forecast cannot reach them yet (more than 15 days out)
//   W2  an early outlook                    16 to 8 days out, on the Heads up page only
//   W3  rain, snow or wind on a travel day
//       or a key-moment day                 7 days and closer; "worth a look"
//   W4  a very hot or very cold day         a note from 16 days; "worth a look" inside 7
//   W5  a forecast of something severe      7 days and closer; "important" only on the day or the day before
//   W7  what to pack for                    from 7 days out, refreshed at 2
//   W8  landing around or after sunset      2 days and closer
//   W9  today's weather during the plan     a line for "Today", not an item (todayWeatherLine)
//
// A forecast is a forecast: every item made from one begins "Forecast:" or "Early outlook", and
// typical weather says "typically". Thresholds are written in °F, inches and mph and compared
// in those units whatever the person uses; the numbers shown are the person's own.
//
// The backup forecast source gives no rain chance, snowfall or gusts. The rules then go by the
// rain amount and the sky alone, and say nothing about what they cannot see.

import { clockText, dayText, listOf, lowerFirst, weekdayName } from "@/lib/people/text";
import { addDays, compareDates, diffDays, formatDate, formatDateRange, localDateOf, parseLocalDate, sunTimes, toEpochMs, zonedToUtc, type LocalDate } from "@/lib/time";
import type { BriefingSeverity, BriefingSource, PlaceSignal, PlanSignals } from "../briefing-types";
import { dailyForecastInImperial, UNIT_LABELS, type DailyForecast, type ForecastSignal, type SourceResult } from "../signals";
import { DATA_SOURCES, weatherSourceCredit } from "../sources";
import { planPlace } from "./context";
import { appAction, oneLevelDown, planHref, SEVERITY_RANK, type PlanFacts, type RuleItem } from "./types";
import { amountText, degrees } from "./words";

const HOUR_MS = 3_600_000;
/** How many days past today a forecast reaches at best. */
export const FORECAST_REACH_DAYS = 15;
/** A forecast that could not be refreshed for this long is one level less sure (three hourly refreshes missed). */
const FORECAST_STALE_MS = 3 * HOUR_MS;
/** The most forecast items one place may produce: the soonest and most serious. */
const MAX_PER_PLACE = 3;

export type WeatherInput = Pick<PlanFacts, "plan" | "data" | "now" | "today" | "phase" | "daysToStart" | "timeline" | "units">;
export type WeatherSignals = Pick<PlanSignals, "forecasts" | "typicalWeather">;

type OkForecast = Extract<SourceResult<ForecastSignal>, { ok: true }>;

function forecastSource(result: OkForecast): BriefingSource {
  const credit = weatherSourceCredit(result.data.source ?? "open-meteo");
  return { name: credit.name, url: credit.url, asOf: result.fetchedAt.toISOString(), stale: result.stale, credit: credit.requiredCredit };
}

/** The confidence factor of product spec 10.6 for a forecast this many days ahead. */
function forecastFactor(daysOut: number): number {
  return daysOut <= 3 ? 0.9 : daysOut <= 7 ? 0.7 : 0.5;
}

/** "early December", "mid-December", "late December". */
function partOfMonth(date: LocalDate): string {
  const { day } = parseLocalDate(date);
  const month = formatDate(date, { month: "long" }).split(" ")[0];
  return day <= 10 ? `early ${month}` : day <= 20 ? `mid-${month}` : `late ${month}`;
}

/** Whether a forecast day is wet, for counting "wet days". Works without a rain chance. */
function isWet(day: DailyForecast, imperial: DailyForecast): boolean {
  if (day.precipitationChance !== null) return day.precipitationChance >= 50;
  if (imperial.precipitation !== null) return imperial.precipitation >= 0.1;
  return ["rain", "snow", "thunderstorm", "freezing_rain"].includes(day.condition.sky);
}

function noon(date: LocalDate, tz: string): string {
  return zonedToUtc(`${date}T12:00`, tz).toISOString();
}

type Family = "wet" | "wind" | "temp";
type Finding = { family: Family; ruleId: "W3" | "W4" | "W5"; severity: BriefingSeverity; what: (dayWords: string, place: string) => string; advice: string | null };

/** What, if anything, one forecast day calls for. At most one finding per family. */
function findingsFor(day: DailyForecast, units: WeatherInput["units"], daysOut: number, mattersForRain: boolean): Finding[] {
  const us = dailyForecastInImperial(day, units);
  const unit = UNIT_LABELS[units];
  const out: Finding[] = [];
  const close = daysOut <= 7;
  const severeLevel: BriefingSeverity = daysOut <= 1 ? "alert" : "caution";

  // --- rain, snow, storms ---
  const snowIn = us.snowfall ?? 0;
  const rainIn = us.precipitation ?? 0;
  const thunder = day.condition.code >= 95 && day.condition.code <= 99;
  const snowText = day.snowfall !== null ? ` (${amountText(day.snowfall, unit.snow)})` : "";
  const rainText = day.precipitation !== null ? amountText(day.precipitation, unit.rain) : null;
  if (close && snowIn > 4) {
    out.push({ family: "wet", ruleId: "W5", severity: severeLevel, what: (when, place) => `Forecast: heavy snow in ${place} on ${when}${snowText}.`, advice: "Leave extra time, and keep an eye on flights." });
  } else if (close && rainIn > 2) {
    out.push({ family: "wet", ruleId: "W5", severity: severeLevel, what: (when, place) => `Forecast: very heavy rain in ${place} on ${when}${rainText ? ` (${rainText})` : ""}.`, advice: "Leave extra time, and keep an eye on flights." });
  } else if (close && thunder) {
    out.push({ family: "wet", ruleId: "W5", severity: severeLevel, what: (when, place) => `Forecast: thunderstorms in ${place} on ${when}.`, advice: "Storms can hold flights on the ground for a while." });
  } else if (close && mattersForRain && snowIn >= 1) {
    out.push({ family: "wet", ruleId: "W3", severity: "caution", what: (when, place) => `Forecast: snow in ${place} on ${when}${snowText}.`, advice: "Leave a little extra time." });
  } else if (close && mattersForRain && rainIn >= 0.25 && (day.precipitationChance !== null ? day.precipitationChance >= 60 : ["rain", "thunderstorm", "freezing_rain", "snow"].includes(day.condition.sky))) {
    const chance = day.precipitationChance !== null ? `${Math.round(day.precipitationChance)}% chance` : null;
    const numbers = [chance, rainText].filter(Boolean).join(", ");
    out.push({ family: "wet", ruleId: "W3", severity: "caution", what: (when, place) => `Forecast: rain likely in ${place} on ${when}${numbers ? ` (${numbers})` : ""}.`, advice: "Worth having a plan for indoors." });
  }

  // --- wind ---
  if (close && us.windGust !== null && day.windGust !== null) {
    const gust = `gusts to ${Math.round(day.windGust)} ${unit.wind}`;
    if (us.windGust > 50) out.push({ family: "wind", ruleId: "W5", severity: severeLevel, what: (when, place) => `Forecast: very strong wind in ${place} on ${when} (${gust}).`, advice: "Wind like this can delay flights." });
    else if (mattersForRain && us.windGust >= 40) out.push({ family: "wind", ruleId: "W3", severity: "caution", what: (when, place) => `Forecast: strong wind in ${place} on ${when} (${gust}).`, advice: null });
  }

  // --- heat and cold ---
  const level: BriefingSeverity = close ? "caution" : "info";
  if (us.high !== null && day.high !== null && us.high >= 95) {
    const high = day.high;
    out.push({ family: "temp", ruleId: "W4", severity: level, what: (when, place) => `Forecast: ${when} reaches ${degrees(high)} in ${place}.`, advice: "Plan anything outdoors for the morning." });
  } else if (us.low !== null && day.low !== null && us.low <= 20) {
    const low = day.low;
    out.push({ family: "temp", ruleId: "W4", severity: level, what: (when, place) => `Forecast: ${when} drops to ${degrees(low)} in ${place}.`, advice: "Pack warm layers." });
  }
  return out;
}

/** What a day is to the plan at a place, for after the date: ", the day you arrive". Null for an ordinary day. */
function dayContext(facts: WeatherInput, signal: PlaceSignal<ForecastSignal>, date: LocalDate): string | null {
  if (signal.role === "departure_airport") return "the day you fly";
  if (signal.role === "connection_airport") return "the day you connect there";
  if (signal.role === "arrival_airport") return "the day you land";
  const moment = facts.timeline.find((item) => item.isKeyMoment && item.status !== "cancelled" && item.localDate === date);
  // The title as the person wrote it: lower-casing would spoil "Christmas Eve dinner".
  if (moment) return `the day of ${moment.title}`;
  if (signal.role === "destination" && date === facts.plan.startDate) return "the day you arrive";
  if (signal.role === "destination" && date === facts.plan.endDate) return "the day you leave";
  return null;
}

/**
 * The weather items for one plan, from the forecasts and the typical weather already fetched.
 *
 *   weatherRule(planFacts(data, { now }), { forecasts, typicalWeather })
 *   // [{ ruleId: "W3", headline: "Forecast: rain likely in Orlando on Sat, Dec 19, the day you arrive (70% chance, 0.4 in).", … }]
 *
 * A signal that was not asked for, or that failed, produces nothing: never "no rain expected".
 */
export function weatherRule(facts: WeatherInput, signals: WeatherSignals): RuleItem[] {
  const { plan, now } = facts;
  if (!plan.startDate || facts.phase === "after" || facts.phase === "archived" || facts.daysToStart === null) return [];
  const items: RuleItem[] = [];
  const start = plan.startDate;
  const end = plan.endDate ?? start;
  const placeName = plan.destination?.name ?? "your destination";

  // --- W1: typical weather, while no forecast reaches the dates ---
  const typical = signals.typicalWeather;
  if (typical?.ok && facts.daysToStart > FORECAST_REACH_DAYS) {
    const t = typical.data;
    const cold = (t.units === "imperial" ? t.low : (t.low * 9) / 5 + 32) <= 32;
    // Said the way a neighbour would, and the way the family's page says it (finding D15):
    // "Orlando is usually about 71° by day in late December."
    const wet = t.typicalWetDays === 0 ? `it rarely ${cold ? "rains or snows" : "rains"} then` : `it usually ${cold ? "rains or snows" : "rains"} on about ${t.typicalWetDays} ${t.typicalWetDays === 1 ? "day" : "days"} in ${t.days}`;
    items.push({
      ruleId: "W1",
      subject: "weather:typical",
      category: "weather",
      severity: "info",
      bucket: { rank: 1, label: "typical weather" },
      headline: `${placeName} is usually about ${degrees(t.high)} by day in ${partOfMonth(t.startDate)}.`,
      detail: `About ${degrees(t.low)} at night, and ${wet}. A forecast takes over about two weeks ahead.`,
      explain: `Your dates are too far off for a forecast, so this is what the weather usually does there on those dates, from the same dates in ${t.years.length} past years.`,
      affects: { date: start, place: placeName },
      when: noon(start, plan.tz),
      directness: "place",
      confidence: "forecast",
      confidenceFactor: 0.5,
      source: { name: DATA_SOURCES.typicalWeather.name, url: DATA_SOURCES.typicalWeather.url, asOf: typical.fetchedAt.toISOString(), stale: typical.stale, credit: DATA_SOURCES.typicalWeather.requiredCredit },
    });
  }

  for (const signal of signals.forecasts ?? []) {
    const result = signal.result;
    if (!result.ok) continue;
    const today = localDateOf(now, signal.tz);
    const source = forecastSource(result);
    const tooOld = result.stale && now.getTime() - result.fetchedAt.getTime() > FORECAST_STALE_MS;
    const days = result.data.days.filter((day) => compareDates(day.date, today) >= 0 && compareDates(day.date, signal.dates.from) >= 0 && compareDates(day.date, signal.dates.to) <= 0);
    if (days.length === 0) continue;
    const units = result.data.units;
    const isThere = signal.role === "destination" || signal.role === "stop";

    // --- W2: the early outlook ---
    if (signal.role === "destination" && facts.daysToStart >= 8 && facts.daysToStart <= 16) {
      const highs = days.map((day) => day.high).filter((high): high is number => high !== null);
      if (highs.length > 0) {
        const low = Math.round(Math.min(...highs));
        const high = Math.round(Math.max(...highs));
        const wetDays = days.filter((day) => isWet(day, dailyForecastInImperial(day, units))).length;
        const wet = wetDays === 0 ? "mostly dry" : wetDays === 1 ? "1 wet day" : `${wetDays} wet days`;
        const last = days[days.length - 1].date;
        const partial = compareDates(last, end) < 0;
        items.push({
          ruleId: "W2",
          subject: `weather:${signal.key}:outlook`,
          category: "weather",
          severity: "info",
          bucket: { rank: 1, label: "early outlook" },
          headline: `Early outlook for ${formatDateRange(days[0].date, last)}: highs ${low === high ? `${high}°` : `${low}–${high}°`}, ${wet}.`,
          detail: [`Firms up by ${formatDate(addDays(start, -7))}.`, partial ? `The forecast only reaches ${formatDate(last)} so far.` : null].filter(Boolean).join(" "),
          explain: "The forecast has just begun to reach your dates. This far out it is a rough guide.",
          affects: { date: days[0].date, place: signal.label },
          when: noon(start, plan.tz),
          directness: "place",
          confidence: "forecast",
          confidenceFactor: 0.5,
          source,
          showOnHome: false,
        });
      }
    }

    // --- W3, W4, W5: single days ---
    const found: { item: RuleItem; rank: number; date: LocalDate }[] = [];
    for (const day of days) {
      const daysOut = diffDays(today, day.date);
      if (daysOut > 16) continue;
      const context = dayContext(facts, signal, day.date);
      for (const finding of findingsFor(day, units, daysOut, context !== null)) {
        const severity = tooOld ? oneLevelDown(finding.severity) : finding.severity;
        const when = context ? `${dayText(day.date)}, ${context}` : dayText(day.date);
        found.push({
          date: day.date,
          rank: SEVERITY_RANK[severity],
          item: {
            ruleId: finding.ruleId,
            subject: `weather:${signal.key}:${day.date}:${finding.family}`,
            category: "weather",
            severity,
            bucket: { rank: SEVERITY_RANK[severity], label: `${finding.ruleId} ${finding.family}` },
            headline: finding.what(when, signal.label),
            detail: finding.advice,
            why: `For ${isThere ? `your time in ${signal.label}` : `your flight through ${signal.label}`} on ${dayText(day.date)}`,
            explain: "The forecast for a day of your plan crosses a threshold worth knowing about. It is a forecast, not an official warning.",
            affects: { date: day.date, place: signal.label, ...(signal.airport ? { airport: signal.airport } : {}) },
            when: noon(day.date, signal.tz),
            directness: context ? "booking" : "place",
            confidence: "forecast",
            confidenceFactor: forecastFactor(daysOut),
            action: context && isThere ? appAction("Open the schedule", planHref(plan.id, "schedule")) : null,
            source,
          },
        });
      }
    }
    found.sort((a, b) => b.rank - a.rank || compareDates(a.date, b.date));
    items.push(...found.slice(0, MAX_PER_PLACE).map((entry) => entry.item));

    // --- W7: what to pack for ---
    if (signal.role === "destination" && facts.phase === "upcoming" && facts.daysToStart <= 7) {
      const highs = days.map((day) => day.high).filter((value): value is number => value !== null);
      const lows = days.map((day) => day.low).filter((value): value is number => value !== null);
      if (highs.length > 0 && lows.length > 0) {
        const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
        const wetDays = days.filter((day) => isWet(day, dailyForecastInImperial(day, units)));
        const snowy = wetDays.some((day) => day.condition.sky === "snow");
        const word = snowy ? "snow" : "rain";
        const wet = wetDays.length === 0 ? "" : wetDays.length === 1 ? ` and ${word} on ${weekdayName(wetDays[0].date)}` : ` and ${word} on ${wetDays.length} days`;
        items.push({
          ruleId: "W7",
          subject: "weather:packing",
          category: "weather",
          severity: "info",
          // "Refreshed at 2": a packing line put away a week out comes back once, two days before.
          bucket: { rank: facts.daysToStart <= 2 ? 2 : 1, label: facts.daysToStart <= 2 ? "packing, two days out" : "packing, a week out" },
          headline: `Pack for ${degrees(mean(highs))} / ${degrees(mean(lows))}${wet}.`,
          detail: `Forecast for ${signal.label}, ${formatDateRange(days[0].date, days[days.length - 1].date)}.`,
          explain: "A week before you leave, the forecast for your dates is good enough to pack by.",
          affects: { date: start, place: signal.label },
          when: noon(start, plan.tz),
          directness: "place",
          confidence: "forecast",
          confidenceFactor: forecastFactor(facts.daysToStart),
          action: appAction("Open the packing list", planHref(plan.id)),
          source,
        });
      }
    }
  }
  return items;
}

/**
 * W9: one line of today's weather at the plan's place, for "Today" while the plan is under way.
 * Not a heads-up item. Null when there is no forecast for today.
 *
 *   todayWeatherLine(facts, signals)?.text   // "Today in Orlando: 78° / 61°, light showers."
 */
export function todayWeatherLine(facts: Pick<PlanFacts, "plan" | "now" | "phase">, signals: WeatherSignals): { text: string; source: BriefingSource } | null {
  if (facts.phase !== "during") return null;
  const signal = (signals.forecasts ?? []).find((candidate) => candidate.role === "destination" && candidate.result.ok);
  if (!signal || !signal.result.ok) return null;
  const today = localDateOf(facts.now, signal.tz);
  const day = signal.result.data.days.find((candidate) => candidate.date === today);
  if (!day || day.high === null || day.low === null) return null;
  const sky = day.condition.sky === "unknown" ? "" : `, ${lowerFirst(day.condition.label)}`;
  return { text: `Today in ${signal.label}: ${degrees(day.high)} / ${degrees(day.low)}${sky}.`, source: forecastSource(signal.result) };
}

export type SunsetInput = Pick<PlanFacts, "plan" | "data" | "now" | "board" | "wording" | "airports">;

/**
 * W8: someone lands within two hours of sunset, or after it, with a drive still ahead.
 * From the plan's own flights and the sun's position; no signal is needed.
 */
export function sunsetRule(facts: SunsetInput): RuleItem[] {
  const { now } = facts;
  const items: RuleItem[] = [];
  const seenDays = new Set<LocalDate>();
  for (const row of facts.board.arrivals.rows) {
    if (row.mode !== "flight" || !row.at || !row.localDate || row.past || row.here || row.status.value === "cancelled") continue;
    const landing = toEpochMs(row.at.at);
    if (landing - now.getTime() > 48 * HOUR_MS || seenDays.has(row.localDate)) continue;
    const airport = row.place.iata ? facts.airports(row.place.iata) : null;
    const where = airport ? { lat: airport.lat, lon: airport.lon } : planPlace(facts.data);
    if (!where || where.lat === undefined || where.lon === undefined) continue;
    let sun: ReturnType<typeof sunTimes>;
    try {
      sun = sunTimes(where.lat, where.lon, row.localDate, row.at.tz);
    } catch {
      continue; // coordinates or a zone that cannot be used: say nothing
    }
    if (sun.kind !== "normal" || !sun.sunset) continue;
    let sunsetAt = sun.sunset;
    let approximate = sun.approximate;
    // A landing in the small hours is after the sunset of the evening before: 12:10 AM is as
    // dark as 11:50 PM. It stops counting an hour before sunrise, when the drive will be in light.
    let nightBefore = false;
    if (sun.sunrise && landing < sun.sunrise.getTime()) {
      if (landing >= sun.sunrise.getTime() - HOUR_MS) continue;
      try {
        const eve = sunTimes(where.lat, where.lon, addDays(row.localDate, -1), row.at.tz);
        if (eve.kind !== "normal" || !eve.sunset) continue;
        sunsetAt = eve.sunset;
        approximate = eve.approximate;
        nightBefore = true;
      } catch {
        continue;
      }
    }
    const sunset = sunsetAt.getTime();
    if (landing < sunset - 2 * HOUR_MS) continue;
    seenDays.add(row.localDate);
    const mine = row.personIds.some((id) => facts.data.people.find((person) => person.id === id)?.role === "organizer");
    const who = mine ? "You" : row.firstNames.length > 0 && row.firstNames.length <= 3 ? listOf(row.firstNames) : row.partyName;
    const land = mine || row.headCount !== 1 ? "land" : "lands";
    const sunsetText = `${approximate ? "about " : ""}${clockText(sunsetAt, row.at.tz, facts.wording)}`;
    const landsAt = clockText(row.at.at, row.at.tz, facts.wording);
    items.push({
      ruleId: "W8",
      subject: `sunset:${row.localDate}`,
      category: "weather",
      severity: "info",
      bucket: { rank: 1, label: "landing around sunset" },
      headline: nightBefore ? `${who} ${land} at ${landsAt}, and the sun set at ${sunsetText} the evening before.` : `${who} ${land} at ${landsAt} and sunset is ${sunsetText}.`,
      detail: landing < sunset ? "Expect to arrive after dark." : "It will be dark for the drive from the airport.",
      why: `For ${row.flight?.designator ?? "the flight"} on ${dayText(row.localDate)}`,
      explain: "A flight on your plan lands within two hours of sunset or after it, with a drive still to come.",
      affects: { date: row.localDate, at: row.at, personIds: row.personIds, ...(row.place.iata ? { airport: row.place.iata } : {}), ...(row.flight?.bookingId ? { bookingId: row.flight.bookingId } : {}) },
      when: row.at.at,
      directness: "booking",
      confidence: "plan",
      source: { name: "Your plan, and the sun", url: null, asOf: now.toISOString(), stale: false, credit: null },
    });
  }
  return items;
}

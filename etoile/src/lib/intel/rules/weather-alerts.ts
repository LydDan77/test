// Official weather alerts (product spec 10.5, rule W6). United States only: the National
// Weather Service is the source, and a place it does not cover produces nothing at all.
//
// When it speaks (product spec 10.3):
//   more than 7 days before the plan reaches that place    never
//   7 to 3 days before                                     only when the alert's own period overlaps the plan's days there
//   2 days before, and while the plan is there             any alert in force; one that is due to end
//                                                          before the plan gets there is only ever a note
//
// How much it matters, from the service's own fields:
//   severity Extreme or Severe with urgency Immediate or Expected    "important"
//   severity Moderate, or any "Watch"                                "worth a look"
//   a travel-relevant Advisory (winter weather, fog, wind, heat,
//   flood) on a day people are travelling                            "worth a look"
//   everything else (Minor, marine, rip current, air quality …)      a note
//
// Several alerts for the same event at the same place become one item. An official alert takes
// the place of a forecast heads-up for the same kind of weather on the same days.

import { clockText, dayText } from "@/lib/people/text";
import { addDays, compareDates, diffDays, localDateOf, toEpochMs, zonedToUtc, type LocalDate } from "@/lib/time";
import type { BriefingSeverity, PlaceSignal, PlanSignals } from "../briefing-types";
import type { WeatherAlert, WeatherAlertsSignal } from "../signals";
import { DATA_SOURCES } from "../sources";
import { appAction, oneLevelDown, planHref, SEVERITY_RANK, type PlanFacts, type RuleItem } from "./types";
import { clip } from "./words";

const MINUTE_MS = 60_000;
/** Alerts refresh every two minutes; three missed refreshes make the copy one level less sure. */
const ALERTS_STALE_MS = 6 * MINUTE_MS;

export type WeatherAlertsInput = Pick<PlanFacts, "plan" | "now" | "wording">;

const TRAVEL_ADVISORY = /winter weather|dense fog|freezing fog|wind|heat|flood|snow|ice|blowing dust/i;

/**
 * The level the product gives an official alert. `onTravelDay` says whether its period touches
 * a day people are travelling through the place.
 */
export function alertLevel(alert: Pick<WeatherAlert, "event" | "severity" | "urgency">, onTravelDay: boolean): BriefingSeverity {
  const serious = alert.severity === "extreme" || alert.severity === "severe";
  if (serious && (alert.urgency === "immediate" || alert.urgency === "expected")) return "alert";
  if (alert.severity === "moderate" || serious || /\bwatch\b/i.test(alert.event)) return "caution";
  if (/\badvisory\b/i.test(alert.event) && TRAVEL_ADVISORY.test(alert.event) && onTravelDay) return "caution";
  return "info";
}

/** Which family of forecast heads-up an alert covers, so the forecast one can step aside. */
function forecastFamily(event: string): "wet" | "wind" | "temp" | null {
  if (/snow|winter|blizzard|ice|freez|rain|flood|thunder|tornado|hurricane|tropical|storm surge/i.test(event)) return "wet";
  if (/wind|gale/i.test(event)) return "wind";
  if (/heat|cold|chill|frost/i.test(event)) return "temp";
  return null;
}

const ROLE_SUFFIX: Record<PlaceSignal<unknown>["role"], string> = {
  destination: "",
  stop: "",
  departure_airport: ", where you fly from",
  connection_airport: ", on your connection",
  arrival_airport: ", where you land",
};

/**
 * Official weather alert items for one plan.
 *
 *   weatherAlertsRule(facts, signals.weatherAlerts)
 *   // [{ ruleId: "W6", headline: "Winter Storm Warning in DEN until 1:00 PM Thu, Dec 24 (NWS), on your connection.", … }]
 */
export function weatherAlertsRule(facts: WeatherAlertsInput, alerts: PlanSignals["weatherAlerts"]): RuleItem[] {
  const { plan, now } = facts;
  const items = new Map<string, { item: RuleItem; rank: number; ends: number }>();

  for (const signal of alerts ?? []) {
    const result = signal.result;
    if (!result.ok || result.data.coverage !== "covered") continue;
    const today = localDateOf(now, signal.tz);
    const daysUntil = diffDays(today, signal.dates.from);
    const there = compareDates(today, signal.dates.from) >= 0 && compareDates(today, signal.dates.to) <= 0;
    if (daysUntil > 7 || compareDates(today, signal.dates.to) > 0) continue;

    const windowStart = zonedToUtc(`${signal.dates.from}T00:00`, signal.tz).getTime();
    const windowEnd = zonedToUtc(`${addDays(signal.dates.to, 1)}T00:00`, signal.tz).getTime();
    const tooOld = result.stale && now.getTime() - result.fetchedAt.getTime() > ALERTS_STALE_MS;
    const isAirport = signal.role !== "destination" && signal.role !== "stop";

    for (const alert of result.data.alerts as WeatherAlertsSignal["alerts"]) {
      const starts = toEpochMs(alert.startsAt);
      const ends = alert.endsAt ? toEpochMs(alert.endsAt) : starts + 24 * 60 * MINUTE_MS;
      if (ends <= now.getTime()) continue;
      const overlaps = starts < windowEnd && ends > windowStart;
      // A week to three days out, an alert that will be over before the plan gets there is not news.
      if (!there && daysUntil > 2 && !overlaps) continue;

      let severity = alertLevel(alert, isAirport || overlaps);
      // In force now but due to end before the plan gets there: worth knowing, and no more than that.
      const overBeforehand = !there && !overlaps;
      if (overBeforehand) severity = "info";
      if (tooOld) severity = oneLevelDown(severity);
      const until = alert.endsAt ? ` until ${clockText(alert.endsAt, signal.tz, facts.wording)} ${dayText(localDateOf(alert.endsAt, signal.tz))}` : "";
      const subject = `alert:${slug(alert.event)}:${signal.key}`;
      const family = forecastFamily(alert.event);
      const coveredDays: LocalDate[] = [];
      if (family) {
        const first = localDateOf(Math.max(starts, now.getTime()), signal.tz);
        const last = localDateOf(ends, signal.tz);
        for (let date = first; compareDates(date, last) <= 0 && coveredDays.length < 10; date = addDays(date, 1)) coveredDays.push(date);
      }
      const item: RuleItem = {
        ruleId: "W6",
        subject,
        category: "weather",
        severity,
        bucket: { rank: SEVERITY_RANK[severity], label: `${alert.severity} ${alert.urgency}` },
        // The event's name is the weather service's own text and can run on: this one may be cut.
        headline: clip(`${alert.event} in ${signal.label}${until} (${DATA_SOURCES.weatherAlerts.name})${ROLE_SUFFIX[signal.role]}.`, 110),
        detail: [overBeforehand ? "It is due to end before you are there." : null, firstSentence(alert.instruction) ?? firstSentence(alert.description)].filter(Boolean).join(" ") || null,
        why: isAirport ? `For your flight through ${signal.label} on ${dayText(signal.dates.from)}` : `For your time in ${signal.label}`,
        explain: `An official ${DATA_SOURCES.weatherAlerts.fullName} alert is in force for ${alert.area ? clip(alert.area, 80) : signal.label}.`,
        affects: { place: signal.label, date: signal.dates.from, ...(signal.airport ? { airport: signal.airport } : {}) },
        when: new Date(Math.max(starts, now.getTime())),
        directness: isAirport ? "booking" : "place",
        confidence: "official",
        action: isAirport ? appAction("Open your flights", planHref(plan.id, "flights")) : null,
        source: { name: DATA_SOURCES.weatherAlerts.fullName, url: DATA_SOURCES.weatherAlerts.url, asOf: result.fetchedAt.toISOString(), stale: result.stale, credit: null },
        replaces: family ? coveredDays.map((date) => `weather:${signal.key}:${date}:${family}`) : undefined,
      };
      // Several alerts for one event at one place: keep the most serious, and the one that lasts longest.
      const seen = items.get(subject);
      const rank = SEVERITY_RANK[severity];
      if (!seen || rank > seen.rank || (rank === seen.rank && ends > seen.ends)) {
        if (seen?.item.replaces && item.replaces) item.replaces = [...new Set([...seen.item.replaces, ...item.replaces])];
        items.set(subject, { item, rank, ends });
      }
    }
  }
  return [...items.values()].map((entry) => entry.item);
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** The first sentence of the service's text, tidied, at most 160 characters. Null when there is none. */
function firstSentence(text: string | null): string | null {
  if (!text) return null;
  const tidy = text.replace(/\s+/g, " ").trim();
  if (!tidy) return null;
  const end = tidy.search(/[.?!](\s|$)/);
  let first = (end === -1 ? tidy : tidy.slice(0, end + 1)).replace(/!$/, ".");
  // The service sometimes writes in capitals. Calm it down.
  if (!/[a-z]/.test(first)) first = first[0] + first.slice(1).toLowerCase();
  return clip(first, 160);
}

// Airports (product spec 10.5: A1 to A8). FAA status for the airports of recorded flights, and
// only close to the flight: from 24 hours before it leaves until it lands. Airport status for a
// flight three weeks away is not information.
//
//   A1  the airport is closed to airline flights          "important"
//   A2  flights into it are being held (a ground stop)    "important" inside 6 hours of the flight, else "worth a look"
//   A3  flights into it are being metered                 "important" from 45 minutes on average, "worth a look" from 15
//   A4  arrivals or departures running late               "worth a look" from 15 minutes; "important" at 60 or more inside
//                                                         6 hours; a rising delay counts one band higher inside 6 hours
//   A5  planes are being de-iced                          a note
//   A6  the feed is healthy and lists nothing             one line, on the flight's own day only
//   A7  the feed could not be read                        one line, with the FAA's page to look at
//   A8  check-in is open                                  from 24 hours before the first flight of a journey
//
// Keeping quiet (product spec 10.7): nothing under 15 minutes; a delay under 30 minutes only
// once the FAA's entry has stood for a couple of refreshes; everything at one airport is one
// item. And "no delays" is only ever said for a real, healthy answer.
//
// The FAA sees airports, not flights: an item never says a flight is late or on time.

import { flightStatusLinks } from "@/lib/booking";
import { clockText } from "@/lib/people/text";
import { localDateOf, toEpochMs } from "@/lib/time";
import type { BriefingSeverity, PlanSignals } from "../briefing-types";
import { airportStatusOf, formatMinuteRange, formatMinutes, type AirportEvent, type AirportEventKind } from "../signals";
import { DATA_SOURCES } from "../sources";
import { isOrganizersFlight } from "./context";
import { appAction, oneLevelDown, outsideAction, planHref, planSource, SEVERITY_RANK, type FlightLeg, type PlanFacts, type RuleItem } from "./types";
import { clip, joinWords } from "./words";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** The feed refreshes every minute; three missed refreshes make the copy one level less sure. */
const AIRPORT_STALE_MS = 3 * MINUTE_MS;
/** A short delay is mentioned once the FAA's entry has stood this long (two refreshes). */
const PERSISTED_MS = 2 * MINUTE_MS;
/** Airport status matters from this long before a flight leaves. */
export const AIRPORT_WINDOW_HOURS = 24;

export type AirportsInput = Pick<PlanFacts, "now" | "flights" | "wording">;

/** The booked flights that are close enough for airport status to matter: leaving within 24 hours, or in the air. */
export function flightsInAirportWindow(flights: readonly FlightLeg[], now: Date): FlightLeg[] {
  const t = now.getTime();
  return flights.filter((leg) => leg.booked && toEpochMs(leg.departs.at) - t <= AIRPORT_WINDOW_HOURS * HOUR_MS && toEpochMs(leg.arrives.at) > t);
}

const SOURCE_TAG = `(${DATA_SOURCES.airportStatus.name})`;

/** The delay, in minutes, an event is about: the top of its range, else its average. Null when the FAA gives none. */
function delayMinutes(event: AirportEvent): number | null {
  return event.delay?.maxMinutes ?? event.delay?.averageMinutes ?? event.delay?.minMinutes ?? null;
}

function levelOf(event: AirportEvent, hoursToFlight: number): BriefingSeverity | null {
  const inside6 = hoursToFlight <= 6;
  const minutes = delayMinutes(event);
  switch (event.kind) {
    case "closure":
      return "alert";
    case "ground_stop":
      return inside6 ? "alert" : "caution";
    case "ground_delay": {
      const average = event.delay?.averageMinutes ?? minutes;
      if (average !== null && average < 15) return null;
      return average !== null && average >= 45 ? "alert" : "caution";
    }
    case "arrival_delay":
    case "departure_delay": {
      if (minutes === null || minutes < 15) return null;
      if (inside6 && (minutes >= 60 || (event.delay?.trend === "increasing" && minutes >= 30))) return "alert";
      return "caution";
    }
    case "deicing":
      return "info";
  }
}

/** A value band that only rises as things get worse, for bringing a dismissed item back. */
function bandOf(event: AirportEvent, level: BriefingSeverity): { rank: number; label: string } {
  const minutes = delayMinutes(event) ?? 0;
  const band = minutes >= 60 ? 3 : minutes >= 30 ? 2 : minutes >= 15 ? 1 : 0;
  const kindRank: Record<AirportEventKind, number> = { deicing: 0, departure_delay: 1, arrival_delay: 1, ground_delay: 2, ground_stop: 3, closure: 4 };
  const label = event.kind === "closure" ? "closed" : event.kind === "ground_stop" ? "flights held" : event.kind === "deicing" ? "de-icing" : band === 3 ? "delay 60 or more" : band === 2 ? "delay 30 to 59" : "delay 15 to 29";
  return { rank: SEVERITY_RANK[level] * 100 + kindRank[event.kind] * 10 + band, label };
}

/**
 * Airport status items for the flights that are close.
 *
 *   airportStatusRule(facts, signals.airportStatus)
 *   // [{ ruleId: "A4", headline: "SEA departures are running 30–45 minutes late, and getting longer (FAA).",
 *   //    why: "For AS 1054, leaving SEA at 10:25 AM", action: { label: "Track AS 1054 on FlightAware", … }, … }]
 *
 * `status` left out (not asked) gives nothing. A failed result gives the one "unavailable" line.
 */
export function airportStatusRule(facts: AirportsInput, status: PlanSignals["airportStatus"]): RuleItem[] {
  const { now, wording } = facts;
  const close = flightsInAirportWindow(facts.flights, now);
  if (close.length === 0 || status === undefined || status === null) return [];

  // Every way a close flight touches an airport: where it leaves from and where it lands. An
  // airport where she changes planes is both, so it has two entries (the landing of one flight
  // and the departure of the next), and a delay either way is seen. The soonest flight for
  // each way is the one that counts.
  type Touch = { leg: FlightLeg; end: "origin" | "destination" };
  const touches = new Map<string, Touch[]>();
  const touch = (code: string, entry: Touch) => {
    const list = touches.get(code) ?? [];
    if (!list.some((other) => other.end === entry.end)) list.push(entry);
    touches.set(code, list);
  };
  for (const leg of close) {
    const departed = toEpochMs(leg.departs.at) <= now.getTime();
    if (!departed) touch(leg.originIata, { leg, end: "origin" });
    touch(leg.destinationIata, { leg, end: "destination" });
  }

  const items: RuleItem[] = [];
  const source = status.ok
    ? { name: DATA_SOURCES.airportStatus.name, url: DATA_SOURCES.airportStatus.url, asOf: status.fetchedAt.toISOString(), stale: status.stale, credit: null }
    : { name: DATA_SOURCES.airportStatus.name, url: DATA_SOURCES.airportStatus.url, asOf: (status.lastGoodAt ?? now).toISOString(), stale: true, credit: null };
  const tooOld = status.ok && status.stale && now.getTime() - status.fetchedAt.getTime() > AIRPORT_STALE_MS;
  const clear: string[] = [];
  let unknown = false;

  for (const [code, ways] of touches) {
    const state = airportStatusOf(status, code);

    if (state.state === "unavailable") {
      // The whole feed failing is worth one line. An airport that simply was not asked about,
      // or that the FAA does not cover, is not.
      if (!status.ok) unknown = true;
      continue;
    }
    if (state.state === "no_delays") {
      // The one reassurance allowed: on the flight's own day, at the airport it leaves from.
      if (ways.some(({ leg, end }) => end === "origin" && !leg.isConnection && localDateOf(now, leg.departs.tz) === leg.departDate)) clear.push(code);
      continue;
    }

    const fetchedAt = status.ok ? status.fetchedAt.getTime() : now.getTime();
    // An event is kept when it matters for any way a flight touches the airport, at the level
    // of the way it matters most for.
    const worth: { event: AirportEvent; level: BriefingSeverity; way: Touch }[] = [];
    for (const event of state.events) {
      let best: { level: BriefingSeverity; way: Touch } | null = null;
      for (const way of ways) {
        // Which way a delay runs matters: departures where the flight leaves, arrivals where it lands.
        if ((event.kind === "arrival_delay" || event.kind === "departure_delay") && (event.kind === "departure_delay") !== (way.end === "origin")) continue;
        const level = levelOf(event, (toEpochMs(way.leg.departs.at) - now.getTime()) / HOUR_MS);
        if (!level) continue;
        if (event.kind === "arrival_delay" || event.kind === "departure_delay") {
          const minutes = delayMinutes(event) ?? 0;
          const since = event.updatedAt ?? event.startsAt;
          if (minutes < 30 && !(since !== null && fetchedAt - toEpochMs(since) >= PERSISTED_MS)) continue;
        }
        if (!best || SEVERITY_RANK[level] > SEVERITY_RANK[best.level]) best = { level, way };
      }
      if (best) worth.push({ event, ...best });
    }
    worth.sort((a, b) => SEVERITY_RANK[b.level] - SEVERITY_RANK[a.level]);
    if (worth.length === 0) continue;

    const lead = worth[0];
    const { leg, end } = lead.way;
    const moment = end === "origin" ? leg.departs : leg.arrives;
    const why = `For ${leg.designator}, ${end === "origin" ? "leaving" : "landing at"} ${code} at ${clockText(moment.at, moment.tz, wording)}${leg.isConnection && end === "origin" ? " (your connection)" : ""}`;
    const tracker = flightStatusLinks({ airlineIata: leg.airlineIata, flightNumber: leg.flightNumber, departsAt: leg.departs.at, originTz: leg.departs.tz })[0];
    const severity = tooOld ? oneLevelDown(lead.level) : lead.level;
    const ruleId = lead.event.kind === "closure" ? "A1" : lead.event.kind === "ground_stop" ? "A2" : lead.event.kind === "ground_delay" ? "A3" : lead.event.kind === "deicing" ? "A5" : "A4";
    const others = worth.slice(1).map((entry) => entry.event.description);
    const because = lead.event.reason ? `Because of ${lead.event.reason}.` : null;
    items.push({
      ruleId,
      subject: `airport:${code}`,
      category: "airport",
      severity,
      bucket: bandOf(lead.event, severity),
      headline: clip(headlineFor(lead.event, code, moment.tz, facts), 110),
      detail: [because, ...others].filter(Boolean).join(" ") || null,
      why,
      explain: "The FAA reports this for an airport on a flight of yours that leaves within a day. It is about the airport, not your flight itself.",
      affects: { airport: code, bookingId: leg.bookingId, timelineKey: leg.timelineKey, at: moment },
      when: moment.at,
      directness: "booking",
      confidence: "official",
      action: tracker ? outsideAction(tracker.actionLabel, tracker.url) : null,
      source,
    });
  }

  if (clear.length > 0) {
    const leg = close.find((candidate) => clear.includes(candidate.originIata)) ?? close[0];
    const asOf = status.ok ? clockText(status.fetchedAt, leg.departs.tz, wording) : null;
    items.push({
      ruleId: "A6",
      subject: "airport:clear",
      category: "airport",
      severity: "info",
      bucket: { rank: 1, label: "no delays reported" },
      headline: `No FAA delays at ${joinWords(clear, "or")}${asOf ? ` as of ${asOf}` : ""}.`,
      detail: "The FAA sees airports, not single flights. Your airline has the last word on yours.",
      why: `For ${leg.designator}, leaving ${leg.originIata} at ${clockText(leg.departs.at, leg.departs.tz, wording)}`,
      explain: "On the day of a flight, when the FAA's feed is healthy and lists nothing for your airport, Heads up says so once.",
      affects: { airport: clear[0], bookingId: leg.bookingId, timelineKey: leg.timelineKey, at: leg.departs },
      when: leg.departs.at,
      directness: "booking",
      confidence: "official",
      source,
    });
  }

  if (unknown) {
    const leg = close[0];
    const last = !status.ok && status.lastGoodAt ? ` (last checked ${clockText(status.lastGoodAt, leg.departs.tz, wording)})` : "";
    items.push({
      ruleId: "A7",
      subject: "airport:unavailable",
      category: "airport",
      severity: "info",
      bucket: { rank: 1, label: "status unavailable" },
      headline: `Airport status is unavailable right now${last}.`,
      detail: "This says nothing either way about delays. The FAA's own page may still load.",
      why: `For ${leg.designator}, leaving ${leg.originIata} at ${clockText(leg.departs.at, leg.departs.tz, wording)}`,
      explain: "A flight of yours leaves within a day and the FAA's airport feed could not be read.",
      affects: { airport: leg.originIata, bookingId: leg.bookingId, timelineKey: leg.timelineKey, at: leg.departs },
      when: leg.departs.at,
      directness: "booking",
      confidence: "official",
      action: outsideAction("Open the FAA's page", DATA_SOURCES.airportStatus.url),
      source,
    });
  }
  return items;
}

function headlineFor(event: AirportEvent, code: string, tz: string, facts: Pick<PlanFacts, "wording">): string {
  const until = event.endsAt ? ` until about ${clockText(event.endsAt, tz, facts.wording)}` : event.endsAtLocalText ? ` until about ${tidyClock(event.endsAtLocalText)}` : "";
  const delay = event.delay;
  switch (event.kind) {
    case "closure":
      return `${code} is closed${until} ${SOURCE_TAG}.`;
    case "ground_stop": {
      const more = event.extensionLikelihood === "high" || event.extensionLikelihood === "medium" ? ", and that may be extended" : "";
      return `Flights into ${code} are being held${until}${more} ${SOURCE_TAG}.`;
    }
    case "ground_delay": {
      const average = delay?.averageMinutes ?? delay?.maxMinutes ?? null;
      return average !== null ? `Flights into ${code} are being held about ${formatMinutes(average)} before take-off ${SOURCE_TAG}.` : `Flights into ${code} are being held before take-off ${SOURCE_TAG}.`;
    }
    case "arrival_delay":
    case "departure_delay": {
      const range = formatMinuteRange(delay?.minMinutes ?? null, delay?.maxMinutes ?? null) ?? (delay?.averageMinutes ? formatMinutes(delay.averageMinutes) : null);
      const trend = delay?.trend === "increasing" ? ", and getting longer" : delay?.trend === "decreasing" ? ", and easing" : "";
      return `${code} ${event.kind === "arrival_delay" ? "arrivals" : "departures"} are running ${range ? `${range} ` : ""}late${trend} ${SOURCE_TAG}.`;
    }
    case "deicing":
      return `Planes at ${code} are being de-iced. Expect a longer wait at the gate ${SOURCE_TAG}.`;
  }
}

/** "7:45 pm EST" as "7:45 PM EST": the back-up feed's own clock text, lightly tidied. */
function tidyClock(text: string): string {
  return text.trim().replace(/\b(am|pm)\b/gi, (word) => word.toUpperCase());
}

export type CheckInInput = Pick<PlanFacts, "plan" | "data" | "now" | "flights" | "wording">;

/**
 * A8: check-in is open, from 24 hours before the first flight of a journey until an hour
 * before it leaves. Only for the organizer's own flights: nobody can check another household
 * in. From the plan's own flights; no signal is needed.
 */
export function checkInRule(facts: CheckInInput): RuleItem[] {
  const { plan, now, wording } = facts;
  const items: RuleItem[] = [];
  for (const leg of facts.flights) {
    if (!leg.booked || leg.isConnection || !isOrganizersFlight(leg, facts.data)) continue;
    const left = toEpochMs(leg.departs.at) - now.getTime();
    if (left > 24 * HOUR_MS || left < HOUR_MS) continue;
    const today = localDateOf(now, leg.departs.tz) === leg.departDate;
    items.push({
      ruleId: "A8",
      subject: `check-in:${leg.bookingId}:${leg.segmentIndex}`,
      category: "airport",
      severity: "info",
      bucket: { rank: 1, label: "check-in open" },
      headline: `Check-in is open for ${leg.designator}.`,
      detail: `It leaves ${leg.originIata} at ${clockText(leg.departs.at, leg.departs.tz, wording)} ${today ? "today" : "tomorrow"}.`,
      why: `For ${leg.designator}, leaving ${leg.originIata} at ${clockText(leg.departs.at, leg.departs.tz, wording)}`,
      explain: "Most airlines open check-in 24 hours before a flight. This is from your flight's time, not from the airline.",
      affects: { bookingId: leg.bookingId, timelineKey: leg.timelineKey, airport: leg.originIata, at: leg.departs },
      when: leg.departs.at,
      directness: "booking",
      confidence: "plan",
      action: appAction("Open your flights", planHref(plan.id, "flights")),
      source: planSource(now),
    });
  }
  return items;
}

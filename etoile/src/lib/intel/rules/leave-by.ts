// When to leave for the airport (product spec 10.5, rule A9, and the leave-by arithmetic).
//
// For the organizer's own flight, from 24 hours before it leaves:
//
//   leave-by = departure − time at the airport − (drive × road factor) − 5 minutes
//
//  - Time at the airport: 2 hours, 3 for a flight abroad, plus 30 minutes on a heavy flying day
//    and 60 on a severe one (the holiday rules).
//  - The drive: there is nowhere yet for a person to enter their own drive time, so it is always
//    an estimate from the distance, and the item says so and links to live directions.
//  - Road factor: 1 normally. When the drive falls inside the hours the holiday rules (or the
//    ordinary week) say to avoid: 1.25 on a moderate day, 1.7 on a heavy one, 2.3 on a severe one.
//
// A note; "worth a look" once leaving is under 90 minutes away. The arithmetic is shown.

import { estimateDriveMinutes, mapsLinks } from "@/lib/booking";
import type { PlaceRef } from "@/lib/domain";
import { leaveBy } from "@/lib/itinerary";
import { clockText } from "@/lib/people/text";
import { toEpochMs, utcToZoned } from "@/lib/time";
import { isOrganizersFlight, isUnitedStates, planPlace } from "./context";
import { arrivalMinutes, type TrafficSeverity } from "./holiday-engine";
import { holidayTravelAdvice } from "./holiday-overrides";
import { outsideAction, planSource, type FlightLeg, type PlanFacts, type RuleItem } from "./types";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** A drive estimate longer than this means the starting place is not really where they leave from. */
const LONGEST_SENSIBLE_DRIVE = 240;
const ROAD_FACTOR: Record<TrafficSeverity, number> = { low: 1, moderate: 1.25, heavy: 1.7, severe: 2.3 };

export type LeaveByRuleInput = Pick<PlanFacts, "plan" | "data" | "now" | "flights" | "wording" | "airports">;

function minutesOfDay(hhmm: string): number {
  const [hour, minute] = hhmm.split(":").map(Number);
  return hour * 60 + minute;
}

/** Where they set out from: home on the way there, the stay on the way back. */
function startingPlace(leg: FlightLeg, facts: LeaveByRuleInput): PlaceRef | null {
  if (leg.way === "home") return planPlace(facts.data);
  const person = facts.data.people.find((candidate) => leg.personIds.includes(candidate.id) && candidate.role === "organizer") ?? facts.data.people.find((candidate) => leg.personIds.includes(candidate.id));
  const party = person ? facts.data.parties.find((candidate) => candidate.id === person.partyId) : undefined;
  return party?.origin ?? facts.plan.origin;
}

/**
 * The leave-by item for each of the organizer's flights that leaves within a day.
 *
 *   leaveByRule(facts)
 *   // [{ ruleId: "A9", headline: "Leave by about 8:30 AM for your 11:45 AM flight.",
 *   //    detail: "Leave by about 8:30 AM: 11:45 AM flight, 2 hours 30 minutes at the airport, 35 minutes' drive. The drive is an estimate from the distance.", … }]
 */
export function leaveByRule(facts: LeaveByRuleInput): RuleItem[] {
  const { now, wording } = facts;
  const items: RuleItem[] = [];
  for (const leg of facts.flights) {
    if (!leg.booked || leg.isConnection) continue;
    const left = toEpochMs(leg.departs.at) - now.getTime();
    if (left <= 0 || left > 24 * HOUR_MS || !isOrganizersFlight(leg, facts.data)) continue;

    const airport = facts.airports(leg.originIata);
    const from = startingPlace(leg, facts);
    if (!airport || !from) continue;
    const airportPlace: PlaceRef = { kind: "airport", name: airport.name, countryCode: airport.country, lat: airport.lat, lon: airport.lon, tz: airport.timeZone, iata: airport.iata };
    const drive = estimateDriveMinutes(from, airportPlace);
    if (drive === undefined || drive > LONGEST_SENSIBLE_DRIVE) continue;

    // The holiday rules speak for US airports only; elsewhere the plain two or three hours apply.
    const us = isUnitedStates({ countryCode: airport.country });
    const flying = us ? holidayTravelAdvice(leg.departDate, "fly") : null;
    const lead = arrivalMinutes({ international: leg.international === true, severity: flying?.period ? flying.severity : "low" });
    const roads = us ? holidayTravelAdvice(leg.departDate, "drive") : null;

    const options = { wording, flightLabel: leg.designator, fromHome: leg.way !== "home" };
    let result = leaveBy(leg.departs, { driveMinutes: drive, airportLeadMinutes: lead }, options);
    if (roads?.avoid && roads.severity !== "low") {
      const startsDriving = utcToZoned(result.at.at, leg.departs.tz);
      const from0 = startsDriving.hour * 60 + startsDriving.minute;
      const inBusyHours = roads.avoid.some(([a, b]) => from0 < minutesOfDay(b) && from0 + drive > minutesOfDay(a));
      if (inBusyHours) result = leaveBy(leg.departs, { driveMinutes: drive, airportLeadMinutes: lead, roadFactor: ROAD_FACTOR[roads.severity] }, options);
    }

    const untilLeaving = toEpochMs(result.at.at) - now.getTime();
    const soon = untilLeaving < 90 * MINUTE_MS;
    const directions = mapsLinks(from, airportPlace)[0];
    items.push({
      ruleId: "A9",
      subject: `leave-by:${leg.bookingId}:${leg.segmentIndex}`,
      category: "airport",
      severity: soon ? "caution" : "info",
      bucket: { rank: soon ? 2 : 1, label: soon ? "leaving within 90 minutes" : "leave-by time" },
      headline: `Leave by about ${result.timeText} for your ${clockText(leg.departs.at, leg.departs.tz, wording)} flight.`,
      detail: `${result.sentence} The drive is an estimate from the distance.`,
      why: `For ${leg.designator}, leaving ${leg.originIata} at ${clockText(leg.departs.at, leg.departs.tz, wording)}`,
      explain: "Worked back from your flight: time at the airport, the drive, and five minutes to spare. Open directions for the drive as it is right now.",
      affects: { bookingId: leg.bookingId, timelineKey: leg.timelineKey, airport: leg.originIata, at: result.at },
      when: result.at.at,
      directness: "booking",
      confidence: "plan",
      action: directions ? outsideAction(directions.actionLabel, directions.url) : null,
      source: planSource(now),
    });
  }
  return items;
}

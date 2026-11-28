// The heads-up rules. Import from "@/lib/intel/rules".
//
// One small pure function per rule family (product spec 10.5). Each takes the plan's facts
// (planFacts() reads a PlanData once: schedule, conflicts, things left, arrivals, act-by dates,
// send-ahead status, flights, travel days), and the families about live data also take the
// signals already fetched. Each returns RuleItems; ../briefing ranks, caps and remembers.
//
//   deadlinesRule(facts)                   D1 D2 D3 D5 D6 D12 D14 D15 D16   book by, reserve, order, to-dos
//   shippingRule(facts)                    D7 D8 D9 D10 D17 to D20          Send ahead
//   peopleRule(facts)                      D4 D11 P1 P2 P3                  replies, travel, rides
//   conflictsRule(facts)                   C1 to C8                         gaps and conflicts
//   holidayTravelRule(facts)               H2 H3 H7 A10                     holiday roads and airports
//   betterFlightDayRule(facts)             H5                               a calmer day to fly
//   holidaysRule(facts, holidays)          H1 H6                            public holidays and closures
//   weatherRule(facts, signals)            W1 W2 W3 W4 W5 W7                typical weather and the forecast
//   sunsetRule(facts)                      W8                               landing around sunset
//   weatherAlertsRule(facts, alerts)       W6                               official alerts
//   airportStatusRule(facts, status)       A1 to A7                         FAA airport status
//   checkInRule(facts)                     A8                               check-in is open
//   leaveByRule(facts)                     A9                               when to leave for the airport
//   advisoriesRule(facts, advisories)      G1 G2 G3                         travel advisories
//   newsRule(facts, news)                  N1 N2                            news that touches the plan

import type { PlanSignals } from "../briefing-types";
import { advisoriesRule } from "./advisories";
import { airportStatusRule, checkInRule } from "./airports";
import { conflictsRule } from "./conflicts";
import { deadlinesRule } from "./deadlines";
import { betterFlightDayRule, holidayTravelRule } from "./holiday-travel";
import { holidaysRule } from "./holidays";
import { leaveByRule } from "./leave-by";
import { newsRule } from "./news";
import { peopleRule } from "./people";
import { shippingRule } from "./shipping";
import type { PlanFacts, RuleItem } from "./types";
import { sunsetRule, weatherRule } from "./weather";
import { weatherAlertsRule } from "./weather-alerts";

export * from "./types";
export { planFacts, planPlace, isUnitedStates, namesOf, readinessConfigFor, type PlanFactsOptions } from "./context";
export { signalNeeds, type PlaceNeed, type SignalNeeds } from "./needs";
export { nextLook, type NextLook } from "./next-look";
export { advisoriesRule } from "./advisories";
export { airportStatusRule, checkInRule, flightsInAirportWindow, AIRPORT_WINDOW_HOURS } from "./airports";
export { conflictsRule } from "./conflicts";
export { deadlinesRule, severityForUrgency } from "./deadlines";
export { betterFlightDayRule, holidayTravelRule, HOLIDAY_WINDOWS } from "./holiday-travel";
export { holidaysRule, usHolidaysBetween } from "./holidays";
export { airportLeadMinutes, leaveByPlans, leaveByRule, type LeaveByPlan } from "./leave-by";
export { newsRule, newsMaxAgeHours, sameStory, DISRUPTION_WORDS } from "./news";
export { peopleRule } from "./people";
export { shippingRule, RETURN_WINDOW_DAYS, SHIP_BY_WINDOW_DAYS } from "./shipping";
export { sunsetRule, todayWeatherLine, weatherRule, FORECAST_REACH_DAYS } from "./weather";
export { alertLevel, weatherAlertsRule } from "./weather-alerts";
export { holidayTravelAdvice, PUBLISHED_FORECASTS, type HolidayDayAdvice, type PublishedForecast } from "./holiday-overrides";
export { describeHolidayDay, hedgeFor, holidayName, type HolidayHedge } from "./holiday-words";
export { evaluateHolidayRules, arrivalMinutes, HOLIDAY_RULES_VERSION, type Evidence, type TrafficSeverity, type TravelAdvice, type TravelMode } from "./holiday-engine";

type Rule = { name: string; run: () => RuleItem[] };

/**
 * Runs every rule for one plan and returns whatever they have to say, unranked.
 *
 *   runRules(planFacts(data, { now }), signals)
 *
 * A rule that throws is a bug, but one broken rule must not blank the list: its error is logged
 * and the rest still run.
 */
export function runRules(facts: PlanFacts, signals: PlanSignals = {}): RuleItem[] {
  const rules: Rule[] = [
    { name: "deadlines", run: () => deadlinesRule(facts) },
    { name: "shipping", run: () => shippingRule(facts) },
    { name: "people", run: () => peopleRule(facts) },
    { name: "conflicts", run: () => conflictsRule(facts) },
    { name: "holiday travel", run: () => holidayTravelRule(facts) },
    { name: "better flight day", run: () => betterFlightDayRule(facts) },
    { name: "holidays", run: () => holidaysRule(facts, signals.holidays) },
    { name: "weather", run: () => weatherRule(facts, signals) },
    { name: "sunset", run: () => sunsetRule(facts) },
    { name: "weather alerts", run: () => weatherAlertsRule(facts, signals.weatherAlerts) },
    { name: "airport status", run: () => airportStatusRule(facts, signals.airportStatus) },
    { name: "check-in", run: () => checkInRule(facts) },
    { name: "leave by", run: () => leaveByRule(facts) },
    { name: "advisories", run: () => advisoriesRule(facts, signals.advisories) },
    { name: "news", run: () => newsRule(facts, signals.news) },
  ];
  const items: RuleItem[] = [];
  for (const rule of rules) {
    try {
      items.push(...rule.run());
    } catch (error) {
      console.error(`[heads-up] the ${rule.name} rule failed:`, error instanceof Error ? error.message : error);
    }
  }
  return items;
}

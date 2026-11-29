import "server-only";

// Heads up: the fetching.
//
// gatherBriefing(user, plans, options) works out which places, airports, countries and dates
// matter for the plans right now (signalNeeds, product spec 10.3), fetches exactly those signals
// through the providers, and hands everything to buildBriefing().
//
// As few requests as it can:
//  - a signal is only asked for inside its window (no forecast three weeks out, no airport
//    status until a flight leaves within a day, no news more than a month out);
//  - places and countries that several plans share are asked about once;
//  - the FAA and the State Department each answer for everything in one document;
//  - every provider reads through the shared cache, so most calls here make no request at all.
//
// It still works when any source is down, or all of them: a provider never throws, and one
// that fails or is too slow simply has no answer. The plan's own deadlines and the holiday
// rules then still produce the list, the sources that did not answer are named in
// `briefing.unavailable`, and nothing is ever shown as "no delays" or "no alerts" without a
// real answer.

import type { UnitSystem } from "@/lib/domain";
import { airportByIata } from "@/lib/places";
import type { PlanData } from "@/lib/plan-data";
import type { MilitaryStyle, TimeStyle } from "@/lib/time";
import { buildBriefing } from "./briefing";
import type { Briefing, BriefingStateInput, PlaceSignal, PlanSignals } from "./briefing-types";
import { getAirportStatus, getForecast, getNews, getPublicHolidaysBetween, getTravelAdvisory, getTypicalWeather, getWeatherAlerts } from "./providers";
import { planFacts, signalNeeds, type PlaceNeed, type SignalNeeds } from "./rules";
import { chosenNewsSourceIds } from "./sources";
import type {
  AirportStatusSignal,
  ForecastSignal,
  HolidaysSignal,
  NewsSignal,
  SourceFailure,
  SourceResult,
  TravelAdvisorySignal,
  TypicalWeatherSignal,
  WeatherAlertsSignal,
} from "./signals";

/** What gathering needs to know about the person: their units, and how they like times written. */
export type GatherUser = { units: UnitSystem; timeStyle?: TimeStyle; militaryStyle?: MilitaryStyle };

export type GatherOptions = {
  /** The current time. Pass the request's `now`. Defaults to the clock. */
  now?: Date;
  /** The person's stored marks (rows of briefing_states), mutes included. */
  states?: readonly BriefingStateInput[];
  /**
   * How long to wait for any one source before going on without it, in milliseconds. Default
   * 6,000. The request itself is not cancelled: its answer still lands in the shared cache for
   * the next read.
   */
  timeLimitMs?: number;
  /** How many past years typical weather draws on, 3 to 10. Default 10. Fewer means fewer requests the first time a place is asked about. */
  typicalYears?: number;
};

/** What was fetched for a set of plans. */
export type GatheredSignals = {
  /** The signals for each plan, by plan id. A plan that needs nothing has an empty object. */
  byPlan: Map<string, PlanSignals>;
  /**
   * One line per question put to a provider, for logs and tests: "forecast 28.54,-81.38",
   * "airport status MCO,SEA". Most are answered from the cache without a request.
   */
  asked: string[];
};

const DEFAULT_TIME_LIMIT_MS = 6_000;

function failed(detail: string): SourceFailure {
  return { ok: false, reason: "unavailable", detail, lastGoodAt: null };
}

/** Runs one provider call so that nothing it does can hold the page or break it. */
async function guarded<T>(work: () => Promise<SourceResult<T>>, timeLimitMs: number): Promise<SourceResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<SourceResult<T>>((resolve) => {
    timer = setTimeout(() => resolve(failed("The source took too long to answer")), timeLimitMs);
  });
  try {
    return await Promise.race([work().catch((error: unknown) => failed(error instanceof Error ? error.message : "The source failed")), slow]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Asks each distinct question once, however many plans share it. */
class Once<T> {
  private readonly pending = new Map<string, Promise<SourceResult<T>>>();
  constructor(
    private readonly timeLimitMs: number,
    private readonly asked: string[],
    private readonly label: string,
  ) {}
  ask(key: string, work: () => Promise<SourceResult<T>>): Promise<SourceResult<T>> {
    let promise = this.pending.get(key);
    if (!promise) {
      this.asked.push(`${this.label} ${key}`);
      promise = guarded(work, this.timeLimitMs);
      this.pending.set(key, promise);
    }
    return promise;
  }
}

function placeSignal<T>(need: PlaceNeed, result: SourceResult<T>): PlaceSignal<T> {
  return { key: need.key, label: need.label, role: need.role, airport: need.airport, tz: need.tz, dates: need.dates, result };
}

/**
 * Fetches the signals a set of plans need right now, each question asked once.
 *
 *   const { byPlan } = await gatherSignals(user, plans, { now });
 *   byPlan.get(plan.id)   // PlanSignals for that plan
 *
 * Never throws. Most callers want gatherBriefing(), which calls this and builds the list.
 */
export async function gatherSignals(user: GatherUser, plans: readonly PlanData[], options: GatherOptions = {}): Promise<GatheredSignals> {
  const now = options.now ?? new Date();
  const limit = options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS;
  const asked: string[] = [];
  const viewer = { units: user.units, timeStyle: user.timeStyle, militaryStyle: user.militaryStyle };

  const needs: { planId: string; needs: SignalNeeds }[] = [];
  for (const data of plans) {
    try {
      needs.push({ planId: data.plan.id, needs: signalNeeds(planFacts(data, { now, viewer, airports: airportByIata })) });
    } catch (error) {
      // A plan that cannot be read still gets its own-dates items from buildBriefing, or nothing; never a failed page.
      console.error("[heads-up] could not work out what a plan needs:", error instanceof Error ? error.message : error);
    }
  }

  const forecasts = new Once<ForecastSignal>(limit, asked, "forecast");
  const typical = new Once<TypicalWeatherSignal>(limit, asked, "typical weather");
  const alerts = new Once<WeatherAlertsSignal>(limit, asked, "weather alerts");
  const holidays = new Once<HolidaysSignal>(limit, asked, "holidays");
  const advisories = new Once<TravelAdvisorySignal>(limit, asked, "advisory");

  // One document answers for every airport, so every plan's airports go in one question.
  const airports = new Map<string, { iata: string; countryCode?: string }>();
  for (const entry of needs) for (const airport of entry.needs.airports) airports.set(airport.iata, airport);
  let airportStatus: Promise<SourceResult<AirportStatusSignal>> | null = null;
  if (airports.size > 0) {
    asked.push(`airport status ${[...airports.keys()].sort().join(",")}`);
    airportStatus = guarded(() => getAirportStatus([...airports.values()], { now }), limit);
  }

  // The headlines are one list for all of a person's plans, read from the sources they have
  // left on (You, "Heads up reads"; chosenNewsSourceIds reads the choice from their marks).
  let news: Promise<SourceResult<NewsSignal>> | null = null;
  if (needs.some((entry) => entry.needs.news)) {
    asked.push("news");
    news = guarded(() => getNews({ now, sourceIds: chosenNewsSourceIds(options.states) }), limit);
  }

  // Advisories all come from one feed. The first question fetches it; the rest read the cache,
  // so they wait for the first instead of all fetching the same document at once.
  const countries = [...new Set(needs.flatMap((entry) => entry.needs.advisoryCountries))];
  let firstAdvisory: Promise<unknown> = Promise.resolve();
  if (countries.length > 0) {
    const first = countries[0];
    firstAdvisory = advisories.ask(first, () => getTravelAdvisory(first, { now }));
  }
  const advisoryFor = (country: string) => advisories.ask(country, async () => {
    await firstAdvisory;
    return getTravelAdvisory(country, { now });
  });

  const byPlan = new Map<string, PlanSignals>();
  await Promise.all(
    needs.map(async ({ planId, needs: need }) => {
      const signals: PlanSignals = {};
      const work: Promise<void>[] = [];

      if (need.forecasts.length > 0) {
        work.push(
          Promise.all(
            need.forecasts.map(async (place) => placeSignal(place, await forecasts.ask(`${place.key} ${place.tz} ${user.units}`, () => getForecast({ lat: place.lat, lon: place.lon, tz: place.tz }, { units: user.units, now })))),
          ).then((list) => {
            signals.forecasts = list;
          }),
        );
      }
      if (need.typicalWeather) {
        const { place, startDate, endDate } = need.typicalWeather;
        work.push(
          typical
            .ask(`${place.key} ${startDate} ${endDate} ${user.units}`, () => getTypicalWeather({ lat: place.lat, lon: place.lon, tz: place.tz }, { startDate, endDate }, { units: user.units, now, years: options.typicalYears }))
            .then((result) => {
              signals.typicalWeather = result;
            }),
        );
      }
      if (need.weatherAlerts.length > 0) {
        work.push(
          Promise.all(
            need.weatherAlerts.map(async (place) =>
              placeSignal(place, await alerts.ask(place.key, () => getWeatherAlerts({ lat: place.lat, lon: place.lon, tz: place.tz, ...(place.countryCode ? { countryCode: place.countryCode } : {}) }, { now }))),
            ),
          ).then((list) => {
            signals.weatherAlerts = list;
          }),
        );
      }
      if (need.airports.length > 0 && airportStatus) {
        work.push(
          airportStatus.then((result) => {
            signals.airportStatus = result;
          }),
        );
      }
      if (need.advisoryCountries.length > 0) {
        work.push(
          Promise.all(need.advisoryCountries.map(async (countryCode) => ({ countryCode, result: await advisoryFor(countryCode) }))).then((list) => {
            signals.advisories = list;
          }),
        );
      }
      if (need.holidays.length > 0) {
        work.push(
          Promise.all(
            need.holidays.map(async (entry) => ({
              countryCode: entry.countryCode,
              result: await holidays.ask(`${entry.countryCode} ${entry.startDate} ${entry.endDate}`, () => getPublicHolidaysBetween(entry.countryCode, entry.startDate, entry.endDate, { now })),
            })),
          ).then((list) => {
            signals.holidays = list;
          }),
        );
      }
      if (need.news && news) {
        work.push(
          news.then((result) => {
            signals.news = result;
          }),
        );
      }
      await Promise.all(work);
      byPlan.set(planId, signals);
    }),
  );
  return { byPlan, asked };
}

/**
 * Heads up for a set of plans, with the live signals they need fetched first.
 *
 *   const briefing = await gatherBriefing(user, plans, { now, states });
 *   briefing.home        // Home
 *   briefing.sections    // the Heads up page
 *   briefing.unavailable // sources that did not answer: say so
 *
 * `plans` are whole PlanData (loadPlanData). `states` are the person's stored marks. Pages do
 * not call this directly: loadHomeHeadsUp / loadPlanHeadsUp in @/features/heads-up/queries
 * load the plans and the marks and call it.
 *
 * Never throws for a source that is down, slow or wrong: that source simply has no answer.
 */
export async function gatherBriefing(user: GatherUser, plans: readonly PlanData[], options: GatherOptions = {}): Promise<Briefing> {
  const now = options.now ?? new Date();
  const { byPlan } = await gatherSignals(user, plans, { ...options, now });
  return buildBriefing({
    now,
    plans: plans.map((data) => ({ data, signals: byPlan.get(data.plan.id) ?? {} })),
    states: options.states,
    viewer: { units: user.units, timeStyle: user.timeStyle, militaryStyle: user.militaryStyle },
    airports: airportByIata,
  });
}

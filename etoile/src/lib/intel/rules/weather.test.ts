import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { at, makeArrival, makeBooking, makeItem, makeParty, makePerson, makePlan, makePlanData, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { addDays } from "@/lib/time";
import type { TypicalWeatherSignal } from "../signals";
import { planFacts } from "./context";
import { answered, forecastDay, forecastFor, testAirports, unanswered } from "./testing";
import { sunsetRule, todayWeatherLine, weatherRule, type WeatherSignals } from "./weather";

const ET = "America/New_York";
const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: ET };
const DATES = { from: "2026-12-19", to: "2026-12-27" };
const AT = { label: "Orlando", tz: ET, dates: DATES };

function trip(): PlanData {
  const plan = makePlan({ title: "Christmas at the lake", destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
  const picnic = makeItem(plan.id, "Lake picnic", { localDate: "2026-12-21", isKeyMoment: true, startTz: ET });
  return makePlanData({ plan, items: [picnic] });
}

const run = (data: PlanData, now: string, signals: WeatherSignals) => weatherRule(planFacts(data, { now: new Date(now) }), signals);
/** Nine ordinary days from Dec 19, with some of them changed. */
const week = (changes: Record<string, Parameters<typeof forecastDay>[1]> = {}) => Array.from({ length: 9 }, (_, i) => addDays("2026-12-19", i)).map((date) => forecastDay(date, changes[date]));

const TYPICAL: TypicalWeatherSignal = { startDate: "2026-12-19", endDate: "2026-12-27", days: 9, units: "imperial", high: 72.4, low: 52.1, warmestHigh: 84, coldestLow: 35, wetDayShare: 0.21, typicalWetDays: 2, years: [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016] };

describe("typical weather, while no forecast reaches the dates", () => {
  it("says what the weather usually does, and that it is typical", () => {
    const fetched = new Date("2026-11-26T15:00:00Z");
    const [item] = run(trip(), "2026-11-26T18:00:00Z", { typicalWeather: answered(TYPICAL, fetched) });
    expect(item).toMatchObject({
      ruleId: "W1",
      subject: "weather:typical",
      category: "weather",
      severity: "info",
      headline: "Orlando is usually about 72° by day in mid-December.",
      detail: "About 52° at night, and it usually rains on about 2 days in 9. A forecast takes over about two weeks ahead.",
      explain: "Your dates are too far off for a forecast, so this is what the weather usually does there on those dates, from the same dates in 10 past years.",
      confidence: "forecast",
      confidenceFactor: 0.5,
      source: { name: "Open-Meteo", asOf: fetched.toISOString(), credit: "Weather data by Open-Meteo.com", stale: false },
    });
  });

  it("is not shown without the signal, or when the source could not answer", () => {
    expect(run(trip(), "2026-11-26T18:00:00Z", {})).toEqual([]);
    expect(run(trip(), "2026-11-26T18:00:00Z", { typicalWeather: unanswered("rate_limited") })).toEqual([]);
    expect(run(trip(), "2026-11-26T18:00:00Z", { typicalWeather: null })).toEqual([]);
  });

  it("gives way once the forecast can reach the first day", () => {
    const typical = answered(TYPICAL, new Date("2026-11-26T15:00:00Z"));
    // 16 days out: still typical. 15 days out: the forecast's turn.
    expect(run(trip(), "2026-12-03T18:00:00Z", { typicalWeather: typical }).map((item) => item.ruleId)).toEqual(["W1"]);
    expect(run(trip(), "2026-12-04T18:00:00Z", { typicalWeather: typical })).toEqual([]);
  });

  it("says it rarely rains, or that it rains or snows, when that is what the figures say", () => {
    const dry = run(trip(), "2026-11-26T18:00:00Z", { typicalWeather: answered({ ...TYPICAL, typicalWetDays: 0 }, new Date("2026-11-26T15:00:00Z")) });
    expect(dry[0]).toMatchObject({ headline: "Orlando is usually about 72° by day in mid-December.", detail: "About 52° at night, and it rarely rains then. A forecast takes over about two weeks ahead." });
    const cold = run(trip(), "2026-11-26T18:00:00Z", { typicalWeather: answered({ ...TYPICAL, high: 30, low: 18, typicalWetDays: 1 }, new Date("2026-11-26T15:00:00Z")) });
    expect(cold[0]).toMatchObject({ headline: "Orlando is usually about 30° by day in mid-December.", detail: "About 18° at night, and it usually rains or snows on about 1 day in 9. A forecast takes over about two weeks ahead." });
  });
});

describe("the early outlook", () => {
  it("appears 16 to 8 days out, on the Heads up page only", () => {
    const fetched = new Date("2026-12-05T12:00:00Z");
    // Ten days out the forecast reaches Dec 20: two of the nine days.
    const days = [forecastDay("2026-12-19", { high: 74 }), forecastDay("2026-12-20", { high: 79, precipitationChance: 70, precipitation: 0.3 })];
    const [item] = run(trip(), "2026-12-09T18:00:00Z", { forecasts: [forecastFor(AT, days, fetched)] });
    expect(item).toMatchObject({
      ruleId: "W2",
      severity: "info",
      headline: "Early outlook for Dec 19–20: highs 74–79°, 1 wet day.",
      detail: "Firms up by Dec 12. The forecast only reaches Dec 20 so far.",
      showOnHome: false,
      confidenceFactor: 0.5,
    });
    // Seven days out the single days take over and the outlook stops.
    expect(run(trip(), "2026-12-12T18:00:00Z", { forecasts: [forecastFor(AT, week(), fetched)] }).some((entry) => entry.ruleId === "W2")).toBe(false);
  });
});

describe("single days inside a week", () => {
  const fetched = new Date("2026-12-14T12:00:00Z");
  const now = "2026-12-14T18:00:00Z";

  it("rain on the day people arrive is worth a look; on an ordinary day of the stay it is not", () => {
    const wet = { precipitationChance: 70, precipitation: 0.4, code: 63 };
    const items = run(trip(), now, { forecasts: [forecastFor(AT, week({ "2026-12-19": wet, "2026-12-20": wet }), fetched)] });
    const rain = items.filter((item) => item.ruleId === "W3");
    expect(rain).toHaveLength(1);
    expect(rain[0]).toMatchObject({
      subject: "weather:orlando:2026-12-19:wet",
      severity: "caution",
      headline: "Forecast: rain likely in Orlando on Sat Dec 19, the day you arrive (70% chance, 0.4 in).",
      detail: "Worth having a plan for indoors.",
      why: "For your time in Orlando on Sat Dec 19",
      directness: "booking",
      confidenceFactor: 0.7,
      action: { label: "Open the schedule" },
      source: { credit: "Weather data by Open-Meteo.com" },
    });
  });

  it("names the key moment a wet day falls on", () => {
    const items = run(trip(), now, { forecasts: [forecastFor(AT, week({ "2026-12-21": { precipitationChance: 80, precipitation: 0.6, code: 63 } }), fetched)] });
    expect(items.find((item) => item.ruleId === "W3")?.headline).toBe("Forecast: rain likely in Orlando on Mon Dec 21, the day of Lake picnic (80% chance, 0.6 in).");
  });

  it("keeps below its thresholds: a 40% chance, or a wet day with little rain, is not an item", () => {
    const light = week({ "2026-12-19": { precipitationChance: 40, precipitation: 0.5 }, "2026-12-21": { precipitationChance: 90, precipitation: 0.1 } });
    expect(run(trip(), now, { forecasts: [forecastFor(AT, light, fetched)] }).filter((item) => item.ruleId === "W3")).toEqual([]);
  });

  it("flags strong wind and snow on a travel day", () => {
    const items = run(trip(), now, { forecasts: [forecastFor(AT, week({ "2026-12-19": { windGust: 44, snowfall: 1.5, code: 73 } }), fetched)] });
    expect(items.filter((item) => item.ruleId === "W3").map((item) => item.headline)).toEqual([
      "Forecast: snow in Orlando on Sat Dec 19, the day you arrive (1.5 in).",
      "Forecast: strong wind in Orlando on Sat Dec 19, the day you arrive (gusts to 44 mph).",
    ]);
  });

  it("a forecast of something severe is worth a look on any day, and important only on the day or the day before", () => {
    const severe = { "2026-12-23": { snowfall: 6, code: 75 } };
    const w5 = (when: string, days = week(severe)) => run(trip(), when, { forecasts: [forecastFor(AT, days, new Date(when))] }).filter((item) => item.ruleId === "W5");
    // Nine days before that day: too far for a single-day forecast to be worth a line.
    expect(w5("2026-12-14T18:00:00Z")).toEqual([]);
    const [far] = w5("2026-12-17T18:00:00Z");
    expect(far).toMatchObject({ severity: "caution", headline: "Forecast: heavy snow in Orlando on Wed Dec 23 (6 in).", directness: "place", confidenceFactor: 0.7 });
    const [close] = w5("2026-12-22T18:00:00Z", week(severe).slice(3));
    expect(close).toMatchObject({ severity: "alert", confidenceFactor: 0.9 });
    expect(close.bucket.rank).toBeGreaterThan(far.bucket.rank);
    // Thunderstorms, very heavy rain and very strong wind count too.
    const more = w5("2026-12-18T18:00:00Z", week({ "2026-12-20": { code: 95 }, "2026-12-22": { precipitation: 2.4, precipitationChance: 95 }, "2026-12-24": { windGust: 55 } }));
    expect(more.map((item) => item.headline)).toEqual([
      "Forecast: thunderstorms in Orlando on Sun Dec 20.",
      "Forecast: very heavy rain in Orlando on Tue Dec 22 (2.4 in).",
      "Forecast: very strong wind in Orlando on Thu Dec 24 (gusts to 55 mph).",
    ]);
  });

  it("a very hot or very cold day is a note from 16 days and worth a look inside 7", () => {
    const hot = { "2026-12-24": { high: 97 } };
    const early = run(trip(), "2026-12-10T18:00:00Z", { forecasts: [forecastFor(AT, week(hot), new Date("2026-12-10T12:00:00Z"))] }).find((item) => item.ruleId === "W4");
    expect(early).toMatchObject({ severity: "info", headline: "Forecast: Thu Dec 24 reaches 97° in Orlando.", detail: "Plan anything outdoors for the morning." });
    const near = run(trip(), "2026-12-18T18:00:00Z", { forecasts: [forecastFor(AT, week(hot), new Date("2026-12-18T12:00:00Z"))] }).find((item) => item.ruleId === "W4");
    expect(near?.severity).toBe("caution");
    const cold = run(trip(), "2026-12-18T18:00:00Z", { forecasts: [forecastFor(AT, week({ "2026-12-22": { low: 18 } }), new Date("2026-12-18T12:00:00Z"))] }).find((item) => item.ruleId === "W4");
    expect(cold?.headline).toBe("Forecast: Tue Dec 22 drops to 18° in Orlando.");
  });

  it("compares in °F and inches whatever the person uses, and shows their own numbers", () => {
    // 36 °C is 96.8 °F; 12 mm is 0.47 in.
    const metric = forecastFor(AT, week({ "2026-12-19": { precipitationChance: 70, precipitation: 12, code: 63 }, "2026-12-24": { high: 36, low: 22 } }).map((day) => (day.date === "2026-12-19" || day.date === "2026-12-24" ? day : { ...day, high: 24, low: 14 })), fetched, { units: "metric" });
    const items = run(trip(), now, { forecasts: [metric] });
    expect(items.map((item) => item.headline)).toEqual(expect.arrayContaining([
      "Forecast: rain likely in Orlando on Sat Dec 19, the day you arrive (70% chance, 12 mm).",
      "Forecast: Thu Dec 24 reaches 36° in Orlando.",
    ]));
  });

  it("works from the backup source, which gives no rain chance, snowfall or gusts", () => {
    const backup = week({ "2026-12-19": { precipitationChance: null, snowfall: null, windGust: null, precipitation: 0.5, code: 63 }, "2026-12-20": { precipitationChance: null, snowfall: null, windGust: null, precipitation: 0, code: 3 } });
    const items = run(trip(), now, { forecasts: [forecastFor(AT, backup, fetched, { source: "met-norway" })] });
    const rain = items.find((item) => item.ruleId === "W3");
    expect(rain?.headline).toBe("Forecast: rain likely in Orlando on Sat Dec 19, the day you arrive (0.5 in).");
    expect(rain?.source).toMatchObject({ name: "MET Norway", credit: "Based on data from MET Norway" });
  });

  it("at an airport, every day asked about is a travel day", () => {
    const sea = forecastFor({ label: "SEA", role: "departure_airport", airport: "SEA", tz: "America/Los_Angeles", dates: { from: "2026-12-19", to: "2026-12-19" } }, [forecastDay("2026-12-19", { snowfall: 2, code: 73 }), forecastDay("2026-12-20", { snowfall: 8, code: 75 })], fetched);
    const items = run(trip(), now, { forecasts: [sea] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ headline: "Forecast: snow in SEA on Sat Dec 19, the day you fly (2 in).", why: "For your flight through SEA on Sat Dec 19", affects: { airport: "SEA" } });
    expect(items[0].action ?? null).toBeNull();
  });

  it("says nothing for a failed forecast, a day outside the plan's dates, or more than three things at one place", () => {
    expect(run(trip(), now, { forecasts: [{ ...forecastFor(AT, [], fetched), result: unanswered() }] })).toEqual([]);
    const before = [forecastDay("2026-12-15", { snowfall: 9, code: 75 }), forecastDay("2026-12-18", { high: 99 })];
    expect(run(trip(), now, { forecasts: [forecastFor(AT, before, fetched)] })).toEqual([]);
    const everything = week(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [addDays("2026-12-19", i), { snowfall: 6, code: 75 }])));
    expect(run(trip(), "2026-12-18T18:00:00Z", { forecasts: [forecastFor(AT, everything, new Date("2026-12-18T12:00:00Z"))] }).filter((item) => item.ruleId === "W5")).toHaveLength(3);
  });

  it("is one level less sure when the forecast could not be refreshed for three hours", () => {
    const stale = forecastFor(AT, week({ "2026-12-19": { precipitationChance: 70, precipitation: 0.4, code: 63 } }), new Date("2026-12-14T10:00:00Z"), { stale: true });
    const [item] = run(trip(), now, { forecasts: [stale] }).filter((entry) => entry.ruleId === "W3");
    expect(item).toMatchObject({ severity: "info", source: { stale: true, asOf: "2026-12-14T10:00:00.000Z" } });
  });

  it("always begins 'Forecast:', never shouts, and fits in a headline", () => {
    const wild = week({ "2026-12-19": { precipitationChance: 95, precipitation: 3.2, windGust: 60, high: 99, code: 95 }, "2026-12-21": { snowfall: 7, low: 5, code: 75 } });
    for (const item of run(trip(), "2026-12-18T18:00:00Z", { forecasts: [forecastFor(AT, wild, new Date("2026-12-18T12:00:00Z"))] })) {
      if (item.ruleId === "W7") continue;
      expect(item.headline).toMatch(/^Forecast: /);
      expect(item.headline.length).toBeLessThanOrEqual(110);
      expect(item.headline).not.toMatch(/!|\d-\d/);
    }
  });
});

describe("what to pack for", () => {
  it("appears a week out and comes back refreshed two days out", () => {
    const fetched = new Date("2026-12-12T12:00:00Z");
    const days = week({ "2026-12-20": { precipitationChance: 70, precipitation: 0.3 } }).map((day) => ({ ...day, high: 78, low: 61 }));
    const [item] = run(trip(), "2026-12-12T18:00:00Z", { forecasts: [forecastFor(AT, days, fetched)] }).filter((entry) => entry.ruleId === "W7");
    expect(item).toMatchObject({ severity: "info", subject: "weather:packing", headline: "Pack for 78° / 61° and rain on Sunday.", detail: "Forecast for Orlando, Dec 19–27.", action: { label: "Open the packing list" }, bucket: { rank: 1 } });
    const [later] = run(trip(), "2026-12-17T18:00:00Z", { forecasts: [forecastFor(AT, days, fetched)] }).filter((entry) => entry.ruleId === "W7");
    expect(later.bucket.rank).toBe(2);
    // Eight days out: not yet. Once the plan has started: no longer.
    expect(run(trip(), "2026-12-11T18:00:00Z", { forecasts: [forecastFor(AT, days, fetched)] }).some((entry) => entry.ruleId === "W7")).toBe(false);
    expect(run(trip(), "2026-12-20T18:00:00Z", { forecasts: [forecastFor(AT, days.slice(1), fetched)] }).some((entry) => entry.ruleId === "W7")).toBe(false);
  });

  it("counts the wet days when there are several, and says so when there are none", () => {
    const fetched = new Date("2026-12-14T12:00:00Z");
    const wet = { precipitationChance: 80, precipitation: 0.5 };
    const several = run(trip(), "2026-12-14T18:00:00Z", { forecasts: [forecastFor(AT, week({ "2026-12-20": wet, "2026-12-23": wet, "2026-12-25": wet }), fetched)] }).find((entry) => entry.ruleId === "W7");
    expect(several?.headline).toBe("Pack for 72° / 55° and rain on 3 days.");
    const none = run(trip(), "2026-12-14T18:00:00Z", { forecasts: [forecastFor(AT, week(), fetched)] }).find((entry) => entry.ruleId === "W7");
    expect(none?.headline).toBe("Pack for 72° / 55°.");
  });
});

describe("today's weather, during the plan", () => {
  it("is one line for Today, and not an item", () => {
    const data = trip();
    const facts = planFacts(data, { now: new Date("2026-12-22T14:00:00Z") });
    const signals = { forecasts: [forecastFor({ ...AT, dates: { from: "2026-12-22", to: "2026-12-27" } }, [forecastDay("2026-12-22", { high: 78, low: 61, code: 80 })], new Date("2026-12-22T13:00:00Z"))] };
    expect(todayWeatherLine(facts, signals)).toMatchObject({ text: "Today in Orlando: 78° / 61°, light showers.", source: { name: "Open-Meteo" } });
    expect(weatherRule(facts, signals).map((item) => item.ruleId)).toEqual([]);
    // Before the plan starts, or with no forecast for today, there is no line.
    expect(todayWeatherLine(planFacts(data, { now: new Date("2026-12-10T14:00:00Z") }), signals)).toBeNull();
    expect(todayWeatherLine(facts, {})).toBeNull();
    expect(todayWeatherLine(facts, { forecasts: [{ ...signals.forecasts[0], result: unanswered() }] })).toBeNull();
  });
});

describe("landing around sunset", () => {
  function landing(time: string) {
    const plan = makePlan({ destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
    const party = makeParty(plan.id, "The Hartleys");
    const lydia = makePerson(party, "Lydia Hartley", { role: "organizer" });
    const flight = makeBooking(plan.id, "flight", { segments: [seg("DL 1482", "MSP", "2026-12-19T09:00", "MCO", `2026-12-19T${time}`)] }, { personIds: [lydia.id] });
    const arrival = makeArrival(party, "arrival", { personIds: [lydia.id], bookingId: flight.id, segmentIndex: 0, scheduledAt: new Date(at(`2026-12-19T${time}`, ET).at), tz: ET, source: "booking", status: "scheduled", rideNeed: "rental_car" });
    return makePlanData({ plan, parties: [party], people: [lydia], bookings: [flight], arrivals: [arrival] });
  }
  const sunset = (data: PlanData, now: string) => sunsetRule(planFacts(data, { now: new Date(now), airports: testAirports }));

  it("notes a landing within two hours of sunset, two days and closer", () => {
    // Sunset in Orlando on Dec 19 is about 5:32 PM.
    const [item] = sunset(landing("16:10"), "2026-12-18T15:00:00Z");
    expect(item).toMatchObject({ ruleId: "W8", severity: "info", detail: "Expect to arrive after dark.", why: "For DL 1482 on Sat Dec 19", affects: { airport: "MCO" } });
    expect(item.headline).toMatch(/^You land at 4:10 PM and sunset is 5:3\d PM\.$/);
    expect(sunset(landing("16:10"), "2026-12-16T15:00:00Z")).toEqual([]);
  });

  it("says the drive will be in the dark for a landing after sunset", () => {
    const [item] = sunset(landing("19:40"), "2026-12-18T15:00:00Z");
    expect(item).toMatchObject({ ruleId: "W8", severity: "info", detail: "It will be dark for the drive from the airport." });
    expect(item.headline).toMatch(/^You land at 7:40 PM and sunset is 5:3\d PM\.$/);
  });

  it("is quiet for a landing with plenty of daylight left, and for one that has happened", () => {
    expect(sunset(landing("13:00"), "2026-12-18T15:00:00Z")).toEqual([]);
    expect(sunset(landing("16:10"), "2026-12-19T23:30:00Z")).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { makePlan } from "@/lib/people/testing";
import type { PlaceSignal } from "../briefing-types";
import type { WeatherAlert, WeatherAlertsSignal } from "../signals";
import { answered, unanswered } from "./testing";
import { alertLevel, weatherAlertsRule } from "./weather-alerts";

const ET = "America/New_York";
const plan = makePlan({ title: "Christmas at the lake", startDate: "2026-12-19", endDate: "2026-12-27" });

function alert(over: Partial<WeatherAlert> = {}): WeatherAlert {
  return {
    id: "urn:oid:1",
    event: "Winter Storm Warning",
    severity: "severe",
    urgency: "expected",
    certainty: "likely",
    headline: "Winter Storm Warning issued December 18 at 3:15AM EST until December 19 at 1:00PM EST by NWS Melbourne FL",
    area: "Orange; Seminole; Osceola",
    startsAt: "2026-12-18T20:00:00.000Z",
    endsAt: "2026-12-19T18:00:00.000Z",
    description: "Heavy mixed precipitation expected.",
    instruction: "Travel could be very difficult. If you must travel, keep an extra flashlight, food and water in your vehicle.",
    sender: "NWS Melbourne FL",
    isUpdate: false,
    ...over,
  };
}

function at(alerts: WeatherAlert[], fetchedAt: string, over: Partial<PlaceSignal<WeatherAlertsSignal>> & { stale?: boolean } = {}): PlaceSignal<WeatherAlertsSignal> {
  const { stale, ...rest } = over;
  return { key: "orlando", label: "Orlando", role: "destination", airport: null, tz: ET, dates: { from: "2026-12-19", to: "2026-12-27" }, result: answered({ coverage: "covered", alerts }, new Date(fetchedAt), stale ?? false), ...rest };
}

const run = (now: string, signals: PlaceSignal<WeatherAlertsSignal>[] | undefined) => weatherAlertsRule({ plan, now: new Date(now), wording: {} }, signals);

describe("how much an official alert matters", () => {
  it("follows the service's own fields", () => {
    expect(alertLevel({ event: "Tornado Warning", severity: "extreme", urgency: "immediate" }, false)).toBe("alert");
    expect(alertLevel({ event: "Winter Storm Warning", severity: "severe", urgency: "expected" }, false)).toBe("alert");
    expect(alertLevel({ event: "Hurricane Watch", severity: "severe", urgency: "future" }, false)).toBe("caution");
    expect(alertLevel({ event: "Flood Watch", severity: "minor", urgency: "future" }, false)).toBe("caution");
    expect(alertLevel({ event: "Wind Advisory", severity: "moderate", urgency: "expected" }, false)).toBe("caution");
    // A travel-relevant advisory only counts on a day people travel.
    expect(alertLevel({ event: "Dense Fog Advisory", severity: "minor", urgency: "expected" }, true)).toBe("caution");
    expect(alertLevel({ event: "Dense Fog Advisory", severity: "minor", urgency: "expected" }, false)).toBe("info");
    expect(alertLevel({ event: "Rip Current Statement", severity: "minor", urgency: "expected" }, true)).toBe("info");
    expect(alertLevel({ event: "Air Quality Alert", severity: "unknown", urgency: "unknown" }, true)).toBe("info");
  });
});

describe("official weather alerts", () => {
  it("names the event, the place, when it ends and who says so", () => {
    const [item] = run("2026-12-18T22:00:00Z", [at([alert()], "2026-12-18T21:58:00Z")]);
    expect(item).toMatchObject({
      ruleId: "W6",
      subject: "alert:winter-storm-warning:orlando",
      category: "weather",
      severity: "alert",
      headline: "Winter Storm Warning in Orlando until 1:00 PM Sat, Dec 19 (NWS).",
      detail: "Travel could be very difficult.",
      why: "For your time in Orlando",
      confidence: "official",
      directness: "place",
      source: { name: "National Weather Service", url: "https://www.weather.gov/", asOf: "2026-12-18T21:58:00.000Z", stale: false },
    });
    expect(item.explain).toBe("An official National Weather Service alert is in force for Orange; Seminole; Osceola.");
    // It takes the place of a forecast heads-up for the same kind of weather on the same days.
    expect(item.replaces).toEqual(["weather:orlando:2026-12-18:wet", "weather:orlando:2026-12-19:wet"]);
  });

  it("says nothing more than a week before the plan reaches the place", () => {
    expect(run("2026-12-10T22:00:00Z", [at([alert({ startsAt: "2026-12-10T20:00:00.000Z", endsAt: "2026-12-30T18:00:00.000Z" })], "2026-12-10T21:58:00Z")])).toEqual([]);
  });

  it("a week to three days out, only an alert whose own period reaches the plan's days", () => {
    const overNow = alert({ startsAt: "2026-12-14T10:00:00.000Z", endsAt: "2026-12-15T18:00:00.000Z" });
    const reaches = alert({ id: "urn:oid:2", event: "Flood Watch", severity: "moderate", startsAt: "2026-12-14T10:00:00.000Z", endsAt: "2026-12-20T18:00:00.000Z" });
    const items = run("2026-12-14T15:00:00Z", [at([overNow, reaches], "2026-12-14T14:58:00Z")]);
    expect(items.map((item) => item.subject)).toEqual(["alert:flood-watch:orlando"]);
    expect(items[0].severity).toBe("caution");
  });

  it("two days out and during the plan, any alert in force", () => {
    // One that will be over before the plan gets there is worth knowing, and never more than a note.
    const short = alert({ startsAt: "2026-12-17T10:00:00.000Z", endsAt: "2026-12-17T23:00:00.000Z" });
    const early = run("2026-12-17T15:00:00Z", [at([short], "2026-12-17T14:58:00Z")]);
    expect(early).toHaveLength(1);
    expect(early[0]).toMatchObject({ severity: "info", detail: "It is due to end before you are there. Travel could be very difficult." });
    // One that reaches the first day keeps its own level.
    expect(run("2026-12-17T15:00:00Z", [at([alert()], "2026-12-17T14:58:00Z")])[0].severity).toBe("alert");
    const during = alert({ startsAt: "2026-12-22T10:00:00.000Z", endsAt: "2026-12-22T23:00:00.000Z" });
    expect(run("2026-12-22T15:00:00Z", [at([during], "2026-12-22T14:58:00Z")])).toHaveLength(1);
    // Once the plan has left the place, nothing.
    expect(run("2026-12-28T15:00:00Z", [at([alert({ endsAt: "2026-12-29T23:00:00.000Z" })], "2026-12-28T14:58:00Z")])).toEqual([]);
  });

  it("makes one item of several alerts for the same event at one place", () => {
    const first = alert({ id: "a", endsAt: "2026-12-19T12:00:00.000Z" });
    const second = alert({ id: "b", endsAt: "2026-12-19T22:00:00.000Z" });
    const other = alert({ id: "c", event: "Wind Advisory", severity: "moderate" });
    const items = run("2026-12-18T22:00:00Z", [at([first, second, other], "2026-12-18T21:58:00Z")]);
    expect(items.map((item) => item.subject).sort()).toEqual(["alert:wind-advisory:orlando", "alert:winter-storm-warning:orlando"]);
    // The one that lasts longest speaks.
    expect(items.find((item) => item.subject.includes("winter"))?.headline).toContain("until 5:00 PM Sat, Dec 19");
  });

  it("at an airport, says how the airport matters and offers the flights", () => {
    const den = at([alert()], "2026-12-18T21:58:00Z", { key: "den", label: "DEN", role: "connection_airport", airport: "DEN", tz: "America/Denver", dates: { from: "2026-12-19", to: "2026-12-19" } });
    const [item] = run("2026-12-18T22:00:00Z", [den]);
    expect(item).toMatchObject({
      headline: "Winter Storm Warning in DEN until 11:00 AM Sat, Dec 19 (NWS), on your connection.",
      why: "For your flight through DEN on Sat, Dec 19",
      directness: "booking",
      action: { label: "Open your flights", href: `/plans/${plan.id}/flights` },
      affects: { airport: "DEN" },
    });
  });

  it("says nothing where the service has no coverage, could not answer, or was not asked", () => {
    const abroad: PlaceSignal<WeatherAlertsSignal> = { ...at([], "2026-12-18T21:58:00Z"), result: answered({ coverage: "not_covered", alerts: [] }, new Date("2026-12-18T21:58:00Z")) };
    expect(run("2026-12-18T22:00:00Z", [abroad])).toEqual([]);
    expect(run("2026-12-18T22:00:00Z", [{ ...at([], "2026-12-18T21:58:00Z"), result: unanswered() }])).toEqual([]);
    expect(run("2026-12-18T22:00:00Z", undefined)).toEqual([]);
    // Covered, with no alerts: still nothing. There is no "no alerts" item.
    expect(run("2026-12-18T22:00:00Z", [at([], "2026-12-18T21:58:00Z")])).toEqual([]);
  });

  it("drops an alert that has ended, and is one level less sure on a copy that could not be refreshed", () => {
    expect(run("2026-12-19T19:00:00Z", [at([alert()], "2026-12-19T18:58:00Z")])).toEqual([]);
    const [stale] = run("2026-12-18T22:10:00Z", [at([alert()], "2026-12-18T22:00:00Z", { stale: true })]);
    expect(stale).toMatchObject({ severity: "caution", source: { stale: true } });
  });

  it("keeps a long event name inside a headline, and never shouts", () => {
    const long = alert({ event: "Extreme Cold Warning And Blowing Snow Advisory For The Greater Metropolitan Area Including Outlying Counties", instruction: "TAKE COVER NOW!" });
    const [item] = run("2026-12-18T22:00:00Z", [at([long], "2026-12-18T21:58:00Z")]);
    expect(item.headline.length).toBeLessThanOrEqual(110);
    expect(item.detail).toBe("Take cover now.");
  });
});

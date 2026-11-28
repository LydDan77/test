import { describe, expect, it } from "vitest";
import { addDays, compareDates } from "@/lib/time";
import { evaluateHolidayRules } from "./holiday-engine";
import { PUBLISHED_FORECASTS, holidayTravelAdvice } from "./holiday-overrides";
import { betterDayHeadline, describeHolidayDay, hedgeFor, holidayName, weaker } from "./holiday-words";
import { amountText, betterTimeText, clip, degrees, hourText, joinWords, sentence, toWholeHours, windowText, windowsText } from "./words";

describe("the published forecast for one year (layer two)", () => {
  it("lays the 2026 Thanksgiving hours over the stable rule, and says whose they are", () => {
    // Research report 9.1: the INRIX hours AAA published for 2026.
    const table: [string, string | null, string][] = [
      ["2026-11-24", "14:00-20:00", "before 13:00"],
      ["2026-11-25", "12:00-19:00", "before 12:00"],
      ["2026-11-26", null, "any"],
      ["2026-11-27", "13:00-19:00", "before 12:00"],
      ["2026-11-28", "12:00-21:00", "before 11:00"],
      ["2026-11-29", "12:00-20:00", "before 11:00"],
      ["2026-11-30", "14:00-19:00", "before 13:00"],
    ];
    for (const [date, avoid, best] of table) {
      const day = holidayTravelAdvice(date, "drive");
      const stable = evaluateHolidayRules(date, "drive");
      expect(day.avoid?.map((window) => window.join("-")).join(" + ") ?? null, date).toBe(avoid);
      expect(day.best, date).toBe(best);
      expect(day.published, date).toMatchObject({ publisher: "AAA and INRIX", year: 2026, label: "AAA and INRIX forecast for 2026" });
      // The rating, the role and the evidence class stay the stable rule's.
      expect(day.severity, date).toBe(stable.severity);
      expect(day.role, date).toBe(stable.role);
      expect(day.evidence, date).toBe(stable.evidence);
      expect(day.sources).toContain("AAA-TG-2026");
    }
    expect(holidayTravelAdvice("2026-11-25", "drive").bestWindows).toEqual([["05:00", "12:00"]]);
    // The stable envelope for the Wednesday is wider: 11:00 to 20:00.
    expect(evaluateHolidayRules("2026-11-25", "drive").avoid).toEqual([["11:00", "20:00"]]);
  });

  it("credits the TSA for the Sunday in the air, and keeps the stable hours there", () => {
    const sunday = holidayTravelAdvice("2026-11-29", "fly");
    expect(sunday.published?.label).toBe("TSA forecast for 2026");
    expect(sunday).toMatchObject({ severity: "severe", allDay: true });
    // Flying on the other days has no published row.
    expect(holidayTravelAdvice("2026-11-25", "fly").published).toBeNull();
  });

  it("leaves every other year and every other holiday to the stable rule", () => {
    expect(holidayTravelAdvice("2027-11-24", "drive").published).toBeNull();
    expect(holidayTravelAdvice("2027-11-24", "drive").avoid).toEqual([["11:00", "20:00"]]);
    expect(holidayTravelAdvice("2026-12-23", "drive").published).toBeNull();
    // The Monday before Thanksgiving 2026 is in the period but not in the published table.
    expect(holidayTravelAdvice("2026-11-23", "drive").published).toBeNull();
    expect(holidayTravelAdvice("2026-11-25", "drive", { forecasts: [] })).toMatchObject({ published: null, avoid: [["11:00", "20:00"]] });
  });

  it("only holds rows inside the period it is for", () => {
    for (const forecast of PUBLISHED_FORECASTS) {
      for (const date of Object.keys(forecast.days)) {
        expect(evaluateHolidayRules(date, "drive").period, date).toBe(forecast.period);
      }
    }
  });
});

describe("how sure a holiday sentence sounds", () => {
  it("follows the evidence class, as the research report asks", () => {
    expect(hedgeFor({ evidence: "multi-year", published: null })).toBe("usually");
    expect(hedgeFor({ evidence: "single-year", published: null })).toBe("expected");
    expect(hedgeFor({ evidence: "inferred", published: null })).toBe("typically");
    expect(hedgeFor({ evidence: "background", published: null })).toBe("typically");
    expect(hedgeFor({ evidence: "multi-year", published: { publisher: "AAA and INRIX", year: 2026, label: "AAA and INRIX forecast for 2026", sources: [] } })).toBe("forecast");
  });

  it("states a multi-year pattern plainly", () => {
    // Thanksgiving 2027: no published forecast yet, several years of evidence.
    const words = describeHolidayDay(holidayTravelAdvice("2027-11-24", "drive"));
    expect(words.headline).toBe("Wed, Nov 24 is usually one of the hardest days on the roads around Thanksgiving.");
    expect(words.windows).toBe("Roads are usually slowest 11 AM–8 PM.");
    expect(words.advice).toBe("Leave before 10 AM or after 8 PM if you can.");
    expect(words.sourceName).toBe("Holiday travel patterns");
    expect(words.explain).toContain("several years of AAA, INRIX and TSA forecasts agree");
  });

  it("says 'typically' for an inferred pattern, and rounds its hours", () => {
    const words = describeHolidayDay(holidayTravelAdvice("2026-12-23", "drive"));
    expect(words.headline).toBe("Wed, Dec 23 is typically the hardest day on the roads around Christmas.");
    expect(words.windows).toBe("Roads are typically slowest noon–7 PM.");
    expect(words.advice).toBe("Leave before 10 AM if you can.");
    expect(words.explain).toContain("worked out from similar years");

    // Monday, January 4, 2027: 07:00 to 09:30 is inferred, so it is shown to the hour.
    const monday = describeHolidayDay(holidayTravelAdvice("2027-01-04", "drive"));
    expect(monday.hedge).toBe("typically");
    expect(monday.windows).toBe("The busiest stretch is typically 7–10 AM.");
    expect(monday.advice).toBe("Leave after 10 AM if you can.");
  });

  it("says 'expected' for one year's forecast", () => {
    const words = describeHolidayDay(holidayTravelAdvice("2026-12-27", "fly"), { airport: "MCO" });
    expect(words.headline).toBe("Sun, Dec 27 is expected to be a busy day to fly around Christmas.");
    expect(words.windows).toBe("Expect airports to be busy all day.");
    expect(words.advice).toBe("Be at MCO 2 hours 30 minutes before your flight.");
  });

  it("names the forecast when one was published for the year", () => {
    const words = describeHolidayDay(holidayTravelAdvice("2026-11-29", "drive"));
    expect(words.headline).toBe("Sun, Nov 29 is forecast to be one of the hardest days on the roads around Thanksgiving.");
    expect(words.windows).toBe("AAA and INRIX forecast for 2026: slowest noon–8 PM.");
    expect(words.advice).toBe("Leave before 11 AM if you can.");
    expect(words.sourceName).toBe("AAA and INRIX forecast for 2026");

    const thursday = describeHolidayDay(holidayTravelAdvice("2026-11-26", "drive"));
    expect(thursday.headline).toBe("Thu, Nov 26 is forecast to be an easy day on the roads around Thanksgiving.");
    expect(thursday.windows).toBe("AAA and INRIX forecast for 2026: little traffic expected.");
    expect(thursday.advice).toBe("Any time of day works.");
    // Without the published "any", the stable rule says mornings are clearest.
    expect(describeHolidayDay(holidayTravelAdvice("2027-11-25", "drive")).advice).toBe("Any time of day works. It is clearest before 10 AM.");

    const air = describeHolidayDay(holidayTravelAdvice("2026-11-29", "fly"), { airport: "ATL" });
    expect(air.headline).toBe("Sun, Nov 29 is forecast to be one of the busiest days of the year to fly.");
    expect(air.windows).toBe("TSA forecast for 2026: busy all day.");
    expect(air.advice).toBe("Be at ATL 3 hours before your flight.");
  });

  it("adds an hour at the airport for a flight abroad, and names no airport it does not know", () => {
    expect(describeHolidayDay(holidayTravelAdvice("2027-11-28", "fly"), { international: true }).advice).toBe("Be at the airport 4 hours before your flight.");
    expect(describeHolidayDay(holidayTravelAdvice("2027-11-24", "fly"), { airport: " " }).advice).toBe("Be at the airport 2 hours 30 minutes before your flight.");
  });

  it("words a day in the middle of the stay as a condition, not an instruction", () => {
    const words = describeHolidayDay(holidayTravelAdvice("2026-12-23", "drive"), { travelling: false });
    expect(words.advice).toBe("If you are driving that day, go before 10 AM.");
  });

  it("writes hours in the person's own style", () => {
    const words = describeHolidayDay(holidayTravelAdvice("2027-11-24", "drive"), { wording: { style: "24h" } });
    expect(words.windows).toBe("Roads are usually slowest 1100–2000.");
    expect(words.advice).toBe("Leave before 1000 or after 2000 if you can.");
  });

  it("calls the year-end period Christmas before New Year's Eve and New Year after", () => {
    expect(holidayName("christmas-new-year", -2)).toBe("Christmas");
    expect(holidayName("christmas-new-year", 5)).toBe("Christmas");
    expect(holidayName("christmas-new-year", 6)).toBe("New Year");
    expect(holidayName("independence-day")).toBe("the Fourth of July");
    expect(describeHolidayDay(holidayTravelAdvice("2027-01-03", "drive")).headline).toBe("Sun, Jan 3 is typically a heavy day on the roads around New Year.");
  });

  it("never states a rule-based day as bare fact, never shouts, and stays within 110 characters", () => {
    for (let date = "2026-01-01"; compareDates(date, "2028-12-31") <= 0; date = addDays(date, 1)) {
      for (const mode of ["drive", "fly"] as const) {
        const advice = holidayTravelAdvice(date, mode);
        if (!advice.period) continue;
        const words = describeHolidayDay(advice, { airport: "SEA" });
        expect(words.headline, date).toMatch(/ is (usually|typically|expected to be|forecast to be) /);
        expect(words.headline.length, words.headline).toBeLessThanOrEqual(110);
        for (const text of [words.headline, words.windows, words.advice, words.explain]) {
          if (text === null) continue;
          expect(text, date).not.toMatch(/!/);
          expect(text, date).not.toMatch(/\d-\d/); // ranges take an en dash
          expect(text, date).not.toMatch(/\b\d{1,2}(:\d\d)? ?(am|pm)\b/); // "10 AM", never "10 am"
          expect(text, date).toMatch(/\.$/);
        }
        // Inferred and background rules never show a time more precise than the hour.
        if (words.hedge === "typically" && words.windows) expect(words.windows, date).not.toMatch(/:\d\d/);
        if (words.hedge === "typically" && words.advice) expect(words.advice, date).not.toMatch(/:\d\d/);
      }
    }
  });
});

describe("the better-day tip", () => {
  it("is only as sure as the weaker of the two days", () => {
    // Sunday after Thanksgiving 2027 (multi-year, severe) against the Monday after (inferred in the air).
    const busy = holidayTravelAdvice("2027-11-28", "fly");
    const calmer = holidayTravelAdvice("2027-11-26", "fly");
    expect(betterDayHeadline(busy, calmer)).toBe("Flying Fri, Nov 26 instead of Sun, Nov 28 typically avoids the busiest day.");
    expect(weaker("multi-year", "inferred")).toBe("inferred");
    expect(weaker("single-year", "multi-year")).toBe("single-year");
    // In 2026 the TSA's own forecast names the Sunday.
    expect(betterDayHeadline(holidayTravelAdvice("2026-11-29", "fly"), holidayTravelAdvice("2026-11-27", "fly"))).toBe(
      "Flying Fri, Nov 27 instead of Sun, Nov 29 is forecast to avoid the busiest day.",
    );
  });
});

describe("shared words", () => {
  it("writes clock times and windows", () => {
    expect(hourText("10:00")).toBe("10 AM");
    expect(hourText("19:30")).toBe("7:30 PM");
    expect(hourText("12:00")).toBe("noon");
    expect(hourText("00:00")).toBe("midnight");
    expect(hourText("12:30")).toBe("12:30 PM");
    expect(hourText("19:30", { style: "24h" })).toBe("1930");
    expect(hourText("07:05", { style: "24h", militaryStyle: "14:41" })).toBe("07:05");
    expect(windowText(["14:00", "18:00"])).toBe("2–6 PM");
    expect(windowText(["11:00", "20:00"])).toBe("11 AM–8 PM");
    expect(windowText(["12:00", "19:00"])).toBe("noon–7 PM");
    expect(windowsText([["07:00", "09:00"], ["16:00", "18:30"]])).toBe("7–9 AM and 4–6:30 PM");
    expect(toWholeHours(["07:00", "09:30"])).toEqual(["07:00", "10:00"]);
    expect(toWholeHours(["19:30", "23:59"])).toEqual(["19:00", "23:59"]);
  });

  it("writes the better time of day", () => {
    expect(betterTimeText([["05:00", "10:00"], ["20:00", "23:59"]])).toBe("before 10 AM or after 8 PM");
    expect(betterTimeText([["10:00", "14:00"], ["19:00", "23:59"]])).toBe("10 AM–2 PM or after 7 PM");
    expect(betterTimeText([["00:00", "23:59"]])).toBeNull();
    // Rounded to the hour, a better time only ever shrinks.
    expect(betterTimeText([["19:30", "23:59"]], {}, true)).toBe("after 8 PM");
    expect(betterTimeText([["05:00", "10:30"]], {}, true)).toBe("before 10 AM");
    expect(betterTimeText([])).toBeNull();
  });

  it("joins, clips and finishes sentences", () => {
    expect(joinWords(["a"], "or")).toBe("a");
    expect(joinWords(["a", "b"], "and")).toBe("a and b");
    expect(joinWords(["a", "b", "c"], "or")).toBe("a, b or c");
    expect(clip("short", 110)).toBe("short");
    const long = clip("A very long headline about something that goes on and on and on, well past the hundred and ten characters a headline may have", 110);
    expect(long.length).toBeLessThanOrEqual(110);
    expect(long.endsWith("…")).toBe(true);
    expect(sentence("Hold the mail")).toBe("Hold the mail.");
    expect(sentence("Did it arrive?")).toBe("Did it arrive?");
    expect(degrees(71.6)).toBe("72°");
    expect(degrees(-0.2)).toBe("0°");
    expect(amountText(0.42, "in")).toBe("0.4 in");
    expect(amountText(12.4, "mm")).toBe("12 mm");
  });
});

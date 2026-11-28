import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addDays, compareDates, formatDate, weekday } from "@/lib/time";
import {
  HOLIDAY_PERIODS,
  TRAFFIC_SEVERITIES,
  WEATHER_SEASONS,
  arrivalMinutes,
  connectionFloors,
  easterSunday,
  evaluateHolidayRules,
  holidayDate,
  holidayPeriodDays,
  isBusierThan,
  parseBest,
  seasonOverlay,
  severityGap,
  weatherFlags,
  type TimeWindow,
  type TravelMode,
} from "./holiday-engine";

// The port is checked against the reference engine itself. The numbers below were printed by
// running research/holiday-traffic-rules.reference.mjs (rules version 2026-11-26) over every day
// from 2024-01-01 to 2040-12-31, both ways of travelling: one JSON line per answer, joined with
// "\n" and hashed. If a rule table is ever edited on purpose, re-run the reference with the same
// edit, or replace the hash and say why.
const REFERENCE_ROWS = 12420;
const REFERENCE_SHA256 = "7422cbfd45dd42ea1d57f65299291165ca332d18ad68a8b47dc48ec7d1c5b195";
const REFERENCE_WEATHER_SHA256 = "3a20f798e4dea5fffbaba9931e64f5e97d502d4a77435b8b067406caefa274da";
const REFERENCE_ARRIVAL_MINUTES =
  "120,150,150,180,135,165,165,195,90,120,120,150,105,135,135,165,120,150,150,180,135,165,165,195,90,120,120,150,105,135,135,165,150,180,180,210,165,195,195,225,120,150,150,180,135,165,165,195,180,210,210,240,195,225,225,255,180,210,210,240,195,225,225,255,180,210,210,240,195,225,225,255,150,180,180,210,165,195,195,225,180,210,210,240,195,225,225,255,150,180,180,210,165,195,195,225,210,240,240,270,225,255,255,285,180,210,210,240,195,225,225,255,240,270,270,300,255,285,285,315,240,270,270,300,255,285,285,315";

/** The reference's own reading of "best", which stops at the first bracket. Only for the comparison. */
function referenceParseBest(text: string): TimeWindow[] {
  const t = text.split("(")[0];
  const out: TimeWindow[] = [];
  const range = /(\d\d:\d\d)-(\d\d:\d\d)/.exec(t);
  if (range) out.push([range[1], range[2]]);
  const before = /before (\d\d:\d\d)/.exec(t);
  if (before) out.push(["05:00", before[1]]);
  const after = /after (\d\d:\d\d)/.exec(t);
  if (after) out.push([after[1], "23:59"]);
  if (out.length) return out;
  if (/first flight|morning/.test(t)) return [["05:00", "10:00"]];
  for (const [name, window] of [["any", ["00:00", "23:59"]], ["morning", ["05:00", "10:00"]], ["midday", ["10:00", "14:00"]], ["afternoon", ["14:00", "18:00"]], ["daytime", ["07:00", "18:00"]]] as [string, TimeWindow][]) {
    if (t.includes(name)) return [window];
  }
  return [["00:00", "23:59"]];
}

const MODES: TravelMode[] = ["drive", "fly"];

describe("the port against the reference engine", () => {
  it("gives the reference's answer for every day from 2024 to 2040, by road and by air", () => {
    const lines: string[] = [];
    for (let date = "2024-01-01"; compareDates(date, "2040-12-31") <= 0; date = addDays(date, 1)) {
      for (const mode of MODES) {
        const r = evaluateHolidayRules(date, mode);
        lines.push(
          JSON.stringify([
            r.date, r.weekday, r.mode, r.period, r.periodName, r.anchor, r.offset, r.role, r.severity, r.avoid, r.allDay,
            r.best, referenceParseBest(r.best), r.basis, r.evidence, r.sources, r.overlay, r.note,
          ]),
        );
      }
    }
    expect(lines).toHaveLength(REFERENCE_ROWS);
    expect(createHash("sha256").update(lines.join("\n")).digest("hex")).toBe(REFERENCE_SHA256);
  });

  it("reads the better time from the text, and keeps what follows a note in brackets", () => {
    for (let date = "2026-01-01"; compareDates(date, "2028-12-31") <= 0; date = addDays(date, 1)) {
      for (const mode of MODES) {
        const r = evaluateHolidayRules(date, mode);
        expect(r.bestWindows).toEqual(parseBest(r.best));
        // The one deliberate difference from the reference: text after "(…)" is still read.
        if (!r.best.includes("(")) expect(r.bestWindows).toEqual(referenceParseBest(r.best));
      }
    }
    expect(parseBest("before 10:00 (latest: before 11:00) or after 20:00")).toEqual([["05:00", "10:00"], ["20:00", "23:59"]]);
    expect(parseBest("10:00-14:00 or after 19:00")).toEqual([["10:00", "14:00"], ["19:00", "23:59"]]);
    expect(parseBest("first flight of the day; arrive 2.5 h early")).toEqual([["05:00", "10:00"]]);
    expect(parseBest("midday flights; arrive 2.5 h early")).toEqual([["10:00", "14:00"]]);
    expect(parseBest("any")).toEqual([["00:00", "23:59"]]);
    expect(parseBest("outside the evening commute")).toEqual([["00:00", "23:59"]]);
  });

  it("gives the reference's weather seasons and airport times", () => {
    const lines: string[] = [];
    for (const date of ["2026-01-15", "2026-03-20", "2026-06-20", "2026-07-04", "2026-09-10", "2026-11-29", "2026-12-23"]) {
      for (const codes of [["ORD", "MCO"], ["SFO"], ["DEN", "PHX"], ["MIA", "ATL", "JFK"], ["XXX"]]) {
        const flags = weatherFlags(date, codes).map((flag) => ({ id: flag.id, label: flag.label, peak: flag.peak, hours: flag.hours, advice: flag.basis, airports: flag.airports, evidence: flag.evidence }));
        lines.push(JSON.stringify([date, codes, flags]));
      }
    }
    expect(createHash("sha256").update(lines.join("\n")).digest("hex")).toBe(REFERENCE_WEATHER_SHA256);

    const minutes: number[] = [];
    for (const international of [false, true]) {
      for (const severity of TRAFFIC_SEVERITIES) {
        for (const precheckCarryOn of [false, true]) {
          for (const checkedBagOrFamily of [false, true]) {
            for (const rentalCarReturn of [false, true]) {
              for (const offAirportParking of [false, true]) {
                minutes.push(arrivalMinutes({ international, severity, precheckCarryOn, checkedBagOrFamily, rentalCarReturn, offAirportParking }));
              }
            }
          }
        }
      }
    }
    expect(minutes.join(",")).toBe(REFERENCE_ARRIVAL_MINUTES);
  });
});

describe("the research report's own tables", () => {
  it("computes the holiday dates of report section 9.3", () => {
    const dates = (year: number) => Object.fromEntries(HOLIDAY_PERIODS.map((period) => [period.id, holidayDate(period, year)]));
    expect(dates(2027)).toMatchObject({
      "mlk-day": "2027-01-18",
      "presidents-day": "2027-02-15",
      easter: "2027-03-28",
      "memorial-day": "2027-05-31",
      juneteenth: "2027-06-19",
      "independence-day": "2027-07-04",
      "labor-day": "2027-09-06",
      "columbus-day": "2027-10-11",
      "veterans-day": "2027-11-11",
      thanksgiving: "2027-11-25",
      "christmas-new-year": "2027-12-25",
    });
    expect(dates(2028)).toMatchObject({
      "mlk-day": "2028-01-17",
      "presidents-day": "2028-02-21",
      easter: "2028-04-16",
      "memorial-day": "2028-05-29",
      "labor-day": "2028-09-04",
      "columbus-day": "2028-10-09",
      thanksgiving: "2028-11-23",
    });
    expect(holidayDate("thanksgiving", 2026)).toBe("2026-11-26");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(() => holidayDate("no-such-holiday" as never, 2026)).toThrow(RangeError);
  });

  it("rates Thanksgiving week as section 4.1 does", () => {
    // offset, weekday, road rating, hours to avoid, air rating, evidence (road / air)
    const table: [number, string, string, string | null, string, string, string][] = [
      [-3, "Mon", "moderate", "15:00-19:00", "moderate", "inferred", "inferred"],
      [-2, "Tue", "severe", "12:00-21:00", "heavy", "multi-year", "multi-year"],
      [-1, "Wed", "severe", "11:00-20:00", "heavy", "multi-year", "multi-year"],
      [0, "Thu", "low", null, "low", "multi-year", "single-year"],
      [1, "Fri", "moderate", "13:00-19:00", "moderate", "multi-year", "inferred"],
      [2, "Sat", "heavy", "12:00-21:00", "heavy", "multi-year", "inferred"],
      [3, "Sun", "severe", "11:00-20:00", "severe", "multi-year", "multi-year"],
      [4, "Mon", "heavy", "14:00-20:00", "heavy", "multi-year", "inferred"],
      [5, "Tue", "moderate", "07:00-09:00", "moderate", "inferred", "inferred"],
    ];
    for (const year of [2026, 2027, 2028]) {
      const thanksgiving = holidayDate("thanksgiving", year);
      for (const [offset, day, road, avoid, air, roadEvidence, airEvidence] of table) {
        const date = addDays(thanksgiving, offset);
        const drive = evaluateHolidayRules(date, "drive");
        const fly = evaluateHolidayRules(date, "fly");
        expect(drive, date).toMatchObject({ period: "thanksgiving", offset, weekday: day, severity: road, evidence: roadEvidence });
        expect(drive.avoid?.map((window) => window.join("-")).join(" + ") ?? null, date).toBe(avoid);
        expect(fly, date).toMatchObject({ period: "thanksgiving", severity: air, evidence: airEvidence });
      }
    }
    // The Sunday after is busy all day in the air.
    expect(evaluateHolidayRules("2026-11-29", "fly")).toMatchObject({ role: "return-peak", allDay: true, avoid: [["00:00", "23:59"]] });
    // The Saturday before Thanksgiving week is an ordinary Saturday.
    expect(evaluateHolidayRules("2026-11-21", "drive")).toMatchObject({ period: null, role: "ordinary", severity: "low", evidence: "background" });
  });

  it("rates Christmas 2026 and New Year 2027 as section 9.2 does", () => {
    // date, road rating, hours to avoid, air rating, busy all day in the air
    const table: [string, string, string | null, string, boolean][] = [
      ["2026-12-17", "moderate", "14:00-19:00", "moderate", false],
      ["2026-12-18", "heavy", "13:00-19:00", "heavy", false],
      ["2026-12-19", "heavy", "11:00-20:00", "heavy", false],
      ["2026-12-20", "heavy", "11:00-20:00", "heavy", false],
      ["2026-12-21", "heavy", "13:00-19:00", "heavy", false],
      ["2026-12-22", "heavy", "13:00-19:00", "heavy", false],
      ["2026-12-23", "severe", "12:00-19:00", "heavy", false],
      ["2026-12-24", "low", "10:00-14:00", "low", false],
      ["2026-12-25", "low", null, "low", false],
      ["2026-12-26", "heavy", "11:00-20:00", "heavy", false],
      ["2026-12-27", "heavy", "11:00-20:00", "heavy", true],
      ["2026-12-28", "moderate", "12:00-20:00", "heavy", false],
      ["2026-12-29", "moderate", "12:00-20:00", "heavy", false],
      ["2026-12-30", "moderate", "12:00-20:00", "heavy", false],
      ["2026-12-31", "moderate", "12:00-18:00", "low", false],
      ["2027-01-01", "low", "14:00-19:00", "moderate", false],
      ["2027-01-02", "moderate", "12:00-19:00", "heavy", false],
      ["2027-01-03", "heavy", "12:00-19:00", "heavy", true],
      ["2027-01-04", "moderate", "07:00-09:30", "heavy", false],
    ];
    for (const [date, road, avoid, air, allDay] of table) {
      const drive = evaluateHolidayRules(date, "drive");
      const fly = evaluateHolidayRules(date, "fly");
      expect(drive, date).toMatchObject({ period: "christmas-new-year", anchor: "2026-12-25", severity: road });
      expect(drive.avoid?.map((window) => window.join("-")).join(" + ") ?? null, date).toBe(avoid);
      expect(fly.severity, date).toBe(air);
      expect(fly.allDay, date).toBe(allDay);
    }
    // December 23 in a Friday-Christmas year is the researcher's inference, and says so.
    expect(evaluateHolidayRules("2026-12-23", "drive")).toMatchObject({ role: "outbound-peak", evidence: "inferred" });
    expect(evaluateHolidayRules("2026-12-26", "drive").evidence).toBe("multi-year");
    expect(evaluateHolidayRules("2026-12-27", "fly")).toMatchObject({ evidence: "single-year", note: "peak-air-day" });
    expect(evaluateHolidayRules("2027-01-03", "drive").evidence).toBe("inferred");
  });

  it("reproduces the severity strips of section 4.2 for every weekday Christmas can fall on", () => {
    // December 17 to January 5: road letter then air letter (L low, M moderate, H heavy, S severe); "--" where the period has no rule.
    const strips: [year: number, christmasOn: number, strip: string][] = [
      [2033, 0, "Hh Hh Hh Hh Hh Hh Sh Ll Ll Hh Mh Mh Mh Mh Ml Lm Hh -- -- --"],
      [2028, 1, "Mm Mm Mm Mm Mm Hh Sh Ll Ll Hh Mh Mh Mh Hh Ml Lm Hh -- -- --"],
      [2029, 2, "Mm Mm Mm Mm Hh Sh Sh Ll Ll Hh Mh Mh Hh Hh Ml Lm Hh -- -- --"],
      [2030, 3, "Mm Mm Mm Hh Sh Sh Hh Ll Ll Hh Mh Hh Hh Mh Ml Lm Mh Mh Mh Hh"],
      [2031, 4, "Mm Mm Hh Sh Sh Hh Hh Ll Ll Hh Hh Hh Mh Mh Ml Lm Mh Mh Hh Mh"],
      [2026, 5, "Mm Hh Hh Hh Hh Hh Sh Ll Ll Hh Hh Mh Mh Mh Ml Lm Mh Hh Mh --"],
      [2027, 6, "Hh Hh Hh Hh Hh Hh Sh Ll Ll Hh Mh Mh Mh Mh Ml Lm Hh Mh -- --"],
    ];
    for (const [year, christmasOn, strip] of strips) {
      const christmas = `${year}-12-25`;
      expect(weekday(christmas), String(year)).toBe(christmasOn);
      const cells: string[] = [];
      for (let offset = -8; offset <= 11; offset++) {
        const date = addDays(christmas, offset);
        const drive = evaluateHolidayRules(date, "drive");
        const fly = evaluateHolidayRules(date, "fly");
        cells.push(drive.period === "christmas-new-year" ? `${drive.severity[0].toUpperCase()}${fly.severity[0]}` : "--");
      }
      expect(cells.join(" "), `Christmas ${year}`).toBe(strip);
    }
  });

  it("follows the long-weekend holidays of sections 4.3 to 4.5", () => {
    const memorial = holidayDate("memorial-day", 2027); // Mon May 31
    expect(evaluateHolidayRules(addDays(memorial, -4), "drive")).toMatchObject({ severity: "heavy", avoid: [["12:00", "21:00"]], role: "outbound-peak", evidence: "multi-year" });
    expect(evaluateHolidayRules(addDays(memorial, -1), "drive")).toMatchObject({ severity: "low", role: "mid-weekend" });
    expect(evaluateHolidayRules(memorial, "drive")).toMatchObject({ severity: "heavy", avoid: [["13:00", "19:00"]], role: "return-peak" });
    expect(evaluateHolidayRules(addDays(memorial, -3), "fly")).toMatchObject({ severity: "heavy", evidence: "single-year" });

    const labor = holidayDate("labor-day", 2027); // Mon Sep 6
    expect(evaluateHolidayRules(addDays(labor, -3), "drive")).toMatchObject({ severity: "heavy", avoid: [["12:00", "20:00"]] });
    expect(evaluateHolidayRules(addDays(labor, -3), "fly")).toMatchObject({ severity: "heavy", evidence: "multi-year" });
    expect(evaluateHolidayRules(labor, "fly").evidence).toBe("single-year");

    // July 4, 2027 is a Sunday: getaway Friday July 2, return Monday July 5 (all inferred).
    expect(evaluateHolidayRules("2027-07-02", "drive")).toMatchObject({ period: "independence-day", role: "outbound-peak", severity: "heavy", evidence: "inferred" });
    expect(evaluateHolidayRules("2027-07-05", "fly")).toMatchObject({ role: "return-peak", severity: "severe", allDay: true });
    // July 4, 2026 was a Saturday, with one year's forecast behind it.
    expect(evaluateHolidayRules("2026-07-02", "drive")).toMatchObject({ severity: "heavy", avoid: [["14:00", "18:00"]], evidence: "single-year" });

    // The minor holidays rest on background knowledge only.
    const mlk = holidayDate("mlk-day", 2027);
    expect(evaluateHolidayRules(addDays(mlk, -3), "drive")).toMatchObject({ period: "mlk-day", severity: "moderate", evidence: "background" });
    expect(evaluateHolidayRules(addDays(holidayDate("presidents-day", 2027), -3), "fly").severity).toBe("heavy");
  });

  it("raises ordinary days in spring break and the summer peak, and never a holiday", () => {
    // 2027: Easter is March 28; the season runs from the second Friday of March to April 12.
    expect(seasonOverlay("2027-03-11")).toBeNull();
    expect(seasonOverlay("2027-03-12")).toMatchObject({ id: "spring-break", fly: "heavy", drive: null });
    expect(seasonOverlay("2027-04-12")?.id).toBe("spring-break");
    expect(seasonOverlay("2027-04-13")).toBeNull();
    expect(seasonOverlay("2027-06-10")?.id).toBe("summer-peak");
    expect(seasonOverlay("2027-08-21")).toBeNull();

    // An ordinary July Sunday: the summer peak lifts it.
    const sunday = evaluateHolidayRules("2027-07-18", "fly");
    expect(sunday).toMatchObject({ period: null, severity: "heavy", evidence: "multi-year", overlay: "summer-peak" });
    expect(evaluateHolidayRules("2027-07-18", "drive")).toMatchObject({ severity: "moderate", overlay: "summer-peak" });
    // July 4 itself keeps its holiday rating even though the season is in force.
    expect(evaluateHolidayRules("2027-07-04", "drive")).toMatchObject({ period: "independence-day", severity: "low", overlay: "summer-peak" });
    // An ordinary Friday in October.
    expect(evaluateHolidayRules("2027-10-22", "drive")).toMatchObject({ period: null, severity: "moderate", avoid: [["14:00", "19:00"]], overlay: null });
  });

  it("when two periods cover a day, the busier one for that way of travelling wins", () => {
    // Juneteenth 2028 is a Monday; the Sunday before it sits in no other period. Easter 2027 falls in spring break.
    const easter = evaluateHolidayRules("2027-03-28", "fly");
    expect(easter).toMatchObject({ period: "easter", severity: "heavy", overlay: "spring-break" });
    for (let date = "2026-01-01"; compareDates(date, "2030-12-31") <= 0; date = addDays(date, 1)) {
      for (const mode of MODES) {
        const answer = evaluateHolidayRules(date, mode);
        if (!answer.period) continue;
        for (const other of holidayPeriodDays(date, mode)) expect(other.period).toBe(answer.period);
      }
    }
  });
});

describe("holidayPeriodDays", () => {
  it("lists the whole period a day belongs to, oldest first", () => {
    const days = holidayPeriodDays("2026-11-25", "drive");
    expect(days.map((day) => day.date)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]);
    expect(days.filter((day) => day.severity === "severe").map((day) => formatDate(day.date))).toEqual(["Nov 24", "Nov 25", "Nov 29"]);
    expect(holidayPeriodDays("2026-12-23", "drive").filter((day) => day.severity === "severe").map((day) => day.date)).toEqual(["2026-12-23"]);
    expect(holidayPeriodDays("2026-10-22", "drive")).toEqual([]);
  });
});

describe("small pieces", () => {
  it("compares ratings", () => {
    expect(isBusierThan("severe", "heavy")).toBe(true);
    expect(isBusierThan("low", "low")).toBe(false);
    expect(severityGap("severe", "moderate")).toBe(2);
    expect(severityGap("low", "heavy")).toBe(-2);
  });

  it("asks for two hours at the airport, three abroad, and more on a busy day", () => {
    expect(arrivalMinutes({ international: false, severity: "low" })).toBe(120);
    expect(arrivalMinutes({ international: false, severity: "heavy" })).toBe(150);
    expect(arrivalMinutes({ international: false, severity: "severe" })).toBe(180);
    expect(arrivalMinutes({ international: true, severity: "severe" })).toBe(240);
    // A trusted-traveller lane never shortens a severe day, and nothing goes under the floor.
    expect(arrivalMinutes({ international: false, severity: "severe", precheckCarryOn: true })).toBe(180);
    expect(arrivalMinutes({ international: false, severity: "low", precheckCarryOn: true })).toBe(90);
    expect(connectionFloors.domesticToDomestic).toEqual({ warnBelow: 45, normal: 60, peak: 90 });
  });

  it("knows which airports each weather season is about", () => {
    expect(weatherFlags("2026-12-23", ["ORD", "MCO"]).map((flag) => flag.id)).toEqual(["winter-storm"]);
    expect(weatherFlags("2026-07-04", ["MCO"]).map((flag) => [flag.id, flag.peak])).toEqual([["atlantic-hurricane", false], ["summer-thunderstorm", true]]);
    expect(weatherFlags("2026-07-04", [])).toEqual([]);
    expect(WEATHER_SEASONS).toHaveLength(8);
  });

  it("refuses a date that is not one", () => {
    expect(() => evaluateHolidayRules("2026-02-30", "drive")).toThrow(RangeError);
    expect(() => evaluateHolidayRules("12/23/2026", "drive")).toThrow(RangeError);
  });
});

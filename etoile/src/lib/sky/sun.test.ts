// Where the sun is and what the moon is doing: at known moments, at the poles and across the
// date line; and the moments each kind of sky is drawn for.

import { describe, expect, it } from "vitest";
import { addDays, sunTimes } from "@/lib/time";
import reference from "./__fixtures__/reference.json";
import { firstNightAt, placePictureAt } from "./moments";
import { palette } from "./palette";
import { PLATE_SUN_BELOW } from "./presets";
import { eveningAt, moonIllumination, moonName, moonPhase, phaseWord, sunByClock, sunOver, sunPosition } from "./sun";

const ORLANDO = { lat: 28.54, lon: -81.38, tz: "America/New_York" };
const MINNEAPOLIS = { lat: 44.98, lon: -93.27, tz: "America/Chicago" };

describe("the sun's height", () => {
  it("agrees with the reference generator everywhere it was asked: mid-latitudes, both poles, both sides of the date line", () => {
    for (const { lat, lon, date, pos } of reference.sun) {
      const mine = sunPosition(date, lat, lon);
      expect(mine.alt, `${lat},${lon} at ${date}`).toBe(pos.alt);
      expect(mine.az).toBe(pos.az);
    }
  });

  it("is on the horizon at the sunrise and sunset the time library gives, within the width of the sun", () => {
    for (const place of [ORLANDO, MINNEAPOLIS, { lat: 51.51, lon: -0.13, tz: "Europe/London" }, { lat: -33.87, lon: 151.21, tz: "Australia/Sydney" }, { lat: 35.68, lon: 139.69, tz: "Asia/Tokyo" }]) {
      for (const date of ["2026-03-20", "2026-06-21", "2026-09-22", "2026-12-21"]) {
        const sun = sunTimes(place.lat, place.lon, date, place.tz);
        // sunTimes puts the sun's centre 0.833 degrees below the horizon at sunrise and sunset
        expect(sunPosition(sun.sunrise!, place.lat, place.lon).alt, `${place.tz} ${date} sunrise`).toBeCloseTo(-0.833, 0);
        expect(sunPosition(sun.sunset!, place.lat, place.lon).alt, `${place.tz} ${date} sunset`).toBeCloseTo(-0.833, 0);
        // highest at solar noon, to the south in the north and to the north in the south
        const noon = sunPosition(sun.solarNoon, place.lat, place.lon);
        expect(noon.alt).toBeGreaterThan(sunPosition(sun.solarNoon.getTime() - 3_600_000, place.lat, place.lon).alt);
        expect(noon.alt).toBeGreaterThan(sunPosition(sun.solarNoon.getTime() + 3_600_000, place.lat, place.lon).alt);
        // morning before solar noon, evening after
        expect(sunPosition(sun.sunrise!, place.lat, place.lon).az < 0, "morning").toBe(place.lat > 0 ? true : sunPosition(sun.sunrise!, place.lat, place.lon).az < 0);
      }
    }
  });

  it("at known moments: noon on the equator at an equinox is overhead; midnight is straight down", () => {
    // 2026-03-20, the equinox, solar noon on the Greenwich meridian is about 12:07 UTC
    expect(sunPosition("2026-03-20T12:07:00Z", 0, 0).alt).toBeGreaterThan(89);
    expect(sunPosition("2026-03-21T00:07:00Z", 0, 0).alt).toBeLessThan(-89);
    // the June solstice at the Tropic of Cancer: overhead at solar noon
    expect(sunPosition("2026-06-21T12:02:00Z", 23.44, 0).alt).toBeGreaterThan(89.5);
    // Minneapolis at solar noon on the December solstice: 90 - 44.98 - 23.44 = 21.6 degrees up
    const noon = sunTimes(MINNEAPOLIS.lat, MINNEAPOLIS.lon, "2026-12-21", MINNEAPOLIS.tz).solarNoon;
    expect(sunPosition(noon, MINNEAPOLIS.lat, MINNEAPOLIS.lon).alt).toBeCloseTo(21.58, 0);
  });

  it("at the poles: the sun stays up all summer and down all winter, at the height of its declination", () => {
    for (let hour = 0; hour < 24; hour += 3) {
      const june = `2026-06-21T${String(hour).padStart(2, "0")}:00:00Z`;
      const december = `2026-12-21T${String(hour).padStart(2, "0")}:00:00Z`;
      expect(sunPosition(june, 90, 0).alt).toBeCloseTo(23.44, 1);
      expect(sunPosition(december, 90, 0).alt).toBeCloseTo(-23.44, 1);
      expect(sunPosition(june, -90, 0).alt).toBeCloseTo(-23.44, 1);
      expect(sunPosition(december, -90, 0).alt).toBeCloseTo(23.44, 1);
    }
    // Longyearbyen in the polar night is night at noon; McMurdo at the same moment has the midnight sun
    expect(sunPosition("2026-12-21T11:00:00Z", 78.22, 15.65).alt).toBeLessThan(-10);
    expect(sunPosition("2026-12-21T11:00:00Z", -77.85, 166.67).alt).toBeGreaterThan(10);
    // and the palette has an answer for both
    expect(palette(sunPosition("2026-12-21T11:00:00Z", 78.22, 15.65).alt, false).stars).toBeGreaterThan(0.8);
    expect(palette(sunPosition("2026-12-21T11:00:00Z", -77.85, 166.67).alt, false).stars).toBe(0);
  });

  it("across the date line: two places a hair apart on either side see the same sun", () => {
    for (const date of ["2026-03-20T00:00:00Z", "2026-06-21T06:30:00Z", "2026-12-21T12:00:00Z", "2026-09-22T23:59:00Z"]) {
      const east = sunPosition(date, 0, 179.99);
      const west = sunPosition(date, 0, -179.99);
      expect(Math.abs(east.alt - west.alt), date).toBeLessThan(0.03);
      // and 180 and -180 are the same meridian
      expect(sunPosition(date, -17.7, 180).alt).toBeCloseTo(sunPosition(date, -17.7, -180).alt, 9);
    }
    // Fiji (UTC+12) and Samoa (UTC-11 in standard time) are neighbours a day apart: the sun does not care about the calendar
    const fiji = sunPosition("2026-07-01T00:00:00Z", -17.7, 178.0);
    const samoa = sunPosition("2026-07-01T00:00:00Z", -14.3, -170.7);
    expect(fiji.alt).toBeGreaterThan(40);
    expect(samoa.alt).toBeGreaterThan(40);
  });

  it("never gives a height outside -90 to 90, anywhere, at any time", () => {
    for (let lat = -90; lat <= 90; lat += 15) {
      for (let lon = -180; lon <= 180; lon += 30) {
        for (let hour = 0; hour < 24; hour += 4) {
          const { alt, az } = sunPosition(Date.UTC(2026, 5, 21, hour), lat, lon);
          expect(Number.isFinite(alt) && alt >= -90 && alt <= 90).toBe(true);
          expect(Number.isFinite(az)).toBe(true);
        }
      }
    }
  });
});

describe("a place with no coordinates", () => {
  it("goes by its clock: up at six, highest at noon, down at six", () => {
    const tz = "America/Chicago";
    expect(sunByClock("2026-11-26T18:00:00Z", tz).alt).toBeCloseTo(50, 6); // noon in Chicago
    expect(sunByClock("2026-11-26T12:00:00Z", tz).alt).toBeCloseTo(0, 6); // six in the morning
    expect(sunByClock("2026-11-26T12:00:00Z", tz).az).toBeLessThan(0);
    expect(sunByClock("2026-11-27T00:00:00Z", tz).alt).toBeCloseTo(0, 6); // six in the evening
    expect(sunByClock("2026-11-27T06:00:00Z", tz).alt).toBeCloseTo(-50, 6); // midnight
  });

  it("is used only when there are no coordinates", () => {
    const at = "2026-11-26T20:41:00Z";
    expect(sunOver({ tz: "America/Chicago" }, at)).toMatchObject({ exact: false, morning: false });
    const exact = sunOver({ ...MINNEAPOLIS }, at);
    expect(exact.exact).toBe(true);
    expect(exact.alt).toBe(sunPosition(at, MINNEAPOLIS.lat, MINNEAPOLIS.lon).alt);
  });
});

describe("the moon", () => {
  it("agrees with the reference generator", () => {
    for (const { date, phase } of reference.moon) expect(moonPhase(date), date).toBe(phase);
  });

  it("is full on Christmas Eve 2026, as the invitation says", () => {
    // the full moon was at 01:28 UTC on December 24, 2026
    const phase = moonPhase("2026-12-24T23:14:00Z");
    expect(Math.abs(phase - 0.5)).toBeLessThan(0.04);
    expect(moonIllumination(phase)).toBeGreaterThan(0.98);
    expect(moonName(phase)).toBe("full moon");
  });

  it("names the other phases plainly", () => {
    expect(moonName(0)).toBe("new moon");
    expect(moonName(0.99)).toBe("new moon");
    expect(moonName(0.25)).toBe("half moon");
    expect(moonName(0.75)).toBe("half moon");
    expect(moonName(0.12)).toBe("crescent moon");
    expect(moonName(0.4)).toBe("nearly full moon");
    expect(moonIllumination(0)).toBe(0);
    expect(moonIllumination(0.5)).toBe(1);
  });

  it("is always a share of its cycle between 0 and 1, before the year 2000 as well", () => {
    for (const date of ["1970-01-01T00:00:00Z", "1999-12-25T00:00:00Z", "2000-01-06T18:14:00Z", "2026-11-26T20:41:00Z", "2100-01-01T00:00:00Z"]) {
      const phase = moonPhase(date);
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThan(1);
    }
    expect(moonPhase("2000-01-06T18:14:00Z")).toBe(0);
  });
});

describe("words for the sky", () => {
  it("names it by the sun's height, morning and evening", () => {
    expect(phaseWord(-30, false)).toBe("night");
    expect(phaseWord(-8, true)).toBe("first light");
    expect(phaseWord(-8, false)).toBe("dusk");
    expect(phaseWord(-3, true)).toBe("dawn");
    expect(phaseWord(0, true)).toBe("sunrise");
    expect(phaseWord(0, false)).toBe("sunset");
    expect(phaseWord(6, true)).toBe("early morning");
    expect(phaseWord(6, false)).toBe("golden hour");
    expect(phaseWord(30, true)).toBe("daytime");
    expect(phaseWord(30, false)).toBe("afternoon");
    for (const { alt, morning, word } of reference.palette) expect(phaseWord(alt, morning)).toBe(word);
  });
});

describe("the moment a plate is drawn for", () => {
  it("is the first evening there, with the sun 8 to 9 degrees below the horizon", () => {
    // the drawn screens use Sat Dec 19, 6:12 PM in Orlando
    const at = firstNightAt(ORLANDO, "2026-12-19", "2026-11-26T20:41:00Z");
    expect(at.toISOString()).toBe("2026-12-19T23:12:00.000Z");
    const alt = sunPosition(at, ORLANDO.lat, ORLANDO.lon).alt;
    expect(alt).toBeLessThan(-8);
    expect(alt).toBeGreaterThan(-9);
    // Christmas Eve dinner, for the invitation and the keepsake: 6:14 PM
    expect(firstNightAt(ORLANDO, "2026-12-24", "2026-11-26T20:41:00Z").toISOString()).toBe("2026-12-24T23:14:00.000Z");
    // the kickoff in Austin, drawn at 6:31 PM on Tue Jan 12: within a minute of it
    const austin = firstNightAt({ lat: 30.27, lon: -97.74, tz: "America/Chicago" }, "2027-01-12", "2026-11-26T20:41:00Z");
    expect(Math.abs(austin.getTime() - Date.parse("2027-01-13T00:31:00Z"))).toBeLessThanOrEqual(60_000);
    expect(sunPosition(austin, 30.27, -97.74).alt).toBeLessThan(-8);
    expect(sunPosition(austin, 30.27, -97.74).alt).toBeGreaterThan(-9);
  });

  it("is after sunset on that local date, in every season and on every continent", () => {
    const places = [ORLANDO, MINNEAPOLIS, { lat: 51.51, lon: -0.13, tz: "Europe/London" }, { lat: -33.87, lon: 151.21, tz: "Australia/Sydney" }, { lat: 35.68, lon: 139.69, tz: "Asia/Tokyo" }, { lat: 21.31, lon: -157.86, tz: "Pacific/Honolulu" }, { lat: -17.7, lon: 178, tz: "Pacific/Fiji" }];
    for (const place of places) {
      for (const date of ["2026-01-15", "2026-04-10", "2026-07-04", "2026-10-31"]) {
        const at = eveningAt(place.lat, place.lon, date, place.tz, PLATE_SUN_BELOW);
        const sun = sunTimes(place.lat, place.lon, date, place.tz);
        expect(at.getTime(), `${place.tz} ${date}`).toBeGreaterThan(sun.sunset!.getTime());
        expect(at.getTime()).toBeLessThan(sun.sunset!.getTime() + 2 * 3_600_000);
        expect(sunPosition(at, place.lat, place.lon).alt).toBeCloseTo(-PLATE_SUN_BELOW, 0);
        // a whole minute: a time people could read off a clock
        expect(at.getTime() % 60_000).toBe(0);
      }
    }
  });

  it("where the sun never gets that low, it is the moment the sun is lowest; where it never rises, solar noon", () => {
    // Reykjavik at midsummer: the sun dips only a few degrees below the horizon
    const midsummer = eveningAt(64.15, -21.94, "2026-06-21", "Atlantic/Reykjavik");
    const alt = sunPosition(midsummer, 64.15, -21.94).alt;
    expect(alt).toBeGreaterThan(-PLATE_SUN_BELOW);
    expect(alt).toBeLessThan(0);
    expect(alt).toBeLessThanOrEqual(sunPosition(midsummer.getTime() - 3_600_000, 64.15, -21.94).alt);
    // Longyearbyen in the polar night: it is already that dark at noon
    const polar = eveningAt(78.22, 15.65, "2026-12-21", "Arctic/Longyearbyen");
    expect(polar.getTime()).toBe(sunTimes(78.22, 15.65, "2026-12-21", "Arctic/Longyearbyen").solarNoon.getTime());
    // and at the pole itself nothing throws
    expect(Number.isFinite(eveningAt(90, 0, "2026-06-21", "UTC").getTime())).toBe(true);
    expect(Number.isFinite(eveningAt(-90, 0, "2026-06-21", "UTC").getTime())).toBe(true);
  });

  it("before a plan has dates, is this evening there", () => {
    const now = "2026-11-26T20:41:00Z";
    expect(firstNightAt(ORLANDO, null, now).getTime()).toBe(firstNightAt(ORLANDO, "2026-11-26", now).getTime());
    // "today" is the date at the place, not here: late evening in Minneapolis is already tomorrow in Tokyo
    const tokyo = { lat: 35.68, lon: 139.69, tz: "Asia/Tokyo" };
    expect(firstNightAt(tokyo, undefined, now).getTime()).toBe(firstNightAt(tokyo, "2026-11-27", now).getTime());
  });

  it("with no coordinates, is 6:40 in the evening on the place's own clock", () => {
    expect(firstNightAt({ tz: "America/Chicago" }, "2026-12-19", "2026-11-26T20:41:00Z").toISOString()).toBe("2026-12-20T00:40:00.000Z");
  });
});

describe("the moment a place picture is drawn for", () => {
  it("is solar noon on the first full day", () => {
    const at = placePictureAt(ORLANDO, "2026-12-19", "2026-11-26T20:41:00Z");
    expect(at.getTime()).toBe(sunTimes(ORLANDO.lat, ORLANDO.lon, addDays("2026-12-19", 1), ORLANDO.tz).solarNoon.getTime());
    // the drawn screen used 12:24 PM on Dec 20
    expect(Math.abs(at.getTime() - Date.parse("2026-12-20T17:24:00Z"))).toBeLessThan(3 * 60_000);
    expect(sunPosition(at, ORLANDO.lat, ORLANDO.lon).alt).toBeGreaterThan(35);
  });
});

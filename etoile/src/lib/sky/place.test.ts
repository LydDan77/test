// Which horizon a place gets, from what is known about it.

import { describe, expect, it } from "vitest";
import { HORIZON_KINDS } from "./horizons";
import { horizonFor, placeSeed, skyPlace } from "./place";

const at = (name: string, lat: number, lon: number, tz = "UTC") => ({ name, lat, lon, tz });

describe("the horizon for a place", () => {
  it("gives the places of the drawn screens the horizons they are drawn with", () => {
    expect(horizonFor(at("Orlando", 28.54, -81.38))).toEqual({ kind: "palms" });
    expect(horizonFor(at("Minneapolis", 44.98, -93.27))).toEqual({ kind: "pines" });
    expect(horizonFor(at("London", 51.51, -0.13))).toEqual({ kind: "city", landmark: "london" });
    expect(horizonFor(at("Tokyo", 35.68, 139.69))).toEqual({ kind: "city", landmark: "tokyo" });
    expect(horizonFor(at("Austin", 30.27, -97.74))).toEqual({ kind: "city", landmark: "austin" });
  });

  it("gives the six kinds of destination on the proof sheet their own horizons", () => {
    expect(horizonFor(at("Ely, Minnesota", 47.9, -91.87), { date: "2026-07-04" }).kind).toBe("pines");
    expect(horizonFor(at("Denver", 39.74, -104.99), { date: "2027-02-12" }).kind).toBe("mountains");
    expect(horizonFor(at("Phoenix", 33.45, -112.07), { date: "2027-03-19" }).kind).toBe("desert");
    expect(horizonFor(at("Lutsen", 47.65, -90.71), { date: "2027-01-30" }).kind).toBe("snow");
  });

  it("snow country is white in winter and green in summer, and summer is in January south of the equator", () => {
    const lutsen = at("Lutsen", 47.65, -90.71);
    expect(horizonFor(lutsen, { date: "2027-07-30" }).kind).toBe("pines");
    expect(horizonFor(lutsen).kind).toBe("pines");
    expect(horizonFor(at("Rovaniemi", 66.5, 25.73), { date: "2026-07-01" }).kind).toBe("snow"); // beyond 62 degrees, all year
    expect(horizonFor(at("Ushuaia", -54.8, -68.3), { date: "2026-07-01" }).kind).toBe("snow");
    expect(horizonFor(at("Ushuaia", -54.8, -68.3), { date: "2026-01-01" }).kind).not.toBe("snow");
  });

  it("knows a warm coast, the mountains and the desert when it sees them; the plains wait for their horizon to be designed", () => {
    expect(horizonFor(at("Honolulu", 21.31, -157.86)).kind).toBe("palms");
    expect(horizonFor(at("Key West", 24.56, -81.78)).kind).toBe("palms");
    expect(horizonFor(at("Cancún", 21.16, -86.85)).kind).toBe("palms");
    // The plains horizon is the one the design did not draw; until it is, the plains get the lake shore.
    expect(horizonFor(at("Omaha", 41.26, -95.93)).kind).toBe("lake");
    expect(horizonFor(at("Wichita", 37.69, -97.34)).kind).toBe("lake");
    // …and the drawing is still there for whoever asks for it by name
    expect(skyPlace(at("Omaha", 41.26, -95.93), { kind: "plains" }).kind).toBe("plains");
    expect(horizonFor(at("Salt Lake City", 40.76, -111.89)).kind).toBe("mountains");
    expect(horizonFor(at("Chamonix", 45.92, 6.87)).kind).toBe("mountains");
    expect(horizonFor(at("Tucson", 32.22, -110.97)).kind).toBe("desert");
    expect(horizonFor(at("Marrakech", 31.63, -8.0)).kind).toBe("desert");
    expect(horizonFor(at("Duluth", 46.79, -92.1), { date: "2026-07-04" }).kind).toBe("pines");
  });

  it("knows a big city by where it is, or by its name when that is all there is", () => {
    for (const [name, lat, lon] of [["New York", 40.71, -74.01], ["Chicago", 41.88, -87.63], ["Paris", 48.86, 2.35], ["Singapore", 1.35, 103.82], ["Sydney", -33.87, 151.21], ["Rio de Janeiro", -22.91, -43.17], ["Mexico City", 19.43, -99.13]] as const) {
      expect(horizonFor(at(name, lat, lon)).kind, name).toBe("city");
      expect(horizonFor({ name, tz: "UTC" }).kind, `${name}, by name`).toBe("city");
    }
    // an airport or a hotel in the same town is the same skyline
    expect(horizonFor(at("O'Hare", 41.98, -87.9)).kind).toBe("city");
    expect(horizonFor(at("Heathrow", 51.47, -0.45))).toEqual({ kind: "city", landmark: "london" });
    // a place whose name is a city's, but which is somewhere else, goes by where it is
    expect(horizonFor(at("Paris", 33.66, -95.56)).kind).not.toBe("city"); // Paris, Texas
  });

  it("gives a place it knows nothing about a plain lake", () => {
    expect(horizonFor({ name: "Grandma's", tz: "America/Chicago" })).toEqual({ kind: "lake" });
    expect(horizonFor({ tz: "Europe/Berlin" })).toEqual({ kind: "lake" });
    expect(horizonFor(at("Somewhere in Burgundy", 47.0, 4.8)).kind).toBe("lake");
  });

  it("always answers with a horizon that exists, anywhere on Earth, in any month", () => {
    for (let lat = -90; lat <= 90; lat += 5) {
      for (let lon = -180; lon <= 180; lon += 5) {
        for (const date of ["2026-01-15", "2026-07-15"]) expect(HORIZON_KINDS).toContain(horizonFor(at("x", lat, lon), { date }).kind);
      }
    }
  });
});

describe("a place as a sky is drawn for it", () => {
  it("carries the horizon, the landmark and a seed of its own", () => {
    const london = skyPlace(at("London", 51.51, -0.13, "Europe/London"));
    expect(london).toMatchObject({ name: "London", kind: "city", extras: { landmark: "london" }, tz: "Europe/London" });
    expect(london.seed).toBe(placeSeed(at("London", 51.51, -0.13)));
    expect(skyPlace(at("London", 51.51, -0.13)).seed).toBe(london.seed);
    expect(skyPlace(at("Orlando", 28.54, -81.38)).seed).not.toBe(london.seed);
  });

  it("puts a lit house and string lights on the land for a get-together", () => {
    expect(skyPlace(at("Orlando", 28.54, -81.38), { gathering: true }).extras).toEqual({ house: true, lights: true });
    expect(skyPlace(at("Orlando", 28.54, -81.38), { gathering: true, house: 1.3, houseX: 0.42 }).extras).toEqual({ house: 1.3, lights: true, houseX: 0.42 });
    expect(skyPlace(at("Orlando", 28.54, -81.38)).extras).toBeUndefined();
  });

  it("can be told its horizon and its seed", () => {
    expect(skyPlace(at("Minneapolis", 44.98, -93.27), { kind: "none", seed: 4 })).toMatchObject({ kind: "none", seed: 4 });
    // a city told to be something else keeps no skyline
    expect(skyPlace(at("London", 51.51, -0.13), { kind: "lake" }).extras).toBeUndefined();
  });

  it("names a place with no name plainly", () => {
    expect(skyPlace({ tz: "UTC" }).name).toBe("this place");
    expect(skyPlace({ locality: "Winter Park", tz: "America/New_York" }).name).toBe("Winter Park");
  });
});

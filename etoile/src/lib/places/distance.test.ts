import { describe, expect, it } from "vitest";
import { airportByIata, airportPlaceByIata, distanceKm as fromAirports, mainAirportNear } from "./airports";
import { distanceKm, distanceMiles } from "./distance";

const MINNEAPOLIS = { lat: 44.97997, lon: -93.26384 };
const ORLANDO = { lat: 28.53834, lon: -81.37924 };

describe("distance", () => {
  it("measures the straight line between two points", () => {
    expect(distanceKm(0, 0, 0, 0)).toBe(0);
    // One degree of longitude on the equator.
    expect(distanceKm(0, 0, 0, 1)).toBeCloseTo(111.195, 2);
    // Minneapolis to Orlando is about 2,100 km, either way round.
    const km = distanceKm(MINNEAPOLIS.lat, MINNEAPOLIS.lon, ORLANDO.lat, ORLANDO.lon);
    expect(km).toBeGreaterThan(2_090);
    expect(km).toBeLessThan(2_130);
    expect(distanceKm(ORLANDO.lat, ORLANDO.lon, MINNEAPOLIS.lat, MINNEAPOLIS.lon)).toBeCloseTo(km, 6);
    // Across the date line it is the short way, not the long one.
    expect(distanceKm(0, 179.5, 0, -179.5)).toBeCloseTo(111.195, 2);
  });

  it("gives the same distance in miles", () => {
    expect(distanceMiles(0, 0, 0, 1)).toBeCloseTo(69.093, 2);
    expect(distanceMiles(MINNEAPOLIS.lat, MINNEAPOLIS.lon, ORLANDO.lat, ORLANDO.lon) * 1.609344).toBeCloseTo(distanceKm(MINNEAPOLIS.lat, MINNEAPOLIS.lon, ORLANDO.lat, ORLANDO.lon), 6);
  });

  it("is the one formula: the airport table uses it too", () => {
    expect(fromAirports).toBe(distanceKm);
  });
});

describe("mainAirportNear", () => {
  it("picks the airport most people near a place fly from", () => {
    expect(mainAirportNear(MINNEAPOLIS)).toBe("MSP");
    expect(mainAirportNear(ORLANDO)).toBe("MCO");
    // Portland, Oregon.
    expect(mainAirportNear({ lat: 45.52345, lon: -122.67621 })).toBe("PDX");
  });

  it("keeps a place's own airport, and has no answer without coordinates", () => {
    expect(mainAirportNear({ iata: "sfb", lat: MINNEAPOLIS.lat, lon: MINNEAPOLIS.lon })).toBe("SFB");
    // A code the table does not know is not an answer: the coordinates decide.
    expect(mainAirportNear({ iata: "ZZZ", ...ORLANDO })).toBe("MCO");
    expect(mainAirportNear({})).toBeNull();
    expect(mainAirportNear({ lat: 28.5 })).toBeNull();
    // The middle of the South Pacific: nothing within reach.
    expect(mainAirportNear({ lat: -48.9, lon: -123.4 })).toBeNull();
  });
});

describe("airportPlaceByIata", () => {
  it("gives an airport as a place, or null", () => {
    expect(airportPlaceByIata(" mco ")).toMatchObject({ kind: "airport", iata: "MCO", name: "Orlando International Airport", countryCode: "US", tz: "America/New_York" });
    expect(airportPlaceByIata("MCO")?.lat).toBe(airportByIata("MCO")?.lat);
    expect(airportPlaceByIata("ZZZ")).toBeNull();
    expect(airportPlaceByIata("")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import data from "@/data/airports.json";
import { placeRefSchema } from "@/lib/domain";
import { isIanaTimeZone } from "@/lib/time";
import {
  airportByIata,
  airportPlace,
  airportsSource,
  distanceKm,
  hasScheduledService,
  nearestAirports,
  searchAirports,
} from "./airports";

const codes = (query: string, limit?: number) => searchAirports(query, limit).map((airport) => airport.iata);

describe("the airport table", () => {
  it("holds every airport with a code, each with a country, coordinates and a zone the app can store", () => {
    expect(data.fields).toEqual(["iata", "name", "city", "country", "lat", "lon", "timeZone", "rank", "metro"]);
    expect(data.rows.length).toBeGreaterThan(10_000);
    const zones = new Set<string>();
    const seen = new Set<string>();
    for (const row of data.rows as [string, string, string, string, number, number, string, number, string][]) {
      const [iata, name, , country, lat, lon, timeZone, rank] = row;
      expect(iata).toMatch(/^[A-Z0-9]{3}$/);
      expect(seen.has(iata), `${iata} appears twice`).toBe(false);
      seen.add(iata);
      expect(name.length).toBeGreaterThan(0);
      expect(country, iata).toMatch(/^[A-Z]{2}$/);
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(lon)).toBeLessThanOrEqual(180);
      expect(rank).toBeGreaterThanOrEqual(0);
      expect(rank).toBeLessThanOrEqual(7);
      zones.add(timeZone);
    }
    for (const zone of zones) expect(isIanaTimeZone(zone), zone).toBe(true);
  });

  it("credits its source", () => {
    expect(airportsSource).toContain("airport-data-js");
    expect(airportsSource).toContain("CC BY 4.0");
  });
});

describe("airportByIata", () => {
  it("finds an airport by code, whatever the capitals or spaces", () => {
    expect(airportByIata("MCO")).toMatchObject({ iata: "MCO", name: "Orlando International Airport", city: "Orlando", country: "US", timeZone: "America/New_York" });
    expect(airportByIata(" msp ")?.name).toBe("Minneapolis-St. Paul International Airport");
    expect(airportByIata("lhr")?.timeZone).toBe("Europe/London");
  });

  it("answers undefined for a code nobody uses, and for junk", () => {
    expect(airportByIata("XQX")).toBeUndefined();
    expect(airportByIata("")).toBeUndefined();
    expect(airportByIata("ORLANDO")).toBeUndefined();
  });

  it("has the zones the generator corrected from the coordinates", () => {
    // The source package puts Pasco, Washington in New York's zone and Chihuahua in Mazatlán's.
    expect(airportByIata("PSC")?.timeZone).toBe("America/Los_Angeles");
    expect(airportByIata("CUU")?.timeZone).toBe("America/Chihuahua");
  });
});

describe("searchAirports", () => {
  it("puts an exact code first", () => {
    expect(codes("MCO")[0]).toBe("MCO");
    expect(codes("sea")[0]).toBe("SEA");
  });

  it("finds a city's airports, the big ones first, and a metro area's through its shared code", () => {
    expect(codes("orlando").slice(0, 2).sort()).toEqual(["MCO", "SFB"]);
    const newYork = codes("new york");
    for (const code of ["JFK", "LGA", "EWR"]) expect(newYork).toContain(code);
    expect(codes("LON")).toContain("LHR");
  });

  it("finds by part of a name, without caring about accents or capitals", () => {
    expect(codes("heathrow")).toContain("LHR");
    expect(codes("ZURICH")[0]).toBe("ZRH");
    expect(codes("zürich")[0]).toBe("ZRH");
    expect(codes("sao paulo")).toContain("GRU");
  });

  it("finds O'Hare however it is typed: apostrophes, spaces, hyphens and full stops make no difference (finding F24)", () => {
    for (const typed of ["ohare", "OHare", "o'hare", "o hare", "O’Hare", "ohare international"]) {
      expect(searchAirports(typed)[0]?.iata, typed).toBe("ORD");
    }
    expect(searchAirports("laguardia")[0]?.iata).toBe("LGA");
    expect(searchAirports("la guardia")[0]?.iata).toBe("LGA");
    expect(searchAirports("st louis")[0]?.iata).toBe("STL");
    expect(searchAirports("st. louis")[0]?.iata).toBe("STL");
    // What people write short is also tried spelled out.
    expect(searchAirports("ft lauderdale")[0]?.iata).toBe("FLL");
    expect(searchAirports("ft. lauderdale").map((a) => a.iata)).toEqual(searchAirports("fort lauderdale").map((a) => a.iata));
    const pleasant = searchAirports("mt pleasant")[0];
    expect(`${pleasant?.name} ${pleasant?.city}`).toMatch(/mount pleasant/i);
    // And three letters run together do not turn up in the middle of somebody else's name.
    expect(searchAirports("har").some((a) => a.iata === "ORD")).toBe(false);
  });

  it("puts the airport most people fly from first, then a city's second one, and airfields with no tickets to sell after both (finding F24)", () => {
    const chicago = searchAirports("chicago").map((a) => a.iata);
    expect(chicago.slice(0, 2)).toEqual(["ORD", "MDW"]);
    expect(searchAirports("chicago").slice(0, 3).every((a) => !/naval|air base|heliport/i.test(a.name))).toBe(true);
    // A city that leads a longer name is still that city: Dallas/Fort Worth before Love Field.
    expect(searchAirports("dallas").map((a) => a.iata).slice(0, 2)).toEqual(["DFW", "DAL"]);
    expect(searchAirports("houston").map((a) => a.iata).slice(0, 2)).toEqual(["IAH", "HOU"]);
    // The big airport that carries a city's name second comes before the small one named for it.
    const stPaul = searchAirports("st paul").map((a) => a.iata);
    expect(stPaul[0]).toBe("MSP");
    expect(stPaul).toContain("STP");
    // A code still wins outright, second airport or not.
    expect(searchAirports("mdw")[0].iata).toBe("MDW");
    expect(searchAirports("dal")[0].iata).toBe("DAL");
  });

  it("honours the limit, and answers nothing for under two characters or no match", () => {
    expect(searchAirports("san", 5)).toHaveLength(5);
    expect(searchAirports("san")).toHaveLength(8);
    expect(searchAirports("s")).toEqual([]);
    expect(searchAirports("   ")).toEqual([]);
    expect(searchAirports("zzzzqqqxj")).toEqual([]);
    expect(searchAirports("orlando", 0)).toEqual([]);
  });
});

describe("nearestAirports", () => {
  const orlando = { lat: 28.53834, lon: -81.37924 };

  it("gives the closest airports a person can buy a ticket to, nearest first", () => {
    const near = nearestAirports(orlando.lat, orlando.lon, 3);
    expect(near.map((airport) => airport.iata).slice(0, 2)).toEqual(["MCO", "SFB"]);
    expect(near).toHaveLength(3);
    expect(near.every(hasScheduledService)).toBe(true);
    expect(near[0].distanceKm).toBeGreaterThan(5);
    expect(near[0].distanceKm).toBeLessThan(20);
    expect(near.map((airport) => airport.distanceKm)).toEqual([...near.map((airport) => airport.distanceKm)].sort((a, b) => a - b));
  });

  it("counts airstrips too when asked for every airport", () => {
    // Orlando Executive is closer to downtown than MCO but has no scheduled flights.
    expect(nearestAirports(orlando.lat, orlando.lon, 1, { service: "all" })[0].iata).toBe("ORL");
    expect(nearestAirports(orlando.lat, orlando.lon, 1)[0].iata).toBe("MCO");
  });

  it("can be kept to a radius, and answers nothing for nonsense", () => {
    expect(nearestAirports(orlando.lat, orlando.lon, 10, { withinKm: 20 }).map((airport) => airport.iata)).toEqual(["MCO"]);
    // The middle of the South Pacific.
    expect(nearestAirports(-48.9, -123.4, 3, { withinKm: 500 })).toEqual([]);
    expect(nearestAirports(Number.NaN, 0, 3)).toEqual([]);
    expect(nearestAirports(0, 0, 0)).toEqual([]);
  });

  it("measures great-circle distance", () => {
    const msp = airportByIata("MSP")!;
    const mco = airportByIata("MCO")!;
    // 1,310 statute miles, give or take.
    expect(distanceKm(msp.lat, msp.lon, mco.lat, mco.lon)).toBeGreaterThan(2_080);
    expect(distanceKm(msp.lat, msp.lon, mco.lat, mco.lon)).toBeLessThan(2_130);
    expect(distanceKm(10, 20, 10, 20)).toBe(0);
  });
});

describe("airportPlace", () => {
  it("turns an airport into a place the database accepts", () => {
    const place = airportPlace(airportByIata("MCO")!);
    expect(place).toEqual({
      kind: "airport",
      name: "Orlando International Airport",
      locality: "Orlando",
      countryCode: "US",
      lat: 28.4322,
      lon: -81.3083,
      tz: "America/New_York",
      iata: "MCO",
    });
    expect(placeRefSchema.safeParse(place).success).toBe(true);
    // An airport with no city in the source simply has no locality.
    const noCity = airportPlace({ ...airportByIata("MCO")!, city: "" });
    expect("locality" in noCity).toBe(false);
    expect(placeRefSchema.safeParse(noCity).success).toBe(true);
  });
});

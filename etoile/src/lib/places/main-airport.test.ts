// mainAirportNear: the airport most people near a place fly from. Never a heliport, an
// airfield with no airline service, or the small city airport next to a big hub.

import { describe, expect, it } from "vitest";
import { airportByIata, mainAirportNear } from "./airports";

/** City-centre coordinates, as place search returns them, and the airports that are a right answer. */
const METROS: [name: string, lat: number, lon: number, right: string[]][] = [
  ["Seattle", 47.6062, -122.3321, ["SEA"]],
  ["Los Angeles", 34.0522, -118.2437, ["LAX"]],
  ["London", 51.5074, -0.1278, ["LHR"]],
  ["Rome", 41.9028, 12.4964, ["FCO"]],
  ["Toronto", 43.6532, -79.3832, ["YYZ"]],
  ["New York", 40.7128, -74.006, ["JFK", "LGA", "EWR"]],
  ["Chicago", 41.8781, -87.6298, ["ORD"]],
  ["Dallas", 32.7767, -96.797, ["DFW"]],
  ["Houston", 29.7604, -95.3698, ["IAH"]],
  ["Washington", 38.9072, -77.0369, ["DCA", "IAD"]],
  ["San Francisco", 37.7749, -122.4194, ["SFO"]],
  ["Boston", 42.3601, -71.0589, ["BOS"]],
  ["Miami", 25.7617, -80.1918, ["MIA"]],
  ["Atlanta", 33.749, -84.388, ["ATL"]],
  ["Minneapolis", 44.9778, -93.265, ["MSP"]],
  ["Orlando", 28.5384, -81.3789, ["MCO"]],
  ["Denver", 39.7392, -104.9903, ["DEN"]],
  ["Phoenix", 33.4484, -112.074, ["PHX"]],
  ["Portland", 45.5152, -122.6784, ["PDX"]],
  ["Detroit", 42.3314, -83.0458, ["DTW"]],
  ["Philadelphia", 39.9526, -75.1652, ["PHL"]],
  ["Las Vegas", 36.1699, -115.1398, ["LAS"]],
  ["San Diego", 32.7157, -117.1611, ["SAN"]],
  ["Honolulu", 21.3069, -157.8583, ["HNL"]],
  ["Nashville", 36.1627, -86.7816, ["BNA"]],
  ["Austin", 30.2672, -97.7431, ["AUS"]],
  ["Salt Lake City", 40.7608, -111.891, ["SLC"]],
  ["St. Louis", 38.627, -90.1994, ["STL"]],
  ["Kansas City", 39.0997, -94.5786, ["MCI"]],
  ["Tampa", 27.9506, -82.4572, ["TPA"]],
  ["Charlotte", 35.2271, -80.8431, ["CLT"]],
  ["New Orleans", 29.9511, -90.0715, ["MSY"]],
  ["Baltimore", 39.2904, -76.6122, ["BWI"]],
  ["Montreal", 45.5017, -73.5673, ["YUL"]],
  ["Vancouver", 49.2827, -123.1207, ["YVR"]],
  ["Mexico City", 19.4326, -99.1332, ["MEX"]],
  ["Paris", 48.8566, 2.3522, ["CDG"]],
  ["Milan", 45.4642, 9.19, ["MXP"]],
  ["Berlin", 52.52, 13.405, ["BER"]],
  ["Madrid", 40.4168, -3.7038, ["MAD"]],
  ["Barcelona", 41.3851, 2.1734, ["BCN"]],
  ["Lisbon", 38.7223, -9.1393, ["LIS"]],
  ["Amsterdam", 52.3676, 4.9041, ["AMS"]],
  ["Frankfurt", 50.1109, 8.6821, ["FRA"]],
  ["Munich", 48.1351, 11.582, ["MUC"]],
  ["Zurich", 47.3769, 8.5417, ["ZRH"]],
  ["Vienna", 48.2082, 16.3738, ["VIE"]],
  ["Dublin", 53.3498, -6.2603, ["DUB"]],
  ["Athens", 37.9838, 23.7275, ["ATH"]],
  ["Stockholm", 59.3293, 18.0686, ["ARN"]],
  ["Copenhagen", 55.6761, 12.5683, ["CPH"]],
  ["Istanbul", 41.0082, 28.9784, ["IST", "SAW"]],
  ["Dubai", 25.2048, 55.2708, ["DXB"]],
  ["Cairo", 30.0444, 31.2357, ["CAI"]],
  ["Johannesburg", -26.2041, 28.0473, ["JNB"]],
  ["Delhi", 28.6139, 77.209, ["DEL"]],
  ["Mumbai", 19.076, 72.8777, ["BOM"]],
  ["Singapore", 1.3521, 103.8198, ["SIN"]],
  ["Hong Kong", 22.3193, 114.1694, ["HKG"]],
  ["Beijing", 39.9042, 116.4074, ["PEK", "PKX"]],
  ["Shanghai", 31.2304, 121.4737, ["PVG"]],
  ["Tokyo", 35.6762, 139.6503, ["HND", "NRT"]],
  ["Seoul", 37.5665, 126.978, ["ICN"]],
  ["Taipei", 25.033, 121.5654, ["TPE"]],
  ["Bangkok", 13.7563, 100.5018, ["BKK"]],
  ["Kuala Lumpur", 3.139, 101.6869, ["KUL"]],
  ["Jakarta", -6.2088, 106.8456, ["CGK"]],
  ["Manila", 14.5995, 120.9842, ["MNL"]],
  ["Sydney", -33.8688, 151.2093, ["SYD"]],
  ["Melbourne", -37.8136, 144.9631, ["MEL"]],
  ["Auckland", -36.8485, 174.7633, ["AKL"]],
  ["Sao Paulo", -23.5505, -46.6333, ["GRU"]],
  ["Rio de Janeiro", -22.9068, -43.1729, ["GIG"]],
  ["Buenos Aires", -34.6037, -58.3816, ["EZE"]],
  ["Bogota", 4.711, -74.0721, ["BOG"]],
  ["Lima", -12.0464, -77.0428, ["LIM"]],
  ["Santiago", -33.4489, -70.6693, ["SCL"]],
];

describe("mainAirportNear", () => {
  it("is the main airport for each of the largest metros, from the city centre", () => {
    const wrong = METROS.map(([name, lat, lon, right]) => ({ name, got: mainAirportNear({ lat, lon }), right })).filter(({ got, right }) => got === null || !right.includes(got));
    expect(wrong.map(({ name, got, right }) => `${name}: ${got}, not ${right.join(" or ")}`)).toEqual([]);
  });

  it("never answers with a heliport or a seaplane base, however near", () => {
    for (const [, lat, lon] of METROS) {
      const code = mainAirportNear({ lat, lon });
      const name = code ? (airportByIata(code)?.name ?? "") : "";
      expect(name).not.toMatch(/heliport|helipad|seaplane/i);
    }
  });

  it("still answers with the big airport of a town outside the city, and the only airport of a small place", () => {
    // Tacoma and Windermere (the example plan's lake house) sit beside a hub.
    expect(mainAirportNear({ lat: 47.2529, lon: -122.4443 })).toBe("SEA");
    expect(mainAirportNear({ lat: 28.4955, lon: -81.5348 })).toBe("MCO");
    // Oakland has its own airline airport: nearer wins among real ones.
    expect(mainAirportNear({ lat: 37.8044, lon: -122.2712 })).toBe("OAK");
    // Kathmandu and Belfast: the nearest large airport, with nothing to prefer.
    expect(mainAirportNear({ lat: 27.7172, lon: 85.324 })).toBe("KTM");
    // A place that names its own airport keeps it, even a city airport.
    expect(mainAirportNear({ iata: "bfi", lat: 47.53, lon: -122.3 })).toBe("BFI");
    expect(mainAirportNear({ lat: undefined, lon: undefined })).toBeNull();
  });
});

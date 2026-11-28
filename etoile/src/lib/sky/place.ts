// Which horizon a place gets (DESIGN.md section 8.2): a warm coast with palms, a city, mountains,
// a lake, a northern lake with pines, desert or snow country. (Open plains are drawn as a lake
// shore for now: see PLAINS_ARE_DRAWN.)
//
// The app never asks a person what their destination looks like, and no place stores a kind of
// horizon, so it is worked out from what is known about the place: its coordinates, its name,
// and (for snow country) the season of the date it is drawn for. The rules are rough on
// purpose: broad regions of the world, and a short list of cities known for their skylines.
// Pass `kind` yourself to overrule them.
//
// Pure. The same place always gets the same horizon and the same seed.

import { seedFromId } from "@/lib/constellation/rng";
import type { HorizonKind, Landmark, SkyExtras } from "./horizons";

/** What is known about a place. A PlaceRef fits. */
export type KnownPlace = {
  name?: string;
  locality?: string;
  lat?: number;
  lon?: number;
  tz: string;
};

/** A place as a sky is drawn for it. */
export type SkyPlace = {
  name: string;
  lat?: number;
  lon?: number;
  tz: string;
  kind: HorizonKind;
  extras?: SkyExtras;
  /** Fixes the clouds, the stars and the skyline. */
  seed: number;
};

/** Skylines drawn by name. */
const LANDMARKS: readonly { landmark: Landmark; name: string; lat: number; lon: number }[] = [
  { landmark: "london", name: "london", lat: 51.51, lon: -0.13 },
  { landmark: "tokyo", name: "tokyo", lat: 35.68, lon: 139.69 },
  { landmark: "austin", name: "austin", lat: 30.27, lon: -97.74 },
];

/**
 * Cities whose picture is their skyline. (Cities better known for what is around them are left
 * out on purpose: Orlando and Miami are a warm coast, Denver is mountains, Phoenix is desert,
 * Minneapolis is a lake with pine shores.)
 */
const CITIES: readonly (readonly [string, number, number])[] = [
  ["new york", 40.71, -74.01], ["los angeles", 34.05, -118.24], ["chicago", 41.88, -87.63], ["houston", 29.76, -95.37], ["dallas", 32.78, -96.8],
  ["san francisco", 37.77, -122.42], ["seattle", 47.61, -122.33], ["boston", 42.36, -71.06], ["philadelphia", 39.95, -75.17], ["washington", 38.9, -77.04],
  ["atlanta", 33.75, -84.39], ["detroit", 42.33, -83.05], ["nashville", 36.16, -86.78], ["charlotte", 35.23, -80.84], ["pittsburgh", 40.44, -80.0],
  ["st. louis", 38.63, -90.2], ["kansas city", 39.1, -94.58], ["cleveland", 41.5, -81.69], ["cincinnati", 39.1, -84.51], ["columbus", 39.96, -83.0],
  ["indianapolis", 39.77, -86.16], ["milwaukee", 43.04, -87.91], ["baltimore", 39.29, -76.61], ["new orleans", 29.95, -90.07], ["san antonio", 29.42, -98.49],
  ["portland", 45.52, -122.68], ["toronto", 43.65, -79.38], ["montreal", 45.5, -73.57], ["vancouver", 49.28, -123.12], ["calgary", 51.05, -114.07],
  ["mexico city", 19.43, -99.13],
  ["paris", 48.86, 2.35], ["berlin", 52.52, 13.4], ["madrid", 40.42, -3.7], ["barcelona", 41.39, 2.17], ["rome", 41.9, 12.5], ["milan", 45.46, 9.19],
  ["amsterdam", 52.37, 4.9], ["brussels", 50.85, 4.35], ["vienna", 48.21, 16.37], ["prague", 50.08, 14.44], ["budapest", 47.5, 19.04], ["warsaw", 52.23, 21.01],
  ["lisbon", 38.72, -9.14], ["dublin", 53.35, -6.26], ["edinburgh", 55.95, -3.19], ["manchester", 53.48, -2.24], ["copenhagen", 55.68, 12.57],
  ["stockholm", 59.33, 18.07], ["oslo", 59.91, 10.75], ["helsinki", 60.17, 24.94], ["athens", 37.98, 23.73], ["istanbul", 41.01, 28.98], ["moscow", 55.76, 37.62],
  ["st petersburg", 59.93, 30.34], ["munich", 48.14, 11.58], ["frankfurt", 50.11, 8.68], ["hamburg", 53.55, 9.99], ["zurich", 47.37, 8.54], ["geneva", 46.2, 6.14],
  ["osaka", 34.69, 135.5], ["seoul", 37.57, 126.98], ["beijing", 39.9, 116.41], ["shanghai", 31.23, 121.47], ["hong kong", 22.32, 114.17], ["shenzhen", 22.54, 114.06],
  ["guangzhou", 23.13, 113.26], ["taipei", 25.03, 121.57], ["singapore", 1.35, 103.82], ["bangkok", 13.76, 100.5], ["kuala lumpur", 3.14, 101.69],
  ["jakarta", -6.21, 106.85], ["manila", 14.6, 120.98], ["ho chi minh city", 10.82, 106.63], ["hanoi", 21.03, 105.85], ["mumbai", 19.08, 72.88], ["delhi", 28.61, 77.21],
  ["bengaluru", 12.97, 77.59], ["kolkata", 22.57, 88.36], ["chennai", 13.08, 80.27], ["hyderabad", 17.39, 78.49], ["karachi", 24.86, 67.01], ["lahore", 31.55, 74.34],
  ["dhaka", 23.81, 90.41], ["dubai", 25.2, 55.27], ["abu dhabi", 24.45, 54.38], ["doha", 25.29, 51.53], ["riyadh", 24.71, 46.68], ["tel aviv", 32.09, 34.78],
  ["tehran", 35.69, 51.39],
  ["cairo", 30.04, 31.24], ["lagos", 6.52, 3.38], ["nairobi", -1.29, 36.82], ["johannesburg", -26.2, 28.05], ["cape town", -33.92, 18.42], ["casablanca", 33.57, -7.59],
  ["accra", 5.6, -0.19], ["addis ababa", 9.03, 38.74],
  ["são paulo", -23.55, -46.63], ["rio de janeiro", -22.91, -43.17], ["buenos aires", -34.6, -58.38], ["santiago", -33.45, -70.67], ["lima", -12.05, -77.04], ["bogotá", 4.71, -74.07],
  ["sydney", -33.87, 151.21], ["melbourne", -37.81, 144.96], ["brisbane", -27.47, 153.03], ["perth", -31.95, 115.86], ["auckland", -36.85, 174.76],
];

/** False until the plains horizon has been designed like the others: see horizonFor(). */
const PLAINS_ARE_DRAWN: boolean = false;

type Region = readonly [latMin: number, latMax: number, lonMin: number, lonMax: number];
const inside = (lat: number, lon: number, [a, b, c, d]: Region) => lat >= a && lat <= b && lon >= c && lon <= d;
const any = (lat: number, lon: number, regions: readonly Region[]) => regions.some((region) => inside(lat, lon, region));

const MOUNTAINS: readonly Region[] = [
  [37, 52, -116, -104.6], // the Rockies and the Wasatch
  [36, 49, -122.3, -118.2], // the Sierra Nevada and the Cascades
  [45.4, 47.9, 5.8, 15], // the Alps
  [42.3, 43.2, -1.5, 3], // the Pyrenees
  [41, 44, 40, 48], // the Caucasus
  [27, 37, 72, 100], // the Himalaya and the Tibetan plateau
  [-40, -10, -73, -66], // the Andes
  [-45.5, -42, 167.5, 172], // the Southern Alps
];
const DESERT: readonly Region[] = [
  [31, 37, -117.5, -103], // the American Southwest
  [23.5, 32, -117, -108], // Sonora and Baja
  [15, 33, -12, 60], // the Sahara and Arabia
  [-32, -19, 118, 146], // the Australian interior
  [38, 46, 55, 112], // the Gobi and Central Asia
  [-28, -17, -72, -68], // the Atacama
  [-30, -18, 12, 25], // the Namib and the Kalahari
];
const WARM_COAST: readonly Region[] = [
  [24, 31, -98, -79.5], // Florida and the Gulf coast
  [32, 34.6, -120.5, -116.8], // the southern California coast
  [27, 33.5, -18.5, -13], // the Canaries and Madeira
  [-29, -23.5, 150, 154], // Queensland's south coast
  [-31, -23.5, 30, 33], // the coast of KwaZulu-Natal
];
const PLAINS: readonly Region[] = [
  [33, 52, -104.6, -95], // the Great Plains
  [36, 43, -95, -82], // the Midwest
  [-39, -30, -66, -57], // the Pampas
  [45, 52, 28, 85], // the Eurasian steppe
];
const NORTH_WOODS: readonly Region[] = [
  [43, 62, -125, -60], // Canada and the northern United States
  [55, 62, 4, 32], // Scandinavia, Finland and the Baltic
  [52, 62, 32, 160], // the taiga
];

/** Distance between two points in degrees, with longitude shrunk for the latitude. Good enough for "the same town". */
function near(lat: number, lon: number, lat2: number, lon2: number, within: number): boolean {
  let dLon = Math.abs(lon - lon2);
  if (dLon > 180) dLon = 360 - dLon;
  const dx = dLon * Math.cos((lat * Math.PI) / 180);
  const dy = lat - lat2;
  return dx * dx + dy * dy <= within * within;
}

const plain = (text: string | undefined) => (text ?? "").trim().toLowerCase();

/** True in the cold half of the year at that latitude: December to March in the north, June to September in the south. */
function isWinter(date: string | undefined, lat: number): boolean {
  if (!date) return false;
  const month = Number(date.slice(5, 7));
  if (!Number.isFinite(month)) return false;
  return lat >= 0 ? month === 12 || month <= 3 : month >= 6 && month <= 9;
}

export type HorizonChoice = { kind: HorizonKind; landmark?: Landmark };

/**
 * The horizon for a place.
 *
 *   horizonFor({ name: "Orlando", lat: 28.54, lon: -81.38, tz: "America/New_York" })   // { kind: "palms" }
 *   horizonFor({ name: "London", tz: "Europe/London" })                                 // { kind: "city", landmark: "london" }
 *   horizonFor(lutsen, { date: "2027-01-30" })                                          // { kind: "snow" }
 *
 * `date` is the local date the sky is drawn for (a trip's first night). It only matters in
 * snow country: the north woods are white in winter and green in summer.
 * A place with neither coordinates nor a known name gets a plain lake.
 */
export function horizonFor(place: KnownPlace, options: { date?: string } = {}): HorizonChoice {
  const names = [plain(place.name), plain(place.locality)].filter(Boolean);
  const { lat, lon } = place;
  const located = typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon);

  for (const mark of LANDMARKS) {
    if (located ? near(lat, lon, mark.lat, mark.lon, 0.45) : names.includes(mark.name)) return { kind: "city", landmark: mark.landmark };
  }
  for (const [name, cLat, cLon] of CITIES) {
    if (located ? near(lat, lon, cLat, cLon, 0.3) : names.includes(name)) return { kind: "city" };
  }
  if (!located) return { kind: "lake" };

  if (Math.abs(lat) >= 62) return { kind: "snow" };
  if (any(lat, lon, MOUNTAINS)) return { kind: "mountains" };
  if (any(lat, lon, DESERT)) return { kind: "desert" };
  if (Math.abs(lat) <= 23.5 || any(lat, lon, WARM_COAST)) return { kind: "palms" };
  const woods = any(lat, lon, NORTH_WOODS);
  if ((woods || Math.abs(lat) >= 50) && Math.abs(lat) >= 46 && isWinter(options.date, lat)) return { kind: "snow" };
  if (woods) return { kind: "pines" };
  // Open plains have a horizon of their own in the kit (`kind: "plains"`), but it is the one
  // horizon the design did not draw, and it is not yet as finished as the seven it did. Until
  // it is designed, the plains get the quiet lake shore every other unplaced place gets.
  // (PLAINS_ARE_DRAWN turns it on; pass `kind: "plains"` to skyPlace() to see it.)
  if (PLAINS_ARE_DRAWN && any(lat, lon, PLAINS)) return { kind: "plains" };
  return { kind: "lake" };
}

/** A place's own number: the same place always gets the same clouds, stars and skyline. */
export function placeSeed(place: KnownPlace): number {
  const { lat, lon } = place;
  if (typeof lat === "number" && typeof lon === "number") return seedFromId(`${lat.toFixed(2)},${lon.toFixed(2)}`) % 100_000;
  return seedFromId(plain(place.name) || place.tz) % 100_000;
}

/**
 * Everything a sky needs to know about a place, from what the app knows about it.
 *
 *   skyPlace(plan.destination, { date: plan.startDate, gathering: plan.template === "family_event" })
 *
 * `gathering` puts a lit house and string lights on the land, as an invitation and a keepsake
 * have for a get-together. `kind` and `seed` overrule what would be chosen.
 */
export function skyPlace(place: KnownPlace, options: { date?: string; kind?: HorizonKind; seed?: number; gathering?: boolean; house?: boolean | number; houseX?: number } = {}): SkyPlace {
  const choice = options.kind ? { kind: options.kind, landmark: horizonFor(place, options).landmark } : horizonFor(place, options);
  const extras: SkyExtras = {};
  if (choice.kind === "city" && choice.landmark) extras.landmark = choice.landmark;
  if (options.gathering) {
    extras.house = options.house ?? true;
    extras.lights = true;
  } else if (options.house) extras.house = options.house;
  if (options.houseX != null) extras.houseX = options.houseX;
  return {
    name: place.name || place.locality || "this place",
    lat: place.lat,
    lon: place.lon,
    tz: place.tz,
    kind: choice.kind,
    ...(Object.keys(extras).length ? { extras } : {}),
    seed: options.seed ?? placeSeed(place),
  };
}

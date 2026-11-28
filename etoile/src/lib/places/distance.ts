// Straight-line distance between two points on the Earth. Pure, with no server-only imports:
// safe in a Client Component and in the pure logic folders (import from "@/lib/places/distance",
// not from "@/lib/places", which loads the airport table).

const EARTH_RADIUS_KM = 6371.0088;
const KM_PER_MILE = 1.609344;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance in kilometres (haversine). */
export function distanceKm(latA: number, lonA: number, latB: number, lonB: number): number {
  const dLat = toRadians(latB - latA);
  const dLon = toRadians(lonB - lonA);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(latA)) * Math.cos(toRadians(latB)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The same distance in miles. */
export function distanceMiles(latA: number, lonA: number, latB: number, lonB: number): number {
  return distanceKm(latA, lonA, latB, lonB) / KM_PER_MILE;
}

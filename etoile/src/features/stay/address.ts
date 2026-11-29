// A postal address typed or pasted on one line, as the place a stay (or a delivery) is recorded
// at. Pure. The app never asks for a time zone: it comes from the place the plan already knows.
//
//   readAddress("2218 Heron Cove Lane, Kissimmee, FL 34746")
//     → { addressLines: ["2218 Heron Cove Lane"], locality: "Kissimmee", region: "FL", postalCode: "34746" }
//
// An address it cannot take apart with certainty is kept whole, as one line: nothing is guessed.

import type { PlaceRef } from "@/lib/domain";

export type AddressParts = { addressLines: string[]; locality?: string; region?: string; postalCode?: string };

const COUNTRY_TAIL = /^(usa|u\.s\.a\.|u\.s\.|us|united states|united states of america)$/i;
/** "FL 34746", "Florida 34746-1200": a state and a ZIP code. */
const STATE_ZIP = /^([A-Za-z][A-Za-z .]{1,29}?)\s+(\d{5}(?:-\d{4})?)$/;
/** "FL": a state by its two letters. */
const STATE = /^[A-Z]{2}$/;

/** The address as one tidy line: line breaks and runs of spaces become single separators. */
export function oneLine(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim().replace(/,$/, ""))
    .filter(Boolean)
    .join(", ");
}

/**
 * An address in its parts when it is written the way a United States address is ("street, city,
 * ST 12345"); otherwise the whole of it as one line. Empty text gives no lines.
 */
export function readAddress(text: string): AddressParts {
  const line = oneLine(text).slice(0, 300);
  if (!line) return { addressLines: [] };
  const parts = line.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length > 1 && COUNTRY_TAIL.test(parts[parts.length - 1])) parts.pop();
  const last = parts[parts.length - 1] ?? "";
  if (parts.length >= 3) {
    const withZip = STATE_ZIP.exec(last);
    if (withZip) return { addressLines: [parts.slice(0, -2).join(", ")], locality: parts[parts.length - 2], region: withZip[1].trim(), postalCode: withZip[2] };
    if (STATE.test(last)) return { addressLines: [parts.slice(0, -2).join(", ")], locality: parts[parts.length - 2], region: last };
  }
  return { addressLines: [line] };
}

/**
 * A place with a street address, in the zone of `near` (the plan's place, or where the search
 * was): its name, the address in its parts, and no coordinates, because nothing here looks
 * them up.
 */
export function placeAt(kind: "lodging" | "address" | "venue", name: string, address: string, near: Pick<PlaceRef, "tz" | "countryCode"> & Partial<Pick<PlaceRef, "locality" | "region">>): PlaceRef {
  const parts = readAddress(address);
  const place: PlaceRef = { kind, name: name.trim().slice(0, 200) || parts.addressLines[0] || "Address", tz: near.tz };
  if (parts.addressLines.length > 0) place.addressLines = parts.addressLines;
  if (parts.locality) place.locality = parts.locality;
  if (parts.region) place.region = parts.region;
  if (parts.postalCode) place.postalCode = parts.postalCode;
  if (near.countryCode) place.countryCode = near.countryCode;
  return place;
}

/** True when a place carries a street address (not just a city or a name). */
export function hasAddress(place: PlaceRef | null | undefined): place is PlaceRef {
  return Boolean(place && (place.addressLines?.length ?? 0) > 0);
}

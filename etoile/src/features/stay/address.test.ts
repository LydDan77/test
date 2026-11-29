import { describe, expect, it } from "vitest";
import { hasAddress, oneLine, placeAt, readAddress } from "./address";

describe("readAddress", () => {
  it("takes a United States address apart", () => {
    expect(readAddress("2218 Heron Cove Lane, Kissimmee, FL 34746")).toEqual({ addressLines: ["2218 Heron Cove Lane"], locality: "Kissimmee", region: "FL", postalCode: "34746" });
    expect(readAddress("301 Congress Ave, Suite 400, Austin, TX 78701-1234, USA")).toEqual({ addressLines: ["301 Congress Ave, Suite 400"], locality: "Austin", region: "TX", postalCode: "78701-1234" });
    expect(readAddress("4120 Lake Butler Blvd, Windermere, FL")).toEqual({ addressLines: ["4120 Lake Butler Blvd"], locality: "Windermere", region: "FL" });
  });

  it("keeps anything it is not sure of whole, as one line", () => {
    expect(readAddress("Rua Garrett 12, 1200-204 Lisboa")).toEqual({ addressLines: ["Rua Garrett 12, 1200-204 Lisboa"] });
    expect(readAddress("Grandma's, the blue house past the bridge")).toEqual({ addressLines: ["Grandma's, the blue house past the bridge"] });
    expect(readAddress("   ")).toEqual({ addressLines: [] });
  });

  it("reads an address pasted on several lines", () => {
    expect(oneLine("2218 Heron Cove Lane,\n  Kissimmee,   FL 34746\n")).toBe("2218 Heron Cove Lane, Kissimmee, FL 34746");
  });
});

describe("placeAt", () => {
  it("makes a place with the address, in the zone it was given and with no coordinates", () => {
    const place = placeAt("lodging", "Lakefront House", "2218 Heron Cove Lane, Kissimmee, FL 34746", { tz: "America/New_York", countryCode: "US" });
    expect(place).toEqual({ kind: "lodging", name: "Lakefront House", addressLines: ["2218 Heron Cove Lane"], locality: "Kissimmee", region: "FL", postalCode: "34746", countryCode: "US", tz: "America/New_York" });
    expect(hasAddress(place)).toBe(true);
    expect(hasAddress({ kind: "city", name: "Orlando", tz: "America/New_York" })).toBe(false);
    expect(hasAddress(null)).toBe(false);
  });

  it("names a place after its first line when it has no name", () => {
    expect(placeAt("address", "", "12 Pine St, Bend, OR 97701", { tz: "America/Los_Angeles" }).name).toBe("12 Pine St");
  });
});

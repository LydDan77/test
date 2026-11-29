import { describe, expect, it } from "vitest";
import { airportByIata } from "@/lib/places";
import { japanAirlinesOneDigit, lisbonHotelEuros, tapEuros, unitedReceipt } from "./fixtures/confirmations";
import { parseConfirmation, toFlightSegments } from "./parse";

// The confirmations the review walked the app with, read whole (findings F6, T3, T2).

const read = (text: string, kind: "flight" | "lodging" = "flight") =>
  parseConfirmation(text, { kind, referenceDate: "2026-12-19", currency: "USD", isAirportCode: (code) => airportByIata(code) !== undefined });

describe("an airline's own receipt (United's layout)", () => {
  const parsed = read(unitedReceipt);
  if (parsed.kind !== "flight") throw new Error("not read as a flight");

  it("reads both airports of each flight, in the direction it flies", () => {
    expect(parsed.segments.map((s) => `${s.airlineIata} ${s.flightNumber} ${s.originIata} to ${s.destinationIata}`)).toEqual(["UA 5342 ORD to DLH", "UA 5347 DLH to ORD"]);
  });

  it("reads the days, the times, the code and the total, and has nothing to ask", () => {
    expect(parsed.segments[0]).toMatchObject({ departDate: "2026-12-19", departTime: "09:42", arriveDate: "2026-12-19", arriveTime: "11:18" });
    expect(parsed.segments[1]).toMatchObject({ departDate: "2026-12-24", departTime: "12:05", arriveDate: "2026-12-24", arriveTime: "13:44" });
    expect(parsed.fields.confirmationCode).toBe("K8WZ4N");
    expect(parsed.fields.total).toEqual({ amount: 100180, currency: "USD" });
    expect(parsed.warnings).toEqual([]);
  });

  it("reads who is flying from the ticket lines", () => {
    expect(parsed.fields.passengerNames).toEqual(["Zoe Obrien", "Mia Obrien", "Sam Obrien"]);
  });

  it("the way there leaves Chicago before the way home leaves Duluth", () => {
    const { segments, incomplete } = toFlightSegments(parsed.segments, (iata) => airportByIata(iata)?.timeZone);
    expect(incomplete).toEqual([]);
    expect(segments.map((s) => s.originIata)).toEqual(["ORD", "DLH"]);
    expect(Date.parse(segments[0].arrivesAt)).toBeLessThan(Date.parse(segments[1].departsAt));
  });
});

describe("one airport on a flight's line", () => {
  it("fills in neither end rather than guess which one it is", () => {
    const text = `United Airlines\nConfirmation Number: K8WZ4N\nSat, 19DEC26  UA5342  CHICAGO O'HARE 9:42 AM   DULUTH, MN (DLH) 11:18 AM`;
    const parsed = read(text);
    if (parsed.kind !== "flight") throw new Error("not read as a flight");
    expect(parsed.segments).toHaveLength(1);
    expect(parsed.segments[0].originIata).toBeUndefined();
    expect(parsed.segments[0].destinationIata).toBeUndefined();
    expect(parsed.warnings).toContain("We couldn't find the airports for UA 5342. Add them below.");
  });
});

describe("a flight with a one-digit number (JL 9)", () => {
  const parsed = read(japanAirlinesOneDigit);
  if (parsed.kind !== "flight") throw new Error("not read as a flight");

  it("is read, with the flight home after it", () => {
    expect(parsed.segments.map((s) => `${s.airlineIata} ${s.flightNumber} ${s.originIata} to ${s.destinationIata} ${s.departDate}`)).toEqual(["JL 9 ORD to NRT 2026-12-29", "JL 10 NRT to ORD 2027-01-03"]);
    expect(parsed.segments[0]).toMatchObject({ departTime: "12:45", arriveTime: "16:30", arriveDate: "2026-12-30" });
  });

  it("keeps the total in yen", () => {
    expect(parsed.fields.total).toEqual({ amount: 412800, currency: "JPY" });
  });

  it("does not take a count for a flight number", () => {
    const text = `Japan Airlines\nBooking reference: Q7XK2P\nJL 10  Sun 03 Jan 2027\nTokyo (NRT) 17:00 - Chicago (ORD) 13:40\nJL 2 bags included. JL 1 of 2 carry-ons.`;
    const again = read(text);
    if (again.kind !== "flight") throw new Error("not read as a flight");
    expect(again.segments.map((s) => s.flightNumber)).toEqual(["10"]);
  });
});

describe("a line that reads like a flight and became none", () => {
  it("is said on the check screen, never dropped in silence", () => {
    // "ZZ 9" is no airline anybody named, so its line makes no flight.
    const text = `TAP Air Portugal\nBooking reference: R4T9KQ\n\nChicago (ORD) 12:45 - Tokyo (NRT) 16:30 +1\n\nTP 223  Thu 04 Feb 2027\nLisbon (LIS) 11:30 - Chicago (ORD) 15:10`;
    const parsed = read(text);
    if (parsed.kind !== "flight") throw new Error("not read as a flight");
    expect(parsed.segments.map((s) => s.flightNumber)).toEqual(["223"]);
    expect(parsed.warnings[0]).toBe("It looks like there is another flight, ORD to NRT, that we couldn't read. Add it below.");
  });

  it("says nothing when every such line became a flight", () => {
    expect(read(tapEuros).warnings).toEqual([]);
    expect(read(unitedReceipt).warnings).toEqual([]);
  });
});

describe("a total in another currency", () => {
  it("is read in that currency, from a flight and from a hotel", () => {
    expect(read(tapEuros).fields).toMatchObject({ total: { amount: 74218, currency: "EUR" } });
    expect(read(lisbonHotelEuros, "lodging").fields).toMatchObject({ total: { amount: 110400, currency: "EUR" } });
  });
});

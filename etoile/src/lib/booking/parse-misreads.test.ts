// Reading a pasted confirmation: the misreads that looked complete. Each of these used to come
// back with full confidence and no warning, so the form looked right and the wrong value was
// saved. The reader now takes the right words, or leaves the field empty and asks.

import { describe, expect, it } from "vitest";
import * as fixtures from "./fixtures/confirmations";
import { parseConfirmation, toFlightSegments, type ParsedConfirmation } from "./parse";
import { findAddresses, findConfirmationCode, findTotal } from "./parsing/common";
import { findTimes, isSideTime, withDayOffset } from "./parsing/dates";
import { prepare } from "./parsing/text";

const usd = (amount: number) => ({ amount, currency: "USD" });

function flight(parsed: ParsedConfirmation) {
  if (parsed.kind !== "flight") throw new Error(`Expected a flight, got ${parsed.kind}`);
  return parsed;
}
const numbers = (parsed: ParsedConfirmation) => flight(parsed).segments.map((segment) => `${segment.airlineIata} ${segment.flightNumber}`);

describe("a flight that lands the calendar day before it leaves", () => {
  const lines = (arrives: string) => ["Air New Zealand", "Booking reference: ABC123", "Flight NZ 946", "Mon 21 Dec 2026", "Departs Auckland (AKL) 8:55 AM", arrives].join("\n");
  const zones: Record<string, string> = { AKL: "Pacific/Auckland", RAR: "Pacific/Rarotonga" };

  it("reads '-1 day' beside the arrival as the day before", () => {
    const parsed = flight(parseConfirmation(lines("Arrives Rarotonga (RAR) 1:50 PM -1 day"), { kind: "flight" }));
    expect(parsed.segments[0]).toMatchObject({ departDate: "2026-12-21", departTime: "08:55", arriveDate: "2026-12-20", arriveTime: "13:50" });
    expect(parsed.warnings).toEqual([]);
    const stored = toFlightSegments(parsed.segments, (iata) => zones[iata]);
    expect(stored.incomplete).toEqual([]);
    // Auckland to Rarotonga is 3 h 55 min, across the date line.
    expect([stored.segments[0].departsAt, stored.segments[0].arrivesAt]).toEqual(["2026-12-20T19:55:00.000Z", "2026-12-20T23:50:00.000Z"]);
  });

  it("knows the other ways it is written", () => {
    for (const mark of ["-1", "−1 day", "–1 day", "(previous day)", "the day before", "- 1 day"]) {
      expect(flight(parseConfirmation(lines(`Arrives Rarotonga (RAR) 1:50 PM ${mark}`), "flight")).segments[0].arriveDate, mark).toBe("2026-12-20");
    }
    expect(withDayOffset("2026-12-21", "1:50 PM -1 day")).toBe("2026-12-20");
    expect(withDayOffset("2026-12-21", "8:45 +1")).toBe("2026-12-22");
    expect(withDayOffset("2026-12-21", "8:45 AM (next day)")).toBe("2026-12-22");
    // A time range, a count of stops and a seat are not a day mark.
    expect(withDayOffset("2026-12-21", "8:55 AM - 1:50 PM")).toBe("2026-12-21");
    expect(withDayOffset("2026-12-21", "1:50 PM - 1 stop")).toBe("2026-12-21");
    expect(withDayOffset("2026-12-21", "1:50 PM -1 stop")).toBe("2026-12-21");
  });

  it("does not store a flight whose worked-out length is not believable: it asks instead", () => {
    // The same flight read without its mark would be 27 h 55 min long.
    const unmarked = flight(parseConfirmation(lines("Arrives Rarotonga (RAR) 1:50 PM"), "flight"));
    expect(unmarked.segments[0].arriveDate).toBe("2026-12-21");
    expect(toFlightSegments(unmarked.segments, (iata) => zones[iata])).toEqual({ segments: [], incomplete: [0] });
    // The longest flights there are (Singapore to New York, about 19 hours) are still stored.
    const long = toFlightSegments(
      [{ airlineIata: "SQ", flightNumber: "24", originIata: "SIN", destinationIata: "JFK", departDate: "2026-12-19", departTime: "12:10", arriveDate: "2026-12-19", arriveTime: "18:00" }],
      (iata) => ({ SIN: "Asia/Singapore", JFK: "America/New_York" })[iata],
    );
    expect(long.incomplete).toEqual([]);
    expect(long.segments).toHaveLength(1);
  });
});

describe("the address", () => {
  const ADDRESS = "5460 Gateway Village Circle, Orlando, FL 32812";

  it("does not take digits from the line above for the house number", () => {
    const after = (above: string) => findAddresses(`${above}\n${ADDRESS}`).map((found) => found.text);
    expect(after("Check-out: Tue, Dec 22, 2026")).toEqual([ADDRESS]);
    expect(after("Front desk: +1 407-555-0100")).toEqual([ADDRESS]);
    expect(after("Rooms: 2")).toEqual([ADDRESS]);
    // On one line after a phone number, too.
    expect(findAddresses(`Call 407-555-0100 ${ADDRESS}`).map((found) => found.text)).toEqual([ADDRESS]);
  });

  it("reads the hotel's address whole in a confirmation", () => {
    const text = `Hampton Inn & Suites Orlando Airport\nConfirmation number: 88213345\nCheck-in: Sat, Dec 19, 2026\nCheck-out: Tue, Dec 22, 2026\n${ADDRESS}\nTotal for stay: $642.18\n`;
    const parsed = parseConfirmation(text, "lodging");
    expect(parsed.fields).toMatchObject({ address: ADDRESS, checkInDate: "2026-12-19", checkOutDate: "2026-12-22", total: usd(64218) });
  });
});

describe("the total paid", () => {
  const total = (text: string) => findTotal(prepare(text));

  it("is not the savings line under it", () => {
    const text = `DoorDash\nOrder #4471-2290\nYour order from Pizza Bruno\nDelivery address: 1420 Lake Shore Dr, Orlando, FL 32803\nEstimated delivery: Sat, Dec 19, 2026 6:30 PM - 7:00 PM\n\nSubtotal $84.00\nTax $5.88\nTip $15.00\nTotal $112.40\nTotal savings with DashPass $9.20\n`;
    const parsed = parseConfirmation(text, "meal");
    expect(parsed.fields).toMatchObject({ orderNumber: "4471-2290", total: usd(11240) });
    expect(parsed.warnings).toEqual([]);
  });

  it("is not what is due at the hotel, nor the taxes already counted", () => {
    expect(total("Total for stay: $1,913.63\nResort fee, total due at hotel: $135.00")).toEqual(usd(191363));
    expect(total("Total: $1,913.63\nTotal taxes and fees included above: $212.63")).toEqual(usd(191363));
    expect(total("Total: $1,799.44\nYou saved a total of $40.00 with your companion fare")).toEqual(usd(179944));
    expect(total("Total per night: $164.00\nTotal for stay: $184.50")).toEqual(usd(18450));
    expect(total("Total per traveler: $449.86\nTotal: $1,799.44")).toEqual(usd(179944));
    expect(total("Total miles earned: $0.00 value\nTotal: $318.40")).toEqual(usd(31840));
    // A total that includes its taxes is still the total.
    expect(total("Total (incl. taxes and fees): $1,033.92")).toEqual(usd(103392));
    // On their own, none of these is the total paid.
    expect(total("Total savings with DashPass $9.20")).toBeUndefined();
    expect(total("Resort fee, total due at hotel: $135.00")).toBeUndefined();
    expect(total("Total taxes and fees: $212.63")).toBeUndefined();
  });

  it("takes the strongest label when there are several", () => {
    expect(total("Total $96.50\nGrand total $124.87")).toEqual(usd(12487));
    expect(total("Total charged to Visa ending 4417: $1,799.44\nTotal: $1,612.00")).toEqual(usd(179944));
    // The same total printed twice is one total.
    expect(total("Total: $412.75\nItems\nTotal: $412.75")).toEqual(usd(41275));
  });

  it("is left empty, and asked for, when two totals disagree", () => {
    const text = `ezCater\nOrder # EZ-7741-2290\nYour order from Blue Door Sandwich Co. is confirmed.\nEvent date: Tuesday, January 12, 2027\nDelivery time: 11:30 AM - 11:45 AM\nDeliver to: 301 Congress Ave, Suite 400, Austin, TX 78701\nTotal: $412.75\nTotal: $398.00`;
    const parsed = parseConfirmation(text, "meal");
    expect(parsed.fields).not.toHaveProperty("total");
    expect(parsed.warnings).toContain("We found more than one total. Add the amount you paid.");
    expect(total("Total: $412.75\nTotal: $398.00")).toBeUndefined();
  });
});

describe("a number after the airline's name", () => {
  it("is not a flight when it is the footer's street address", () => {
    const text = `Southwest Airlines\nThanks for flying with us, Mark!\n\nCONFIRMATION # 3RK9TZ\n\nSat, Dec 19, 2026\nFLIGHT # 1432\nDEPARTS DEN 06:05 AM\nARRIVES MCO 11:50 AM\n\nTotal  $318.40\n\nSouthwest Airlines\n2702 Love Field Drive\nDallas, TX 75235`;
    const parsed = flight(parseConfirmation(text, "flight"));
    expect(numbers(parsed)).toEqual(["WN 1432"]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.confidence).toBe(1);
    // The address on the airline's own line is no flight either.
    expect(numbers(parseConfirmation(text.replace("Airlines\n2702", "Airlines 2702"), "flight"))).toEqual(["WN 1432"]);
  });

  it("is not a flight when it is a phone number or the copyright year", () => {
    expect(numbers(parseConfirmation(`${fixtures.alaskaRoundTrip}\nNeed help? Call Alaska Airlines 800-252-7522.`))).toEqual(["AS 1054", "AS 1055"]);
    expect(numbers(parseConfirmation(`${fixtures.alaskaRoundTrip}\nCopyright Alaska Airlines 2026. All rights reserved.`))).toEqual(["AS 1054", "AS 1055"]);
    expect(numbers(parseConfirmation(`${fixtures.alaskaRoundTrip}\n© 2026 Alaska Airlines, Inc.\nAlaska Airlines 2026`))).toEqual(["AS 1054", "AS 1055"]);
    expect(numbers(parseConfirmation(`${fixtures.alaskaRoundTrip}\nAlaska 800.252.7522`))).toEqual(["AS 1054", "AS 1055"]);
  });

  it("is still a flight when it is one", () => {
    expect(numbers(parseConfirmation(fixtures.alaskaRoundTrip))).toEqual(["AS 1054", "AS 1055"]);
    expect(numbers(parseConfirmation(fixtures.deltaConnection))).toEqual(["DL 1423", "DL 2210", "DL 1876", "DL 911"]);
    expect(numbers(parseConfirmation("Alaska Airlines 1054 - Seattle to Orlando\nSat, Dec 19, 2026\nDeparts: Seattle (SEA) 7:35 AM\nArrives: Orlando (MCO) 4:10 PM", "flight"))).toEqual(["AS 1054"]);
    // A year can be a flight number: United 2026 is one when the line reads like a flight.
    expect(numbers(parseConfirmation("United Airlines\nUnited 2026\nSat, Dec 19, 2026\nDeparts: Denver (DEN) 7:35 AM\nArrives: Orlando (MCO) 1:10 PM", "flight"))).toEqual(["UA 2026"]);
  });

  it("drops a stray number with no airport and no time once the email has given whole flights", () => {
    const parsed = flight(parseConfirmation(`${fixtures.alaskaRoundTrip}\nHow was your trip? Rate your flight 5 stars.`));
    expect(numbers(parsed)).toEqual(["AS 1054", "AS 1055"]);
    expect(parsed.warnings).toEqual([]);
    // With nothing else to go on, the one flight number found is kept and asked about.
    expect(numbers(parseConfirmation("Alaska Airlines\nYour flight 1054 is booked.", "flight"))).toEqual(["AS 1054"]);
  });
});

describe("the confirmation code", () => {
  const code = (text: string) => findConfirmationCode(prepare(text));

  it("is not a place in the subject line", () => {
    const text = `Fwd: Flight confirmation - DENVER to ORLANDO\n\n---------- Forwarded message ---------\nFrom: Southwest Airlines <no-reply@southwest.example>\nDate: Mon, Nov 2, 2026 at 9:14 AM\nSubject: Flight confirmation - DENVER to ORLANDO\nTo: Mark Hartley <mark@example.com>\n\nSouthwest Airlines\nConfirmation 3RK9TZ\nSat, Dec 19, 2026\nFLIGHT # 1432\nDEPARTS DEN 06:05 AM\nARRIVES MCO 11:50 AM\n`;
    expect(parseConfirmation(text, "flight").fields).toMatchObject({ confirmationCode: "3RK9TZ" });
  });

  it("is not a word in a heading: with no code in the text, none is given and it is asked for", () => {
    const text = `Southwest Airlines\nFLIGHT CONFIRMATION FOR DENVER TRIP\nSat, Dec 19, 2026\nFLIGHT # 1432\nDEPARTS DEN 06:05 AM\nARRIVES MCO 11:50 AM\n`;
    const parsed = parseConfirmation(text, "flight");
    expect(parsed.fields).not.toHaveProperty("confirmationCode");
    expect(parsed.warnings).toContain("We couldn't find the confirmation code. Add it below, or choose No code.");
    expect(parsed.confidence).toBeLessThan(1);
    expect(code("Your confirmation - BOSTON to DALLAS")).toBeUndefined();
    expect(code("Booking confirmation: DENVER")).toBeUndefined();
    expect(code("CONFIRMATION DENVER")).toBeUndefined();
    expect(code("Confirmation for LONDON trip, see below")).toBeUndefined();
  });

  it("is still read where it clearly follows its label", () => {
    expect(code("Confirmation: ZKHTWD. Manage your trip in the app.")).toBe("ZKHTWD");
    expect(code("Confirmation KXWQPL")).toBe("KXWQPL");
    expect(code("Confirmation # KXWQPL")).toBe("KXWQPL");
    expect(code("Flight confirmation - DENVER to ORLANDO\nConfirmation: MNTBRV")).toBe("MNTBRV");
    expect(code("Flight confirmation DENVER\nConfirmation code: KXWQPL")).toBe("KXWQPL");
    expect(code("Confirmation code: KXWQPL")).toBe("KXWQPL");
    expect(code("Record locator\nMNTBRV")).toBe("MNTBRV");
    expect(code("eTicket Itinerary and Receipt for Confirmation P4LM9X")).toBe("P4LM9X");
  });
});

describe("times and flights read from the right words", () => {
  it("reads a codeshare line as one flight", () => {
    const text = `United Airlines\nConfirmation number: ABC123\n\nFlight UA 8843 operated by Lufthansa as LH 431\nFri, Mar 12, 2027\nDeparts: Chicago (ORD) 3:50 PM\nArrives: Frankfurt (FRA) 7:05 AM +1\n\nTotal: $1,204.00`;
    const parsed = flight(parseConfirmation(text, "flight"));
    expect(parsed.segments).toEqual([
      { airlineIata: "UA", airlineName: "United Airlines", flightNumber: "8843", originIata: "ORD", destinationIata: "FRA", departDate: "2027-03-12", departTime: "15:50", arriveDate: "2027-03-13", arriveTime: "07:05" },
    ]);
    // The same, with the operating flight on the next line, in brackets, or after a slash.
    expect(numbers(parseConfirmation(text.replace(" operated by Lufthansa as LH 431", "\nOperated by Lufthansa as LH 431"), "flight"))).toEqual(["UA 8843"]);
    expect(numbers(parseConfirmation(text.replace(" operated by Lufthansa as LH 431", " (LH 431)"), "flight"))).toEqual(["UA 8843"]);
    expect(numbers(parseConfirmation(text.replace(" operated by Lufthansa as LH 431", " / LH 431"), "flight"))).toEqual(["UA 8843"]);
    // Two flights named on one line are still two flights.
    expect(numbers(parseConfirmation("United Airlines\nYour flights: UA 437 and UA 1876", "flight"))).toEqual(["UA 437", "UA 1876"]);
  });

  it("does not take the boarding time for the departure", () => {
    const text = `Alaska Airlines\nConfirmation code: KXWQPL\nAlaska 1054\nSat, Dec 19, 2026\nBoarding 6:55 AM\nSEA 7:35 AM → MCO 4:10 PM\n`;
    const parsed = flight(parseConfirmation(text, "flight"));
    expect(parsed.segments[0]).toMatchObject({ departDate: "2026-12-19", departTime: "07:35", arriveDate: "2026-12-19", arriveTime: "16:10", originIata: "SEA", destinationIata: "MCO" });
    expect(parsed.warnings).toEqual([]);
    // With Departs and Arrives words as well.
    const labelled = `Alaska Airlines\nConfirmation code: KXWQPL\nAlaska 1054\nSat, Dec 19, 2026\nDeparts: Seattle (SEA), boarding begins 6:55 AM, gate closes 7:20 AM\n7:35 AM\nArrives: Orlando (MCO) 4:10 PM\n`;
    expect(flight(parseConfirmation(labelled, "flight")).segments[0]).toMatchObject({ departTime: "07:35", arriveTime: "16:10" });
    // A line that says both keeps the time that is the flight's, and the airport named before the word.
    const both = `Alaska Airlines\nConfirmation code: KXWQPL\nAlaska 1054\nSat, Dec 19, 2026\nSeattle (SEA): boarding 6:55 AM, departs 7:35 AM\nOrlando (MCO): arrives 4:10 PM\n`;
    expect(flight(parseConfirmation(both, "flight")).segments[0]).toMatchObject({ originIata: "SEA", destinationIata: "MCO", departTime: "07:35", arriveTime: "16:10" });
    // Boarding and closing times on their own line, with the flight's times under them.
    const under = `Alaska Airlines\nConfirmation code: KXWQPL\nAlaska 1054 SEA to MCO\nSat, Dec 19, 2026\nBoarding 6:55 AM, gate closes 7:20 AM\n7:35 AM - 4:10 PM\n`;
    expect(flight(parseConfirmation(under, "flight")).segments[0]).toMatchObject({ originIata: "SEA", destinationIata: "MCO", departTime: "07:35", arriveTime: "16:10" });
    // The nearest word decides which kind of time it is.
    const side = (line: string) => findTimes(line).map((hit) => `${hit.time}${isSideTime(line, hit) ? " side" : ""}`);
    expect(side("Boarding 6:55 AM, departs 7:35 AM")).toEqual(["06:55 side", "07:35"]);
    expect(side("Departs 7:35 AM (bag drop closes 6:50 AM)")).toEqual(["07:35", "06:50 side"]);
    expect(side("Hours: 6:00 AM - 11:30 PM")).toEqual(["06:00 side", "23:30 side"]);
    expect(side("Pick-up: Sat, Dec 19 at 5:00 PM")).toEqual(["17:00"]);
  });

  it("does not take a rental counter's opening hours for the pick-up time", () => {
    const text = `Avis\nConfirmation Number: 44712298US1\nPick-up\nOrlando International Airport (MCO)\nOpen 24 hours, counter closes 11:30 PM\nSat, Dec 19, 2026, 5:00 PM\nReturn\nOrlando International Airport (MCO)\nSun, Dec 27, 2026, 8:00 AM\n`;
    const parsed = parseConfirmation(text, "car");
    expect(parsed.fields).toMatchObject({ pickupPlace: "Orlando International Airport (MCO)", pickupDate: "2026-12-19", pickupTime: "17:00", returnDate: "2026-12-27", returnTime: "08:00" });
    expect(parsed.warnings).toEqual([]);
    const hours = text.replace("Open 24 hours, counter closes 11:30 PM", "Hours: 6:00 AM - 11:30 PM");
    expect(parseConfirmation(hours, "car").fields).toMatchObject({ pickupTime: "17:00", returnTime: "08:00" });
  });

  it("leaves the pick-up time empty, and asks, when two times could be it", () => {
    const text = `Avis\nConfirmation Number: 44712298US1\nPick-up\nOrlando International Airport (MCO)\nSat, Dec 19, 2026\n4:30 PM shuttle, 5:00 PM counter\nReturn\nOrlando International Airport (MCO)\nSun, Dec 27, 2026, 8:00 AM\n`;
    const parsed = parseConfirmation(text, "car");
    expect(parsed.fields).not.toHaveProperty("pickupTime");
    expect(parsed.fields).toMatchObject({ pickupDate: "2026-12-19", returnTime: "08:00" });
    expect(parsed.warnings).toContain("We couldn't find the pick-up time. Add it below.");
  });
});

describe("the year a date was given", () => {
  const text = (day: string) => `Alaska Airlines\nConfirmation code: KXWQPL\nAlaska 1054\n${day}\nDeparts: Seattle (SEA) 7:35 AM\nArrives: Orlando (MCO) 4:10 PM\n`;

  it("is the year the warning names", () => {
    const parsed = flight(parseConfirmation(text("Sat, Jan 2"), { kind: "flight", referenceDate: "2026-12-28" }));
    expect(parsed.segments[0]).toMatchObject({ departDate: "2027-01-02", arriveDate: "2027-01-02" });
    expect(parsed.warnings).toEqual(["The text doesn't say the year. We used 2027. Check the dates."]);
    const same = flight(parseConfirmation(text("Sat, Dec 19"), { kind: "flight", referenceDate: "2026-11-27" }));
    expect(same.warnings).toEqual(["The text doesn't say the year. We used 2026. Check the dates."]);
  });

  it("names both years when the dates fall in two", () => {
    const stay = `Lakeside Inn\nConfirmation number: 88213345\nCheck-in: Mon, Dec 28\nCheck-out: Sat, Jan 2\n5460 Gateway Village Circle, Orlando, FL 32812\n`;
    const parsed = parseConfirmation(stay, { kind: "lodging", referenceDate: "2026-12-20" });
    expect(parsed.fields).toMatchObject({ checkInDate: "2026-12-28", checkOutDate: "2027-01-02" });
    expect(parsed.warnings).toContain("The text doesn't say the year. We used 2026 and 2027. Check the dates.");
  });
});

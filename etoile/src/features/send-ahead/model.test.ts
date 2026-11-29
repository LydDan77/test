import { describe, expect, it } from "vitest";
import { emptyBookingDetails, parseBookingDetails, type ShipmentDetails } from "@/lib/domain";
import { labelBlock, returnPlan } from "@/lib/shipping";
import { atStage, contentsFor, isOtherPlace, isPickupKey, parcelsFor, slowestService, startingService, toAddress, toPickup } from "./details";
import { KIND_WORDS, SEND_KINDS, addressLines, gapsOf, isPlaceholder, isSendKind, isStage, labelReminders, sendHrefs, stageOf, titleFor, wayHomeAgrees, wayHomeOf } from "./model";

// The pure halves of Send ahead: what it calls things, where its addresses lead, and what it
// writes on a booking. What they do against a real plan is in actions.test.ts.

const details = (input: Record<string, unknown> = {}): ShipmentDetails => {
  const parsed = parseBookingDetails("shipment", input);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.details;
};

describe("words", () => {
  it("names a thing by what it is, how many, and where it is going", () => {
    expect(titleFor("gift", 1, "Lakeside house")).toBe("Box of gifts to Lakeside house");
    expect(titleFor("luggage", 3, "Hotel Aurora")).toBe("3 suitcases to Hotel Aurora");
    expect(titleFor("gear", 1, null)).toBe("Bag of gear");
    expect(titleFor("box", 2, null, true)).toBe("2 boxes of groceries home");
    expect(titleFor("gift", 1, "x".repeat(400))).toHaveLength(200);
  });

  it("offers the four things to send, each with its own question and example", () => {
    expect(SEND_KINDS.map((kind) => KIND_WORDS[kind].title)).toEqual(["A box of gifts", "Clothes or a suitcase", "Gear", "Groceries that keep"]);
    for (const kind of SEND_KINDS) {
      expect(KIND_WORDS[kind].inside).toMatch(/\?$/);
      expect(KIND_WORDS[kind].example).not.toMatch(/[.!]$/);
    }
    expect(isSendKind("gift")).toBe(true);
    expect(isSendKind("mail")).toBe(true);
    expect(isSendKind("retail_order")).toBe(false);
    expect(isSendKind(undefined)).toBe(false);
  });

  it("reads a parcel's status as one of four words", () => {
    const stage = (value: string) => stageOf({ status: { stage: value } } as Parameters<typeof stageOf>[0]);
    expect(["planned", "packed", "shipped", "delivered", "picked_up", "problem"].map(stage)).toEqual(["planned", "planned", "on_its_way", "waiting", "waiting", "problem"]);
    expect(isStage("waiting")).toBe(true);
    expect(isStage("delivered")).toBe(false);
  });

  it("writes an address one line per entry", () => {
    expect(addressLines({ addressLines: ["418 Lakeshore Loop"], locality: "Windermere", region: "FL", postalCode: "34786" })).toEqual(["418 Lakeshore Loop", "Windermere, FL 34786"]);
    expect(addressLines({ locality: "Lisbon" })).toEqual(["Lisbon"]);
    expect(addressLines(null)).toEqual([]);
  });
});

describe("the label's gaps", () => {
  it("says a missing phone as a reminder, and a pickup point not yet chosen once", () => {
    const hotel = labelBlock({ destination: "hotel", recipientName: "Lydia Hartley", propertyName: "Hotel Aurora", arrivalDate: "2026-12-19" });
    expect(hotel.missing.map((gap) => gap.field)).toContain("phone");
    expect(gapsOf(hotel).map((gap) => gap.field)).toEqual(["address", "reservationNumber"]);
    expect(labelReminders(hotel)[0]).toMatch(/^Write your mobile number on it too/);

    const counter = labelBlock({ destination: "ups_access_point", recipientName: "Lydia Hartley", phone: "612-555-0100" });
    expect(counter.missing.map((gap) => gap.field).sort()).toEqual(["address", "propertyName"]);
    expect(gapsOf(counter).map((gap) => gap.field)).toEqual(["propertyName"]);
    expect(labelReminders(counter).some((line) => /mobile number/.test(line))).toBe(false);
  });
});

describe("addresses", () => {
  it("keeps every screen of the tool under the plan's own address", () => {
    const hrefs = sendHrefs("p1");
    expect(hrefs.root).toBe("/plans/p1/send-ahead");
    expect(hrefs.what).toBe("/plans/p1/send-ahead?step=what");
    expect(hrefs.kind("gift")).toBe("/plans/p1/send-ahead?step=what&kind=gift");
    expect(hrefs.kind("mail", "usps_general_delivery")).toBe("/plans/p1/send-ahead?step=what&kind=mail&to=usps_general_delivery");
    expect(hrefs.thing("b1")).toBe("/plans/p1/send-ahead?box=b1");
    expect(hrefs.thing("b1", { arrived: "1" })).toBe("/plans/p1/send-ahead?box=b1&arrived=1");
    expect(hrefs.step("b1", "where", { edit: "1", said: undefined })).toBe("/plans/p1/send-ahead?box=b1&step=where&edit=1");
  });
});

describe("the send-ahead a plan starts out waiting for", () => {
  it("is the needed row nothing has been said about, and nothing else", () => {
    const row = (status: string, input: Record<string, unknown> = {}) => ({ kind: "shipment" as const, status: status as "needed", details: details(input) });
    expect(isPlaceholder({ kind: "shipment", status: "needed", details: emptyBookingDetails("shipment") })).toBe(true);
    expect(isPlaceholder(row("planned"))).toBe(false);
    expect(isPlaceholder(row("needed", { shipmentKind: "gift" }))).toBe(false);
    expect(isPlaceholder(row("needed", { parcels: [{}] }))).toBe(false);
    expect(isPlaceholder(row("needed", { arrivalDate: "2026-12-19" }))).toBe(false);
    expect(isPlaceholder({ kind: "meal", status: "needed", details: emptyBookingDetails("meal") })).toBe(false);
  });
});

describe("what is written on a booking", () => {
  it("keeps the parcels on record when the count changes, and starts new ones where the others stand", () => {
    expect(parcelsFor([], 2)).toEqual([{ status: "planned" }, { status: "planned" }]);
    const sent = [{ status: "shipped" as const, trackingNumber: "1Z999AA10123456784" }];
    expect(parcelsFor(sent, 2)).toEqual([sent[0], { status: "shipped" }]);
    expect(parcelsFor([...sent, { status: "shipped" as const }], 1)).toEqual(sent);
  });

  it("ticks the warnings a description calls for", () => {
    expect(contentsFor("  ")).toEqual([]);
    expect(contentsFor("Perfume and a power bank")).toEqual([{ description: "Perfume and a power bank", quantity: 1, flags: ["lithium", "aerosol"] }]);
  });

  it("moves every parcel to one stage, stamped once", () => {
    const now = new Date("2026-12-12T15:00:00Z");
    const before = details({ parcels: [{ status: "shipped", statusAt: "2026-12-10T15:00:00Z" }, { status: "planned" }] });
    const after = atStage(before, "on_its_way", now);
    // The one that was already on its way keeps the day it left.
    expect(after.parcels).toEqual([{ status: "shipped", statusAt: "2026-12-10T15:00:00Z" }, { status: "shipped", statusAt: "2026-12-12T15:00:00.000Z" }]);
    expect(atStage(details(), "waiting", now).parcels).toEqual([{ status: "delivered", statusAt: "2026-12-12T15:00:00.000Z" }]);
    expect(atStage(before, "problem", now).parcels.map((parcel) => parcel.status)).toEqual(["problem", "problem"]);
  });

  it("starts on the service the thing and its place call for", () => {
    expect(startingService("gift", { international: false, destinationType: "vacation_rental" })).toBe("ups_ground");
    expect(startingService("luggage", { international: false, destinationType: "hotel" })).toBe("lugless_ground");
    expect(startingService("luggage", { international: false, destinationType: "fedex_hold_at_location" })).toBe("fedex_ground");
    expect(startingService("mail", { international: false, destinationType: "usps_general_delivery" })).toBe("usps_ground_advantage");
    expect(startingService("gift", { international: false, destinationType: "amazon_locker" })).toBe("ups_ground");
    // A house gets FedEx's residential service.
    expect(slowestService("fedex", { international: false, destinationType: "relative_home" })).toBe("fedex_home_delivery");
    expect(slowestService("shipgo", { international: false, destinationType: "hotel" })).toBeNull();
    expect(slowestService("pigeon", { international: false, destinationType: "hotel" })).toBeNull();
  });

  it("a pickup point takes its carrier's service, and forgets the stay's name and number", () => {
    const atStay = details({ shipmentKind: "gift", destinationType: "hotel", lodgingBookingId: "stay1", propertyName: "Hotel Aurora", reservationNumber: "AUR-1", serviceKey: "ups_ground", propertyAnswers: { confirmed: true, holdDays: 5 } });
    const counter = toPickup(atStay, "fedex_hold_at_location");
    expect(counter).toMatchObject({ destinationType: "fedex_hold_at_location", serviceKey: "fedex_ground", propertyAnswers: { confirmed: false } });
    expect(counter.lodgingBookingId).toBeUndefined();
    expect(counter.propertyName).toBeUndefined();
    expect(counter.reservationNumber).toBeUndefined();
    // Naming the counter keeps the kind of place and reads the ZIP code off the address.
    const named = toAddress(counter, { type: "fedex_hold_at_location", name: "Walgreens", address: "1 Main Street\nOrlando, FL 32801-1234" });
    expect(named).toMatchObject({ propertyName: "Walgreens", destinationPostal: "32801", serviceKey: "fedex_ground", propertyAnswers: { receivingAddress: "1 Main Street\nOrlando, FL 32801-1234" } });
    expect(isPickupKey("fedex_hold_at_location")).toBe(true);
    expect(isPickupKey("hotel")).toBe(false);
    expect(isOtherPlace("hotel")).toBe(true);
    expect(isOtherPlace("amazon_locker")).toBe(false);
  });
});

describe("the way home", () => {
  it("is the shipping module's own arithmetic for what the return has on record", () => {
    const home = details({ direction: "return", shipmentKind: "luggage", arrivalDate: "2026-12-26", serviceKey: "ups_ground", originPostal: "34786", destinationPostal: "55401" });
    const expected = returnPlan({ checkoutDate: "2026-12-26", service: "ups_ground", originPostalCode: "34786", destinationPostalCode: "55401", shipmentKind: "luggage" });
    expect(wayHomeOf(home)).toEqual(expected);
    expect(wayHomeAgrees({ shipByDate: expected.shipOnDate, targetDeliveryDate: expected.arrivesByDate }, expected)).toBe(true);
    expect(wayHomeAgrees({ shipByDate: "2026-12-01", targetDeliveryDate: expected.arrivesByDate }, expected)).toBe(false);
    expect(wayHomeAgrees({ shipByDate: null, targetDeliveryDate: null }, null)).toBe(false);
    // Not a return, or not enough on record: nothing to work out.
    expect(wayHomeOf(details({ arrivalDate: "2026-12-26", serviceKey: "ups_ground" }))).toBeNull();
    expect(wayHomeOf(details({ direction: "return", serviceKey: "ups_ground" }))).toBeNull();
    expect(wayHomeOf(details({ direction: "return", arrivalDate: "2026-12-26", serviceKey: "by pigeon" }))).toBeNull();
  });
});

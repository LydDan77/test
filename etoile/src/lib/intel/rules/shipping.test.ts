import { describe, expect, it } from "vitest";
import type { ParcelStatus, PlaceRef } from "@/lib/domain";
import { makeBooking, makePlan, makePlanData } from "@/lib/people/testing";
import { planFacts } from "./context";
import { shippingRule } from "./shipping";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };

/** A box to a hotel for a stay from Dec 19: ship by Mon Dec 7 so it arrives Wed Dec 16. */
function box(status: ParcelStatus, over: { confirmed?: boolean; destinationType?: "hotel" | "ups_access_point"; tracking?: string } = {}) {
  const plan = makePlan({ title: "Christmas at the lake", destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
  const booking = makeBooking(
    plan.id,
    "shipment",
    {
      shipmentKind: "box",
      destinationType: over.destinationType ?? "hotel",
      arrivalDate: "2026-12-19",
      serviceKey: "ups_ground",
      targetDeliveryDate: "2026-12-16",
      shipByDate: "2026-12-07",
      propertyAnswers: { confirmed: over.confirmed ?? true },
      parcels: [{ status, ...(over.tracking ? { trackingNumber: over.tracking } : {}) }],
    },
    { status: "planned", title: "Gift box to the hotel" },
  );
  return { plan, booking, data: makePlanData({ plan, bookings: [booking] }) };
}

const run = (data: ReturnType<typeof box>["data"], now: string) => shippingRule(planFacts(data, { now: new Date(now) }));

describe("a parcel that has not gone yet", () => {
  it("is not mentioned until its ship-by day is within two weeks", () => {
    const { data } = box("planned");
    expect(run(data, "2026-11-20T17:00:00Z")).toEqual([]);
    expect(run(data, "2026-11-23T17:00:00Z")).toHaveLength(1);
  });

  it("is a note with the ship-by day", () => {
    const { data, plan, booking } = box("planned");
    const [item] = run(data, "2026-11-25T17:00:00Z");
    expect(item).toMatchObject({
      ruleId: "D17",
      subject: `ship:${booking.id}`,
      category: "shipping",
      severity: "info",
      headline: "Send the box by Mon Dec 7.",
      why: "For Gift box to the hotel",
      action: { href: `/plans/${plan.id}/send-ahead`, external: false },
      affects: { bookingId: booking.id, date: "2026-12-07" },
      bucket: { rank: 1 },
    });
    expect(item.detail).toContain("That gets it there by Wed Dec 16.");
  });

  it("asks about the place five days before, when nobody has confirmed it will take a parcel", () => {
    const { data } = box("planned", { confirmed: false });
    // Six days before: still the plain note.
    expect(run(data, "2026-12-01T17:00:00Z")[0]).toMatchObject({ ruleId: "D17", severity: "info" });
    const [item] = run(data, "2026-12-02T17:00:00Z");
    expect(item).toMatchObject({ ruleId: "D7", severity: "caution", headline: "Ask the hotel whether it will accept a box.", detail: "Send by Mon Dec 7, once they say yes.", action: { label: "Message the hotel" }, bucket: { rank: 2 } });
  });

  it("says to pack and label it the day before", () => {
    const { data } = box("planned");
    expect(run(data, "2026-12-06T17:00:00Z")[0]).toMatchObject({ ruleId: "D8", severity: "caution", headline: "Pack and label the box. Send by tomorrow.", bucket: { rank: 3 } });
    expect(run(box("packed").data, "2026-12-06T17:00:00Z")[0].headline).toBe("Send the box by tomorrow.");
  });

  it("is important on the ship-by day, and after it names a faster service that still works", () => {
    const { data } = box("planned");
    const [today] = run(data, "2026-12-07T17:00:00Z");
    expect(today).toMatchObject({ ruleId: "D9", severity: "alert", headline: "Send the box today.", bucket: { rank: 4 } });
    const [late] = run(data, "2026-12-09T17:00:00Z");
    expect(late).toMatchObject({ ruleId: "D9", severity: "alert", headline: "The safe day to send the box was Mon Dec 7.", action: { label: "See faster options" }, bucket: { rank: 5 } });
    expect(late.detail).toMatch(/still gets it there by .+ if you ship by .+\./);
  });

  it("each step is a worse band than the one before, so a dismissed note comes back", () => {
    const { data } = box("planned", { confirmed: false });
    const ranks = ["2026-11-25", "2026-12-03", "2026-12-06", "2026-12-07", "2026-12-08"].map((day) => run(data, `${day}T17:00:00Z`)[0].bucket.rank);
    expect(ranks).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("a parcel on its way", () => {
  it("is a note with the day it should arrive, and a way to track it", () => {
    const { data } = box("shipped", { tracking: "1Z999AA10123456784" });
    const [item] = run(data, "2026-12-10T17:00:00Z");
    expect(item).toMatchObject({ ruleId: "D18", severity: "info", headline: "Your box is on its way and should arrive Wed Dec 16.", action: { label: "Track it" }, bucket: { rank: 1 } });
    expect(item.explain).toContain("cannot see where it is");
    // With no tracking number on record, the item asks for one.
    expect(run(box("shipped").data, "2026-12-10T17:00:00Z")[0].detail).toBe("Add the tracking number so you can follow it.");
  });

  it("asks whether it arrived the day after it was due", () => {
    const { data } = box("shipped", { tracking: "1Z999AA10123456784" });
    expect(run(data, "2026-12-16T17:00:00Z")[0]).toMatchObject({ severity: "info" });
    const [item] = run(data, "2026-12-17T17:00:00Z");
    expect(item).toMatchObject({ ruleId: "D10", severity: "caution", headline: "Check that the box arrived.", detail: "It should have arrived Dec 16. Ask the front desk.", action: { label: "Mark as arrived" }, bucket: { rank: 2 } });
  });

  it("goes quiet once it has arrived at the hotel", () => {
    expect(run(box("delivered").data, "2026-12-17T17:00:00Z")).toEqual([]);
    expect(run(box("picked_up").data, "2026-12-20T17:00:00Z")).toEqual([]);
  });

  it("but says to collect it from a pickup point, which only keeps it a few days", () => {
    const [item] = run(box("delivered", { destinationType: "ups_access_point" }).data, "2026-12-17T17:00:00Z");
    expect(item).toMatchObject({ ruleId: "D19", severity: "caution" });
    expect(item.headline).toMatch(/^It arrived\. Collect it within \d+ days, with photo ID\.$/);
  });

  it("is important when the parcel has a problem", () => {
    const [item] = run(box("problem").data, "2026-12-12T17:00:00Z");
    expect(item).toMatchObject({ ruleId: "D20", severity: "alert", headline: "There is a problem with the box.", action: { label: "Check tracking" } });
  });
});

describe("what it leaves alone", () => {
  it("says nothing without a ship-by day, for a cancelled shipment, or for a draft plan", () => {
    const plan = makePlan({ destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
    const vague = makeBooking(plan.id, "shipment", { shipmentKind: "luggage" }, { status: "planned" });
    expect(run(makePlanData({ plan, bookings: [vague] }), "2026-12-10T17:00:00Z")).toEqual([]);
    const { data, booking } = box("planned");
    expect(run({ ...data, bookings: [{ ...booking, status: "cancelled" }] }, "2026-12-06T17:00:00Z")).toEqual([]);
    expect(run({ ...data, plan: { ...data.plan, startDate: null, endDate: null } }, "2026-12-06T17:00:00Z")).toEqual([]);
  });

  it("after the plan, follows only what was sent home, and only for two weeks", () => {
    const { data, booking } = box("shipped", { tracking: "1Z999AA10123456784" });
    // The box sent there, never marked as arrived: no longer chased once the plan is over.
    expect(run(data, "2026-12-29T17:00:00Z")).toEqual([]);
    const home = makeBooking(data.plan.id, "shipment", { shipmentKind: "box", direction: "return", targetDeliveryDate: "2027-01-04", shipByDate: "2026-12-26", parcels: [{ status: "shipped", trackingNumber: "1Z999AA10123456784" }] }, { title: "Box home" });
    const after = { ...data, bookings: [booking, home] };
    expect(run(after, "2026-12-29T17:00:00Z").map((item) => item.headline)).toEqual(["Your box is on its way and should arrive Mon Jan 4."]);
    expect(run(after, "2027-01-06T17:00:00Z").map((item) => item.headline)).toEqual(["Check that the box arrived."]);
    expect(run(after, "2027-01-12T17:00:00Z")).toEqual([]);
  });

  it("counts several parcels in one shipment", () => {
    const plan = makePlan({ destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
    const bags = makeBooking(plan.id, "shipment", { shipmentKind: "luggage", targetDeliveryDate: "2026-12-18", shipByDate: "2026-12-09", parcels: [{ status: "shipped", trackingNumber: "A1" }, { status: "shipped", trackingNumber: "A2" }] }, { title: "Bags to the resort" });
    const [item] = run(makePlanData({ plan, bookings: [bags] }), "2026-12-12T17:00:00Z");
    expect(item.headline).toBe("Your 2 bags are on their way and should arrive Fri Dec 18.");
  });
});

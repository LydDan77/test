// Next steps keep to what can still be done: nothing about a landing that has happened, a box
// that has gone (a parcel with a problem included), or a ship-by day read on the wrong clocks.

import { describe, expect, it } from "vitest";
import { makeBooking, makeParty, makePerson, makePlan, makePlanData, ORLANDO, seg, SEATTLE } from "@/lib/people/testing";
import { suggestNextSteps } from "./next-steps";

const noon = (date: string) => new Date(`${date}T17:00:00Z`);

describe("after the landing", () => {
  const plan = makePlan({ template: "trip", destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-20", endDate: "2027-03-27", kindsInUse: ["flight", "lodging", "car", "ride", "meal"] });
  const party = makeParty(plan.id, "The Hartleys");
  const me = makePerson(party, "Lydia Hartley", { role: "organizer" });
  const flight = makeBooking(plan.id, "flight", { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2027-03-20T07:35", "MCO", "2027-03-20T16:10"), seg("AS 1055", "MCO", "2027-03-27T10:30", "SEA", "2027-03-27T13:45")] }, { personIds: [me.id] });
  const data = makePlanData({ plan, parties: [party], people: [me], bookings: [flight] });
  const sentences = (date: string) => suggestNextSteps(data, noon(date), { home: SEATTLE }).map((step) => step.sentence);

  it("offers the ride, the car, the stay and dinner before the trip", () => {
    expect(sentences("2027-03-10")).toEqual([
      "You land at MCO on Sat, Mar 20 at 4:10 PM. Plan a ride for 4:40 PM.",
      "Your flight home leaves MCO on Sat, Mar 27 at 10:30 AM. Plan a ride to the airport for 7:45 AM.",
      "Pick up the car at MCO on Sat, Mar 20 at 5:00 PM, once you have your bags.",
      "Look for a place to stay from Sat, Mar 20 to Sat, Mar 27, the same days as your flights.",
      "Have dinner or groceries waiting on Sat, Mar 20. You should be in by about 6:30 PM.",
      "Check in for AS 1054 from Fri, Mar 19 at 7:35 AM, 24 hours before it leaves.",
      "Check in for AS 1055 from Fri, Mar 26 at 10:30 AM, 24 hours before it leaves.",
    ]);
  });

  it("three days in, only what is still ahead: the ride to the airport and the check-in for the flight home", () => {
    expect(sentences("2027-03-23")).toEqual([
      "Your flight home leaves MCO on Sat, Mar 27 at 10:30 AM. Plan a ride to the airport for 7:45 AM.",
      "Check in for AS 1055 from Fri, Mar 26 at 10:30 AM, 24 hours before it leaves.",
    ]);
  });

  it("nothing once the plan is over", () => {
    expect(sentences("2027-04-02")).toEqual([]);
  });
});

describe("the ship-by step for a box", () => {
  const plan = makePlan({ destination: ORLANDO, origin: SEATTLE, startDate: "2026-12-19", endDate: "2026-12-27", kindsInUse: ["shipment"] });
  const box = (status: "packed" | "problem" | "shipped") =>
    makeBooking(plan.id, "shipment", { direction: "outbound", shipmentKind: "gift", destinationType: "vacation_rental", arrivalDate: "2026-12-19", shipByDate: "2026-12-10", targetDeliveryDate: "2026-12-17", parcels: [{ status }] }, { status: "booked", title: "Gift box to the lake house" });
  const steps = (status: "packed" | "problem" | "shipped", now: Date) => suggestNextSteps(makePlanData({ plan, bookings: [box(status)] }), now, { home: SEATTLE }).map((step) => step.sentence);

  it("is not offered for a parcel that was sent and then marked as a problem", () => {
    expect(steps("packed", noon("2026-12-12"))).toEqual(["Gift box to the lake house: Thu, Dec 10 was the last safe day to ship. Look at faster ways to send it."]);
    expect(steps("problem", noon("2026-12-12"))).toEqual([]);
    expect(steps("shipped", noon("2026-12-12"))).toEqual([]);
  });

  it("reads the day where the box ships from, and stops once it could no longer get there", () => {
    // 9:30 PM on Dec 10 in Seattle: already Dec 11 in Orlando, and still the safe day at home.
    expect(steps("packed", new Date("2026-12-11T05:30:00Z"))).toEqual(["Gift box to the lake house: ship by Thu, Dec 10 so it is waiting when you arrive."]);
    expect(steps("packed", noon("2026-12-22"))).toEqual([]);
  });
});

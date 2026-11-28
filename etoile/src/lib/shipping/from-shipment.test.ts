import { describe, expect, it } from "vitest";
import type { ShipmentDetails } from "@/lib/domain";
import { shipByPlanFromDetails } from "./from-shipment";
import { shipByFieldsToStore, shipByPlan } from "./ship-by";

// A box to a rental house whose host cannot hold it, arriving Saturday, December 19, 2026.
const question = {
  destination: "vacation_rental",
  arrivalDate: "2026-12-19",
  service: "ups_ground",
  destinationPostalCode: "34786",
  international: false,
  property: { confirmed: true, holdDays: 0 },
  shipmentKind: "gift",
} as const;

const stored: ShipmentDetails = {
  kind: "shipment",
  direction: "outbound",
  shipmentKind: "gift",
  destinationType: "vacation_rental",
  arrivalDate: "2026-12-19",
  destinationPostal: "34786",
  international: false,
  labelLines: [],
  contents: [],
  parcels: [{ status: "planned" }],
  propertyAnswers: { confirmed: true, holdDays: 0 },
  ...shipByFieldsToStore(shipByPlan(question)),
};

describe("shipByPlanFromDetails", () => {
  it("gives back the dates that were stored, for a shipment saved through the flow", () => {
    const plan = shipByPlanFromDetails(stored)!;
    expect([plan.shipByDate, plan.targetDeliveryDate, plan.latestRiskyDate]).toEqual([stored.shipByDate, stored.targetDeliveryDate, stored.latestRiskyDate]);
    expect([plan.shipByDate, plan.targetDeliveryDate, plan.latestRiskyDate]).toEqual(["2026-12-10", "2026-12-21", "2026-12-15"]);
    expect(plan.headline).toBe("Ship by Thu, Dec 10 so it arrives Mon, Dec 21");
    expect(plan).toEqual(shipByPlan(question));
  });

  it("reads both ZIP codes and a known zone when they are on record", () => {
    // Minneapolis to Windermere is a shorter lane than the coast-to-coast default: one day later.
    expect(shipByPlanFromDetails({ ...stored, originPostal: "55406" })?.shipByDate).toBe("2026-12-11");
    expect(shipByPlanFromDetails({ ...stored, zone: 6 })?.shipByDate).toBe("2026-12-11");
    expect(shipByPlanFromDetails({ ...stored, zone: 8 })?.shipByDate).toBe("2026-12-10");
  });

  it("knows about today only when told", () => {
    expect(shipByPlanFromDetails(stored)?.warnings.some((warning) => warning.code === "ship_by_passed")).toBe(false);
    const late = shipByPlanFromDetails(stored, { today: "2026-12-14" })!;
    expect(late.warnings.some((warning) => warning.code === "ship_by_passed")).toBe(true);
    expect(late.shipByDate).toBe("2026-12-10");
    // Bad weather on the route allows one more business day.
    expect(shipByPlanFromDetails(stored, { severeWeather: true })?.shipByDate).toBe("2026-12-09");
  });

  it("has no answer when the shipment says too little, and never throws", () => {
    const { destinationType: _destination, ...noDestination } = stored;
    const { arrivalDate: _arrival, ...noArrival } = stored;
    void _destination;
    void _arrival;
    expect(shipByPlanFromDetails(noDestination as ShipmentDetails)).toBeNull();
    expect(shipByPlanFromDetails(noArrival as ShipmentDetails)).toBeNull();
    expect(shipByPlanFromDetails({ ...stored, serviceKey: "a carrier nobody has heard of" })).toBeNull();
    expect(shipByPlanFromDetails({ ...stored, serviceKey: undefined })).toBeNull();
    // A date on record that is not a date.
    expect(shipByPlanFromDetails({ ...stored, arrivalDate: "2026-02-31" })).toBeNull();
    expect(shipByPlanFromDetails({ ...stored, arrivalDate: "soon" })).toBeNull();
    expect(shipByPlanFromDetails(stored, { today: "not a day" })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { zonedToUtc } from "@/lib/time";
import { livesAt, resolveArrivals, travelByPerson, isOnRecord } from "./arrivals";
import { sleepingPlan } from "./sleeping";
import { makeArrival, makeParty, makePerson, makePlan, makePlanData } from "./testing";
import { travelStatus } from "./travel-status";

const CT = "America/Chicago";
const NOW = zonedToUtc("2026-12-01T12:00", CT);
const DULUTH = { kind: "city" as const, name: "Duluth", region: "Minnesota", countryCode: "US", lat: 46.7867, lon: -92.1005, tz: CT };
const CHICAGO = { kind: "city" as const, name: "Chicago", region: "Illinois", countryCode: "US", lat: 41.8781, lon: -87.6298, tz: CT };

describe("someone marked “Already there. Lives nearby” (F19)", () => {
  function scene() {
    const plan = makePlan({ startDate: "2026-12-19", endDate: "2026-12-21", destination: DULUTH, tz: CT });
    const hosts = makeParty(plan.id, "The Kowalskis", { sortOrder: 0, origin: CHICAGO });
    const zoe = makePerson(hosts, "Zoë Kowalski", { role: "organizer", rsvpStatus: "yes" });
    const grandma = makeParty(plan.id, "Grandma June", { sortOrder: 1 });
    const june = makePerson(grandma, "Grandma June", { rsvpStatus: "yes" });
    const arrivals = [makeArrival(hosts, "arrival", { mode: "drive", scheduledAt: zonedToUtc("2026-12-19T15:00", CT), tz: CT }), makeArrival(grandma, "arrival", { mode: "local" })];
    return { data: makePlanData({ plan, parties: [hosts, grandma], people: [zoe, june], arrivals }), zoe, june };
  }

  it("owes the plan nothing for the way home", () => {
    const { data, zoe, june } = scene();
    const board = resolveArrivals(data, NOW);
    const travel = travelByPerson(board);
    expect(travel.get(june.id)?.departure).toMatchObject({ mode: "local", here: true });
    expect(isOnRecord(travel.get(june.id)?.departure)).toBe(true);
    // The household that drove in still has its way home to say.
    expect(isOnRecord(travel.get(zoe.id)?.departure)).toBe(false);
    expect(board.departures.missing.map((entry) => entry.personIds)).toEqual([[zoe.id]]);
    const row = travelStatus(data, NOW).rows.find((entry) => entry.personId === june.id)!;
    expect(row.missing).toEqual([]);
    expect(row.departure).toMatchObject({ missing: false, label: "Local" });
    expect(row.overall.value).toBe("ready");
  });

  it("needs no bed", () => {
    const { data, june } = scene();
    expect(sleepingPlan(data, NOW).people.find((entry) => entry.personId === june.id)).toMatchObject({ need: "lives_here", nights: [], line: "Lives nearby" });
  });

  it("lets a way home said in so many words win", () => {
    const { data, june } = scene();
    const grandma = data.parties[1];
    const withDrive = { ...data, arrivals: [...data.arrivals, makeArrival(grandma, "departure", { mode: "drive", scheduledAt: zonedToUtc("2026-12-21T10:00", CT), tz: CT })] };
    expect(travelByPerson(resolveArrivals(withDrive, NOW)).get(june.id)?.departure).toMatchObject({ mode: "drive" });
  });
});

describe("a household whose home is the plan’s own place (T18)", () => {
  it("is already there: no flight to her own city, no bed, no trip home", () => {
    const plan = makePlan({ template: "work", workMode: "event", startDate: "2026-12-19", endDate: "2026-12-21", destination: CHICAGO, tz: CT });
    const host = makeParty(plan.id, "Lydia Hartley", { sortOrder: 0, origin: { kind: "home", name: "Chicago", tz: CT } });
    const lydia = makePerson(host, "Lydia Hartley", { role: "organizer", rsvpStatus: "yes" });
    const guest = makeParty(plan.id, "Dana Okafor", { sortOrder: 1, origin: { kind: "city", name: "Denver", countryCode: "US", lat: 39.7392, lon: -104.9903, tz: "America/Denver" } });
    const dana = makePerson(guest, "Dana Okafor", { rsvpStatus: "yes" });
    const data = makePlanData({ plan, parties: [host, guest], people: [lydia, dana] });
    const status = travelStatus(data, NOW);
    expect(status.rows.find((row) => row.personId === lydia.id)).toMatchObject({ arrival: { missing: false, label: "Local" }, departure: { missing: false }, lodging: { missing: false, label: "Lives nearby" } });
    expect(status.rows.find((row) => row.personId === dana.id)).toMatchObject({ arrival: { missing: true }, overall: { value: "missing_arrival" } });
    expect(resolveArrivals(data, NOW).arrivals.missing.map((entry) => entry.personIds)).toEqual([[dana.id]]);
  });

  it("goes by distance when both places are on the map, and by the town’s name when they are not", () => {
    const evanston = { kind: "home" as const, name: "Evanston", lat: 42.0451, lon: -87.6877, tz: CT };
    expect(livesAt(evanston, CHICAGO)).toBe(true);
    expect(livesAt(DULUTH, CHICAGO)).toBe(false);
    expect(livesAt({ kind: "home", name: "chicago", tz: CT }, CHICAGO)).toBe(true);
    expect(livesAt({ kind: "home", name: "Chicago", tz: "America/New_York" }, CHICAGO)).toBe(false);
    expect(livesAt({ kind: "home", name: "Springfield", tz: CT }, { kind: "venue", name: "Springfield Marriott", locality: "Springfield", tz: CT })).toBe(true);
    expect(livesAt(null, CHICAGO)).toBe(false);
    expect(livesAt(evanston, null)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { at, makeArrival, makeBooking, makeParty, makePerson, makePlan, makePlanData, makeSite, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { planFacts } from "./context";
import { peopleRule } from "./people";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const ET = "America/New_York";
const run = (data: PlanData, now: string) => peopleRule(planFacts(data, { now: new Date(now) }));

function gathering(over: Partial<PlanData["plan"]> = {}) {
  const plan = makePlan({ title: "Spring reunion", destination: ORLANDO, startDate: "2027-03-20", endDate: "2027-03-24", replyDeadline: "2027-02-27", expectedPeople: 4, kindsInUse: [], ...over });
  const hosts = makeParty(plan.id, "The Hartleys");
  const guests = makeParty(plan.id, "Dana and Chris", { sortOrder: 1 });
  const lydia = makePerson(hosts, "Lydia Hartley", { role: "organizer", rsvpStatus: "yes" });
  const dana = makePerson(guests, "Dana Hartley", { rsvpStatus: "invited" });
  const chris = makePerson(guests, "Chris Okafor", { rsvpStatus: "invited" });
  return { plan, hosts, guests, lydia, dana, chris };
}

describe("replies", () => {
  it("speaks three days before the reply deadline, and louder once it has passed", () => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering();
    const data = makePlanData({ plan, parties: [hosts, guests], people: [lydia, dana, chris] });
    expect(run(data, "2027-02-23T17:00:00Z")).toEqual([]);
    const [soon] = run(data, "2027-02-24T17:00:00Z");
    expect(soon).toMatchObject({
      ruleId: "D11",
      subject: "left:people:replies",
      category: "people",
      severity: "info",
      headline: "Dana and Chris have not replied.",
      detail: "Replies are due Feb 27.",
      action: { label: "Send a nudge", href: `/plans/${plan.id}/people` },
    });
    const [late] = run(data, "2027-03-01T17:00:00Z");
    expect(late).toMatchObject({ severity: "caution", detail: "Replies were due Feb 27.", bucket: { rank: 2 } });
    expect(late.bucket.rank).toBeGreaterThan(soon.bucket.rank);
  });

  it("goes by the page's own deadline when it has one, and is quiet when everyone has answered", () => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering();
    const site = makeSite(plan.id, { status: "published", replyDeadline: "2027-03-10" });
    const data = makePlanData({ plan, parties: [hosts, guests], people: [lydia, dana, chris], site });
    expect(run(data, "2027-03-01T17:00:00Z")).toEqual([]);
    expect(run(data, "2027-03-08T17:00:00Z").map((item) => item.ruleId)).toEqual(["D11"]);
    const answered = { ...data, people: [lydia, { ...dana, rsvpStatus: "yes" as const }, { ...chris, rsvpStatus: "no" as const }] };
    expect(run(answered, "2027-03-12T17:00:00Z").filter((item) => item.ruleId === "D11")).toEqual([]);
  });

  it("says nothing about replies when there is no deadline", () => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering({ replyDeadline: null });
    expect(run(makePlanData({ plan, parties: [hosts, guests], people: [lydia, dana, chris] }), "2027-03-01T17:00:00Z").filter((item) => item.ruleId === "D11")).toEqual([]);
  });
});

describe("people with no way to get there", () => {
  it("is a note from 30 days out and 'worth a look' from 14", () => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering({ kindsInUse: ["flight"], replyDeadline: null });
    const coming = [lydia, { ...dana, rsvpStatus: "yes" as const }, { ...chris, rsvpStatus: "yes" as const }];
    const flight = makeBooking(plan.id, "flight", { segments: [seg("DL 1", "MSP", "2027-03-20T09:00", "MCO", "2027-03-20T13:30"), seg("DL 2", "MCO", "2027-03-24T10:00", "MSP", "2027-03-24T12:30")] }, { personIds: [lydia.id] });
    const data = makePlanData({ plan, parties: [hosts, guests], people: coming, bookings: [flight] });
    expect(run(data, "2027-02-10T17:00:00Z")).toEqual([]);
    const [note] = run(data, "2027-02-20T17:00:00Z");
    expect(note).toMatchObject({ ruleId: "P1", category: "people", severity: "info", headline: "Dana and Chris have no travel on record yet.", action: { label: "Add their travel", href: `/plans/${plan.id}/people` } });
    const [look] = run(data, "2027-03-08T17:00:00Z");
    expect(look).toMatchObject({ ruleId: "P1", severity: "caution" });
    // Never "important", however late it gets.
    expect(run(data, "2027-03-19T17:00:00Z")[0].severity).toBe("caution");
  });
});

describe("rides", () => {
  function withArrival(rideNeed: "needs_ride" | "unknown" | "own_car") {
    const { plan, hosts, guests, lydia, dana, chris } = gathering({ replyDeadline: null });
    const coming = [lydia, { ...dana, rsvpStatus: "yes" as const }, { ...chris, rsvpStatus: "yes" as const }];
    const arrival = makeArrival(guests, "arrival", { personIds: [dana.id, chris.id], carrier: "UA", number: "2041", scheduledAt: new Date(at("2027-03-20T18:20", ET).at), tz: ET, rideNeed, toPlace: { kind: "airport", name: "MCO", iata: "MCO", tz: ET } });
    const leaving = makeArrival(guests, "departure", { personIds: [dana.id, chris.id], mode: "drive", scheduledAt: new Date(at("2027-03-24T10:00", ET).at), tz: ET, rideNeed: "own_car" });
    const mine = makeArrival(hosts, "arrival", { personIds: [lydia.id], mode: "local", rideNeed: "not_needed" });
    const mineBack = makeArrival(hosts, "departure", { personIds: [lydia.id], mode: "local", rideNeed: "not_needed" });
    return makePlanData({ plan, parties: [hosts, guests], people: coming, arrivals: [arrival, leaving, mine, mineBack] });
  }

  it("someone lands with no ride: 'worth a look' a week out, 'important' two days out", () => {
    const data = withArrival("needs_ride");
    expect(run(data, "2027-03-10T17:00:00Z")).toEqual([]);
    const [week] = run(data, "2027-03-14T17:00:00Z");
    expect(week).toMatchObject({ ruleId: "D4", category: "people", severity: "caution", headline: "Dana and Chris land Sat, Mar 20 with no ride.", detail: "Pick someone to drive, or plan a ride.", action: { label: "Sort out the ride" } });
    expect(run(data, "2027-03-18T17:00:00Z")[0].severity).toBe("alert");
  });

  it("not knowing yet is never more than 'worth a look'", () => {
    const data = withArrival("unknown");
    const items = run(data, "2027-03-19T17:00:00Z");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ ruleId: "D4", severity: "caution" });
    expect(items[0].headline).toBe("Ask Dana and Chris about a ride.");
  });

  it("is quiet when the ride is covered", () => {
    expect(run(withArrival("own_car"), "2027-03-19T17:00:00Z")).toEqual([]);
  });
});

describe("food about to be ordered", () => {
  it("notes the people whose needs are not on record while an order is open", () => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering({ replyDeadline: null });
    const dinner = makeBooking(
      plan.id,
      "meal",
      { mealType: "groceries", windowStart: at("2027-03-20T18:00", ET), orderOpensOn: "2027-03-13" },
      { status: "planned", startsAt: new Date(at("2027-03-20T18:00", ET).at), startTz: ET, actBy: { opensOn: "2027-03-13", recommended: "2027-03-13", hard: "2027-03-19" } },
    );
    const data = makePlanData({ plan, parties: [hosts, guests], people: [lydia, dana, chris], bookings: [dinner] });
    // Before the window opens there is nothing to order, so nothing to ask.
    expect(run(data, "2027-03-10T17:00:00Z").filter((item) => item.ruleId === "P2")).toEqual([]);
    const [item] = run(data, "2027-03-14T17:00:00Z").filter((entry) => entry.ruleId === "P2");
    expect(item).toMatchObject({ severity: "info", headline: "Dana and Chris have not said what they can eat.", detail: "Worth asking before you place the food order.", action: { label: "See who's coming" } });
    // Someone whose needs are already written down is not asked again.
    const known = { ...data, people: [lydia, { ...dana, dietaryTags: ["vegetarian" as const] }, chris] };
    expect(run(known, "2027-03-14T17:00:00Z").find((entry) => entry.ruleId === "P2")?.headline).toBe("Chris has not said what they can eat.");
    // Once the delivery's time has passed, the question is moot.
    expect(run(data, "2027-03-21T17:00:00Z").filter((entry) => entry.ruleId === "P2")).toEqual([]);
  });
});

describe("a guest has landed", () => {
  it("says so for two hours", () => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering({ replyDeadline: null });
    const coming = [lydia, { ...dana, rsvpStatus: "yes" as const }, { ...chris, rsvpStatus: "yes" as const }];
    const landed = makeArrival(guests, "arrival", {
      personIds: [dana.id, chris.id],
      scheduledAt: new Date(at("2027-03-20T18:20", ET).at),
      tz: ET,
      rideNeed: "own_car",
      status: "landed",
      statusAt: new Date(at("2027-03-20T18:05", ET).at),
      toPlace: { kind: "airport", name: "MCO", iata: "MCO", tz: ET },
    });
    const data = makePlanData({ plan, parties: [hosts, guests], people: coming, arrivals: [landed] });
    const [item] = run(data, at("2027-03-20T18:30", ET).at).filter((entry) => entry.ruleId === "P3");
    expect(item).toMatchObject({ severity: "info", headline: "Dana and Chris have landed at MCO.", action: { label: "Open arrivals" } });
    expect(run(data, at("2027-03-20T20:30", ET).at).filter((entry) => entry.ruleId === "P3")).toEqual([]);
  });
});

describe("when the rule is silent", () => {
  it("is for drafts, archived plans and plans that are over", () => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering();
    const data = makePlanData({ plan, parties: [hosts, guests], people: [lydia, dana, chris] });
    expect(run(data, "2027-03-26T17:00:00Z")).toEqual([]);
    expect(run({ ...data, plan: { ...plan, archivedAt: new Date("2027-01-01T00:00:00Z") } }, "2027-03-01T17:00:00Z")).toEqual([]);
    expect(run({ ...data, plan: { ...plan, startDate: null, endDate: null } }, "2027-03-01T17:00:00Z")).toEqual([]);
  });
});

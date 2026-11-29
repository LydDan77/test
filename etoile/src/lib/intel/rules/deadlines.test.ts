import { describe, expect, it } from "vitest";
import type { Handoff } from "@/db/schema";
import type { PlaceRef } from "@/lib/domain";
import { at, makeBooking, makeExpense, makeParty, makePerson, makePlan, makePlanData, makeSite, makeTask } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { planFacts } from "./context";
import { deadlinesRule, dueMoment, isMissingTravel, severityForUrgency } from "./deadlines";

const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: "America/New_York" };
const ET = "America/New_York";

/** A trip in March 2027, away from any holiday: the plain book-by dates apply (car: 30 and 7 days before). */
const springPlan = (over: Partial<PlanData["plan"]> = {}) => makePlan({ title: "Spring in Orlando", destination: ORLANDO, startDate: "2027-03-02", endDate: "2027-03-06", kindsInUse: [], ...over });
const run = (data: PlanData, now: string) => deadlinesRule(planFacts(data, { now: new Date(now) }));

describe("the level a deadline gets (product spec 10.4)", () => {
  it("is nothing, a note, 'worth a look', then 'important'", () => {
    expect(severityForUrgency(1)).toBeNull();
    expect(severityForUrgency(1.5)).toBe("info");
    expect(severityForUrgency(2)).toBe("caution");
    expect(severityForUrgency(3)).toBe("alert");
  });

  it("follows a car that needs booking through all four stages", () => {
    const plan = springPlan();
    const car = makeBooking(plan.id, "car", {}, { status: "needed", title: "A car" });
    const data = makePlanData({ plan, bookings: [car] });
    // Best booked by Jan 31 (30 days before); the last day is Feb 23 (7 before).
    expect(run(data, "2027-01-20T17:00:00Z")).toEqual([]);
    const note = run(data, "2027-01-25T17:00:00Z");
    expect(note).toHaveLength(1);
    expect(note[0]).toMatchObject({
      ruleId: "D1",
      subject: `left:car:${car.id}`,
      category: "deadline",
      severity: "info",
      headline: "Find the car.",
      detail: "Book by Jan 31.",
      action: { label: "Find a car", href: `/plans/${plan.id}/car`, external: false },
      bucket: { rank: 1 },
      confidence: "plan",
      directness: "booking",
      affects: { bookingId: car.id, date: "2027-01-31" },
      source: { name: "Your plan" },
    });
    expect(run(data, "2027-02-10T17:00:00Z")[0]).toMatchObject({ severity: "caution", detail: "Book by Feb 23.", bucket: { rank: 2 } });
    expect(run(data, "2027-02-23T17:00:00Z")[0]).toMatchObject({ severity: "alert", detail: "Book today.", bucket: { rank: 3 } });
    expect(run(data, "2027-02-26T17:00:00Z")[0]).toMatchObject({ severity: "alert", detail: "Book as soon as you can. Rental cars get scarce closer in." });
    // On the day the trip begins it is still listed, as worth a look: never "Important" beside her own flight (finding D8).
    const firstDay = run(data, `${data.plan.startDate}T17:00:00Z`);
    expect(firstDay.map((item) => [item.ruleId, item.severity])).toEqual([["D1", "caution"]]);
    // The reason behind the dates is there for "Why am I seeing this?".
    expect(note[0].explain).toContain("Book the car by Jan 31");
  });

  it("says nothing once it is booked, cancelled or not needed", () => {
    const plan = springPlan();
    for (const status of ["booked", "done", "cancelled", "not_needed"] as const) {
      const car = makeBooking(plan.id, "car", {}, { status });
      expect(run(makePlanData({ plan, bookings: [car] }), "2027-02-26T17:00:00Z"), status).toEqual([]);
    }
  });

  it("paces a kind the plan uses even before anything is on record for it", () => {
    const data = makePlanData({ plan: springPlan({ kindsInUse: ["flight", "lodging"] }) });
    // Flights and a stay: best booked 45 days before (Jan 16), last day 14 before (Feb 16).
    expect(run(data, "2027-01-05T17:00:00Z")).toEqual([]);
    const items = run(data, "2027-01-20T17:00:00Z");
    expect(items.map((item) => [item.ruleId, item.subject, item.severity, item.headline])).toEqual([
      ["D1", "left:flights:none", "caution", "Add your flights."],
      ["D1", "left:stay:none", "caution", "Find a place to stay."],
    ]);
  });

  it("gives the holiday as the reason, and takes the place of the general holiday note", () => {
    const plan = makePlan({ destination: ORLANDO, startDate: "2026-12-19", endDate: "2026-12-27" });
    const car = makeBooking(plan.id, "car", { vehicleClass: "minivan" }, { status: "needed" });
    const [item] = run(makePlanData({ plan, bookings: [car] }), "2026-11-26T17:00:00Z");
    expect(item).toMatchObject({ headline: "Find the minivan.", detail: "Book by Dec 5. Holiday rentals sell out.", severity: "caution", replaces: ["holiday-dates"] });
    expect(item.explain).toContain("Your dates include Christmas");
    // Its moment is the end of the last day to book, at the plan's place.
    expect(item.when).toEqual(new Date("2026-12-06T04:59:00.000Z"));
  });
});

describe("rides and food", () => {
  it("asks for a planned ride to be settled as its day comes", () => {
    const plan = springPlan();
    const pickup = makeBooking(
      plan.id,
      "ride",
      { rideType: "rideshare", pickupAt: at("2027-03-02T16:30", ET) },
      { status: "planned", title: "Airport pickup", startsAt: new Date(at("2027-03-02T16:30", ET).at), startTz: ET },
    );
    const data = makePlanData({ plan, bookings: [pickup] });
    expect(run(data, "2027-02-15T17:00:00Z")).toEqual([]);
    const [soon] = run(data, "2027-02-25T17:00:00Z");
    expect(soon).toMatchObject({ ruleId: "D3", severity: "info", action: { href: `/plans/${plan.id}/rides` } });
    expect(soon.headline).toMatch(/^Reserve the /);
    expect(run(data, "2027-03-01T17:00:00Z")[0].severity).toBe("caution");
    expect(run(data, "2027-03-02T14:00:00Z")[0].severity).toBe("alert");
    // Once its time has come and gone it is no longer something to chase.
    expect(run(data, "2027-03-03T14:00:00Z")).toEqual([]);
  });

  it("stays quiet about food until the order window opens, then counts down to the day before", () => {
    const plan = springPlan();
    const groceries = makeBooking(
      plan.id,
      "meal",
      { mealType: "groceries", vendorName: "Publix", windowStart: at("2027-03-02T18:00", ET), windowEnd: at("2027-03-02T19:00", ET), orderOpensOn: "2027-02-23" },
      { status: "planned", title: "Groceries", provider: "Instacart", startsAt: new Date(at("2027-03-02T18:00", ET).at), startTz: ET, actBy: { opensOn: "2027-02-23", recommended: "2027-02-23", hard: "2027-03-01" } },
    );
    const data = makePlanData({ plan, bookings: [groceries] });
    // Waiting for the window: nothing to do, so nothing is said.
    expect(run(data, "2027-02-20T17:00:00Z")).toEqual([]);
    const [open] = run(data, "2027-02-23T17:00:00Z");
    expect(open).toMatchObject({ ruleId: "D5", severity: "info", headline: "Order the groceries for Tue Mar 2.", detail: "The order window is open. Order by Mar 1.", action: { label: "Place the order" } });
    expect(run(data, "2027-02-26T17:00:00Z")[0]).toMatchObject({ ruleId: "D5", severity: "caution" });
    // The day before delivery is the last day: D6.
    expect(run(data, "2027-03-01T17:00:00Z")[0]).toMatchObject({ ruleId: "D6", severity: "alert", detail: "The order window is open. Order today." });
  });
});

describe("to-dos, the page, searches left open and free cancellation", () => {
  it("mentions an essential to-do from three days before it is due", () => {
    const plan = springPlan();
    const task = makeTask(plan.id, "Renew Theo's passport", { essential: true, dueDate: "2027-02-10" });
    const optional = makeTask(plan.id, "Hold the mail", { essential: false, dueDate: "2027-02-10" });
    const data = makePlanData({ plan, tasks: [task, optional] });
    expect(run(data, "2027-02-06T17:00:00Z")).toEqual([]);
    const [due] = run(data, "2027-02-07T17:00:00Z");
    expect(due).toMatchObject({ ruleId: "D14", severity: "caution", headline: "Renew Theo's passport.", detail: "Due Feb 10.", affects: { taskId: task.id }, action: { label: "Mark done", href: `/plans/${plan.id}` } });
    // Late: "worth a look", however close the plan is. A chore is never "Important", and never "This was due".
    expect(run(data, "2027-02-15T17:00:00Z")[0]).toMatchObject({ severity: "caution", detail: "Do this soon.", explain: "The day you gave this to-do has gone by." });
    expect(run(data, "2027-02-24T17:00:00Z")[0].severity).toBe("caution");
    expect(run(data, "2027-03-01T17:00:00Z")[0].severity).toBe("caution");
    expect(run({ ...data, tasks: [{ ...task, done: true }] }, "2027-02-24T17:00:00Z")).toEqual([]);
  });

  it("does not repeat a to-do whose booking already has an item", () => {
    const plan = springPlan();
    const car = makeBooking(plan.id, "car", {}, { status: "needed" });
    const task = makeTask(plan.id, "Book the car", { essential: true, dueDate: "2027-02-20", bookingId: car.id });
    const items = run(makePlanData({ plan, bookings: [car], tasks: [task] }), "2027-02-21T17:00:00Z");
    expect(items.map((item) => item.ruleId)).toEqual(["D1"]);
  });

  it("notes a page still in draft once people are being invited, never louder than a note", () => {
    const plan = springPlan();
    const party = makeParty(plan.id, "The Okafors");
    const invited = makePerson(party, "Chris Okafor", { rsvpStatus: "invited" });
    const site = makeSite(plan.id, { status: "draft" });
    const data = makePlanData({ plan, parties: [party], people: [invited], site });
    const [item] = run(data, "2026-12-01T17:00:00Z");
    expect(item).toMatchObject({ ruleId: "D15", severity: "info", headline: "Publish your page.", action: { label: "Review and publish", href: `/plans/${plan.id}/page` } });
    expect(run(data, "2027-02-25T17:00:00Z").find((entry) => entry.ruleId === "D15")?.severity).toBe("info");
    expect(run({ ...data, site: { ...site, status: "published" } }, "2027-02-25T17:00:00Z").some((entry) => entry.ruleId === "D15")).toBe(false);
    // Nobody invited yet and the plan far off: quiet.
    expect(run({ ...data, people: [{ ...invited, rsvpStatus: "not_invited" }] }, "2026-12-01T17:00:00Z")).toEqual([]);
  });

  it("asks about a search opened a week ago with no answer", () => {
    const plan = springPlan();
    const car = makeBooking(plan.id, "car", {}, { status: "looking", provider: "kayak" });
    const stamps = { createdAt: new Date("2026-12-01T00:00:00Z"), updatedAt: new Date("2026-12-01T00:00:00Z") };
    const handoff: Handoff = { id: "handoff_1", bookingId: car.id, planId: plan.id, provider: "kayak", url: "https://www.kayak.com/cars", linkGrade: "observed", unfilled: [], openedAt: new Date("2026-12-01T15:00:00Z"), outcome: null, resolvedAt: null, ...stamps };
    const data = makePlanData({ plan, bookings: [car], handoffs: [handoff] });
    expect(run(data, "2026-12-05T17:00:00Z")).toEqual([]);
    const [item] = run(data, "2026-12-09T17:00:00Z");
    expect(item).toMatchObject({ ruleId: "D2", severity: "info", headline: "Did you book the car you looked at on Dec 1?", action: { label: "Add the booking", href: `/plans/${plan.id}/car` }, subject: `left:car:${car.id}` });
    // Answered, or the booking already has a louder item: nothing more.
    expect(run({ ...data, handoffs: [{ ...handoff, outcome: "not_this_one" }] }, "2026-12-09T17:00:00Z")).toEqual([]);
    const late = run(data, "2027-02-10T17:00:00Z");
    expect(late.map((entry) => entry.ruleId)).toEqual(["D1"]);
    expect(late[0].headline).toBe("Did you book the car?");
  });

  it("notes free cancellation ending within two days", () => {
    const plan = springPlan();
    const stay = makeBooking(plan.id, "lodging", { propertyName: "Lakeside house", checkInDate: "2027-03-02", checkOutDate: "2027-03-06" }, { status: "booked", cancelBy: new Date(at("2027-02-16T23:59", ET).at), startTz: ET });
    const data = makePlanData({ plan, bookings: [stay] });
    expect(run(data, "2027-02-14T12:00:00Z")).toEqual([]);
    const [item] = run(data, "2027-02-15T12:00:00Z");
    expect(item).toMatchObject({
      ruleId: "D12",
      severity: "info",
      headline: "Free cancellation for Lakeside house ends Tue Feb 16 at 11:59 PM.",
      detail: "Nothing to do if your plans have not changed.",
      action: { label: "Open the booking", href: `/plans/${plan.id}/stay` },
    });
    expect(run(data, "2027-02-17T12:00:00Z")).toEqual([]);
  });
});

describe("after the plan", () => {
  it("lists what is left to wrap up for a week, then goes quiet", () => {
    const plan = springPlan();
    // Two households: a family get-together settles between households, as its Money tool does.
    const party = makeParty(plan.id, "Us");
    const theirs = makeParty(plan.id, "Them", { sortOrder: 1 });
    const lydia = makePerson(party, "Lydia", { role: "organizer" });
    const rob = makePerson(theirs, "Rob");
    const dinner = makeExpense(plan.id, "Dinner", 10_000, { paidByPersonId: lydia.id, split: { method: "equal", parts: [{ personId: lydia.id }, { personId: rob.id }] } });
    const site = makeSite(plan.id, { status: "published", unpublishOn: "2027-04-05" });
    const data = makePlanData({ plan, parties: [party, theirs], people: [lydia, rob], expenses: [dinner], site });
    const [item] = run(data, "2027-03-08T17:00:00Z");
    expect(item).toMatchObject({
      ruleId: "D16",
      subject: "wrap-up",
      severity: "info",
      headline: "Spring in Orlando is over. 1 payment would settle the money, and the page is still up.",
      detail: "The page comes down by itself on Apr 5.",
      action: { label: "Settle up", href: `/plans/${plan.id}/money` },
    });
    expect(run(data, "2027-03-14T17:00:00Z")).toEqual([]);
    // Nothing left to wrap up: nothing said.
    expect(run({ ...data, expenses: [], site: { ...site, status: "unpublished" } }, "2027-03-08T17:00:00Z")).toEqual([]);
    // And nothing else from a finished plan.
    const car = makeBooking(plan.id, "car", {}, { status: "needed" });
    expect(run({ ...data, bookings: [car] }, "2027-03-08T17:00:00Z").map((entry) => entry.ruleId)).toEqual(["D16"]);
  });
});

describe("small pieces", () => {
  it("puts a dated thing at the end of its day, at the plan's place, or now when that has passed", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(dueMoment("2026-12-05", ET, now)).toEqual(new Date("2026-12-06T04:59:00.000Z"));
    expect(dueMoment("2026-11-28", ET, now)).toBe(now);
    expect(dueMoment(null, ET, now)).toBeNull();
  });

  it("tells missing travel apart from flights to book", () => {
    expect(isMissingTravel({ key: "flights:missing" })).toBe(true);
    expect(isMissingTravel({ key: "flights:missing-home" })).toBe(true);
    expect(isMissingTravel({ key: "flights:none" })).toBe(false);
    expect(isMissingTravel({ key: "flights:8cqk2m0x9tzr" })).toBe(false);
  });

  it("says nothing for a draft or an archived plan", () => {
    const car = makeBooking("p", "car", {}, { status: "needed" });
    expect(run(makePlanData({ plan: makePlan({ destination: ORLANDO }), bookings: [car] }), "2027-02-26T17:00:00Z")).toEqual([]);
    expect(run(makePlanData({ plan: springPlan({ archivedAt: new Date("2027-01-01T00:00:00Z") }), bookings: [car] }), "2027-02-26T17:00:00Z")).toEqual([]);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { schema } from "@/db";
import type { Expense, Settlement, User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { planViewFrom } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import type { PlanData } from "@/lib/plan-data";
import { costFormContext, costSummary, groupObject, groupSubject, guessCategory, isOfferable, moneyModel, oweVerb, type MoneyView } from "./model";

// Money's screens, read off the example plan every account starts with: Hartley Family
// Christmas, three households, $4,280 paid so far by Lydia, a budget of $6,500.

const NOW = new Date("2026-11-26T21:30:00Z");
const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

let t: TestDb;
let lydia: SessionUser;
let data: PlanData;

function asSessionUser(row: User): SessionUser {
  const { passwordHash: _passwordHash, ...user } = row;
  void _passwordHash;
  return user;
}

const viewOf = (rows: PlanData): MoneyView => planViewFrom(rows, lydia, { now: NOW, include: ["money"] });
const person = (name: string) => data.people.find((row) => row.name === name)!;
const partyOf = (name: string) => data.parties.find((row) => row.name === name)!;

/** One more cost on the example plan, paid by Lydia on arrival day unless said otherwise. */
function cost(fields: Partial<Expense>): Expense {
  return {
    ...data.expenses[0],
    id: `x${Math.random().toString(36).slice(2, 13)}`,
    date: "2026-12-19",
    merchant: "Something",
    description: null,
    category: "other",
    amount: 1000,
    currency: "USD",
    paidByPersonId: person("Lydia Hartley").id,
    paymentMethod: "personal_card",
    split: { method: "none", parts: [] },
    reimbursable: false,
    billable: false,
    attendeeIds: [],
    bookingId: null,
    status: "paid",
    createdAt: NOW,
    updatedAt: NOW,
    ...fields,
  };
}

beforeAll(async () => {
  t = await createTestDb();
  const [row] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia Hartley", passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  lydia = asSessionUser(row);
  const seeded = await seedExamplePlan(lydia, { now: NOW });
  data = (await findPlanData(lydia, seeded.planId!))!;
});
afterAll(() => t.close());

describe("the example plan", () => {
  it("says where things stand in sums that add up, and what each household's share really is (P13, F50)", () => {
    const view = viewOf(data);
    const model = moneyModel(view);
    // 4,280 paid + 362 still to pay = 4,642; 4,642 + 1,858 left = the 6,500 budget.
    expect(model.sentence).toEqual({ title: "$4,642 so far.", lead: "$4,280 paid, $362 still to pay. About $1,410 a household. $1,858 left of $6,500." });
    const { summary } = view.money;
    expect(summary.spent + summary.planned + summary.remaining!).toBe(summary.budget);
    // The trip's Money tile says the same two figures: "$4,642 so far", "$1,858 left of $6,500".
    expect([summary.line, summary.paidLine, summary.budgetLine]).toEqual(["$4,642 so far", "$4,280 paid, $362 still to pay", "$1,858 left of $6,500"]);
    // "A household" is what each of the two other households really owes, not the total over a head count.
    expect(model.settle!.groups[0].lines.map((line) => line.sentence)).toEqual([expect.stringContaining("$1,410.4"), expect.stringContaining("$1,410.4")]);
    expect(model.mode).toBe("shared");
    expect(model.empty).toBe(false);
    expect(model.work).toBeNull();
    expect(model.budget).toEqual({ line: "$1,858 left of $6,500", note: "Counting $362 that isn’t paid yet.", over: false });
  });

  it("lists every cost, newest first, with who paid and how it is shared", () => {
    const { costs } = moneyModel(viewOf(data));
    expect(costs.map((row) => [row.what, row.amount])).toEqual([
      ["Heron & Oak Catering", "$362"],
      ["Dockside Pizza Co.", "$141.40"],
      ["UPS", "$48.60"],
      ["Heron & Oak Catering", "$250"],
      ["Vrbo", "$3,840"],
    ]);
    expect(costs[0]).toMatchObject({ planned: true, paid: "You’ll pay", shared: "split by household", note: "Christmas Eve dinner, balance on delivery", day: "Thu Dec 24" });
    expect(costs[1]).toMatchObject({ planned: false, paid: "You paid", shared: "split by household", claim: null, flag: null });
    expect(costs[2]).toMatchObject({ paid: "You paid", shared: "not shared", category: "shipping" });
    expect(costs[1].href).toBe(`/plans/${data.plan.id}/money/${costs[1].id}`);
  });

  it("settles up between households, each payment a sentence with its message", () => {
    const view = viewOf(data);
    const { settle } = moneyModel(view);
    expect(settle).not.toBeNull();
    expect(settle!.settled).toBe(false);
    expect(settle!.left).toBe(2);
    expect(settle!.groups).toHaveLength(1);
    expect(settle!.groups[0].label).toBeNull();
    const seattle = settle!.groups[0].lines.find((line) => line.sentence.startsWith("The Seattle"))!;
    const portland = settle!.groups[0].lines.find((line) => line.sentence.startsWith("Dana"))!;
    expect(seattle.sentence).toMatch(/^The Seattle Hartleys owe you \$1,410\.4\d\.$/);
    expect(seattle.who).toBe("Ruth and Walt");
    expect(seattle.message).toMatch(/^Hi Ruth and Walt\. Settling up for Hartley Family Christmas: you owe me \$1,410\.4\d\. Send it however is easiest\. Thank you\.$/);
    expect(seattle.messageFor).toBe("the Seattle Hartleys");
    expect(seattle).toMatchObject({ fromId: partyOf("The Seattle Hartleys").id, toId: partyOf("The Minneapolis Hartleys").id, currency: "USD", yours: true });
    expect(portland.sentence).toMatch(/^Dana and Chris owe you \$1,410\.4\d\.$/);
    // The household's name already says who is in it.
    expect(portland.who).toBeNull();
    // What the amount is made of, so she can check it, and what is said once she marks it paid (D35).
    expect(seattle.what).toBe("Their share of Vrbo, Heron & Oak Catering and 1 more.");
    expect(seattle.paidWords).toMatch(/^Paid: \$1,410\.4\d from the Seattle Hartleys\.$/);
    // The same payments the view worked out: nothing is counted again here.
    expect(settle!.groups[0].lines.map((line) => `${line.fromId}>${line.toId}`).sort()).toEqual(view.money.settleUp.payments.map((payment) => `${payment.fromId}>${payment.toId}`).sort());
    expect(settle!.paid).toEqual([]);
  });

  it("says all settled once every payment is on record, and lists what was paid", () => {
    const view = viewOf(data);
    const settlements: Settlement[] = view.money.settleUp.payments.map((payment, index) => ({
      id: `settle${index}`,
      planId: data.plan.id,
      fromPersonId: payment.fromPersonId,
      toPersonId: payment.toPersonId,
      amount: payment.amount,
      currency: payment.currency,
      method: null,
      settledAt: new Date(NOW.getTime() + index * 60_000),
      createdAt: NOW,
      updatedAt: NOW,
    }));
    const { settle } = moneyModel(viewOf({ ...data, settlements }));
    expect(settle!.settled).toBe(true);
    expect(settle!.left).toBe(0);
    expect(settle!.groups).toEqual([]);
    expect(settle!.paid.map((line) => line.sentence).sort()).toEqual([expect.stringMatching(/^Dana and Chris paid you \$1,410\.4\d\.$/), expect.stringMatching(/^The Seattle Hartleys paid you \$1,410\.4\d\.$/)]);
    expect(settle!.paid[0].day).toBe("Thu Nov 26");
  });

  it("offers a booked thing with a price once no cost is tied to it", () => {
    expect(moneyModel(viewOf(data)).offers).toEqual([]);
    const pizza = data.expenses.find((row) => row.merchant === "Dockside Pizza Co.")!;
    const booking = data.bookings.find((row) => row.id === pizza.bookingId)!;
    // Its cost was removed: the database clears the booking's link, and the price is offered again.
    const without = { ...data, expenses: data.expenses.filter((row) => row.id !== pizza.id), bookings: data.bookings.map((row) => (row.id === booking.id ? { ...row, expenseId: null } : row)) };
    const model = moneyModel(viewOf(without));
    // The card says how it will be shared before anything is saved, and offers another way (F11).
    expect(model.offers).toEqual([
      { bookingId: booking.id, title: "Dockside Pizza Co.", sub: "Food · booked", sharing: "Split by household, between everyone coming.", amount: "$141.40", kind: "meal", changeHref: `/plans/${data.plan.id}/money/add?booking=${booking.id}&step=2` },
    ]);
    expect(isOfferable(booking, data.expenses)).toBe(false);
    expect(isOfferable({ ...booking, expenseId: null }, without.expenses)).toBe(true);
    expect(isOfferable({ ...booking, expenseId: null, priceAmount: null }, without.expenses)).toBe(false);
    expect(isOfferable({ ...booking, expenseId: null, status: "cancelled" }, without.expenses)).toBe(false);
  });

  it("puts settling up first once the plan is over", () => {
    expect(moneyModel(viewOf(data)).wrapUp).toBe(false);
    // A plan of her own (the example is put away by itself on its first day, and is never "over").
    const hers = { ...data, plan: { ...data.plan, isExample: false } };
    const after = planViewFrom(hers, lydia, { now: new Date("2027-01-05T15:00:00Z"), include: ["money"] });
    expect(moneyModel(after).wrapUp).toBe(true);
    expect(moneyModel(planViewFrom(data, lydia, { now: new Date("2027-01-05T15:00:00Z"), include: ["money"] })).wrapUp).toBe(false);
  });
});

describe("what each one sharing comes to (T27)", () => {
  const each = (rows: PlanData) => moneyModel(viewOf(rows)).sentence.lead ?? "";

  it("says nothing when the parts differ, or when nobody else is sharing", () => {
    const trip = { ...data, plan: { ...data.plan, template: "trip" as const, budgetTotal: null } };
    const three = [person("Lydia Hartley"), person("Ruth Hartley"), person("Walt Hartley")];
    const everyone = three.map((row) => ({ personId: row.id }));
    const dinner = cost({ merchant: "Dinner", amount: 30_000, split: { method: "equal", parts: everyone } });
    const hers = cost({ merchant: "Massage", amount: 41_154, split: { method: "equal", parts: [{ personId: three[1].id }] } });
    // Shared evenly by the three of them: one figure says it, and it is each one's real share.
    expect(each({ ...trip, people: three, expenses: [dinner] })).toBe("About $100 each.");
    // One cost is all for Ruth: her share is not the others', so no "each" is claimed.
    expect(each({ ...trip, people: three, expenses: [dinner, hers] })).toBe("");
    // A plan "for two" with only her on the list: there is nobody to divide by.
    expect(each({ ...trip, plan: { ...trip.plan, expectedPeople: 2 }, people: [three[0]], expenses: [cost({ merchant: "Flights", amount: 143_870, split: { method: "equal", parts: [{ personId: three[0].id }] } })] })).toBe("");
  });

  it("says how many are sharing when it is not everyone", () => {
    const two = [...data.people.filter((row) => row.partyId === partyOf("The Seattle Hartleys").id), ...data.people.filter((row) => row.partyId === partyOf("The Minneapolis Hartleys").id)];
    const house = cost({ merchant: "Cabin", amount: 200_000, split: { method: "by_party", parts: two.map((row) => ({ personId: row.id })) } });
    expect(each({ ...data, plan: { ...data.plan, budgetTotal: null }, expenses: [house] })).toBe("About $1,000 for each of the 2 households sharing.");
  });
});

describe("other states", () => {
  it("has a sentence and nothing else when nothing was added", () => {
    const model = moneyModel(viewOf({ ...data, expenses: [], settlements: [], bookings: [] }));
    expect(model.sentence.title).toBe("Nothing spent yet.");
    expect(model.sentence.lead).toContain("We’ll work out who owes whom.");
    expect(model).toMatchObject({ empty: true, costs: [], offers: [], settle: null });
  });

  it("keeps each currency apart: in the sentence, and in the payments that settle up", () => {
    const everyone = data.people.map((row) => ({ personId: row.id }));
    const euros = cost({ merchant: "Pastelaria", amount: 12_000, currency: "EUR", split: { method: "by_party", parts: everyone } });
    const view = viewOf({ ...data, expenses: [...data.expenses, euros] });
    const model = moneyModel(view);
    // No "a household": dollars and euros are never added together.
    expect(model.sentence).toEqual({ title: "$4,642 and €120 so far.", lead: "$4,280 and €120 paid, $362 still to pay. $1,858 left of $6,500." });
    expect(model.costs.find((row) => row.what === "Pastelaria")).toMatchObject({ amount: "€120", currency: "EUR" });
    expect(view.money.settleUps.map((group) => group.currency)).toEqual(["USD", "EUR"]);
    expect(model.settle!.groups.map((group) => group.label)).toEqual(["US Dollar (USD)", "Euro (EUR)"]);
    expect(model.settle!.groups[1].lines.map((line) => line.sentence).sort()).toEqual(["Dana and Chris owe you €40.", "The Seattle Hartleys owe you €40."]);
    expect(model.settle!.left).toBe(4);
  });

  it("flags a shared cost nobody is down as paying for, and a split that lost someone", () => {
    const everyone = data.people.map((row) => ({ personId: row.id }));
    const loose = cost({ merchant: "Boat rental", paidByPersonId: null, split: { method: "by_party", parts: everyone } });
    const gone = cost({ merchant: "Mini golf", split: { method: "equal", parts: [{ personId: person("Rob Hartley").id }, { personId: "someone-gone" }] } });
    const { costs } = moneyModel(viewOf({ ...data, expenses: [...data.expenses, loose, gone] }));
    expect(costs.find((row) => row.what === "Boat rental")).toMatchObject({ paid: "Nobody down as paying yet", flag: "Not counted yet: say who paid" });
    expect(costs.find((row) => row.what === "Mini golf")).toMatchObject({ shared: "all for Rob", flag: "Someone it was split with is no longer on the list" });
  });

  it("names a few sharers and counts many", () => {
    const view = viewOf(data);
    const ids = (...names: string[]) => names.map((name) => ({ personId: person(name).id }));
    const shared = (split: Expense["split"]) => costSummary(cost({ split }), view).shared;
    expect(shared({ method: "equal", parts: ids("Lydia Hartley", "Ruth Hartley") })).toBe("Split between you and Ruth");
    expect(shared({ method: "equal", parts: ids("Lydia Hartley", "Ruth Hartley", "Walt Hartley", "Rob Hartley") })).toBe("Split between 4 people");
    expect(shared({ method: "equal", parts: data.people.map((row) => ({ personId: row.id })) })).toBe("Split evenly by person");
    expect(shared({ method: "by_party", parts: ids("Ruth Hartley", "Dana Hartley") })).toBe("Split between the Seattle Hartleys and Dana and Chris");
    expect(shared({ method: "by_party", parts: ids("Ruth Hartley", "Walt Hartley") })).toBe("All for the Seattle Hartleys");
    expect(shared({ method: "exact", parts: [{ personId: person("Ruth Hartley").id, amount: 1000 }] })).toBe("Split by exact amounts");
    expect(costSummary(cost({ amount: 14_140, date: "2026-12-19" }), view).line).toBe("$141.40 · You paid · Sat Dec 19");
  });
});

describe("at work", () => {
  const work = (): PlanData => {
    const priya = person("Ruth Hartley").id;
    const you = person("Lydia Hartley").id;
    return {
      ...data,
      plan: { ...data.plan, template: "work", workMode: "event", title: "Q1 Sales Kickoff", budgetTotal: 2_200_000 },
      settlements: [],
      expenses: [
        cost({ merchant: "Hotel block", category: "lodging", amount: 1_600_000, paidByPersonId: null, paymentMethod: "company_card" }),
        cost({ merchant: "Team dinner", category: "meals_with_others", amount: 84_000, paidByPersonId: you, reimbursable: true }),
        cost({ merchant: "Cab from the airport", category: "rideshare_taxi", amount: 4_200, paidByPersonId: priya, reimbursable: true, status: "submitted" }),
        cost({ merchant: "Cab back", category: "rideshare_taxi", amount: 3_800, paidByPersonId: priya, reimbursable: true }),
        cost({ merchant: "Souvenir", category: "shopping", amount: 1_500, paidByPersonId: priya }),
        cost({ merchant: "AV rental", category: "other", amount: 50_000, paidByPersonId: null, status: "planned" }),
      ],
    };
  };

  it("says what was spent of the budget, and what can be claimed back", () => {
    const view = viewOf(work());
    const model = moneyModel(view);
    expect(model.mode).toBe("expense_report");
    expect(model.sentence).toEqual({ title: "$16,935 of $22,000.", lead: "$878 to claim back." });
    expect(model.budget).toMatchObject({ line: "$4,565 left of $22,000", over: false });
    // Nothing is shared, so nobody owes anybody.
    expect(model.settle).toBeNull();
    expect(model.work!.claimLine).toBe("$878 to claim back.");
    expect(model.work!.company).toBe("The company paid $16,000 directly.");
    // The same number the plan's totals give.
    expect(model.work!.toClaim).toEqual([{ currency: "USD", amount: view.money.summary.work.toSubmit }]);
    expect(model.work!.submitted).toEqual([{ currency: "USD", amount: view.money.summary.work.submitted }]);
  });

  it("lists what each person paid and where their claim stands, her own first", () => {
    const { work: report, costs } = moneyModel(viewOf(work()));
    expect(report!.rows).toEqual([
      { personId: person("Lydia Hartley").id, name: "You", fullName: "Lydia Hartley", line: "$840 to claim back", sub: "1 cost", amount: "$840" },
      { personId: person("Ruth Hartley").id, name: "Ruth", fullName: "Ruth Hartley", line: "$38 to claim back", sub: "3 costs", amount: "$95" },
    ]);
    expect(costs.find((row) => row.what === "Hotel block")).toMatchObject({ paid: "The company paid", shared: null, claim: null });
    expect(costs.find((row) => row.what === "Team dinner")).toMatchObject({ paid: "You paid", shared: null, claim: { label: "To claim back", done: false } });
    expect(costs.find((row) => row.what === "Cab from the airport")).toMatchObject({ claim: { label: "Submitted", done: false } });
    expect(costs.find((row) => row.what === "AV rental")).toMatchObject({ planned: true, paid: "The company will pay" });
  });

  it("says when the budget is passed", () => {
    const rows = work();
    const over = moneyModel(viewOf({ ...rows, plan: { ...rows.plan, budgetTotal: 1_500_000 } }));
    expect(over.sentence.title).toBe("$16,935 of $15,000.");
    expect(over.sentence.lead).toBe("That’s $2,435 over $15,000. $878 to claim back.");
    expect(over.budget).toMatchObject({ over: true });
  });
});

describe("the cost form", () => {
  it("starts a new cost with the usual answers: she paid, today, split by household", () => {
    const view = viewOf(data);
    const context = costFormContext(view);
    expect(context.values).toMatchObject({ amount: "", what: "", currency: "USD", paidBy: person("Lydia Hartley").id, date: view.today, split: "all", notPaid: false });
    expect(context.units.map((unit) => [unit.name, unit.who])).toEqual([
      ["The Minneapolis Hartleys", "June, Lydia, Rob, Theo and Wes"],
      ["The Seattle Hartleys", "Ruth and Walt"],
      ["Dana and Chris", null],
    ]);
    expect(context.values.sharers).toEqual(context.units.map((unit) => unit.id));
    expect(context.unitWord).toEqual({ one: "household", many: "households" });
    // By household is the usual way; by person is there too, so one person need not pay what a household of five does (F11).
    expect(context.splitChoices.map((choice) => choice.value)).toEqual(["all", "each", "some", "exact", "none"]);
    expect(context.splitChoices[0]).toMatchObject({ title: "Evenly, by household", sub: "Each of the 3 households pays the same" });
    expect(context.splitChoices[1]).toMatchObject({ title: "Evenly, by person", sub: "Each of the 9 people pays the same, so a bigger household pays more" });
    expect(context.headCount).toBe(9);
    expect(context.payers[0]).toEqual({ id: person("Lydia Hartley").id, name: "You" });
    expect(context.payers).toHaveLength(9);
    expect(context.expenseId).toBeUndefined();
  });

  it("reads an existing split back into the form", () => {
    const view = viewOf(data);
    const house = data.expenses.find((row) => row.merchant === "Vrbo")!;
    expect(costFormContext(view, house).values).toMatchObject({ amount: "3840.00", what: "Vrbo", note: "Lakeside house, 8 nights", split: "all", category: "lodging" });
    expect(costFormContext(view, house).expenseId).toBe(house.id);

    const box = data.expenses.find((row) => row.merchant === "UPS")!;
    expect(costFormContext(view, box).values.split).toBe("none");
    // A kind of cost the short list does not offer is still there to keep.
    expect(costFormContext(view, box).categories.some((category) => category.value === "shipping")).toBe(true);

    const seattle = partyOf("The Seattle Hartleys").id;
    const some = cost({ split: { method: "by_party", parts: [{ personId: person("Ruth Hartley").id }, { personId: person("Walt Hartley").id }] } });
    expect(costFormContext(view, some).values).toMatchObject({ split: "some", sharers: [seattle] });

    const exact = cost({ amount: 10_000, split: { method: "exact", parts: [{ personId: person("Ruth Hartley").id, amount: 2_500 }, { personId: person("Walt Hartley").id, amount: 2_500 }, { personId: person("Lydia Hartley").id, amount: 5_000 }] } });
    expect(costFormContext(view, exact).values).toMatchObject({ split: "exact", exact: { [seattle]: "50.00", [partyOf("The Minneapolis Hartleys").id]: "50.00" } });

    // By person, everyone: the form says it as "Evenly, by person".
    const byPerson = cost({ split: { method: "equal", parts: data.people.map((row) => ({ personId: row.id })) } });
    expect(costFormContext(view, byPerson).values.split).toBe("each");
    // By person among only some: the form cannot say it, so it offers to leave it.
    const few = cost({ split: { method: "equal", parts: [{ personId: person("Ruth Hartley").id }, { personId: person("Lydia Hartley").id }] } });
    const kept = costFormContext(view, few);
    expect(kept.values.split).toBe("keep");
    expect(kept.splitChoices[0]).toEqual({ value: "keep", title: "Leave it as it is", sub: "Split between you and Ruth" });
  });

  it("fills the form in from a booking's price, shared among the people it is for, dated her own today (F11, T28)", () => {
    const pizza = data.expenses.find((row) => row.merchant === "Dockside Pizza Co.")!;
    const booking = data.bookings.find((row) => row.id === pizza.bookingId)!;
    const without = { ...data, expenses: data.expenses.filter((row) => row.id !== pizza.id), bookings: data.bookings.map((row) => (row.id === booking.id ? { ...row, expenseId: null } : row)) };
    const view = viewOf(without);
    const context = costFormContext(view, undefined, { today: "2026-11-25", booking: { ...booking, expenseId: null } });
    expect(context.bookingId).toBe(booking.id);
    expect(context.values).toMatchObject({ amount: "141.40", currency: "USD", what: "Dockside Pizza Co.", paidBy: person("Lydia Hartley").id, date: "2026-11-25", category: "meals", split: "all", notPaid: false });
    expect(context.hrefs).toMatchObject({ step1: `/plans/${data.plan.id}/money/add?booking=${booking.id}`, step2: `/plans/${data.plan.id}/money/add?booking=${booking.id}&step=2` });
    // A booking that is in Money already is not added a second time: the form is an ordinary new cost.
    expect(costFormContext(viewOf(data), undefined, { booking }).bookingId).toBeUndefined();
  });

  it("shares by person on a trip and starts with the company at work", () => {
    const trip = costFormContext(viewOf({ ...data, plan: { ...data.plan, template: "trip" } }));
    expect(trip.units[0]).toMatchObject({ id: person("Lydia Hartley").id, name: "Lydia Hartley (you)" });
    expect(trip.units).toHaveLength(9);
    expect(trip.unitWord).toEqual({ one: "person", many: "people" });
    expect(trip.splitChoices[0]).toMatchObject({ value: "all", title: "Evenly, by person" });

    const work = costFormContext(viewOf({ ...data, plan: { ...data.plan, template: "work", workMode: "event" } }));
    expect(work.values).toMatchObject({ split: "none", claim: true });
    expect(work.splitChoices.map((choice) => choice.value)).toEqual(["none", "all", "some", "exact"]);
    expect(work.splitChoices[0].title).toBe("The company covers it");
    expect(work.payers.at(-1)).toEqual({ id: "company", name: "The company" });
  });
});

describe("a plan of one", () => {
  it("offers nobody to pick out or to give an amount to", () => {
    const you = person("Lydia Hartley");
    const solo: PlanData = { ...data, people: [you], parties: data.parties.filter((row) => row.id === you.partyId), expenses: [], settlements: [], bookings: [] };
    const trip = costFormContext(viewOf({ ...solo, plan: { ...solo.plan, template: "trip" } }));
    expect(trip.splitChoices.map((choice) => choice.value)).toEqual(["all", "none"]);
    expect(trip.splitChoices[0].sub).toBe("There’s one person so far");
    const work = costFormContext(viewOf({ ...solo, plan: { ...solo.plan, template: "work", workMode: "travel" } }));
    expect(work.splitChoices.map((choice) => choice.value)).toEqual(["none"]);
    expect(work.payers.map((payer) => payer.name)).toEqual(["You", "The company"]);
    // A work trip of her own: nothing to settle, nothing to say "each" about.
    const model = moneyModel(viewOf({ ...solo, plan: { ...solo.plan, template: "work", workMode: "travel", expectedPeople: 1, budgetTotal: null }, expenses: [cost({ merchant: "Hotel", amount: 42_000, reimbursable: true })] }));
    expect(model.sentence).toEqual({ title: "$420 so far.", lead: "$420 to claim back." });
    expect(model.settle).toBeNull();
    expect(model.budgetOffered).toBe(false);
  });
});

describe("words", () => {
  it("guesses what kind of cost something is from its name, within what the plan offers", () => {
    const family = viewOf(data).template.money.categories;
    expect(guessCategory("Dockside Pizza Co.", family)).toBe("meals");
    expect(guessCategory("Groceries at Publix", family)).toBe("meals");
    expect(guessCategory("Delta flights", family)).toBe("airfare");
    expect(guessCategory("Vrbo lake house", family)).toBe("lodging");
    expect(guessCategory("Gas", family)).toBe("rideshare_taxi"); // "Getting around" on the short list
    expect(guessCategory("Disney tickets", family)).toBe("activities");
    expect(guessCategory("Something else entirely", family)).toBe("other");
    const work = viewOf({ ...data, plan: { ...data.plan, template: "work", workMode: "event" } }).template.money.categories;
    expect(guessCategory("Gas", work)).toBe("fuel");
    expect(guessCategory("Parking at the venue", work)).toBe("parking_tolls");
    expect(guessCategory("Museum tickets", work)).toBe("other");
  });

  it("says a group's name the way a sentence needs it", () => {
    expect(groupSubject("Okafor household")).toBe("The Okafor household");
    expect(groupObject("Okafor household")).toBe("the Okafor household");
    expect(groupSubject("The Seattle Hartleys")).toBe("The Seattle Hartleys");
    expect(groupObject("The Seattle Hartleys")).toBe("the Seattle Hartleys");
    expect(groupSubject("Dana and Chris")).toBe("Dana and Chris");
    expect(oweVerb("The Seattle Hartleys")).toBe("owe");
    expect(oweVerb("Dana and Chris")).toBe("owe");
    expect(oweVerb("The Okafor household")).toBe("owes");
    expect(oweVerb("Tom")).toBe("owes");
    expect(oweVerb("Chris")).toBe("owes");
    expect(oweVerb("You")).toBe("owe");
  });
});

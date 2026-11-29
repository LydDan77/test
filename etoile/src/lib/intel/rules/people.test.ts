import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { at, makeArrival, makeBooking, makeParty, makePerson, makePlan, makePlanData, makeSite, makeTask, seg } from "@/lib/people/testing";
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
    expect(late).toMatchObject({ severity: "caution", detail: "You asked for replies by Feb 27.", bucket: { rank: 2 } });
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
    expect(note).toMatchObject({ ruleId: "P1", category: "people", severity: "info", headline: "We don't know how Dana and Chris are getting there yet.", action: { label: "Add their travel", href: `/plans/${plan.id}/people` } });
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
    expect(week).toMatchObject({ ruleId: "D4", category: "people", severity: "caution", headline: "Dana and Chris land Sat Mar 20 with no ride.", detail: "Pick someone to drive, or plan a ride.", action: { label: "Sort out the ride" } });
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

describe("someone says they can't make it (decision 9, finding F4)", () => {
  // Chris was driving everyone to the reunion dinner and bringing Sunday's dinner; Dana had a to-do.
  const reunion = (chrisSays: "yes" | "no", repliedAt: string | null = "2027-03-01T15:00:00Z") => {
    const { plan, hosts, guests, lydia, dana, chris } = gathering({ kindsInUse: ["ride", "meal"] });
    const out = { ...chris, rsvpStatus: chrisSays, rsvpAt: repliedAt ? new Date(repliedAt) : null };
    const ride = makeBooking(plan.id, "ride", { rideType: "personal_pickup", driverPersonId: chris.id, pickupAt: at("2027-03-21T17:15", ET) }, { title: "Ride to the reunion dinner", startsAt: new Date(at("2027-03-21T17:15", ET).at), startTz: ET });
    const dinner = makeBooking(plan.id, "meal", { vendorName: "Chris Okafor", windowStart: at("2027-03-22T18:00", ET) }, { title: "Chris is bringing dinner", guestProvided: true, startsAt: new Date(at("2027-03-22T18:00", ET).at), startTz: ET });
    const data = makePlanData({ plan, parties: [hosts, guests], people: [lydia, { ...dana, rsvpStatus: "yes" as const }, out], bookings: [ride, dinner], site: makeSite(plan.id, { status: "published" }) });
    return { data, plan, ride, dinner, chris: out, dana };
  };
  const notes = (data: PlanData, now: string) => run(data, now).filter((item) => item.ruleId === "P4");

  it("says nothing while he is coming", () => {
    expect(notes(reunion("yes").data, "2027-03-05T17:00:00Z")).toEqual([]);
  });

  it("says so in one note, naming what was counting on him, with the button for the first gap", () => {
    const { data, plan, ride, dinner, chris } = reunion("no");
    const [note, ...more] = notes(data, "2027-03-05T17:00:00Z");
    expect(more).toEqual([]);
    expect(note).toMatchObject({
      ruleId: "P4",
      subject: `declined:${chris.partyId}`,
      category: "people",
      severity: "caution",
      headline: "Chris can't make it.",
      detail: "The ride on Sun Mar 21 at 5:15 PM needs a new driver. Nobody is bringing the food on Mon Mar 22 now.",
      action: { label: "Pick a driver", href: `/plans/${plan.id}/rides`, external: false },
      affects: { personIds: [chris.id], bookingId: ride.id },
      confidence: "plan",
      source: { name: "Your plan" },
    });
    // The reopened ride and meal are not said a second time as notes of their own.
    expect(note.replaces).toEqual([`left:rides:${ride.id}`, `left:food:${dinner.id}`]);
    expect(note.headline).not.toMatch(/!/);
  });

  it("stays while something still counts on him, and drops each gap as its moment passes", () => {
    const { data } = reunion("no");
    // Two weeks after he replied it is still there: the ride and the dinner are ahead.
    expect(notes(data, "2027-03-15T17:00:00Z")).toHaveLength(1);
    // After the ride, only the dinner.
    expect(notes(data, "2027-03-22T14:00:00Z")[0]).toMatchObject({ detail: "Nobody is bringing the food on Mon Mar 22 now.", action: { label: "Plan the food" } });
    // After both, nothing is counting on him and the reply is old news.
    expect(notes(data, "2027-03-23T14:00:00Z")).toEqual([]);
  });

  it("with nothing counting on them it is a note for three days, then gone", () => {
    const { data } = reunion("no");
    const bare = { ...data, bookings: [] };
    expect(notes(bare, "2027-03-02T17:00:00Z")[0]).toMatchObject({ severity: "info", headline: "Chris can't make it.", detail: "Nothing in the plan was counting on them.", action: { label: "See who's coming" } });
    expect(notes(bare, "2027-03-06T17:00:00Z")).toEqual([]);
    // No time of reply on record: nothing to call news.
    expect(notes({ ...reunion("no", null).data, bookings: [] }, "2027-03-02T17:00:00Z")).toEqual([]);
  });

  it("gets worse, never better, as more counts on them: a dismissed note comes back", () => {
    const { data } = reunion("no");
    const rank = (plan: PlanData) => notes(plan, "2027-03-02T17:00:00Z")[0].bucket.rank;
    expect(rank({ ...data, bookings: [] })).toBeLessThan(rank(data));
  });

  it("one note for a couple, and to-dos that were theirs are hers again", () => {
    const { data, plan, dana, chris } = reunion("no");
    const both = {
      ...data,
      bookings: [],
      people: data.people.map((person) => (person.id === dana.id ? { ...person, rsvpStatus: "no" as const, rsvpAt: new Date("2027-03-01T16:00:00Z") } : person)),
      tasks: [makeTask(plan.id, "Bring the folding chairs", { assigneePersonId: dana.id }), makeTask(plan.id, "Book the photographer", { assigneePersonId: chris.id }), makeTask(plan.id, "Pecan pie", { kind: "bring", claimedByPersonId: chris.id })],
    };
    const [note, ...more] = notes(both, "2027-03-10T17:00:00Z");
    expect(more).toEqual([]);
    expect(note).toMatchObject({ severity: "info", headline: "Dana and Chris can't make it.", detail: "2 to-dos are yours again. Nobody is bringing the pecan pie now.", action: { label: "Open the trip", href: `/plans/${plan.id}` } });
  });
});

describe("what her guests told the page (finding F44)", () => {
  const NOW = "2027-02-10T17:00:00Z";
  const withSite = (people: (g: ReturnType<typeof gathering>) => PlanData["people"], questions: NonNullable<PlanData["site"]>["rsvpQuestions"] = []) => {
    const g = gathering();
    const site = makeSite(g.plan.id, { status: "published", rsvpQuestions: questions });
    return { g, data: makePlanData({ plan: g.plan, parties: [g.hosts, g.guests], people: people(g), site }) };
  };
  const fromGuests = (data: PlanData) => run(data, NOW).filter((item) => ["P5", "P6", "P7"].includes(item.ruleId));

  it("is quiet when nobody has said anything", () => {
    const { data } = withSite((g) => [g.lydia, g.dana, g.chris]);
    expect(fromGuests(data)).toEqual([]);
  });

  it("a reply typed under a name is hers to check, and comes back when another arrives", () => {
    const { g, data } = withSite((g) => [g.lydia, { ...g.dana, rsvpStatus: "yes", needsHostConfirmation: true }, g.chris]);
    const [one] = fromGuests(data);
    expect(one).toMatchObject({
      ruleId: "P5",
      subject: "replies-to-check",
      severity: "caution",
      headline: "Dana's reply was typed on the page under their name.",
      detail: "It did not come from their own link. Check with them before you count on it.",
      action: { label: "Check the reply", href: `/plans/${g.plan.id}/people`, external: false },
      bucket: { rank: 1 },
    });
    const both = { ...data, people: data.people.map((person) => (person.role === "organizer" ? person : { ...person, needsHostConfirmation: true })) };
    const [two] = fromGuests(both);
    expect(two).toMatchObject({ headline: "2 replies were typed on the page under a name.", action: { label: "Check the replies" }, bucket: { rank: 2 } });
  });

  it("a note a guest left her is quoted, once, and a different note is a different item", () => {
    const { g, data } = withSite((g) => [g.lydia, { ...g.dana, rsvpStatus: "yes", messageToHost: "  We'll bring the high chair, and Chris can drive.  " }, g.chris]);
    const [note] = fromGuests(data);
    expect(note).toMatchObject({ ruleId: "P6", severity: "info", headline: "Dana left you a note.", detail: "“We'll bring the high chair, and Chris can drive.”", action: { label: "See who's coming", href: `/plans/${g.plan.id}/people` } });
    const changed = { ...data, people: data.people.map((person) => (person.messageToHost ? { ...person, messageToHost: "Running late on Friday." } : person)) };
    expect(fromGuests(changed)[0].subject).not.toBe(note.subject);
    // The organizer's own words are not a note from a guest.
    const hers = { ...data, people: data.people.map((person) => (person.role === "organizer" ? { ...person, messageToHost: "Note to self" } : { ...person, messageToHost: null })) };
    expect(fromGuests(hers)).toEqual([]);
  });

  it("the answers to her own question are counted by household, on the Heads up tab only", () => {
    const question = { id: "q-bring", label: "What will you bring?", type: "text" as const, required: false };
    const { data } = withSite((g) => [g.lydia, { ...g.dana, rsvpAnswers: { "q-bring": "Pie" } }, { ...g.chris, rsvpAnswers: { "q-bring": "Pie" } }], [question]);
    const [answers] = fromGuests(data);
    expect(answers).toMatchObject({ ruleId: "P7", subject: "answers:q-bring", headline: "1 household has answered “What will you bring?”", detail: "Dana: Pie.", action: { label: "See the answers" }, showOnHome: false, bucket: { rank: 1 } });
    // A question nobody has answered says nothing.
    const { data: silent } = withSite((g) => [g.lydia, g.dana, g.chris], [question]);
    expect(fromGuests(silent)).toEqual([]);
  });
});

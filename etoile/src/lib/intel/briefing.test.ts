import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { at, makeBooking, makeParty, makePerson, makePlan, makePlanData, makeTask, seg, timedItem } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { bucketRank, bucketText, buildBriefing, nearnessFactor, scoreOf, splitHeadline, withOneFromOutside } from "./briefing";
import { HOME_LIMIT, NEWS_LIMIT, PLAN_HUB_LIMIT, muteKey, parseMuteKey, type BriefingItem, type BriefingStateInput, type PlanSignals } from "./briefing-types";
import { answered, forecastDay, forecastFor, testAirports, unanswered } from "./rules/testing";
import type { AirportStatusSignal, NewsItem, WeatherAlert } from "./signals";

const ET = "America/New_York";
const ORLANDO: PlaceRef = { kind: "city", name: "Orlando", countryCode: "US", lat: 28.538, lon: -81.379, tz: ET };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };
const NOW = new Date("2027-02-26T17:00:00Z");

/**
 * A spring trip four days off with plenty left undone: no car (past its last day), groceries to
 * order, two essential to-dos overdue, and replies missing after the deadline.
 */
function busyPlan(title = "Spring in Orlando", id?: string): PlanData {
  const plan = makePlan({ ...(id ? { id } : {}), title, destination: ORLANDO, origin: SEATTLE, startDate: "2027-03-02", endDate: "2027-03-06", replyDeadline: "2027-02-20", expectedPeople: 3 });
  const hosts = makeParty(plan.id, "Hosts");
  const guests = makeParty(plan.id, "Guests", { sortOrder: 1 });
  const lydia = makePerson(hosts, "Lydia", { role: "organizer" });
  const dana = makePerson(guests, "Dana", { rsvpStatus: "invited" });
  const car = makeBooking(plan.id, "car", {}, { id: `${plan.id}-car`, status: "needed", title: "A car" });
  const groceries = makeBooking(
    plan.id,
    "meal",
    { mealType: "groceries", windowStart: at("2027-03-02T18:00", ET), orderOpensOn: "2027-02-23" },
    { id: `${plan.id}-food`, status: "planned", startsAt: new Date(at("2027-03-02T18:00", ET).at), startTz: ET, actBy: { opensOn: "2027-02-23", recommended: "2027-02-23", hard: "2027-03-01" } },
  );
  const tasks = [
    makeTask(plan.id, "Renew the passport", { id: `${plan.id}-t1`, essential: true, dueDate: "2027-02-20" }),
    makeTask(plan.id, "Confirm the dog sitter", { id: `${plan.id}-t2`, essential: true, dueDate: "2027-02-22" }),
  ];
  return makePlanData({ plan, parties: [hosts, guests], people: [lydia, dana], bookings: [car, groceries], tasks });
}

/** A quiet plan months away with nothing in its windows yet. Its one next thing is its empty schedule. */
function quietPlan(): PlanData {
  const plan = makePlan({ title: "Summer at the cabin", destination: ORLANDO, startDate: "2027-08-10", endDate: "2027-08-14" });
  return makePlanData({ plan });
}

/** A plan with nothing left to do at all: a work trip for one, its one key moment set. */
function settledPlan(over: Partial<PlanData["plan"]> = {}): PlanData {
  const plan = makePlan({ template: "work", workMode: "travel", title: "Summer at the cabin", destination: ORLANDO, startDate: "2027-08-10", endDate: "2027-08-14", ...over });
  const first = plan.startDate ?? "2027-08-10";
  const dinner = timedItem(plan.id, "Client dinner", `${first}T18:30`, `${first}T20:00`, { isKeyMoment: true, place: { kind: "venue", name: "The Boathouse", tz: ET } });
  return makePlanData({ plan, items: [dinner] });
}

const build = (plans: { data: PlanData; signals?: PlanSignals }[], states: BriefingStateInput[] = [], now = NOW) => buildBriefing({ now, plans, states, airports: testAirports });
const all = (briefing: ReturnType<typeof build>) => briefing.sections.flatMap((section) => section.items);
const shown = (items: BriefingItem[]) => items.map((item) => [item.ruleId, item.severity, item.headline]);

describe("scoring", () => {
  it("nearness goes by the time until the thing an item affects", () => {
    const inHours = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
    expect(nearnessFactor(inHours(-5), NOW)).toBe(1.5); // already due
    expect(nearnessFactor(inHours(6), NOW)).toBe(1.5);
    expect(nearnessFactor(inHours(20), NOW)).toBe(1.3);
    expect(nearnessFactor(inHours(40), NOW)).toBe(1.15);
    expect(nearnessFactor(inHours(24 * 6), NOW)).toBe(1.0);
    expect(nearnessFactor(inHours(24 * 20), NOW)).toBe(0.8);
    expect(nearnessFactor(inHours(24 * 60), NOW)).toBe(0.6);
    expect(nearnessFactor(null, NOW)).toBe(0.8);
  });

  it("is severity × nearness × directness × confidence, plus 15 for a button", () => {
    const when = new Date(NOW.getTime() + 3 * 3_600_000);
    const button = { label: "Go", href: "/x", external: false };
    expect(scoreOf({ severity: "alert", when, directness: "booking", confidence: "official", action: button }, NOW)).toBe(100 * 1.5 * 1.2 * 1 + 15);
    expect(scoreOf({ severity: "caution", when, directness: "place", confidence: "forecast", confidenceFactor: 0.9, action: null }, NOW)).toBe(60 * 1.5 * 1 * 0.9);
    expect(scoreOf({ severity: "info", when: null, directness: "region", confidence: "news" }, NOW)).toBe(20 * 0.8 * 0.7 * 0.5);
    // "Check-in is open" tonight outranks a low-confidence caution about next month.
    const checkIn = scoreOf({ severity: "info", when, directness: "booking", confidence: "plan", action: button }, NOW);
    const nextMonth = scoreOf({ severity: "caution", when: new Date(NOW.getTime() + 25 * 86_400_000), directness: "region", confidence: "news", confidenceFactor: 0.5 }, NOW);
    expect(checkIn).toBeGreaterThan(nextMonth);
  });

  it("stores a value band as its rank and what it is, and reads the rank back", () => {
    expect(bucketText({ rank: 2, label: "past the best day" })).toBe("2:past the best day");
    expect(bucketRank("2:past the best day")).toBe(2);
    expect(bucketRank("315:delay 60 or more")).toBe(315);
    expect(bucketRank("something older")).toBe(0);
  });
});

describe("the list", () => {
  it("groups items the way people see them, every group present and in order", () => {
    const briefing = build([{ data: busyPlan() }]);
    expect(briefing.sections.map((section) => [section.key, section.title, section.startsFolded])).toEqual([
      ["needs_you", "Needs you", false],
      ["good_to_know", "Good to know", true],
      ["in_the_news", "In the news", true],
    ]);
    // "Needs you" is the plan's one next thing, the one its hub and Home name. Nothing else.
    expect(shown(briefing.sections[0].items)).toEqual([["D1", "alert", "Find the car."]]);
    expect(briefing.sections[0].items.every((item) => item.section === "needs_you")).toBe(true);
    // Everything else is good to know, the serious ones first. A late to-do is "worth a
    // look", never "Important" (decision 4, finding D8).
    expect(shown(briefing.sections[1].items).slice(0, 4)).toEqual([
      ["D11", "caution", "Dana has not replied."],
      ["D14", "caution", "Renew the passport."],
      ["D14", "caution", "Confirm the dog sitter."],
      ["D5", "caution", "Order the groceries for Tue Mar 2."],
    ]);
    expect(all(briefing).filter((item) => item.ruleId === "D14").every((item) => item.chore === true && item.today === false)).toBe(true);
    expect(briefing.sections[1].items.slice(4).every((item) => item.severity === "info")).toBe(true);
    expect(briefing.sections[0].showFirst).toBe(7);
    expect(briefing.counts).toEqual({ open: all(briefing).length, needsYou: 1 });
    expect(briefing.asOf).toBe(NOW.toISOString());
    expect(briefing.allClear).toBeNull();
  });

  it("gives every item what a screen needs to show it", () => {
    const briefing = build([{ data: busyPlan() }]);
    for (const item of all(briefing)) {
      expect(item.headline.length).toBeGreaterThan(0);
      expect(item.headline.length).toBeLessThanOrEqual(110);
      expect(item.headline).not.toMatch(/!/);
      expect(item.planTitle).toBe("Spring in Orlando");
      expect(item.why.length).toBeGreaterThan(0);
      expect(item.explain.length).toBeGreaterThan(0);
      expect(Number.isFinite(Date.parse(item.source.asOf))).toBe(true);
      expect(item.source.name.length).toBeGreaterThan(0);
      expect(item.state).toBe("new");
      expect(item.reopened).toBe(false);
      if (item.action) expect(item.action.href).toMatch(item.action.external ? /^https:\/\// : /^\/plans\//);
      if (item.when !== null) expect(item.when).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
    const car = all(briefing).find((item) => item.ruleId === "D1");
    expect(car).toMatchObject({ why: "For Spring in Orlando", category: "deadline", confidence: "plan", action: { label: "Find a car" }, bucket: "3:at or past the last day" });
  });

  it("keeps every key stable from one read to the next, and unique", () => {
    const data = busyPlan();
    const first = all(build([{ data }])).map((item) => item.key);
    const later = all(build([{ data }], [], new Date("2027-02-26T22:00:00Z"))).map((item) => item.key);
    expect(new Set(first).size).toBe(first.length);
    expect(later).toEqual(first);
    expect(first.every((key) => key.startsWith(`${data.plan.id}:`))).toBe(true);
    // The key does not change when the value band does: only the bucket moves.
    const before = all(build([{ data }], [], new Date("2027-02-22T17:00:00Z"))).find((item) => item.ruleId === "D1");
    const after = all(build([{ data }])).find((item) => item.ruleId === "D1");
    expect(before?.key).toBe(after?.key);
    expect(before?.bucket).toBe("2:past the best day");
    expect(after?.bucket).toBe("3:at or past the last day");
  });

  it("ranks by level, then by score; ties go to the sooner time", () => {
    const items = build([{ data: busyPlan() }]).sections[0].items;
    const levels = items.map((item) => item.severity);
    expect(levels).toEqual([...levels].sort((a, b) => (a === b ? 0 : a === "alert" ? -1 : 1)));
    for (let i = 1; i < items.length; i++) {
      if (items[i - 1].severity === items[i].severity) expect(items[i - 1].score).toBeGreaterThanOrEqual(items[i].score);
    }
    // The car (about a booking) outranks the to-dos (about the plan) at the same level.
    expect(items[0].ruleId).toBe("D1");
    expect(items[0].score).toBe(100 * 1.5 * 1.2 + 15);
  });

  it("produces a list with no signals at all, and names nothing as unavailable", () => {
    const briefing = build([{ data: busyPlan() }]);
    expect(all(briefing).length).toBeGreaterThan(0);
    expect(briefing.unavailable).toEqual([]);
    expect(briefing.credits).toEqual([]);
    expect(all(briefing).some((item) => item.category === "weather" || item.category === "news")).toBe(false);
  });
});

describe("caps by surface", () => {
  it("Home: at most five, at most two of one kind, at most one note", () => {
    const briefing = build([{ data: busyPlan() }]);
    expect(briefing.home.length).toBeLessThanOrEqual(HOME_LIMIT);
    const kinds = briefing.home.map((item) => item.category);
    for (const kind of new Set(kinds)) expect(kinds.filter((k) => k === kind).length).toBeLessThanOrEqual(2);
    expect(briefing.home.filter((item) => item.severity === "info").length).toBeLessThanOrEqual(1);
    // "Important" items come first.
    expect(briefing.home[0].severity).toBe("alert");
    expect(shown(briefing.home).slice(0, 3)).toEqual([
      ["D1", "alert", "Find the car."],
      ["D11", "caution", "Dana has not replied."],
      ["D14", "caution", "Renew the passport."],
    ]);
  });

  it("Home: at most three from one plan when several plans have something to say", () => {
    const one = busyPlan("First trip", "plan-first");
    const two = busyPlan("Second trip", "plan-second");
    const briefing = build([{ data: one }, { data: two }]);
    // Two of one kind at most, across both plans: the two cars, then the two sets of replies.
    expect(shown(briefing.home).map((row) => row[0])).toEqual(["D1", "D1", "D11", "D11"]);
    expect(briefing.home.length).toBeLessThanOrEqual(HOME_LIMIT);
    const perPlan = briefing.home.reduce<Record<string, number>>((count, item) => ({ ...count, [item.planId]: (count[item.planId] ?? 0) + 1 }), {});
    expect(Object.values(perPlan).every((n) => n <= 3)).toBe(true);
    expect(Object.keys(perPlan).sort()).toEqual(["plan-first", "plan-second"]);
    // Each plan still has its own full list.
    expect(briefing.plans.map((plan) => [plan.planId, plan.planTitle, plan.items.length > 0])).toEqual([
      ["plan-first", "First trip", true],
      ["plan-second", "Second trip", true],
    ]);
  });

  it("a plan's hub shows its own top three", () => {
    const briefing = build([{ data: busyPlan() }, { data: quietPlan() }]);
    const hub = briefing.plans[0];
    expect(hub.top).toHaveLength(PLAN_HUB_LIMIT);
    expect(hub.top.every((item) => item.planId === hub.planId)).toBe(true);
    expect(hub.top).toEqual(hub.items.slice(0, 3));
    expect(hub.allClear).toBeNull();
    // The quiet plan has only its next thing: that is what needs her there, so it is not "All clear".
    expect(shown(briefing.plans[1].items)).toEqual([["D0", "info", "Add the main moments to the schedule."]]);
    expect(briefing.plans[1]).toMatchObject({ todayLine: null, allClear: null });
    // A plan with nothing left at all says so, and what it will look at next.
    expect(build([{ data: settledPlan() }]).plans[0]).toMatchObject({ items: [], top: [], todayLine: null, allClear: { headline: "All clear", detail: "Nothing needs you right now." } });
  });

  it("the single most pressing item is offered once a plan is under way or a day off", () => {
    expect(build([{ data: busyPlan() }]).mostUrgent).toBeNull(); // four days out
    const dayBefore = build([{ data: busyPlan() }], [], new Date("2027-03-01T17:00:00Z"));
    expect(dayBefore.mostUrgent?.severity).toBe("alert");
    expect(dayBefore.mostUrgent).toEqual(dayBefore.home[0]);
  });

  it("holds at most three headlines, and keeps ordinary ones off Home", () => {
    const stories: NewsItem[] = ["Strike grounds flights at Orlando airport", "Wildfire closes roads near Orlando", "Flooding shuts Orlando theme parks", "Hurricane watch issued for Orlando coast"].map((headline, i) => ({
      headline,
      publisher: "BBC News",
      link: `https://www.bbc.co.uk/news/${i}`,
      publishedAt: new Date(NOW.getTime() - (i + 1) * 3_600_000).toISOString(),
      sourceId: "bbc-news",
      kind: "general",
    }));
    const briefing = build([{ data: busyPlan(), signals: { news: answered({ items: stories, sources: [] }, NOW) } }]);
    const news = briefing.sections[2].items;
    expect(news).toHaveLength(NEWS_LIMIT);
    expect(news.every((item) => item.category === "news" && item.section === "in_the_news" && !item.showOnHome)).toBe(true);
    expect(briefing.home.some((item) => item.category === "news")).toBe(false);
    expect(briefing.plans[0].top.some((item) => item.category === "news")).toBe(false);
  });
});

describe("what the person did with an item", () => {
  it("a dismissed item stays away while it is no worse than it was", () => {
    const data = busyPlan();
    const earlier = build([{ data }], [], new Date("2027-02-21T17:00:00Z"));
    const replies = all(earlier).find((item) => item.ruleId === "D11")!;
    const mark: BriefingStateInput = { itemKey: replies.key, state: "dismissed", bucket: replies.bucket };
    const after = build([{ data }], [mark], new Date("2027-02-22T17:00:00Z"));
    expect(all(after).some((item) => item.key === replies.key)).toBe(false);
    expect(after.home.some((item) => item.key === replies.key)).toBe(false);
    expect(after.plans[0].items.some((item) => item.key === replies.key)).toBe(false);
    expect(after.putAway.map((item) => [item.key, item.state])).toEqual([[replies.key, "dismissed"]]);
  });

  it("comes back when its band gets worse, marked as back again", () => {
    const data = busyPlan();
    // Feb 18: replies are due in two days (a note, band 1). Dismissed then.
    const replies = all(build([{ data }], [], new Date("2027-02-18T17:00:00Z"))).find((item) => item.ruleId === "D11")!;
    expect(replies.bucket).toBe("1:the best day is within a week");
    const mark: BriefingStateInput = { itemKey: replies.key, state: "dismissed", bucket: replies.bucket };
    // Still band 1 the next day: stays away.
    expect(all(build([{ data }], [mark], new Date("2027-02-19T22:00:00Z"))).some((item) => item.key === replies.key)).toBe(false);
    // Feb 21: the reply deadline has passed: band 2. It is back.
    const back = all(build([{ data }], [mark], new Date("2027-02-21T17:00:00Z"))).find((item) => item.key === replies.key);
    expect(back).toMatchObject({ severity: "caution", reopened: true, state: "new", bucket: "2:past the best day" });
  });

  it("an improvement is silent: an item put away at a worse band does not return at a better one", () => {
    const data = busyPlan();
    const task = all(build([{ data }])).find((item) => item.headline === "Renew the passport.")!;
    const mark: BriefingStateInput = { itemKey: task.key, state: "dismissed", bucket: "5:something worse" };
    const briefing = build([{ data }], [mark]);
    expect(all(briefing).some((item) => item.key === task.key)).toBe(false);
    expect(briefing.putAway.find((item) => item.key === task.key)?.state).toBe("dismissed");
  });

  it("the plan's next thing cannot be put away: it needs her until it is done", () => {
    const data = busyPlan();
    const car = build([{ data }]).sections[0].items[0];
    expect(car).toMatchObject({ ruleId: "D1", headline: "Find the car.", section: "needs_you" });
    for (const state of ["dismissed", "done"] as const) {
      const briefing = build([{ data }], [{ itemKey: car.key, state, bucket: car.bucket }]);
      // Home's sentence and the tab's badge still count it, so this list still shows it.
      expect(shown(briefing.sections[0].items)).toEqual([["D1", "alert", "Find the car."]]);
      expect(briefing.counts.needsYou).toBe(1);
      expect(briefing.putAway).toEqual([]);
      expect(briefing.allClear).toBeNull();
    }
    // Once the car is booked, the next thing is another one.
    const booked = { ...data, bookings: data.bookings.map((booking) => (booking.kind === "car" ? { ...booking, status: "booked" as const } : booking)) };
    expect(build([{ data: booked }]).sections[0].items.map((item) => item.headline)).toEqual(["Dana has not replied."]);
  });

  it("'done' works the same way, and is kept apart from 'dismissed'", () => {
    const data = busyPlan();
    const task = all(build([{ data }])).find((item) => item.headline === "Renew the passport.")!;
    const briefing = build([{ data }], [{ itemKey: task.key, state: "done", bucket: task.bucket }]);
    expect(all(briefing).some((item) => item.key === task.key)).toBe(false);
    expect(briefing.putAway).toHaveLength(1);
    expect(briefing.putAway[0]).toMatchObject({ key: task.key, state: "done" });
    expect(briefing.counts.open).toBe(build([{ data }]).counts.open - 1);
    expect(briefing.counts.needsYou).toBe(1);
  });

  it("a mark for an item that no longer exists does nothing", () => {
    const briefing = build([{ data: busyPlan() }], [{ itemKey: "gone:left:car:x", state: "dismissed", bucket: "3:x" }]);
    expect(briefing.putAway).toEqual([]);
    expect(briefing.counts).toEqual(build([{ data: busyPlan() }]).counts);
  });
});

describe("muting a kind for a plan", () => {
  it("leaves that kind out for that plan only", () => {
    const one = busyPlan("First trip", "plan-first");
    const two = busyPlan("Second trip", "plan-second");
    const mute: BriefingStateInput = { itemKey: muteKey("plan-first", "deadline"), state: "dismissed", bucket: "mute" };
    const briefing = build([{ data: one }, { data: two }], [mute]);
    const first = briefing.plans[0].items;
    // The plan's next thing stays whatever is muted: it is what needs her.
    expect(first.filter((item) => item.category === "deadline").map((item) => [item.section, item.headline])).toEqual([["needs_you", "Find the car."]]);
    expect(first.some((item) => item.category === "people")).toBe(true);
    expect(briefing.plans[1].items.some((item) => item.category === "deadline")).toBe(true);
    // A muted item is simply gone: it is not in the put-away list either.
    expect(briefing.putAway).toEqual([]);
  });

  it("never mutes an important item from an official source", () => {
    const data = busyPlan();
    const alert: WeatherAlert = { id: "a", event: "Hurricane Warning", severity: "extreme", urgency: "immediate", certainty: "likely", headline: null, area: "Orange", startsAt: "2027-02-26T10:00:00.000Z", endsAt: "2027-03-03T10:00:00.000Z", description: null, instruction: null, sender: null, isUpdate: false };
    const watch: WeatherAlert = { ...alert, id: "b", event: "Flood Watch", severity: "moderate", urgency: "future" };
    const signals: PlanSignals = { weatherAlerts: [{ key: "orlando", label: "Orlando", role: "destination", airport: null, tz: ET, dates: { from: "2027-03-02", to: "2027-03-06" }, result: answered({ coverage: "covered", alerts: [alert, watch] }, NOW) }] };
    const mute: BriefingStateInput = { itemKey: muteKey(data.plan.id, "weather"), state: "dismissed", bucket: "mute" };
    const weather = all(build([{ data, signals }], [mute])).filter((item) => item.category === "weather");
    expect(weather.map((item) => [item.severity, item.headline])).toEqual([["alert", "Hurricane Warning in Orlando until 5:00 AM Wed Mar 3 (NWS)."]]);
    // Without the mute, the watch is there as well.
    expect(all(build([{ data, signals }])).filter((item) => item.category === "weather")).toHaveLength(2);
  });

  it("stores a mute under a key no item can have", () => {
    expect(muteKey("plan1", "weather")).toBe("mute:plan1:weather");
    expect(parseMuteKey("mute:plan1:weather")).toEqual({ planId: "plan1", category: "weather" });
    expect(parseMuteKey("mute:plan1:nonsense")).toBeNull();
    expect(parseMuteKey("plan1:left:car:x")).toBeNull();
  });
});

describe("one item per fact", () => {
  it("an official alert takes the place of the forecast heads-up for the same weather", () => {
    const data = busyPlan();
    const dates = { from: "2027-03-02", to: "2027-03-06" };
    const forecast = forecastFor({ key: "orlando", label: "Orlando", tz: ET, dates }, [forecastDay("2027-03-02", { snowfall: 6, code: 75 }), forecastDay("2027-03-03")], NOW);
    const alert: WeatherAlert = { id: "a", event: "Winter Storm Warning", severity: "severe", urgency: "expected", certainty: "likely", headline: null, area: "Orange", startsAt: "2027-03-02T05:00:00.000Z", endsAt: "2027-03-03T05:00:00.000Z", description: null, instruction: null, sender: null, isUpdate: false };
    const alerts: PlanSignals["weatherAlerts"] = [{ key: "orlando", label: "Orlando", role: "destination", airport: null, tz: ET, dates, result: answered({ coverage: "covered", alerts: [alert] }, NOW) }];
    const both = all(build([{ data, signals: { forecasts: [forecast], weatherAlerts: alerts } }])).filter((item) => item.category === "weather" && item.ruleId !== "W7");
    expect(both.map((item) => item.ruleId)).toEqual(["W6"]);
    // With no official alert, the forecast speaks for itself.
    const alone = all(build([{ data, signals: { forecasts: [forecast] } }])).filter((item) => item.category === "weather" && item.ruleId !== "W7");
    expect(alone.map((item) => [item.ruleId, item.headline])).toEqual([["W5", "Forecast: heavy snow in Orlando on Tue Mar 2, the day you arrive (6 in)."]]);
  });
});

describe("all clear", () => {
  it("is one calm line with what will be looked at next", () => {
    const briefing = build([{ data: settledPlan() }]);
    expect(all(briefing)).toEqual([]);
    expect(briefing.home).toEqual([]);
    expect(briefing.allClear).toEqual({
      headline: "All clear",
      detail: "Nothing needs you right now.",
      next: { text: "Next look: holidays and closures where you are going, on Sun Jul 11.", on: "2027-07-11", planId: expect.any(String) },
    });
  });

  it("with no plans, says what Heads up is for", () => {
    const briefing = build([]);
    expect(briefing.allClear).toEqual({ headline: "All clear", detail: "Heads up watches weather, airports, holidays and deadlines for your plans. Make a plan to switch it on.", next: null });
    expect(briefing.plans).toEqual([]);
    expect(briefing.home).toEqual([]);
    expect(briefing.mostUrgent).toBeNull();
  });

  it("with plans that have no dates yet, says when it starts watching", () => {
    const draft = settledPlan({ title: "Someday", startDate: null, endDate: null });
    const briefing = build([{ data: draft }]);
    expect(briefing.allClear).toEqual({ headline: "All clear", detail: "Heads up starts watching once a plan has dates.", next: null });
    expect(briefing.plans[0]).toMatchObject({ items: [], allClear: { detail: "Heads up starts watching once a plan has dates." } });
    // One plan with dates is enough for the ordinary line.
    expect(build([{ data: draft }, { data: settledPlan() }]).allClear?.detail).toBe("Nothing needs you right now.");
    // A plan without dates that still has a next thing is not all clear: Home names that thing.
    const open = build([{ data: makePlanData({ plan: makePlan({ title: "Someday", destination: ORLANDO }) }) }]);
    expect(open.allClear).toBeNull();
    expect(shown(open.sections[0].items)).toEqual([["D0", "info", "Add the main moments to the schedule."]]);
  });

  it("is still set when there are only notes, and not when something needs the person", () => {
    const notes = build([{ data: settledPlan({ title: "Christmas at the lake", startDate: "2026-12-19", endDate: "2026-12-27" }) }], [], new Date("2026-12-01T17:00:00Z"));
    // The Christmas closure, and the one severe road day of the stay.
    expect(notes.sections[1].items.map((item) => item.ruleId)).toEqual(["H6", "H2"]);
    expect(notes.sections[0].items).toEqual([]);
    expect(notes.allClear?.detail).toBe("Nothing needs you right now.");
    expect(build([{ data: busyPlan() }]).allClear).toBeNull();
  });

  it("leaves archived plans out altogether", () => {
    const data = busyPlan();
    const briefing = build([{ data: { ...data, plan: { ...data.plan, archivedAt: NOW } } }]);
    expect(briefing.plans).toEqual([]);
    expect(all(briefing)).toEqual([]);
  });
});

describe("sources that could not answer", () => {
  it("are named, and nothing is said in their place", () => {
    const data = busyPlan();
    const flights = makeBooking(data.plan.id, "flight", { segments: [seg("AS 1", "SEA", "2027-02-27T06:00", "MCO", "2027-02-27T14:30")] }, { personIds: [data.people[0].id] });
    const dates = { from: "2027-03-02", to: "2027-03-06" };
    const signals: PlanSignals = {
      forecasts: [{ key: "orlando", label: "Orlando", role: "destination", airport: null, tz: ET, dates, result: unanswered() }],
      weatherAlerts: [{ key: "orlando", label: "Orlando", role: "destination", airport: null, tz: ET, dates, result: unanswered() }],
      airportStatus: unanswered(),
      advisories: [{ countryCode: "PT", result: unanswered() }],
      holidays: [{ countryCode: "PT", result: unanswered() }],
      news: unanswered(),
      typicalWeather: unanswered("rate_limited"),
    };
    const briefing = build([{ data: { ...data, bookings: [...data.bookings, flights] }, signals }]);
    expect(briefing.unavailable).toEqual(["The weather forecast", "Weather alerts", "Airport status", "Travel advisories", "Public holidays", "News"]);
    const text = all(briefing).map((item) => `${item.headline} ${item.detail ?? ""}`).join("\n");
    expect(text).not.toMatch(/no (FAA )?delays|no alerts|no rain|no advisor/i);
    // The one thing said about the airports is that their status is unknown.
    expect(all(briefing).filter((item) => item.category === "airport" && item.confidence === "official").map((item) => item.ruleId)).toEqual(["A7"]);
    // The plan's own deadlines are all still there.
    expect(all(briefing).map((item) => item.headline)).toEqual(expect.arrayContaining(["Find the car.", "Renew the passport.", "Confirm the dog sitter.", "Dana has not replied.", "Order the groceries for Tue Mar 2."]));
    expect(briefing.counts.needsYou).toBe(1);
  });

  it("a place the forecast cannot be asked about is not an outage", () => {
    const signals: PlanSignals = { forecasts: [{ key: "x", label: "Orlando", role: "destination", airport: null, tz: ET, dates: { from: "2027-03-02", to: "2027-03-06" }, result: unanswered("invalid_input") }] };
    expect(build([{ data: busyPlan(), signals }]).unavailable).toEqual([]);
  });

  it("lists the credit a weather source asks for whenever its numbers are shown", () => {
    const dates = { from: "2027-03-02", to: "2027-03-06" };
    const forecast = forecastFor({ key: "orlando", label: "Orlando", tz: ET, dates }, [forecastDay("2027-03-02", { high: 99 })], NOW);
    const briefing = build([{ data: busyPlan(), signals: { forecasts: [forecast] } }]);
    expect(briefing.credits).toEqual([{ text: "Weather data by Open-Meteo.com", url: "https://open-meteo.com/" }]);
  });
});

describe("today's weather during the plan", () => {
  it("comes with the plan, not in the list", () => {
    const data = busyPlan();
    const during = new Date("2027-03-03T15:00:00Z");
    const forecast = forecastFor({ key: "orlando", label: "Orlando", tz: ET, dates: { from: "2027-03-03", to: "2027-03-06" } }, [forecastDay("2027-03-03", { high: 78, low: 61, code: 3 })], during);
    const briefing = build([{ data, signals: { forecasts: [forecast] } }], [], during);
    expect(briefing.plans[0].todayLine?.text).toBe("Today in Orlando: 78° / 61°, cloudy.");
    expect(all(briefing).some((item) => item.headline.startsWith("Today in"))).toBe(false);
    expect(briefing.credits).toEqual([{ text: "Weather data by Open-Meteo.com", url: "https://open-meteo.com/" }]);
  });
});

describe("on the day she flies (decision 4, finding D8)", () => {
  // The busy plan on its first morning, with her flight leaving Seattle at 10 AM and the FAA holding flights there.
  const travelDay = new Date("2027-03-02T14:00:00Z");
  const flying = (): PlanData => {
    const data = busyPlan();
    const lydia = data.people.find((person) => person.role === "organizer")!;
    const flight = makeBooking(
      data.plan.id,
      "flight",
      { tripType: "round_trip", segments: [seg("AS 1054", "SEA", "2027-03-02T10:00", "MCO", "2027-03-02T18:30"), seg("AS 1055", "MCO", "2027-03-06T10:30", "SEA", "2027-03-06T13:45")] },
      { id: `${data.plan.id}-flight`, personIds: [lydia.id], confirmationCode: "ABC123" },
    );
    return { ...data, bookings: [...data.bookings, flight] };
  };
  const held: AirportStatusSignal = {
    feedUpdatedAt: travelDay.toISOString(),
    airports: [{ state: "events", airport: "SEA", name: null, events: [{ kind: "ground_delay", description: "Flights heading here are being delayed.", reason: "low clouds", startsAt: null, endsAt: null, endsAtLocalText: null, delay: { minMinutes: 30, maxMinutes: 45, averageMinutes: 38, trend: null }, extensionLikelihood: null, updatedAt: null }] }],
  };

  it("what touches today's flight stands above every chore, in the list, on Home and on the trip", () => {
    const briefing = build([{ data: flying(), signals: { airportStatus: answered(held, travelDay) } }], [], travelDay);
    const goodToKnow = briefing.sections[1].items;
    const airport = goodToKnow.find((item) => item.category === "airport");
    expect(airport, "an airport note").toBeDefined();
    expect(airport).toMatchObject({ today: true, chore: false });
    // First in "Good to know", whatever level the chores below it carry.
    expect(goodToKnow[0].key).toBe(airport!.key);
    const chores = goodToKnow.filter((item) => item.chore);
    expect(chores.length).toBeGreaterThan(0);
    expect(chores.every((item) => item.today === false)).toBe(true);
    expect(goodToKnow.findIndex((item) => item.chore)).toBeGreaterThan(goodToKnow.findIndex((item) => item.today));
    // No to-do is "Important".
    expect(all(briefing).filter((item) => item.ruleId === "D14").map((item) => item.severity)).toEqual(["caution", "caution"]);
    // Home's rows and the trip's own rows lead with it too, and it is the one above "Now".
    expect(briefing.home[0].key).toBe(airport!.key);
    expect(briefing.plans[0].top[0].key).toBe(airport!.key);
    expect(briefing.mostUrgent?.key).toBe(airport!.key);
  });

  it("the same notes four days out are not 'today'", () => {
    const briefing = build([{ data: flying(), signals: { airportStatus: answered(held, NOW) } }]);
    expect(all(briefing).some((item) => item.today)).toBe(false);
  });
});

describe("a note from outside is never buried under the bookings still to make (finding P19)", () => {
  const dates = { from: "2027-03-02", to: "2027-03-06" };
  const watch: WeatherAlert = { id: "w", event: "High Wind Watch", severity: "severe", urgency: "future", certainty: "possible", headline: null, area: "Orange", startsAt: "2027-02-26T12:00:00.000Z", endsAt: "2027-03-02T21:00:00.000Z", description: null, instruction: "Fasten loose objects or shelter them in a safe place.", sender: null, isUpdate: false };
  const alerts: PlanSignals["weatherAlerts"] = [{ key: "orlando", label: "Orlando", role: "destination", airport: null, tz: ET, dates, result: answered({ coverage: "covered", alerts: [watch] }, NOW) }];

  it("an official alert in force where she goes in four days is about today: first in the list, on Home and on the trip", () => {
    const briefing = build([{ data: busyPlan(), signals: { weatherAlerts: alerts } }]);
    const alert = all(briefing).find((item) => item.ruleId === "W6");
    expect(alert, "the wind watch").toBeDefined();
    expect(alert).toMatchObject({ today: true, chore: false, section: "good_to_know", confidence: "official" });
    expect(alert!.headline).toMatch(/^High Wind Watch in Orlando until /);
    // Above every chore, whatever level the chores carry.
    expect(briefing.sections[1].items[0].key).toBe(alert!.key);
    expect(briefing.home[0].key).toBe(alert!.key);
    expect(briefing.plans[0].top.map((item) => item.key)).toContain(alert!.key);
    expect(briefing.plans[0].top).toHaveLength(PLAN_HUB_LIMIT);
    // She has not left: nothing is "the one above Now".
    expect(briefing.mostUrgent).toBeNull();
  });

  it("an alert that is only worth knowing (over before she is there) is not 'today'", () => {
    // Two days out, and due to end the night before she arrives.
    const twoDaysOut = new Date("2027-02-28T17:00:00Z");
    const early: WeatherAlert = { ...watch, startsAt: "2027-02-28T12:00:00.000Z", endsAt: "2027-03-01T08:00:00.000Z" };
    const briefing = build([{ data: busyPlan(), signals: { weatherAlerts: [{ ...alerts![0], result: answered({ coverage: "covered", alerts: [early] }, twoDaysOut) }] } }], [], twoDaysOut);
    const alert = all(briefing).find((item) => item.ruleId === "W6");
    expect(alert).toMatchObject({ severity: "info", today: false });
  });

  it("a forecast that is not about today still takes one of the trip's three rows and one of Home's", () => {
    const forecast = forecastFor({ key: "orlando", label: "Orlando", tz: ET, dates }, [forecastDay("2027-03-02", { snowfall: 6, code: 75 }), forecastDay("2027-03-03")], NOW);
    const without = build([{ data: busyPlan() }]);
    const briefing = build([{ data: busyPlan(), signals: { forecasts: [forecast] } }]);
    const snow = all(briefing).find((item) => item.ruleId === "W5");
    expect(snow).toMatchObject({ today: false, confidence: "forecast" });
    // By rank alone the three rows are all chores; the forecast takes the last of them.
    expect(without.plans[0].top.map((item) => item.chore || item.section === "needs_you")).toEqual([true, true, true]);
    expect(briefing.plans[0].top).toHaveLength(PLAN_HUB_LIMIT);
    expect(briefing.plans[0].top.map((item) => item.key)).toContain(snow!.key);
    expect(briefing.home.map((item) => item.key)).toContain(snow!.key);
    expect(briefing.home.length).toBeLessThanOrEqual(HOME_LIMIT);
    // The plan's next thing never gives up its place.
    const next = briefing.sections[0].items[0];
    expect(briefing.plans[0].top.map((item) => item.key)).toContain(next.key);
  });

  it("a holiday in the calendar and an early outlook are not what this is for", () => {
    expect(withOneFromOutside([], [], 3)).toEqual([]);
    const briefing = build([{ data: quietPlan() }]);
    // Nothing from outside that belongs on Home: the lists are as rank made them.
    expect(briefing.home.every((item) => item.confidence !== "official" && item.confidence !== "forecast")).toBe(true);
  });
});

describe("what was read, for the honest line at the foot (decision 15, findings P6 and P9)", () => {
  const story = (headline: string): NewsItem => ({ headline, publisher: "BBC News", link: "https://www.bbc.co.uk/news/1", publishedAt: new Date(NOW.getTime() - 3_600_000).toISOString(), sourceId: "bbc-news", kind: "general" });
  const sources = [
    { id: "bbc-news", name: "BBC News", ok: true, fetchedAt: NOW, stale: false },
    { id: "skift", name: "Skift", ok: true, fetchedAt: NOW, stale: false },
    { id: "cdc-travel-notices", name: "CDC Travelers' Health", ok: false, fetchedAt: null, stale: false },
  ];
  const readAt = new Date(NOW.getTime() - 20 * 60_000);

  it("says which publishers answered, when, for which places, and how many headlines were found", () => {
    const none = build([{ data: busyPlan(), signals: { news: answered({ items: [story("Cup final goes to penalties")], sources }, readAt) } }]);
    expect(none.read).toEqual({
      headlines: { publishers: ["BBC News", "Skift"], at: readAt.toISOString(), found: 0, places: ["Orlando"] },
      watchingNews: true,
      airports: { state: "no_flights" },
    });
    const one = build([{ data: busyPlan(), signals: { news: answered({ items: [story("Strike grounds flights at Orlando airport")], sources }, readAt) } }]);
    expect(one.read?.headlines).toMatchObject({ found: 1 });
  });

  it("says nothing about headlines that were not read: too far out, or the news did not answer", () => {
    expect(build([{ data: quietPlan() }]).read).toEqual({ headlines: null, watchingNews: false, airports: { state: "no_flights" } });
    const down = build([{ data: busyPlan(), signals: { news: unanswered() } }]);
    expect(down.read).toMatchObject({ headlines: null, watchingNews: true });
    expect(down.unavailable).toContain("News");
    expect(build([]).read).toEqual({ headlines: null, watchingNews: false, airports: { state: "no_flights" } });
  });

  it("says whether the FAA was asked: not without a flight, later with one saved, now with one inside a day", () => {
    const data = busyPlan();
    const lydia = data.people.find((person) => person.role === "organizer")!;
    const flight = makeBooking(data.plan.id, "flight", { tripType: "one_way", segments: [seg("AS 1054", "SEA", "2027-03-02T10:00", "MCO", "2027-03-02T18:30")] }, { id: `${data.plan.id}-flight`, personIds: [lydia.id], confirmationCode: "ABC123" });
    const flying = { ...data, bookings: [...data.bookings, flight] };
    expect(build([{ data: flying }]).read?.airports).toEqual({ state: "later" });
    const travelDay = new Date("2027-03-02T14:00:00Z");
    const quiet: AirportStatusSignal = { feedUpdatedAt: travelDay.toISOString(), airports: [] };
    const asked = build([{ data: flying, signals: { airportStatus: answered(quiet, travelDay) } }], [], travelDay);
    expect(asked.read?.airports).toEqual({ state: "now", codes: ["SEA", "MCO"], at: travelDay.toISOString() });
    // Asked, and no answer: still "now", with no time to give.
    const silent = build([{ data: flying, signals: { airportStatus: unanswered() } }], [], travelDay);
    expect(silent.read?.airports).toEqual({ state: "now", codes: ["SEA", "MCO"], at: null });
  });
});

describe("a headline is never cut in the middle of a sentence (finding F52)", () => {
  it("keeps a short one as it is", () => {
    expect(splitHeadline("Find the minivan.", "Book by Dec 5.")).toEqual({ headline: "Find the minivan.", detail: "Book by Dec 5." });
    expect(splitHeadline("  Find   the minivan. ", null)).toEqual({ headline: "Find the minivan.", detail: null });
  });

  it("moves whole sentences down into the detail when the words run long", () => {
    const long = "Flights into Denver are being held about 16 minutes before take-off because of low clouds (FAA). That touches UA 1722, which lands at Denver at 4:00 PM for your connection.";
    const split = splitHeadline(long, "Checked 5:30 AM.");
    expect(split.headline).toBe("Flights into Denver are being held about 16 minutes before take-off because of low clouds (FAA).");
    expect(split.detail).toBe("That touches UA 1722, which lands at Denver at 4:00 PM for your connection. Checked 5:30 AM.");
    expect(`${split.headline} ${split.detail}`).not.toContain("…");
  });

  it("keeps one long sentence whole, because a card wraps", () => {
    const one = "Free cancellation for the Lakeside house on the far side of the lake with the long name ends Tue Feb 16 at 4:00 PM for everyone staying there.";
    expect(one.length).toBeGreaterThan(110);
    expect(splitHeadline(one, null)).toEqual({ headline: one, detail: null });
  });

  it("no item in a busy list ends in an ellipsis", () => {
    for (const item of all(build([{ data: busyPlan() }]))) {
      expect(item.headline, item.headline).not.toMatch(/…$/);
      expect(item.headline, item.headline).toMatch(/[.?]$/);
    }
  });
});

// A plan's real data, read as stars: its things (from the readiness output) and its people.

import { describe, expect, it } from "vitest";
import { computeReadiness, toolStates, type Readiness, type ThingLeft, type ToolState } from "@/lib/readiness";
import { hartleyConfig, hartleyExample } from "@/lib/readiness/hartley-example";
import { constellationList, describeConstellation, starCaption } from "./describe";
import { figure } from "./figure";
import { layoutConstellation } from "./layout";
import { allLit, planPeopleStars, planThingStars, slotMagnitude } from "./plan-stars";
import { PRESETS } from "./presets";
import { seedFromId } from "./rng";

const example = hartleyExample("2026-11-26");
const config = hartleyConfig("2026-11-26");
const readiness = computeReadiness(example.data, config, example.now);
const tools = toolStates(example.data, config, example.now);
const seed = seedFromId(example.data.plan.id);

describe("a plan's things as stars (the Hartley family Christmas, 23 days out)", () => {
  const { stars, slots, lit, left, next } = planThingStars({ seed, readiness, tools });

  it("has one star for each tool the plan uses, in the tools' own order, and none for Money", () => {
    expect(stars.slice(0, 9).map((s) => s.name)).toEqual(["Flights", "Stay", "Car", "Rides", "Food", "Send ahead", "Who's coming", "Schedule", "Share page"]);
    expect(stars.some((s) => s.id === "money")).toBe(false);
    expect(slots).toEqual(stars.map((s) => s.id));
  });

  it("lights a tool's star exactly when its tile would show a tick", () => {
    for (const tool of tools) {
      const star = stars.find((s) => s.id === tool.tool);
      if (tool.tool === "money") continue;
      expect(star, tool.tool).toBeDefined();
      expect(star!.state === "lit", `${tool.label}: ${tool.state}`).toBe(tool.tone === "done");
    }
    expect(stars.filter((s) => s.state === "lit").map((s) => s.name)).toEqual(["Flights", "Stay", "Share page"]);
  });

  it("rings exactly one star: the plan's next action", () => {
    expect(readiness.nextAction?.key).toBe("car:hartley_car");
    expect(stars.filter((s) => s.state === "next")).toHaveLength(1);
    expect(next?.name).toBe("Car");
    expect(next?.href).toBe("/plans/hartley/car");
    expect(next?.thing?.sentence).toBe("Find the minivan.");
  });

  it("gives each to-do that is left a small star of its own, named by its sentence", () => {
    const todos = stars.filter((s) => s.tool === "task");
    expect(todos.map((s) => s.name).sort()).toEqual(["Arrange airport pickups", "Confirm who cooks what", "Hold the mail"]);
    for (const todo of todos) {
      expect(todo.state).toBe("hollow");
      expect(todo.href).toBe("/plans/hartley");
    }
  });

  it("counts what is lit and what is left, and every thing readiness lists is a hollow star", () => {
    expect(lit).toBe(3);
    expect(left).toBe(stars.length - 3);
    const hollowThings = stars.filter((s) => s.state !== "lit").map((s) => s.thing?.key);
    for (const thing of readiness.thingsLeft) expect(hollowThings, thing.key).toContain(thing.key);
  });

  it("makes the first slot the brightest, and gives every slot a size that belongs to the slot", () => {
    expect(stars[0].mag).toBe(1);
    stars.forEach((s, slot) => expect(s.mag).toBe(slotMagnitude(seed, slot)));
    expect(stars.filter((s) => s.mag === 1)).toHaveLength(1);
  });

  it("draws: the layout takes these stars as they are", () => {
    const home = layoutConstellation({ width: 330, height: 188, seed, stars, ...PRESETS.home.options });
    expect(home.names.filter((n) => n.pill).map((n) => n.text)).toEqual(["Car · needs you"]);
    expect(home.links.map((l) => l.href)).toEqual(["/plans/hartley/car"]);
    const cover = layoutConstellation({ width: 390, height: 228, seed, stars, ...PRESETS.cover.options });
    expect(cover.report.worst).toBeLessThan(300);
    for (const link of cover.links) expect(stars[link.star].state).not.toBe("lit");
  });

  it("says the same thing in words", () => {
    expect(describeConstellation(stars, { subject: "The trip as a constellation" })).toBe(
      "The trip as a constellation. Three stars are lit: Flights, Stay and Share page. Nine are still dark: Car, Rides, Food, Send ahead, Who's coming, Schedule, Confirm who cooks what, Hold the mail and Arrange airport pickups.",
    );
    expect(constellationList(stars).find((item) => item.name === "Car")).toMatchObject({ words: "needs you", href: "/plans/hartley/car" });
    expect(starCaption(stars)).toBe("Three stars lit. Nine to go.");
    expect(starCaption(stars, { explain: true })).toBe("Each thing you book lights a star.");
    expect(starCaption(allLit(stars))).toBe("Every star is lit.");
  });
});

describe("the rules for things, on made-up plans", () => {
  const tool = (key: ToolState["tool"], tone: ToolState["tone"], label: string = key): ToolState => ({ tool: key, label, state: "", note: null, tone, href: `/plans/p/${key}` });
  const thing = (key: string, kind: ThingLeft["kind"], sentence: string, waiting = false): ThingLeft => ({
    key,
    kind,
    component: "meals",
    sentence,
    detail: null,
    actionLabel: "Do it",
    target: { tool: kind === "task" ? "hub" : kind, href: kind === "task" ? "/plans/p" : `/plans/p/${kind}` },
    dueBy: null,
    urgency: 1,
    waiting,
    gain: 1,
  });
  const things = (list: ThingLeft[]): Pick<Readiness, "thingsLeft" | "nextAction"> => ({ thingsLeft: list, nextAction: list.find((t) => !t.waiting) ?? null });

  it("a tool marked not needed, or not in use, has no star", () => {
    const { stars } = planThingStars({ seed: 1, readiness: things([]), tools: [tool("flights", "done"), tool("car", "off"), tool("stay", "done"), tool("money", "underway")] });
    expect(stars.map((s) => s.id)).toEqual(["flights", "stay"]);
  });

  it("a tool with several things left: its own star stands for the first, each further one gets its own", () => {
    const left = [thing("food:a", "food", "Order dinner for arrival night."), thing("food:b", "food", "Order groceries.")];
    const { stars, left: count } = planThingStars({ seed: 1, readiness: things(left), tools: [tool("flights", "done", "Flights"), tool("food", "needs_you", "Food")], names: { "food:b": "Groceries" } });
    expect(stars.map((s) => [s.id, s.name, s.state])).toEqual([
      ["flights", "Flights", "lit"],
      ["food", "Food", "next"],
      ["food:b", "Groceries", "hollow"],
    ]);
    expect(count).toBe(2);
  });

  it("with the plan's slots remembered, the tool's star comes on when its own thing is settled and the further one stays hollow", () => {
    // the day before: two things left for Food, so "food:b" was given a slot of its own
    const before = planThingStars({ seed: 1, readiness: things([thing("food:a", "food", "Order dinner."), thing("food:b", "food", "Order groceries.")]), tools: [tool("flights", "done"), tool("food", "needs_you", "Food")] });
    expect(before.slots).toEqual(["flights", "food", "food:b"]);
    // today: dinner is ordered; the groceries wait for their window to open
    const after = planThingStars({ seed: 1, slots: before.slots, readiness: things([thing("food:b", "food", "Order groceries.", true)]), tools: [tool("flights", "done"), tool("food", "waiting", "Food")], names: { "food:b": "Groceries" } });
    expect(after.stars.map((s) => [s.id, s.state])).toEqual([
      ["flights", "lit"],
      ["food", "lit"],
      ["food:b", "hollow"],
    ]);
    // nothing needs her (the one thing left is waiting), so nothing is ringed
    expect(after.next).toBeNull();
  });

  it("with slots remembered, a star keeps its slot for good: one with nothing behind it is a faint point, a new one joins at the end", () => {
    const slots = ["flights", "car", "task:old", "stay"];
    const { stars } = planThingStars({ seed: 1, slots, readiness: things([thing("task:new", "task", "Hold the mail.")]), tools: [tool("flights", "done"), tool("stay", "done"), tool("car", "off"), tool("rides", "underway")] });
    expect(stars.map((s) => [s.id, s.state])).toEqual([
      ["flights", "lit"],
      ["car", "gone"],
      ["task:old", "gone"],
      ["stay", "lit"],
      ["rides", "hollow"],
      ["task:new", "next"],
    ]);
    const told = planThingStars({ seed: 1, slots, settled: ["task:old"], readiness: things([]), tools: [tool("flights", "done"), tool("stay", "done")] });
    expect(told.stars.find((s) => s.id === "task:old")?.state).toBe("lit");
  });

  it("never rings a star that is lit, and rings nothing when nothing needs her", () => {
    const waiting = [thing("send-ahead:box", "send-ahead", "1 box is on its way.", true)];
    const { stars, next } = planThingStars({ seed: 1, readiness: things(waiting), tools: [tool("send-ahead", "waiting", "Send ahead")] });
    expect(next).toBeNull();
    expect(stars.map((s) => s.state)).toEqual(["hollow"]);
  });

  it("is the same list for the same data, whatever order readiness lists things in", () => {
    const a = [thing("task:1", "task", "One."), thing("task:2", "task", "Two."), thing("food:a", "food", "A."), thing("food:b", "food", "B.")];
    const toolsNow = [tool("food", "needs_you")];
    const one = planThingStars({ seed: 9, readiness: { thingsLeft: a, nextAction: a[2] }, tools: toolsNow });
    const two = planThingStars({ seed: 9, readiness: { thingsLeft: [...a].reverse(), nextAction: a[2] }, tools: toolsNow });
    expect(two.stars.map((s) => [s.id, s.state])).toEqual(one.stars.map((s) => [s.id, s.state]));
  });
});

describe("a plan's people as stars", () => {
  const people = example.data.people;
  const guests = planPeopleStars({ seed, people });

  it("has one star for each person invited, lit when they have said they are coming", () => {
    expect(guests.stars).toHaveLength(9);
    expect(guests.coming).toBe(people.filter((p) => p.rsvpStatus === "yes").length);
    expect(guests.coming + guests.waiting).toBe(9);
    for (const star of guests.stars) {
      const person = people.find((p) => p.id === star.id)!;
      expect(star.state === "lit", person.name).toBe(person.rsvpStatus === "yes");
    }
  });

  it("puts the organizer first: theirs is the brightest star", () => {
    const first = people.find((p) => p.id === guests.stars[0].id)!;
    expect(first.role).toBe("organizer");
    expect(guests.stars[0].mag).toBe(1);
  });

  it("names people by first name", () => {
    expect(guests.stars[0].name).toBe("Lydia");
    for (const star of guests.stars) expect(star.name).not.toContain(" ");
  });

  it("gives every view of the plan the same slots: any order in, and a share page's rows, come out the same", () => {
    const shuffled = [...people].reverse();
    const publicRows = people.map(({ id, name, rsvpStatus, role }) => ({ id, name, rsvpStatus, role }));
    expect(planPeopleStars({ seed, people: shuffled }).slots).toEqual(guests.slots);
    expect(planPeopleStars({ seed, people: publicRows }).stars).toEqual(guests.stars);
  });

  it("rings the guest who is looking until they say yes, and tags them, without ever making them a link", () => {
    const waiting = people.find((p) => p.rsvpStatus !== "yes")!;
    const view = planPeopleStars({ seed, people, viewerId: waiting.id });
    const mine = view.stars.find((s) => s.id === waiting.id)!;
    expect(mine).toMatchObject({ state: "next", you: true });
    expect(view.stars.filter((s) => s.state === "next")).toHaveLength(1);
    expect(view.stars.every((s) => s.href === undefined)).toBe(true);

    const replied = planPeopleStars({ seed, people: people.map((p) => (p.id === waiting.id ? { ...p, rsvpStatus: "yes" as const } : p)), viewerId: waiting.id });
    expect(replied.stars.find((s) => s.id === waiting.id)).toMatchObject({ state: "lit", you: true });
    // their star came on and nobody else's changed
    for (const star of view.stars) if (star.id !== waiting.id) expect(replied.stars.find((s) => s.id === star.id)?.state).toBe(star.state);

    const layout = layoutConstellation({ width: 358, height: 196, seed, stars: view.stars, ...PRESETS.invitation.options });
    expect(layout.links).toEqual([]);
    expect(layout.names.find((n) => n.you)?.text).toBe("You");
  });

  it("someone who cannot make it is hollow, and is left out of what is kept", () => {
    const declined = people.map((p, i) => (i === 3 ? { ...p, rsvpStatus: "no" as const } : { ...p, rsvpStatus: "yes" as const }));
    const { stars, coming } = planPeopleStars({ seed, people: declined });
    expect(coming).toBe(8);
    const kept = layoutConstellation({ width: 358, height: 272, seed, stars, ...PRESETS.kept.options });
    expect(kept.stars.filter((s) => s.visible)).toHaveLength(8);
    expect(describeConstellation(stars, { kept: true })).toMatch(/^Eight stars, all lit: /);
  });

  it("is one figure with the plan's things: the same seed, the same shape, slot for slot", () => {
    const thingStars = planThingStars({ seed, readiness, tools }).stars;
    const a = layoutConstellation({ width: 390, height: 228, seed, stars: thingStars.slice(0, 9) });
    const b = layoutConstellation({ width: 390, height: 228, seed, stars: guests.stars });
    for (let i = 0; i < 9; i++) expect([b.stars[i].x, b.stars[i].y]).toEqual([a.stars[i].x, a.stars[i].y]);
    // and the sizes belong to the slots, so the two readings are one silhouette
    for (let i = 0; i < 9; i++) expect(guests.stars[i].mag).toBe(thingStars[i].mag);
    expect(figure(seed, 9).pts).toEqual(figure(seed, 12).pts.slice(0, 9));
  });

  it("falls back to full names when two people share a first name", () => {
    const two = [
      { id: "a", name: "Chris Hartley", rsvpStatus: "yes" as const },
      { id: "b", name: "Chris Okafor", rsvpStatus: "invited" as const },
    ];
    expect(planPeopleStars({ seed: 3, people: two }).stars.map((s) => s.name)).toEqual(["Chris Hartley", "Chris Okafor"]);
  });
});

// A plan's real data, read as stars: its things (from the readiness output) and its people.

import { describe, expect, it } from "vitest";
import { computeReadiness, toolStates, type Readiness, type ThingLeft, type ToolState } from "@/lib/readiness";
import { hartleyConfig, hartleyExample } from "@/lib/readiness/hartley-example";
import { afterCardLines, constellationList, describeConstellation, starCaption } from "./describe";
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
    // A box on its way is a tick ("1 box on its way, arrives Dec 21"), so Send ahead is lit.
    expect(stars.filter((s) => s.state === "lit").map((s) => s.name)).toEqual(["Flights", "Stay", "Send ahead", "Share page"]);
  });

  it("rings exactly one star: the plan's next action", () => {
    expect(readiness.nextAction?.key).toBe("car:hartley_car");
    expect(stars.filter((s) => s.state === "next")).toHaveLength(1);
    expect(next?.name).toBe("Car");
    expect(next?.href).toBe("/plans/hartley/car");
    expect(next?.thing?.sentence).toBe("Find the minivan.");
  });

  it("gives each to-do that is left a star of its own with no name in the picture (decision 2, finding D12)", () => {
    const todos = stars.filter((s) => s.tool === "task");
    // The list under the picture names them, from the thing each star stands for.
    expect(todos.map((s) => s.thing?.sentence).sort()).toEqual(["Arrange airport pickups.", "Confirm who cooks what.", "Hold the mail."]);
    for (const todo of todos) {
      expect(todo.name).toBeUndefined();
      expect(todo.state).toBe("hollow");
      expect(todo.href).toBe("/plans/hartley");
    }
    // No name in the picture is ever a sentence, at any size: nothing is cut with an ellipsis.
    for (const preset of [PRESETS.home, PRESETS.cover]) {
      for (const size of [{ width: 330, height: 188 }, { width: 390, height: 228 }, { width: 1100, height: 420 }]) {
        const drawn = layoutConstellation({ ...size, seed, stars, ...preset.options });
        for (const name of drawn.names) expect(name.text).not.toMatch(/…|Arrange|Confirm|Hold/);
      }
    }
  });

  it("counts what is lit and what is left, and every thing readiness lists is a hollow star", () => {
    expect(lit).toBe(4);
    expect(left).toBe(stars.length - 4);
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
      "The trip as a constellation. Four stars are lit: Flights, Stay, Send ahead and Share page. Eight are still dark: Car, Rides, Food, Who's coming, Schedule and 3 more.",
    );
    expect(constellationList(stars).find((item) => item.name === "Car")).toMatchObject({ words: "needs you", href: "/plans/hartley/car" });
    expect(starCaption(stars)).toBe("Four stars lit. Eight to go.");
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

  it("a to-do that is the plan's next thing is ringed, and its tag reads 'To do · needs you'", () => {
    const chore = thing("task:1", "task", "Arrange airport pickups for everyone landing on Saturday.");
    const other = thing("task:2", "task", "Confirm who cooks what.");
    const { stars, next } = planThingStars({ seed: 7, readiness: things([chore, other]), tools: [tool("flights", "done", "Flights"), tool("stay", "done", "Stay"), tool("car", "done", "Car")] });
    expect(stars.map((s) => [s.id, s.name, s.state])).toEqual([
      ["flights", "Flights", "lit"],
      ["stay", "Stay", "lit"],
      ["car", "Car", "lit"],
      ["task:1", "To do", "next"],
      ["task:2", undefined, "hollow"],
    ]);
    expect(next?.thing?.sentence).toBe("Arrange airport pickups for everyone landing on Saturday.");
    const cover = layoutConstellation({ width: 390, height: 228, seed: 7, stars, ...PRESETS.cover.options });
    expect(cover.names.filter((n) => n.pill).map((n) => n.text)).toEqual(["To do · needs you"]);
    // In words: the ringed one is named as its tag names it, the other is counted.
    expect(describeConstellation(stars)).toBe("Three stars are lit: Flights, Stay and Car. Two are still dark: To do and 1 more.");
    expect(constellationList(stars).map((item) => item.name)).toEqual(["Flights", "Stay", "Car", "To do"]);
  });

  it("a further thing of a tool has no name unless it is given a short one; ringed, its tag names its tool", () => {
    const dinner = thing("food:a", "food", "Order dinner for arrival night.", true);
    const groceries = thing("food:b", "food", "Order the groceries for Sat Dec 19.");
    const tiles = [tool("flights", "done", "Flights"), tool("food", "needs_you", "Food")];
    // The tool's own star stands for the first thing; the second is the next thing and has a star of its own.
    const { stars } = planThingStars({ seed: 3, readiness: { thingsLeft: [groceries, dinner], nextAction: groceries }, tools: tiles });
    expect(stars.map((s) => [s.id, s.name, s.state])).toEqual([
      ["flights", "Flights", "lit"],
      ["food", "Food", "hollow"],
      ["food:b", "Food", "next"],
    ]);
    // Not the next thing, and no short name given: a star with no name.
    const quiet = planThingStars({ seed: 3, readiness: { thingsLeft: [dinner, groceries], nextAction: null }, tools: tiles });
    expect(quiet.stars.map((s) => [s.id, s.name])).toEqual([["flights", "Flights"], ["food", "Food"], ["food:b", undefined]]);
    for (const star of [...stars, ...quiet.stars]) expect(star.name ?? "").not.toMatch(/Order/);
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

// Findings A22 and F43: the list under the picture said "Flights: lit", "Rides: not yet",
// and "Yours: not replied yet" to a guest who had said no.
describe("the plain list under the picture", () => {
  const words = (stars: Parameters<typeof constellationList>[0], options?: Parameters<typeof constellationList>[1]) => constellationList(stars, options).map((item) => `${item.name}: ${item.words}`);

  it("says where a thing stands in plain words, never the picture's own", () => {
    const stars = planThingStars({ seed, readiness, tools }).stars;
    const said = words(stars);
    expect(said.length).toBeGreaterThan(0);
    for (const line of said) expect(line).toMatch(/: (done|needs you|not done yet)$/);
    expect(said.join(" ")).not.toMatch(/\blit\b|dark|not yet$|star/i);
    const lit = stars.find((star) => star.state === "lit" && star.name)!;
    const hollow = stars.find((star) => star.state === "hollow" && star.name)!;
    const next = stars.find((star) => star.state === "next")!;
    expect(said).toContain(`${lit.name}: done`);
    expect(said).toContain(`${hollow.name}: not done yet`);
    expect(said).toContain(`${next.name}: needs you`);
  });

  const guests = [
    { id: "a", name: "Lydia Hartley", rsvpStatus: "yes" as const, role: "organizer" as const },
    { id: "b", name: "Paul Reyes", rsvpStatus: "yes" as const },
    { id: "c", name: "Renée Reyes", rsvpStatus: "no" as const },
    { id: "d", name: "Dana Okafor", rsvpStatus: "maybe" as const },
    { id: "e", name: "Chris Okafor", rsvpStatus: "invited" as const },
    { id: "f", name: "Rob Hartley", rsvpStatus: "not_invited" as const },
  ];

  it("says what each person answered, for the person who planned it", () => {
    expect(words(planPeopleStars({ seed: 4, people: guests }).stars)).toEqual(["Lydia: coming", "Paul: coming", "Renée: can’t make it", "Dana: maybe", "Chris: no reply yet", "Rob: no reply yet"]);
  });

  it("tells a guest their own answer, and never 'not replied yet' once they have said no or maybe", () => {
    const own = (id: string) => words(planPeopleStars({ seed: 4, people: guests, viewerId: id }).stars, { yours: "Yours" }).find((line) => line.startsWith("Yours"));
    expect(own("b")).toBe("Yours: coming");
    expect(own("c")).toBe("Yours: can’t make it");
    expect(own("d")).toBe("Yours: maybe");
    expect(own("e")).toBe("Yours: no reply yet");
    // The page takes the ring off the star of a guest who said no or maybe (it is then
    // plain hollow): the words are still their answer.
    const view = planPeopleStars({ seed: 4, people: guests, viewerId: "c" }).stars.map((star) => (star.you ? { ...star, state: "hollow" as const } : star));
    expect(words(view, { yours: "Yours" })).toContain("Yours: can’t make it");
  });

  it("tells a guest about the others only what their page does: coming, can't, or yet to say", () => {
    const said = words(planPeopleStars({ seed: 4, people: guests, viewerId: "b" }).stars, { yours: "Yours" });
    expect(said).toEqual(["Lydia: coming", "Yours: coming", "Renée: can’t make it", "Dana: yet to say", "Chris: yet to say", "Rob: yet to say"]);
  });

  it("keeps the word and the picture together: a lit star is a yes, and a kept figure lists only who came", () => {
    const stars = planPeopleStars({ seed: 4, people: guests }).stars;
    expect(words(allLit(stars)).every((line) => line.endsWith(": coming"))).toBe(true);
    expect(words(stars, { kept: true })).toEqual(["Lydia: coming", "Paul: coming"]);
    // A viewer's own star with nothing noted beside it (drawn by hand in a gallery).
    expect(words([{ id: "x", name: "Tom", state: "next", you: true }, { id: "y", name: "Tom", state: "lit", you: true }], { yours: "Yours" })).toEqual(["Yours: no reply yet", "Yours: coming"]);
  });
});

describe("the one pair of lines on an after-card (decision 5, finding D14)", () => {
  it("is the same two short lines for every tool", () => {
    expect(afterCardLines("Car", 8)).toEqual({ title: "This lights the car's star.", sub: "8 things left after that." });
    expect(afterCardLines("Stay", 1)).toEqual({ title: "This lights the stay's star.", sub: "1 thing left after that." });
    expect(afterCardLines("Food", 0)).toEqual({ title: "This lights the food's star.", sub: "Nothing left after that." });
    // A name of several words, or a plural one, reads after "for".
    expect(afterCardLines("Who's coming", 3).title).toBe("This lights the star for Who's coming.");
    expect(afterCardLines("Send ahead", 3).title).toBe("This lights the star for Send ahead.");
    expect(afterCardLines("Share page", 3).title).toBe("This lights the star for Share page.");
    expect(afterCardLines("Flights", 3).title).toBe("This lights the star for Flights.");
    expect(afterCardLines("Rides", 3).title).toBe("This lights the star for Rides.");
    for (const tool of ["Flights", "Stay", "Car", "Rides", "Food", "Send ahead", "Who's coming", "Schedule", "Share page"]) {
      const { title, sub } = afterCardLines(tool, 4);
      expect(`${title} ${sub}`).not.toMatch(/when |comes on|That leaves|!/i);
      expect(title.length).toBeLessThanOrEqual(40);
    }
  });
});

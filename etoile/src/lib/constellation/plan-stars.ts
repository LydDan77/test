// From a plan's real data to the stars of its constellation (DESIGN.md section 1).
//
// One plan has one figure, drawn from one seed. It is a row of slots, read two ways:
//   planThingStars()   the planner's view: the plan's things to arrange
//   planPeopleStars()  a guest's view, and what is kept: the plan's people
//
// A star is a yes. For a thing, lit means settled and nothing else does: the states are taken
// from what src/lib/readiness already worked out (the tone of each tool, the list of things
// left, the one next action). Nothing is worked out again here.
//
// What lights a star (the table every screen obeys):
//   settled                       lit
//   under way, or not started     hollow, and counted in "things left"
//   the one next thing            hollow, ringed, with the gold tag
//   not needed                    no star
//   deleted                       a faint point (only when the plan's slots are remembered)
// Money never has a star: it is a running total, not a yes.
//
// Pure. Only types are imported from the database schema and the readiness module.

import type { Person } from "@/db/schema";
import { firstNames } from "@/lib/people/text";
import type { Readiness, ThingLeft, ToolKey, ToolState } from "@/lib/readiness/types";
import { layoutConstellation, type ConstellationLayout, type ConstellationOptions, type ConstellationStar, type StarMagnitude } from "./layout";

/**
 * How large the star in a slot is drawn. It belongs to the slot, not to what sits in it, so
 * the planner's picture and the guests' picture of one plan are the same silhouette: the first
 * slot is the brightest (one per figure, drawn as starlight), every slot past the twelfth is a
 * small companion, and the rest are large or small by the plan's own seed.
 */
export function slotMagnitude(seed: number, slot: number): StarMagnitude {
  if (slot === 0) return 1;
  if (slot >= 12) return 3;
  return (slot * 5 + seed) % 3 === 0 ? 3 : 2;
}

/* ---------- things ---------- */

/** The tools that can hold a star, in slot order. Money never has one. */
const STAR_TOOLS: readonly ToolKey[] = ["flights", "stay", "car", "rides", "food", "send-ahead", "people", "schedule", "page"];

export type ThingStar = ConstellationStar & {
  /** The thing this star stands for when it is still left: its sentence, its button, where it goes. */
  thing: ThingLeft | null;
  /** The tool it belongs to; "task" for a to-do. */
  tool: ToolKey | "task";
};

export type ThingStarsInput = {
  /** The plan's seed: seedFromId(plan.id). */
  seed: number;
  /** From computeReadiness(). */
  readiness: Pick<Readiness, "thingsLeft" | "nextAction">;
  /** From toolStates(). */
  tools: readonly ToolState[];
  /**
   * Short names for things that get a star of their own, by the thing's key
   * ("food:abc123" gives "Groceries"). A name in the picture is always a short noun, never a
   * sentence: a thing with no short name has a star with no name (the list underneath says it
   * in full), and while it is the plan's next thing its tag names its tool ("Food · needs
   * you") or, for a to-do, reads "To do · needs you".
   */
  names?: Readonly<Record<string, string>>;
  /**
   * The star ids this plan has already given a slot, in slot order, if the plan remembers
   * them. A star keeps its slot for good: one that has nothing behind it any more stays as a
   * faint point ("gone") so nothing else moves, and new ones join at the end. Without it the
   * slots follow from today's data alone (see the note on stability below).
   */
  slots?: readonly string[];
  /** Ids from `slots` that are known to be settled, so they show lit instead of gone. */
  settled?: Iterable<string>;
};

export type ThingStars = {
  /** In slot order: pass as `stars` to layoutConstellation(). */
  stars: ThingStar[];
  /** The ids in slot order: what a plan would store so its figure never reshapes. */
  slots: string[];
  /** How many are lit. */
  lit: number;
  /** How many are hollow: "3 things left" counts these. */
  left: number;
  /** The one ringed star, when something needs her. */
  next: ThingStar | null;
};

/** What the gold tag calls a to-do that is the plan's next thing: "To do · needs you". */
export const TO_DO_STAR_NAME = "To do";

/**
 * The planner's view: one star for each thing the plan has to arrange.
 *
 *   const readiness = computeReadiness(data, templateConfig(plan), now);
 *   const tools = toolStates(data, templateConfig(plan), now);
 *   const { stars, left } = planThingStars({ seed: seedFromId(plan.id), readiness, tools });
 *
 * Which things are stars:
 *  - One for each tool the plan uses, in the tools' fixed order (Flights, Stay, Car, Rides,
 *    Food, Send ahead, Who's coming, Schedule, Share page). A tool marked "Not needed" or not
 *    in use has none. Money never has one.
 *  - A tool can hold more than one thing. When readiness lists several things left for one
 *    tool, the tool's own star stands for the first and each further one is a star of its own.
 *  - Each to-do left is a star with no name in the picture (decision 2, finding D12): a
 *    chore's sentence never fits beside a star. The list under the picture names it.
 *
 * Names: a tool's star carries the tool's name. A further thing of a tool carries a short name
 * only when `names` gives one. Whichever star is ringed always has words for its tag: the
 * tool's name, or "To do".
 *
 * Lit or hollow: a tool's star is lit when its tile would show a tick (tone "done"), and
 * hollow otherwise; a thing left is hollow. The ringed one is readiness.nextAction.
 *
 * Stability: with `slots`, a star keeps its slot for good. Without it (the plan does not
 * store its slots yet), tool stars are stable because their order is fixed, but a further
 * thing's star is only there while that thing is left, so the stars after it close up when it
 * is settled. No star ever changes its neighbours in the shape itself: the figure for n stars
 * is always the figure for n - 1 plus one.
 */
export function planThingStars(input: ThingStarsInput): ThingStars {
  const { seed, readiness, tools } = input;
  const remembered = new Set(input.slots ?? []);
  const settled = new Set(input.settled ?? []);
  const byId = new Map<string, Omit<ThingStar, "mag">>();

  const thingsOf = (kind: ToolKey | "task") => readiness.thingsLeft.filter((thing) => thing.kind === kind).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const nextKey = readiness.nextAction?.key ?? null;
  const own = (thing: ThingLeft, tool: ToolKey | "task", toolLabel: string): Omit<ThingStar, "mag"> => {
    // No sentence is ever a star's name. The ringed star is the one exception to "no name":
    // its gold tag needs words, and they are the tool's ("Food") or "To do".
    const short = input.names?.[thing.key];
    const name = short ?? (thing.key === nextKey ? toolLabel : undefined);
    return { id: thing.key, ...(name ? { name } : {}), state: "hollow", href: thing.target.href, thing, tool };
  };

  const extras: Omit<ThingStar, "mag">[] = [];
  for (const key of STAR_TOOLS) {
    const tool = tools.find((t) => t.tool === key);
    if (!tool || tool.tone === "off") continue;
    const things = thingsOf(key);
    // Things that already have a slot of their own keep it; the tool's star stands for the first of the rest.
    const apart = things.filter((thing) => remembered.has(thing.key));
    const rest = things.filter((thing) => !remembered.has(thing.key));
    const settledPart = tool.tone === "done" || (things.length > 0 && rest.length === 0);
    byId.set(key, { id: key, name: tool.label, state: settledPart ? "lit" : "hollow", href: tool.href, thing: settledPart ? null : (rest[0] ?? null), tool: key });
    for (const thing of [...apart, ...rest.slice(1)]) extras.push(own(thing, key, tool.label));
  }
  for (const star of extras) byId.set(star.id, star);
  for (const thing of thingsOf("task")) byId.set(thing.key, own(thing, "task", TO_DO_STAR_NAME));

  // Slot order: the remembered slots first, then whatever is new, in the order made above.
  const order: string[] = [...(input.slots ?? [])];
  for (const id of byId.keys()) if (!remembered.has(id)) order.push(id);

  const stars: ThingStar[] = order.map((id, slot) => {
    const found = byId.get(id);
    const mag = slotMagnitude(seed, slot);
    // A remembered slot with nothing behind it: settled if we were told so, otherwise a faint point.
    if (!found) return { id, state: settled.has(id) ? "lit" : "gone", mag, thing: null, tool: "task" };
    const isNext = nextKey !== null && found.thing?.key === nextKey && found.state !== "lit";
    return { ...found, state: isNext ? "next" : found.state, mag };
  });

  const lit = stars.filter((star) => star.state === "lit").length;
  const left = stars.filter((star) => star.state === "hollow" || star.state === "next").length;
  return { stars, slots: order, lit, left, next: stars.find((star) => star.state === "next") ?? null };
}

/* ---------- people ---------- */

export type PersonForStar = Pick<Person, "id" | "name" | "rsvpStatus"> & Partial<Pick<Person, "role">>;

export type PeopleStarsInput = {
  /** The plan's seed: seedFromId(plan.id). The same seed as the plan's things, so it is one figure. */
  seed: number;
  /** Everyone invited: PlanData.people for the planner, PublicPlanData.people on a share page. Any order. */
  people: readonly PersonForStar[];
  /** The guest who is looking (their personal link). Their star is the ringed one until they reply, and says "You". */
  viewerId?: string | null;
  /** Person ids in slot order, if the plan remembers them (see ThingStarsInput.slots). */
  slots?: readonly string[];
};

export type PeopleStars = {
  /** In slot order. */
  stars: ConstellationStar[];
  slots: string[];
  /** How many are coming: the number of lit stars, and so the count a kept caption may give ("Nine of us"). */
  coming: number;
  /** How many have not said yes. */
  waiting: number;
};

/**
 * The guests' view of the same figure: one star for each person invited, lit when they have
 * said they are coming.
 *
 *   coming                        lit
 *   no reply, maybe, can't come   hollow
 *   the guest who is looking      ringed and tagged "You" until they say yes, then lit
 * Each star also carries the person's answer in words (`said`), for the plain list under the
 * picture: "coming", "can’t make it", "maybe", "no reply yet".
 *
 * Slot order: the organizer first (the brightest star), then everyone else in the order of
 * their ids. An id never changes and is on every view of the plan, a share page included, so
 * the planner, every guest and the kept picture all see each name on the same star. (With
 * `slots` the remembered order is used and new people join at the end.)
 *
 * Names are first names, or full names when two people share a first name.
 * For a trip that is over, draw these with `kept: true`: only who came is shown.
 */
export function planPeopleStars(input: PeopleStarsInput): PeopleStars {
  const { seed, people, viewerId } = input;
  const byId = new Map(people.map((person) => [person.id, person]));
  const natural = [...people].sort((a, b) => Number(b.role === "organizer") - Number(a.role === "organizer") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const remembered = new Set(input.slots ?? []);
  const order: string[] = [...(input.slots ?? [])];
  for (const person of natural) if (!remembered.has(person.id)) order.push(person.id);

  // Names are worked out over the people in slot order, so a clash of first names reads the same everywhere.
  const present = order.map((id) => byId.get(id)).filter((person): person is PersonForStar => !!person);
  const firsts = firstNames(present);
  const names = new Map(present.map((person, i) => [person.id, firsts[i]]));

  const stars: ConstellationStar[] = order.map((id, slot) => {
    const person = byId.get(id);
    const mag = slotMagnitude(seed, slot);
    if (!person) return { id, state: "gone", mag };
    const coming = person.rsvpStatus === "yes";
    const you = !!viewerId && person.id === viewerId;
    return { id, name: names.get(id), state: coming ? "lit" : you ? "next" : "hollow", mag, ...(you ? { you: true } : {}), said: answerWords(person.rsvpStatus, you || !viewerId) };
  });
  const coming = stars.filter((star) => star.state === "lit").length;
  return { stars, slots: order, coming, waiting: stars.filter((star) => star.state === "hollow" || star.state === "next").length };
}

/**
 * A person's answer as the plain list under the picture says it (constellationList()).
 * `whole` is false for somebody else's star on a guest's page: there the page itself only
 * tells who is coming, who cannot, and who it is "still waiting on", so a maybe is not told
 * apart from no answer: both are "yet to say".
 */
function answerWords(status: PersonForStar["rsvpStatus"], whole: boolean): string {
  if (status === "yes") return "coming";
  if (status === "no") return "can’t make it";
  if (!whole) return "yet to say";
  return status === "maybe" ? "maybe" : "no reply yet";
}

/** The stars of a figure with every one of them lit: travel day's plate, "Every star is lit". */
export function allLit<T extends ConstellationStar>(stars: readonly T[]): T[] {
  return stars.map((star) => (star.state === "gone" ? star : { ...star, state: "lit" as const }));
}

/**
 * A plan's slots before its things (or people) are known: one faint point each, in the sizes
 * the slots will keep. The shape of a figure comes from its seed, which arrives with the plan's
 * name, so the picture can be drawn at once (DESIGN.md section 7, "Loading"):
 *
 *   <Constellation seed={seed} stars={pendingStars(seed, 10)} pending {...PRESETS.home} />
 *
 * `count` is how many slots the plan has; when that is not known either, the number a plan of
 * its kind starts with will do (the figure only ever grows: no star moves when more arrive).
 */
export function pendingStars(seed: number, count: number): ConstellationStar[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, slot) => ({ id: `slot-${slot}`, state: "gone" as const, mag: slotMagnitude(seed, slot) }));
}

/**
 * The layout of a figure that is still waiting for its stars: every slot a faint point where
 * its star will be, and nothing between them yet: no lines, no names, no tag, no caption,
 * nothing to press. The points stand exactly where the real stars will (a star never moves).
 */
export function layoutPending(options: ConstellationOptions): ConstellationLayout {
  const layout = layoutConstellation({
    ...options,
    labels: "none",
    links: undefined,
    caption: undefined,
    fresh: undefined,
    stars: options.stars.map((star) => ({ id: star.id, mag: star.mag, state: "gone" as const })),
  });
  return { ...layout, lines: [], names: [], links: [], caption: null };
}

// Who's coming, as its screens lay it out: the plan view's "people" part turned into rows.
// Nothing is worked out again here: counts, arrivals, rides and travel come from the view, which
// every other screen reads too. This only picks words and puts things in the order they are
// shown. Pure, so it is tested without a database.

import type { Route } from "next";
import type { Tint } from "@/components/ui/avatar";
import type { PlanView } from "@/features/plans/view-types";
import type { RsvpStatus } from "@/lib/domain";
import type { ArrivalRow, TravelStatusRow } from "@/lib/people";
import { peopleRoutes } from "./routes";
import { comingSentence, firstName, firstNamesOf, inviteMessage, listNames, nudgeMessage, plainName, replyWords, type ReplyShape } from "./words";

/** The view every screen of this tool reads: the hub, the people and the share page's state. */
export type PeopleView = PlanView<"people" | "sharePage">;

const TINTS: readonly Tint[] = ["gold", "dawn", "day", "dusk"];

export type PersonModel = {
  personId: string;
  partyId: string;
  name: string;
  first: string;
  /** The person planning. */
  you: boolean;
  tint: Tint;
  reply: RsvpStatus;
  /** Where they stand, as a word and a shape. For a work plan: how ready their travel is. */
  status: { label: string; shape: ReplyShape };
  /** No reply yet: the initial sits in a dashed outline. */
  waiting: boolean;
  /**
   * Their reply was typed on the page under their name, without their own link: anyone who has
   * the page's address could have typed it. It counts, and it is hers to check (finding S1).
   */
  unconfirmed: boolean;
  /** One quiet line: "Child", or for a work plan their travel in plain words. */
  sub: string | null;
  href: Route;
};

/** What a household should be sent next. */
export type SendState = "invite" | "nudge" | "done";

export type HouseholdModel = {
  partyId: string;
  name: string;
  /** "From Seattle · 2 of 2 coming". */
  sub: string;
  people: PersonModel[];
  /** One person, and the household is named after them: shown as a person, not as a group. */
  solo: boolean;
  /** The household of the person planning: nobody in it is sent a link (finding F30). */
  yours: boolean;
  href: Route;
  send: SendState;
  /** "Not sent yet", "Sent. No reply yet.", "Everyone has replied". */
  sendLine: string;
  /** The household's own link as a path: `/hartley-christmas/g/<token>`. Null when the plan has no page. */
  linkPath: string | null;
};

export type PrimaryAction = { label: string; href: Route; icon: "add" | "send" | "nudge" | "arrive" };

export type PeopleModel = {
  routes: ReturnType<typeof peopleRoutes>;
  /** The one sentence, in two parts. */
  sentence: { title: string; lead: string };
  /** Everyone, in list order. */
  people: PersonModel[];
  households: HouseholdModel[];
  /** The one filled button, or null when nothing here needs her. */
  action: PrimaryAction | null;
  /** Nobody but the person planning is on the list. */
  justYou: boolean;
  /** The plan's last day has passed: nothing is asked of anyone any more. */
  over: boolean;
  /** True when the page guests open is up right now. */
  pageIsLive: boolean;
  /** A work plan: rows say how ready each person's travel is. */
  work: boolean;
};

const OVERALL_SHAPE: Record<TravelStatusRow["overall"]["value"], ReplyShape> = {
  ready: "done",
  not_coming: "none",
  no_reply: "wait",
  missing_arrival: "wait",
  missing_lodging: "wait",
  missing_departure: "wait",
};

/**
 * A person's travel in plain words, for a work plan (product spec 13.2):
 * "Arrives UA 1722, Mon 4:10 PM. Staying at Hotel Ella, 3 nights. No trip home yet."
 */
export function travelWords(row: TravelStatusRow): string | null {
  if (row.overall.value === "not_coming") return null;
  if (row.arrival.missing && row.departure.missing && row.lodging.missing && row.lodging.label === "Missing") return "No travel or stay yet.";
  const parts: string[] = [];
  if (row.arrival.missing) parts.push("No arrival yet");
  else if (row.arrival.label === "Local") parts.push("Lives nearby");
  else if (row.arrival.label === "Driving") parts.push("Driving in");
  else if (row.arrival.label) parts.push(`Arrives ${row.arrival.label}`);
  if (row.ride.needsRide) parts.push("Needs a ride from the airport");
  if (row.lodging.missing) parts.push(row.lodging.label === "Missing" ? "Nowhere to stay yet" : `Stay: ${row.lodging.label.toLowerCase()}`);
  else if (row.lodging.label && row.lodging.label !== "Lives nearby") parts.push(`Staying: ${row.lodging.label}`);
  if (row.departure.missing) parts.push("No trip home yet");
  else if (row.departure.label === "Driving") parts.push("Driving home");
  else if (row.departure.label && row.departure.label !== "Local") parts.push(`Leaves ${row.departure.label}`);
  return parts.length ? `${parts.join(". ")}.` : null;
}

function sendStateOf(replies: readonly RsvpStatus[], hasOthers: boolean, yours: boolean): { send: SendState; line: string } {
  if (!hasOthers) return { send: "done", line: "That’s you" };
  // The people she lives with are told at home: her own household is never sent the page.
  if (yours) return { send: "done", line: "Your own household" };
  if (replies.some((reply) => reply === "not_invited")) return { send: "invite", line: "Not sent yet" };
  if (replies.some((reply) => reply === "invited")) return { send: "nudge", line: "Sent. No reply yet." };
  return { send: "done", line: replies.length === 1 ? "Has replied" : "Everyone has replied" };
}

/** The whole list, ready to lay out. */
export function peopleModel(view: PeopleView): PeopleModel {
  const routes = peopleRoutes(view.plan.id);
  const work = view.plan.template === "work";
  const rowsById = new Map(view.data.people.map((person) => [person.id, person]));
  const travelById = new Map(view.people.travel.rows.map((row) => [row.personId, row]));
  const linkByParty = new Map((view.people.householdLinks ?? []).map((link) => [link.partyId, link.path]));

  let index = 0;
  const households: HouseholdModel[] = view.people.whosComing.households.map((household) => {
    const people: PersonModel[] = household.people.map((entry) => {
      const row = rowsById.get(entry.personId);
      const travel = travelById.get(entry.personId);
      const words = replyWords(entry.reply);
      const unconfirmed = Boolean(row?.needsHostConfirmation) && (entry.reply === "yes" || entry.reply === "no" || entry.reply === "maybe");
      const status =
        work && travel && !unconfirmed
          ? { label: travel.overall.label, shape: OVERALL_SHAPE[travel.overall.value] }
          : unconfirmed
            ? { label: `${words.label}, not confirmed`, shape: "going" as const }
            : { label: words.label, shape: words.shape };
      const person: PersonModel = {
        personId: entry.personId,
        partyId: household.partyId,
        name: entry.name,
        first: firstName(entry.name),
        you: row?.role === "organizer",
        tint: TINTS[index % TINTS.length],
        reply: entry.reply,
        status,
        waiting: words.waiting,
        unconfirmed,
        sub: unconfirmed ? "Typed on the page under this name, without their own link." : work && travel ? travelWords(travel) : entry.isChild ? "Child" : null,
        href: routes.person(entry.personId),
      };
      index += 1;
      return person;
    });
    // The person planning leads her own household, as the drawn list has it.
    people.sort((a, b) => Number(b.you) - Number(a.you));
    const others = people.filter((person) => !person.you);
    // (A picture typed after the name is not part of either: "Grandma June 🎂" is the household "Grandma June".)
    const solo = people.length === 1 && plainName(people[0].name).toLowerCase() === plainName(household.name).toLowerCase();
    const yours = people.some((person) => person.you);
    const { send, line } = sendStateOf(others.map((person) => person.reply), others.length > 0, yours);
    return {
      partyId: household.partyId,
      name: household.name,
      sub: [household.from ? `From ${household.from}` : null, household.line].filter(Boolean).join(" · "),
      people,
      solo,
      yours,
      // Someone on their own is their own household: their person screen has the link and the rest.
      href: solo ? people[0].href : routes.household(household.partyId),
      send,
      sendLine: line,
      linkPath: linkByParty.get(household.partyId) ?? null,
    };
  });

  const people = households.flatMap((household) => household.people);
  const guests = people.filter((person) => !person.you);
  const justOne = view.plan.people <= 1;
  const sentence = comingSentence(people, view.words, { justOne });

  // Who is still to be sent the page, or nudged: never the people of her own household.
  const hers = new Set(households.filter((household) => household.yours).map((household) => household.partyId));
  const toInvite = guests.filter((person) => person.reply === "not_invited" && !hers.has(person.partyId));
  const toNudge = guests.filter((person) => person.reply === "invited" && !hers.has(person.partyId));
  // Her own way there is the Flights tool's to ask about; here it is other people's that needs her.
  const missing = view.people.board.arrivals.missing.filter((entry) => !entry.personIds.every((id) => people.find((person) => person.personId === id)?.you));
  const over = view.plan.status === "past" || view.plan.status === "archived";
  // "Things left" decides whether replies are still being asked for (once the trip has begun
  // nobody is chased for one), so this button never disagrees with the trip's own list.
  const asking = view.thingsLeft.items.some((item) => item.kind === "people");
  let action: PrimaryAction | null = null;
  if (over) {
    if (people.length > 1) {
      const said = people.filter((person) => person.reply === "yes").length;
      sentence.title = `${said} of ${people.length} said yes.`;
      sentence.lead = "This one is over. The list stays here as it was.";
    }
  } else if (guests.length === 0) action = justOne ? null : { label: "Add people", href: routes.add(), icon: "add" };
  else if (asking && toInvite.length > 0) action = { label: "Send the page", href: routes.send, icon: "send" };
  else if (asking && toNudge.length > 0) {
    const who = toNudge.length <= 2 ? listNames(firstNamesOf(toNudge)) : `${toNudge.length} people`;
    action = { label: `Nudge ${who}`, href: routes.send, icon: "nudge" };
  } else if (missing.length === 1) {
    const names = missing[0].names;
    action = { label: `Add how ${names.length > 3 ? "they" : listNames(names)} ${names.length === 1 ? "arrives" : "arrive"}`, href: routes.arrive(missing[0].partyId), icon: "arrive" };
  } else if (missing.length > 1) action = { label: "Add how they arrive", href: routes.arrivals, icon: "arrive" };

  return { routes, sentence, people, households, action, justYou: guests.length === 0, over, pageIsLive: view.sharePage?.isLive ?? false, work };
}

// --- the words to send -----------------------------------------------------------------------------

export type HouseholdMessage = {
  /** The household's whole link. */
  url: string;
  /** The first message, ending with the link on its own line: "Here's our page for …". */
  invite: string;
  /** The shorter one for a household that has its link and has not replied. */
  nudge: string;
  /** Which of the two fits the household as it stands. */
  kind: "invite" | "nudge";
  /** The one that fits. */
  text: string;
};

/**
 * The messages for one household, written out: the invitation, and a nudge for once they have
 * the link and have not replied. `origin` is this site's address ("https://etoile.app").
 * Null when the plan has no page to link to.
 */
export function householdMessage(view: PeopleView, household: HouseholdModel, origin: string): HouseholdMessage | null {
  if (!household.linkPath) return null;
  const url = `${origin}${household.linkPath}`;
  const deadline = view.sharePage?.replyDeadline ?? view.data.plan.replyDeadline ?? null;
  const replyBy = deadline && deadline >= view.today ? deadline : null;
  const names = household.people.filter((person) => !person.you).map((person) => person.name);
  const input = { template: view.plan.template, title: view.plan.title, names: names.length ? names : household.people.map((person) => person.name), url, replyBy };
  const invite = inviteMessage(input);
  const nudge = nudgeMessage(input);
  const kind = household.send === "nudge" ? "nudge" : "invite";
  return { url, invite, nudge, kind, text: kind === "nudge" ? nudge : invite };
}

// --- arrivals --------------------------------------------------------------------------------------

/** "AS 1054 from SEA, changing at DEN", "Driving from Atlanta", "Lives nearby". */
export function travelLine(row: ArrivalRow): string {
  const toward = row.direction === "arrival" ? "from" : "to";
  const end = row.otherEnd ? ` ${toward} ${row.otherEnd}` : "";
  switch (row.mode) {
    case "flight": {
      const via = row.flight && row.flight.connections.length > 0 ? `, changing at ${listNames(row.flight.connections)}` : "";
      return row.flight ? `${row.flight.designator}${end}${via}` : `Flying${end}`;
    }
    case "drive":
      return `Driving${end}`;
    case "train":
      return `By train${end}`;
    case "bus":
      return `By bus${end}`;
    case "local":
      return "Lives nearby";
    case "other":
      return row.otherEnd ? `Coming${end}` : row.direction === "arrival" ? "Making their own way" : "Making their own way home";
  }
}

/** Where a row's facts came from, when it is not a flight on record. */
export function sourceWords(row: ArrivalRow): string | null {
  if (row.flight?.bookingId) return null;
  if (row.source === "guest") return "They told the page";
  if (row.source === "organizer") return "You added this";
  return null;
}

/** The shape that goes with a row's ride: settled, planned, or still open. */
export function rideShape(row: ArrivalRow): ReplyShape {
  if (!row.ride.resolved) return "wait";
  return row.ride.credit !== null && row.ride.credit < 1 ? "going" : "done";
}

/** True when a row's ride is worth a line: someone flying or coming some other way, not a driver or a local. */
export function showsRide(row: ArrivalRow): boolean {
  return row.direction === "arrival" && row.ride.state !== "driving" && row.ride.state !== "already_here";
}

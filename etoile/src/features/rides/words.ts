// The words Rides shows and sends. Pure: a ride (./model) and a way to write a time come in,
// sentences come out. Nothing here decides anything; it only says what the model holds.
//
//   headline()      "Nine people land at Orlando airport on Sat Dec 19." / "Here’s who needs a ride."
//   statusOf()      "Rob is picking them up at 7:15 PM" with the shape that goes with it
//   tellLines()     each person's own line, ready to send: "Dana: Rob picks you up at door 4, …"

import { countWord } from "@/lib/constellation";
import type { PlaceRef, ZonedInstant } from "@/lib/domain";
import { firstNameOf, listOf } from "@/lib/people/text";
import { isSettled } from "@/lib/people/shared";
import { providerName } from "@/lib/booking";
import { addressText } from "@/lib/booking/wording";
import { formatDate, localDateOf } from "@/lib/time";
import { ridersText, type RideSubject, type RidesModel, type RidesView } from "./model";

/** A time written the way this person reads one, at the place where it happens: "7:15 PM". */
export type Clock = (at: string, tz: string) => string;

export type StatusWords = { kind: "done" | "going" | "wait" | "none"; words: string };

/** "Sat Dec 19" */
export const dayWords = (date: string): string => formatDate(date, { weekday: true }).replace(",", "");
const dayOf = (at: ZonedInstant): string => dayWords(localDateOf(at.at, at.tz));

/** "Orlando airport", "Orlando airport (MCO)"; a station or a venue by its own name. */
export function airportWords(place: PlaceRef | null | undefined, options: { code?: boolean } = {}): string {
  if (!place) return "the airport";
  if (place.kind !== "airport") return place.name;
  const name = place.locality ? `${place.locality} airport` : place.name && place.name !== place.iata ? place.name : `${place.iata ?? "the"} airport`;
  return options.code && place.iata && !name.includes(place.iata) ? `${name} (${place.iata})` : name;
}

const lower = (text: string) => (text ? text.charAt(0).toLowerCase() + text.slice(1) : text);

/** "them", "you": who rides, as the object of a sentence. */
const whom = (subject: RideSubject) => (subject.yours ? "you" : "them");

/** The organizer's first name, to tell "you" from a name. */
function organizerOf(view: Pick<RidesView, "data">) {
  return view.data.people.find((person) => person.role === "organizer") ?? null;
}

/** The driver as the screen says it: "You" when it is the organizer herself. */
function driverWords(view: Pick<RidesView, "data">, subject: RideSubject): { name: string; you: boolean } | null {
  if (!subject.driver) return null;
  const you = organizerOf(view)?.id === subject.driver.personId;
  return { name: you ? "You" : subject.driver.name, you };
}

/** "Uber", "Lyft", "A taxi", "A shuttle", "A car": what kind of car is on record. */
function carWords(subject: RideSubject): string {
  const ride = subject.ride;
  if (!ride) return "A car";
  const named = ride.vendorName ?? (ride.provider ? providerName(ride.provider) : null);
  if (named && /^(uber|lyft)$/i.test(named)) return named.charAt(0).toUpperCase() + named.slice(1).toLowerCase();
  const type = ride.details.kind === "ride" ? ride.details.rideType : undefined;
  return type === "taxi" ? "A taxi" : type === "shuttle" ? "A shuttle" : "A car";
}

// --- the first step's question -------------------------------------------------------------------

/**
 * The sentence the first step opens with: who lands where and when, counted from the flights.
 *   "Nine people land at Orlando airport on Sat Dec 19." / "Megan lands at …" / "You land at …"
 */
export function headline(view: RidesView, model: RidesModel): { title: string; lead: string } {
  const subjects = model.arrivals;
  const personIds = [...new Set(subjects.flatMap((subject) => subject.personIds))];
  const organizer = organizerOf(view);
  const onlyYou = personIds.length === 1 && organizer?.id === personIds[0];
  const one = personIds.length === 1;
  const flying = subjects.every((subject) => subject.rows.every((row) => row.mode === "flight"));
  const who = onlyYou ? "You" : one ? (view.data.people.find((person) => person.id === personIds[0])?.name.split(/\s+/)[0] ?? "One person") : `${countWord(personIds.length)} people`;
  const verb = flying ? (one && !onlyYou ? "lands" : "land") : one && !onlyYou ? "arrives" : "arrive";

  const places = [...new Set(subjects.map((subject) => (subject.airport ? airportWords(subject.airport) : null)).filter((name): name is string => name !== null))];
  const days = [...new Set(subjects.flatMap((subject) => subject.moments.map((moment) => localDateOf(moment.at.at, moment.at.tz))))].sort();
  const where = places.length === 1 ? ` at ${places[0]}` : "";
  const when = days.length === 0 ? "" : days.length === 1 ? ` on ${dayWords(days[0])}` : ` between ${dayWords(days[0])} and ${dayWords(days[days.length - 1])}`;

  const title = `${who} ${verb}${where}${when}.`;
  const lead = onlyYou
    ? model.openCount > 0
      ? "Here’s how you can get from there to where you’re staying."
      : "Your ride is chosen."
    : model.openCount > 0
      ? "Here’s who needs a ride."
      : model.toReserve.length > 0
        ? "Everyone’s ride is chosen. One still has to be reserved."
        : "Everyone has a ride.";
  return { title, lead };
}

// --- one ride, in words ---------------------------------------------------------------------------

/** "UA 2041 from Portland"; for landings that share a ride, each with its time. */
export function flightsLine(subject: RideSubject, clock: Clock): string {
  const landing = subject.direction === "arrival";
  // Two households on one flight are one flight: it is said once.
  const moments = subject.moments.filter((moment, index, all) => all.findIndex((other) => other.flight === moment.flight && other.at.at === moment.at.at && other.otherEnd === moment.otherEnd) === index);
  const parts = moments.map((moment, index) => {
    const flight = [moment.flight, moment.otherEnd ? `${landing ? "from" : "to"} ${moment.otherEnd}` : null].filter(Boolean).join(" ");
    const time = moments.length > 1 && index > 0 ? ` at ${clock(moment.at.at, moment.at.tz)}` : "";
    return `${flight || (landing ? "Arriving" : "Leaving")}${time}`;
  });
  return parts.join(", then ");
}

/** "They land 30 minutes apart, so one trip can meet both." Null for a single landing. */
export function togetherLine(subject: RideSubject): string | null {
  if (subject.direction !== "arrival" || subject.moments.length < 2) return null;
  const first = Date.parse(subject.moments[0].at.at);
  const last = Date.parse(subject.moments[subject.moments.length - 1].at.at);
  const gap = Math.round((last - first) / 60_000);
  const both = subject.moments.length === 2 ? "both" : `all ${subject.moments.length}`;
  return gap === 0 ? `They land together, so one trip meets ${both}.` : `They land ${gap} ${gap === 1 ? "minute" : "minutes"} apart, so one trip can meet ${both}.`;
}

/** Where a ride stands, as a word plus a shape. */
export function statusOf(view: Pick<RidesView, "data">, subject: RideSubject, clock: Clock): StatusWords {
  const at = subject.pickupAt ? ` at ${clock(subject.pickupAt.at, subject.pickupAt.tz)}` : "";
  const them = whom(subject);
  switch (subject.how) {
    case "pickup": {
      const driver = driverWords(view, subject);
      const who = driver ? (driver.you ? "You’re" : `${driver.name} is`) : "Someone is";
      if (subject.direction === "arrival") return { kind: "done", words: `${who} picking ${them} up${at}` };
      if (subject.direction === "departure") return { kind: "done", words: `${who} driving ${them}${at}` };
      return { kind: "done", words: `${who} driving${at}` };
    }
    case "car": {
      const car = carWords(subject);
      if (subject.settled) return { kind: "done", words: `${car} booked${subject.pickupAt ? ` for ${clock(subject.pickupAt.at, subject.pickupAt.tz)}` : ""}` };
      if (subject.ride?.status === "looking") return { kind: "going", words: "Still looking for a car" };
      return { kind: "going", words: `Car planned${subject.pickupAt ? ` for ${clock(subject.pickupAt.at, subject.pickupAt.tz)}` : ""}, not reserved yet` };
    }
    case "own":
      return { kind: "done", words: subject.yours ? "You’ve got it" : "They’ve got it" };
    case "rental":
      // The answer is on record; whether the car itself is booked is Car's to say, and is said here too.
      return subject.rental ? { kind: "done", words: "Riding in the rental car" } : { kind: "going", words: "Riding in the rental car, once it’s booked" };
    case "undecided":
      if (subject.over) return { kind: "none", words: "No ride was arranged" };
      // Whoever was driving has said no: say so, where the ride is (decision 9).
      if (subject.driverGone) return { kind: "wait", words: `${subject.driverGone} can’t make it, so nobody is driving yet` };
      if (subject.direction === "other") return { kind: "wait", words: "Not chosen yet: drive, or book a car" };
      if (subject.ride) return { kind: "wait", words: "Pickup planned, nobody is driving yet" };
      if (subject.rows.some((row) => row.ride.state === "needs_ride")) return { kind: "wait", words: subject.yours ? "No ride chosen yet" : "Needs a ride" };
      return { kind: "wait", words: "No ride chosen yet" };
  }
}

/** The quiet line under a settled ride: where, and the times that matter around it. */
export function detailOf(view: Pick<RidesView, "data">, subject: RideSubject, clock: Clock): string {
  const parts: string[] = [];
  const airport = airportWords(subject.airport, { code: true });
  const first = subject.moments[0];
  const last = subject.moments[subject.moments.length - 1];
  if (subject.direction === "arrival") {
    if (subject.how === "pickup" && subject.door) parts.push(`${subject.door}, ${airport}.`);
    if (first) {
      const lands = subject.moments.length > 1 ? `Landing ${clock(first.at.at, first.at.tz)} and ${clock(last.at.at, last.at.tz)}` : `Landing ${clock(first.at.at, first.at.tz)}`;
      parts.push(`${lands}${subject.how === "pickup" && subject.door ? "" : ` at ${airport}`}.`);
    }
    if (subject.how === "pickup" && subject.leaveAt) {
      const driver = driverWords(view, subject);
      parts.push(`${driver ? (driver.you ? "Leave" : `${driver.name} leaves`) : "Leave"} by ${clock(subject.leaveAt.at, subject.leaveAt.tz)}.`);
    }
  } else if (subject.direction === "departure") {
    if (first) parts.push(`${first.flight ?? "The flight"} leaves ${airport} at ${clock(first.at.at, first.at.tz)}.`);
    if ((subject.how === "undecided" || subject.how === "own" || subject.how === "rental") && subject.pickupAt) parts.push(`Leave by ${clock(subject.pickupAt.at, subject.pickupAt.tz)}.`);
  } else {
    const ends = [subject.from?.name, subject.to?.name].filter(Boolean);
    if (ends.length === 2) parts.push(`${ends[0]} to ${ends[1]}.`);
    else if (subject.to) parts.push(`To ${subject.to.name}.`);
  }
  // The flight was changed after this ride was arranged: say so beside the time it still has.
  if (subject.timeOff && subject.pickupAt) {
    parts.push(subject.direction === "arrival" ? `The flight’s time has changed: the ride is still set for ${clock(subject.pickupAt.at, subject.pickupAt.tz)}. Change it.` : `The flight’s time has changed: check the ${clock(subject.pickupAt.at, subject.pickupAt.tz)} ride still gets there.`);
  }
  if (subject.seatNote) parts.push(subject.seatNote);
  return parts.join(" ");
}

/**
 * A ride arranged for people who no longer count on it, as a question: "Paul and Renée no
 * longer need this pickup." and what happened, with when it was set for.
 */
export function orphanWords(view: Pick<RidesView, "data">, subject: RideSubject, clock: Clock): { title: string; sub: string; who: string } {
  const names = ridersText(view, subject, { you: false }) || "They";
  const one = subject.personIds.length === 1;
  const what = subject.how === "pickup" ? "pickup" : "ride";
  const driver = driverWords(view, subject);
  const when = subject.pickupAt ? `${clock(subject.pickupAt.at, subject.pickupAt.tz)} on ${dayOf(subject.pickupAt)}` : null;
  const was = subject.how === "pickup" && driver ? `${driver.you ? "You were" : `${driver.name} was`} driving${when ? ` at ${when}` : ""}.` : when ? `It was set for ${when}.` : "";
  return {
    title: `${names} no longer ${one ? "needs" : "need"} this ${what}.`,
    sub: [subject.orphan?.why, was, "It’s still on the schedule until you take it off."].filter(Boolean).join(" "),
    who: names,
  };
}

/** The question of the choosing step. */
export function chooseQuestion(view: Pick<RidesView, "data">, subject: RideSubject, clock: Clock): { title: string; lead: string } {
  const names = ridersText(view, subject);
  const count = subject.personIds.length;
  const expected = view.data.people.filter((person) => person.rsvpStatus !== "no").length;
  // A long list of names is a count; everyone is "everyone".
  const who = subject.alone ? "you" : count > 2 && count >= expected ? "everyone" : count > 4 ? (subject.yours ? `the ${count} of you` : `all ${count} of them`) : subject.yours ? lower(names) : names;
  if (subject.direction === "other") {
    return { title: `How will ${subject.alone || count === 0 ? "you" : who} get there?`, lead: subject.title ? `${subject.title}${subject.pickupAt ? `, ${dayOf(subject.pickupAt)} at ${clock(subject.pickupAt.at, subject.pickupAt.tz)}` : ""}.` : "Choose one. You can change it later." };
  }
  const airport = airportWords(subject.airport);
  const first = subject.moments[0];
  const last = subject.moments[subject.moments.length - 1];
  if (subject.direction === "arrival") {
    const lands = !first
      ? ""
      : subject.moments.length > 1
        ? first.at.at === last.at.at
          ? // Two households on one flight: one time, said once.
            `${subject.yours ? "You all land" : "They all land"} at ${clock(first.at.at, first.at.tz)} on ${dayOf(first.at)}, so one trip meets everyone.`
          : `They land at ${clock(first.at.at, first.at.tz)} and ${clock(last.at.at, last.at.tz)} on ${dayOf(first.at)}. ${togetherLine(subject) ?? ""}`
        : `${subject.alone ? "You land" : subject.personIds.length === 1 ? "Landing" : subject.yours ? "You land" : "They land"} at ${clock(first.at.at, first.at.tz)} on ${dayOf(first.at)}.`;
    return { title: `How will ${who} get from ${airport}?`, lead: lands.trim() || "Choose one. You can change it later." };
  }
  const leaves = first ? `${first.flight ?? "The flight"} leaves at ${clock(first.at.at, first.at.tz)} on ${dayOf(first.at)}.${subject.pickupAt ? ` Leave by ${clock(subject.pickupAt.at, subject.pickupAt.tz)}.` : ""}` : "Choose one. You can change it later.";
  return { title: `How will ${who} get to ${airport}?`, lead: leaves };
}

// --- tell everyone --------------------------------------------------------------------------------

export type TellLine = {
  /** Stable for a list key. */
  key: string;
  /** Who it is for: "Dana". */
  name: string;
  /** Their own line, ready to send: "Dana: Rob picks you up at door 4, Orlando airport, about 7:15 PM on Sat Dec 19." */
  text: string;
  direction: "arrival" | "departure";
};

/** Where people are staying, for someone making their own way: the street address when there is one. */
function stayWords(place: PlaceRef | null): string | null {
  if (!place) return null;
  const address = addressText(place);
  return address && address !== place.name ? `${place.name}, ${address}` : place.name;
}

function lineFor(view: Pick<RidesView, "data">, subject: RideSubject, clock: Clock, role: "rider" | "driver", riders: string): string | null {
  const landing = subject.direction === "arrival";
  const airport = airportWords(subject.airport);
  const first = subject.moments[0];
  const day = subject.pickupAt ? dayOf(subject.pickupAt) : first ? dayOf(first.at) : null;
  const on = day ? ` on ${day}` : "";
  const time = subject.pickupAt ? clock(subject.pickupAt.at, subject.pickupAt.tz) : null;
  const driver = driverWords(view, subject);
  const spot = subject.door ? `${lower(subject.door)}, ${airport}` : airport;

  if (role === "driver") {
    if (subject.how !== "pickup" || !time) return null;
    if (landing) return `You’re picking up ${riders} at ${spot}, about ${time}${on}.${subject.leaveAt ? ` Leave by ${clock(subject.leaveAt.at, subject.leaveAt.tz)}.` : ""}`;
    return `You’re driving ${riders} to ${airport}${on}. Leave at ${time}.`;
  }

  switch (subject.how) {
    case "pickup": {
      if (!driver) return null;
      if (landing) return `${driver.you ? "I’ll pick you up" : `${driver.name} picks you up`} at ${spot}${time ? `, about ${time}` : ""}${on}.`;
      return `${driver.you ? "I’ll drive you" : `${driver.name} drives you`} to ${airport}${on}.${time ? ` Be ready to leave at ${time}.` : ""}`;
    }
    case "car": {
      const car = carWords(subject);
      const booked = subject.ride !== null && isSettled(subject.ride);
      const where = landing ? `from ${airport}${subject.to ? ` to ${subject.to.name}` : ""}` : `to ${airport}`;
      // "An Uber", "A Lyft"; "A taxi" and "A car" already say theirs.
      const what = /^An? /.test(car) ? car : /^[AEIOU]/i.test(car) ? `An ${car}` : `A ${car}`;
      if (booked) return `${what} is booked to ${landing ? "bring" : "take"} you ${where}${time ? `, at ${time}` : ""}${on}.`;
      return `We’re booking you a car ${where}${time ? `, for about ${time}` : ""}${on}.`;
    }
    case "own": {
      if (landing) {
        const stay = stayWords(subject.to);
        return `You’re making your own way from ${airport}${on}.${stay ? ` We’re at ${stay}.` : ""}`;
      }
      const flight = first ? ` for your ${clock(first.at.at, first.at.tz)} flight` : "";
      return `You’re making your own way to ${airport}${on}.${time ? ` Leave by about ${time}${flight}.` : ""}`;
    }
    case "rental":
      return landing ? `You’re riding in the rental car from ${airport}${on}.` : `You’re riding in the rental car to ${airport}${on}.${time ? ` We leave by ${time}.` : ""}`;
    default:
      return null;
  }
}

/**
 * Each person's own line, ready to send. One for every grown-up who rides (a child rides with
 * a grown-up of their household, who is told), and one for whoever drives. The organizer is
 * the one telling: she has no line, and neither do the people who ride with her.
 */
export function tellLines(view: Pick<RidesView, "data">, model: RidesModel, clock: Clock): TellLine[] {
  const organizer = organizerOf(view);
  const byId = new Map(view.data.people.map((person) => [person.id, person]));
  const lines: TellLine[] = [];
  for (const subject of [...model.arrivals, ...model.departures]) {
    if (subject.direction === "other" || subject.how === "undecided" || subject.over) continue;
    const people = subject.personIds.map((id) => byId.get(id)).filter((person) => person !== undefined);
    const withHer = organizer !== null && subject.personIds.includes(organizer.id);
    // One line for each household on the ride, addressed to its grown-ups together: a couple
    // gets one message, not the same one twice (finding F48). A child rides with a grown-up of
    // their household, who is told; a household of children alone is told by name.
    const parties = [...new Set(people.map((person) => person.partyId))];
    for (const partyId of parties) {
      // Whoever rides with her is told in person.
      if (withHer) break;
      const household = people.filter((person) => person.partyId === partyId);
      const grownUps = household.filter((person) => person.ageGroup === "adult");
      const told = grownUps.length > 0 ? grownUps : household;
      const name = listOf(told.map((person) => firstNameOf(person.name)));
      const text = lineFor(view, subject, clock, "rider", "");
      if (text) lines.push({ key: `${subject.key}:${partyId}`, name, text: `${name}: ${text}`, direction: subject.direction });
    }
    if (subject.how === "pickup" && subject.driver && subject.driver.personId !== organizer?.id) {
      const riders = listOf(people.map((person) => (person.id === organizer?.id ? "me" : firstNameOf(person.name))));
      const text = lineFor(view, subject, clock, "driver", riders);
      if (text) lines.push({ key: `${subject.key}:driver`, name: subject.driver.name, text: `${subject.driver.name}: ${text}`, direction: subject.direction });
    }
  }
  return lines;
}

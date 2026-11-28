import "server-only";

import { TRIP_PARTS, type TripView } from "@/features/plans/trip";
import { planViewFrom } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import type { PlaceRef } from "@/lib/domain";
import { makePerson } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import { hartleyExample } from "@/lib/readiness/hartley-example";
import { addDays, localDateOf, zonedToUtc } from "@/lib/time";

// Sample trips for the gallery at /dev/kit/plans/trip: the worked example of product spec 11.5
// (the Hartley family Christmas, built by hand in src/lib/readiness/hartley-example.ts), bent
// into each state a trip's own screen has to read well in. Nothing here touches the database:
// the rows are made in memory and run through the real plan view, so what the gallery shows
// is what a real plan in that state shows. Not served in production.

export const TRIP_STATES = {
  example: "23 days out, as every new account sees it",
  "all-set": "Nothing left to do: every star is lit",
  waiting: "Nothing needs her; two things are only waiting",
  "under-way": "Day 3 of the trip",
  over: "A week after: it is in her sky",
  "put-away": "Put away",
  work: "The same plan as an event at work: no family words",
  long: "A very long name, and thirty people",
  solo: "A trip for one, nothing arranged yet",
} as const;
export type TripState = keyof typeof TRIP_STATES;

const HOME: PlaceRef = { kind: "home", name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

/** Someone to look at the samples as: nobody real, and the owner of every sample plan. */
function sampleUser(ownerId: string, now: Date): SessionUser {
  return {
    id: ownerId,
    email: "lydia@example.com",
    name: "Lydia Hartley",
    home: HOME,
    homeAirportIata: "MSP",
    timeStyle: "12h_with_24h",
    militaryStyle: "1441",
    show24hEverywhere: false,
    units: "imperial",
    theme: "system",
    currency: "USD",
    clockShowsWeather: true,
    exampleState: "seeded",
    createdAt: now,
    updatedAt: now,
  };
}

/** Everything settled: what is not booked is marked "not needed", everyone has replied, every to-do is done. */
function settled(data: PlanData): PlanData {
  const kept = data.bookings.filter((booking) => booking.status === "booked" || booking.status === "done").filter((booking) => booking.kind !== "shipment");
  const kinds = new Set(kept.map((booking) => booking.kind));
  return {
    ...data,
    plan: { ...data.plan, kindsNotNeeded: data.plan.kindsInUse.filter((kind) => !kinds.has(kind)) },
    bookings: kept,
    arrivals: data.arrivals.map((arrival) => ({ ...arrival, rideNeed: "own_car" as const })),
    people: data.people.map((person) => ({ ...person, rsvpStatus: "yes" as const })),
    items: data.items.filter((item) => !item.isKeyMoment || (item.startsAt !== null && item.place !== null)),
    tasks: data.tasks.map((task) => ({ ...task, done: true, doneAt: new Date(0) })),
  };
}

const LONG_NAMES = ["Bartholomew", "Wilhelmina", "Maximilian", "Anastasia", "Christopher", "Alexandria", "Sebastian", "Evangeline", "Montgomery", "Persephone", "Nathaniel", "Clementine", "Fitzgerald", "Guinevere", "Theodore", "Josephine", "Benedict", "Henrietta", "Augustus", "Rosalind", "Leopold"];

export function sampleTrip(state: TripState, realNow: Date): { user: SessionUser; view: TripView } {
  const today = localDateOf(realNow, HOME.tz);
  const example = hartleyExample(today);
  let data = example.data;
  let now = example.now;

  if (state === "all-set") data = settled(data);
  if (state === "waiting") {
    const done = settled(data);
    // The box on its way and the grocery order whose window has not opened are left as they are.
    const waiting = example.data.bookings.filter((booking) => booking.kind === "shipment" || (booking.kind === "meal" && booking.status === "planned"));
    data = { ...done, plan: { ...done.plan, kindsNotNeeded: done.plan.kindsNotNeeded.filter((kind) => kind !== "shipment" && kind !== "meal") }, bookings: [...done.bookings, ...waiting] };
  }
  if (state === "under-way") now = zonedToUtc(`${addDays(example.start, 2)}T15:00`, data.plan.tz);
  if (state === "over") now = zonedToUtc(`${addDays(example.end, 6)}T15:00`, data.plan.tz);
  if (state === "put-away") data = { ...data, plan: { ...data.plan, archivedAt: now } };
  if (state === "work") data = { ...data, plan: { ...data.plan, template: "work", workMode: "event", title: "Q1 Sales Kickoff" } };
  if (state === "long") {
    const party = data.parties[0];
    const more = LONG_NAMES.map((name, index) => makePerson(party, `${name} Featherstonehaugh-Montgomery`, { id: `long-${index}`, rsvpStatus: index % 3 === 0 ? "invited" : index % 7 === 0 ? "no" : "yes" }));
    data = {
      ...data,
      plan: { ...data.plan, title: "The Hartley, Okafor and Featherstonehaugh-Montgomery Families’ Fortieth Anniversary Reunion Weekend", expectedPeople: 30 },
      people: [...data.people, ...more],
    };
  }
  if (state === "solo") {
    const me = data.people.filter((person) => person.role === "organizer");
    data = {
      ...data,
      plan: { ...data.plan, template: "trip", title: "Lisbon", expectedPeople: 1, kindsInUse: ["flight", "lodging", "car", "ride"] },
      parties: data.parties.filter((party) => me.some((person) => person.partyId === party.id)),
      people: me,
      arrivals: [],
      bookings: data.bookings.filter((booking) => booking.kind === "car"),
      items: [],
      tasks: [],
      expenses: [],
      settlements: [],
    };
  }

  const user = sampleUser(data.plan.ownerId, now);
  return { user, view: planViewFrom(data, user, { now, include: TRIP_PARTS }) };
}

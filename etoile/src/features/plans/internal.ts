import "server-only";

// Shared by the plan actions and the example seed: the pieces of making a plan. Not actions
// (nothing here checks who is asking); the callers do that.

import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { schema } from "@/db";
import { isUniqueViolation } from "@/db/errors";
import type { NewBooking, NewParty, NewPerson, NewSite, NewTask, Plan } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { emptyBookingDetails, hasCoordinates, placeRefSchema, type BookingKind, type PlaceRef } from "@/lib/domain";
import { addressIsHeld } from "@/lib/guest";
import { newId } from "@/lib/ids";
import { mainAirportNear } from "@/lib/places";
import { findFreeSlug } from "@/lib/slugs";
import { defaultReplyDeadline, seededTasksFor, templateConfig } from "@/lib/templates";
import { addDays, localDateOf } from "@/lib/time";
import type { NamedPerson } from "./new-plan";

/** A transaction handle or the database itself: both run queries the same way. */
export type DbOrTx = Pick<Db, "select" | "insert" | "update" | "delete">;

// --- places from a form ---------------------------------------------------------------------------

/**
 * Reads a place a form sent: the JSON of a PlaceRef, as the place and airport typeaheads hand
 * it over. Null when the field is empty; "invalid" when it holds something else.
 */
export function readPlaceField(value: string): PlaceRef | null | "invalid" {
  if (!value) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return "invalid";
  }
  const parsed = placeRefSchema.safeParse(raw);
  return parsed.success ? parsed.data : "invalid";
}

/**
 * A place used exactly as typed ("Grandma's lake house") because the search did not know it.
 * It has no coordinates, which is how the rest of the app knows it is unmatched: weather and
 * the clock wait until it is matched. Its zone is borrowed from where the plan sets out.
 */
export function typedPlace(name: string, tz: string): PlaceRef {
  return { kind: "venue", name: name.slice(0, 200), tz };
}

// --- the share page's address ---------------------------------------------------------------------

/**
 * A free address for a share page, starting from the plan's name. An address somebody else
 * gave up a moment ago is still held for them (finding S17), so it is not free for `ownerId`.
 */
export async function freeSiteSlug(db: DbOrTx, text: string, ownerId?: string): Promise<string> {
  return findFreeSlug(text, async (slug) => {
    const taken = await db.select({ id: schema.sites.id }).from(schema.sites).where(eq(schema.sites.slug, slug)).limit(1);
    if (taken.length > 0) return true;
    return ownerId ? addressIsHeld(slug, ownerId) : false;
  });
}

/**
 * Runs `work` with a free slug, and again with another one if somebody took that slug in the
 * meantime (the unique index on sites.slug has the last word). `work` should be one
 * transaction, so a lost race leaves nothing behind.
 */
export async function withFreeSlug<T>(db: DbOrTx, text: string, work: (slug: string) => Promise<T>, ownerId?: string): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    // After a lost race, a random tail makes the next try all but certain to be free.
    const slug = await freeSiteSlug(db, attempt === 0 ? text : `${text} ${newId().slice(0, 5)}`, ownerId);
    try {
      return await work(slug);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

// --- rows a new plan starts with ------------------------------------------------------------------

const NEEDED_TITLES: Record<BookingKind, (place: string | null) => string> = {
  flight: (place) => (place ? `Flights to ${place}` : "Flights"),
  lodging: (place) => (place ? `A place to stay in ${place}` : "A place to stay"),
  car: (place) => (place ? `A car in ${place}` : "A car"),
  ride: () => "Rides",
  meal: () => "Food",
  shipment: () => "Send ahead",
};

/**
 * The "Needs you" booking a plan starts with for one of its tools: no details yet, so the tool
 * works them out from the plan when the person opens it, and nothing here can go stale.
 */
export function neededBooking(plan: Pick<Plan, "id" | "destination">, kind: BookingKind): NewBooking {
  const destination = plan.destination;
  const place = destination ? (destination.kind === "airport" && destination.locality ? destination.locality : destination.name) : null;
  return {
    id: newId(),
    planId: plan.id,
    kind,
    status: "needed",
    title: NEEDED_TITLES[kind](place),
    details: emptyBookingDetails(kind),
  };
}

/**
 * The tasks the plan's template seeds, as rows. Pass `today` (the local date the plan is being
 * made) so that no to-do starts out already overdue.
 */
export function seededTaskRows(plan: Pick<Plan, "id" | "template" | "workMode" | "startDate" | "endDate" | "destination" | "origin">, today?: string | null): NewTask[] {
  return seededTasksFor(plan, today).map((task, index) => ({
    id: newId(),
    planId: plan.id,
    kind: "todo" as const,
    title: task.title,
    essential: task.essential,
    dueDate: task.dueDate,
    source: "template" as const,
    ruleKey: task.ruleKey,
    sortOrder: index,
  }));
}

/**
 * The draft share page a plan starts with, from its template. Pass `today` (the local date the
 * plan is being made) so that its reply deadline is never a day that has already passed.
 */
export function draftSite(
  plan: Pick<Plan, "id" | "template" | "workMode" | "title" | "expectedPeople" | "startDate" | "endDate" | "destination" | "origin">,
  slug: string,
  hostName: string | null,
  today?: string | null,
): NewSite {
  const { site, key } = templateConfig(plan);
  return {
    id: newId(),
    planId: plan.id,
    slug,
    status: "draft",
    access: site.access,
    theme: site.theme,
    accent: site.accent,
    title: plan.title,
    hostLine: hostName && (key === "family_event" || key === "work_event") ? `Hosted by ${hostName}` : null,
    repliesOpen: site.repliesOpen,
    replyDeadline: defaultReplyDeadline(plan, today),
    replyByParty: site.replyByParty,
    allowMaybe: site.allowMaybe,
    whoIsComing: site.whoIsComing,
    unpublishOn: defaultUnpublishOn(plan),
    sections: site.sections,
    rsvpQuestions: site.rsvpQuestions.map((question) => ({ ...question, id: newId() })),
  };
}

/** A page takes itself down 30 days after the plan ends (product spec 9.3). Null without dates. */
export function defaultUnpublishOn(plan: Pick<Plan, "startDate" | "endDate">): string | null {
  const last = plan.endDate ?? plan.startDate;
  return last ? addDays(last, 30) : null;
}

// --- home, once it is known (decision 12) ---------------------------------------------------------

/**
 * True for a starting point that was never known: the home guessed from the phone's clock at
 * sign-up, which is a city's name and a zone and nothing else. A home chosen from the list has
 * coordinates (and a country); a guess has neither, and is never used as if it were known.
 */
export function originIsAGuess(origin: PlaceRef): boolean {
  return origin.kind === "home" && !hasCoordinates(origin);
}

/** Her home as a plan's starting point: the place alone, without the phone number kept beside it. */
function homeAsOrigin(home: PlaceRef): PlaceRef {
  const { phone: _phone, notes: _notes, ...place } = home;
  void _phone;
  void _notes;
  return { ...place, kind: "home" };
}

/**
 * Makes `place` her home: the answer to "Where are you starting from?", the first time a plan
 * needed to know. The home clock moves with it and her home airport is the one most people
 * near it fly from (she can change both under You). Returns the home now stored.
 */
export async function adoptHome(tx: DbOrTx, user: Pick<SessionUser, "id" | "home">, place: PlaceRef): Promise<PlaceRef> {
  const clockPlace = homeAsOrigin(place);
  // Her phone number is kept with her home place and moves house with her.
  const home: PlaceRef = { ...clockPlace, ...(user.home.phone ? { phone: user.home.phone } : {}) };
  await tx.update(schema.users).set({ home, homeAirportIata: mainAirportNear(place) }).where(eq(schema.users.id, user.id));
  const moved = await tx
    .update(schema.clocks)
    .set({ place: clockPlace, label: null })
    .where(and(eq(schema.clocks.userId, user.id), eq(schema.clocks.isHome, true)))
    .returning({ id: schema.clocks.id });
  if (moved.length === 0) await tx.insert(schema.clocks).values({ userId: user.id, place: clockPlace, isHome: true, sortOrder: 0 });
  return home;
}

/**
 * Once her home is known, every plan of hers whose starting point was only the guess takes it
 * (decision 12), and what follows from the starting point is worked out again: her own
 * household sets out from there, and the to-dos the template gives a plan like this now that
 * its two ends are known (the passport check for a trip abroad) are added if they are missing.
 * The starting airport and "Leave home by" read the plan's starting point, so they follow by
 * themselves. Returns how many plans changed.
 *
 *   await plansTakeHome(tx, user.id, home);      // in the action that sets her home
 */
export async function plansTakeHome(tx: DbOrTx, userId: string, home: PlaceRef, now: Date = new Date()): Promise<number> {
  if (!hasCoordinates(home)) return 0;
  const origin = homeAsOrigin(home);
  const today = localDateOf(now, origin.tz);
  const plans = await tx.select().from(schema.plans).where(and(eq(schema.plans.ownerId, userId), eq(schema.plans.isExample, false)));
  let changed = 0;
  for (const plan of plans) {
    if (!originIsAGuess(plan.origin)) continue;
    const next = { ...plan, origin, tz: plan.destination?.tz ?? origin.tz };
    await tx.update(schema.plans).set({ origin: next.origin, tz: next.tz }).where(eq(schema.plans.id, plan.id));
    // Her own household sets out from where the plan does.
    const parties = await tx.select({ id: schema.parties.id, origin: schema.parties.origin }).from(schema.parties).where(eq(schema.parties.planId, plan.id));
    for (const party of parties) {
      if (party.origin && originIsAGuess(party.origin)) await tx.update(schema.parties).set({ origin }).where(eq(schema.parties.id, party.id));
    }
    // To-dos that a plan with these two ends starts with, and this one never got.
    const existing = await tx.select({ ruleKey: schema.tasks.ruleKey, sortOrder: schema.tasks.sortOrder }).from(schema.tasks).where(eq(schema.tasks.planId, plan.id));
    const have = new Set(existing.map((task) => task.ruleKey).filter((key): key is string => key !== null));
    const missing = seededTaskRows(next, today).filter((task) => task.ruleKey && !have.has(task.ruleKey));
    if (missing.length > 0) {
      const last = existing.reduce((max, task) => Math.max(max, task.sortOrder), -1);
      await tx.insert(schema.tasks).values(missing.map((task, index) => ({ ...task, sortOrder: last + 1 + index })));
    }
    changed += 1;
  }
  return changed;
}

// --- people ---------------------------------------------------------------------------------------

const lastWord = (name: string) => name.trim().split(/\s+/).pop() ?? name;

/**
 * The households (or groups, or teams) and people a new plan starts with: the organizer, who is
 * coming, and everyone named in the flow. For a family get-together, people who share a last
 * name start in one household ("Hartley household"); otherwise everyone starts as a party of
 * one, named after them. The Who's coming tool regroups freely.
 */
export function startingPeople(
  plan: Pick<Plan, "id" | "template" | "origin">,
  organizer: Pick<SessionUser, "name" | "email">,
  named: NamedPerson[],
  now: Date,
): { parties: NewParty[]; people: NewPerson[] } {
  const parties: NewParty[] = [];
  const people: NewPerson[] = [];
  const byKey = new Map<string, NewParty>();
  const groupBySurname = plan.template === "family_event";

  const partyFor = (name: string, isOrganizer: boolean): NewParty => {
    const words = name.trim().split(/\s+/);
    const shared = groupBySurname && words.length >= 2;
    const key = shared ? `surname:${lastWord(name).toLowerCase()}` : `person:${name.toLowerCase()}`;
    let party = byKey.get(key);
    if (!party) {
      party = {
        id: newId(),
        planId: plan.id,
        name: shared ? `${lastWord(name)} household` : name,
        // The organizer's household sets out from where the plan does.
        origin: isOrganizer ? plan.origin : null,
        sortOrder: parties.length,
      };
      byKey.set(key, party);
      parties.push(party);
    }
    return party;
  };

  const organizerName = organizer.name.trim() || "Me";
  people.push({
    id: newId(),
    planId: plan.id,
    partyId: partyFor(organizerName, true).id!,
    name: organizerName,
    email: organizer.email,
    role: "organizer",
    canDrive: true,
    // The person making the plan is coming.
    rsvpStatus: "yes",
    rsvpAt: now,
    rsvpVia: "organizer",
  });

  for (const person of named) {
    // Typing your own name in the box does not make two of you.
    if (person.name.toLowerCase() === organizerName.toLowerCase()) continue;
    people.push({
      id: newId(),
      planId: plan.id,
      partyId: partyFor(person.name, false).id!,
      name: person.name,
      email: person.email,
      role: "guest",
    });
  }
  return { parties, people };
}

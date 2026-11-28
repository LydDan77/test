import "server-only";

import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Person, Plan, Site } from "@/db/schema";
import { isSiteLive } from "@/lib/domain";
import { isToken } from "@/lib/ids";
import { isValidSlug } from "@/lib/slugs";
import { localDateOf } from "@/lib/time";
import { isSiteUnlocked } from "./passcode";
import { toPublicParty, toPublicPerson, toPublicPlan, toPublicSite, type PublicParty, type PublicPerson, type PublicPlan, type PublicSite, type Viewer } from "./public-data";

// Who is looking at a share page.
//
//   findGuestByToken(slug, token)   the household (and person) a personal link belongs to
//   visitorFor(slug, token?)        what this visitor may see: nothing, the page, or the page as a guest
//
// A guest link is /[slug]/g/[guestToken]. The token is the permission, and it only works on
// the page of the plan it belongs to: it is looked up together with the slug, in one query, so
// a token from one plan can never open another plan's page.
//
// What these hand back is safe to hold in a page: the short public lists of ./public-data,
// never the database rows. A row carries the household's token, the organizer's private notes
// about a guest, emails, phone numbers, the budget and the view count, and whatever a component
// holds can reach the browser. The rows stay inside this file.

/** @deprecated The page a visitor holds is a PublicSite now. Kept so old imports still compile. */
export type SiteWithoutSecret = PublicSite;

/**
 * The plan as a visitor's page may hold it, plus the owner's id for server code.
 *
 * `ownerId` is there so a page or a guest action can load the plan:
 *   toPublicPlanData(await loadPlanData({ id: visitor.plan.ownerId }, visitor.plan.id), visitor.viewer)
 * It is deliberately not an ordinary property: it is left out when the object is listed,
 * spread, turned into JSON or passed to a Client Component, so it never reaches a browser.
 */
export type VisitorPlan = PublicPlan & { readonly ownerId: string };

/**
 * The person a personal link is for, as their own page may hold them: the public fields, and
 * what they told the host themselves (their reply, what they eat, their message), so their own
 * page can show it back. Never their email or phone, and never the organizer's notes about them.
 */
export type GuestPerson = PublicPerson & Pick<Person, (typeof OWN_ANSWERS)[number]>;

const OWN_ANSWERS = ["childAge", "dietaryTags", "dietaryNote", "accessNote", "canDrive", "vehicleSeats", "rsvpAt", "rsvpAnswers", "messageToHost"] as const satisfies readonly (keyof Person)[];

export type Guest = {
  /** The page, with the sections a guest may see. */
  site: PublicSite;
  plan: VisitorPlan;
  /** The household the link belongs to: its id, its name, its place in the list. */
  party: PublicParty;
  /** Set when the link is one person's own, not the household's. */
  person: GuestPerson | null;
};

export type VisitorOptions = {
  /** The current time. Defaults to the clock; pass one in a test. It decides whether the page's take-down day has come. */
  now?: Date;
};

function visitorPlan(plan: Plan, viewer: Viewer): VisitorPlan {
  // A guest holds the plan's place whole; anyone else a home or a stay without its street.
  const shown = toPublicPlan(plan, viewer === "guest");
  // Not enumerable: readable by server code, never listed, spread or serialized.
  return Object.defineProperty(shown, "ownerId", { value: plan.ownerId, enumerable: false }) as VisitorPlan;
}

function guestPerson(person: Person): GuestPerson {
  const own = {} as Pick<Person, (typeof OWN_ANSWERS)[number]>;
  for (const key of OWN_ANSWERS) Object.assign(own, { [key]: person[key] });
  return { ...toPublicPerson(person), ...own };
}

async function findPublishedSite(slug: string, now: Date): Promise<{ site: Site; plan: Plan } | null> {
  if (typeof slug !== "string" || !isValidSlug(slug)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ site: schema.sites, plan: schema.plans })
    .from(schema.sites)
    .innerJoin(schema.plans, eq(schema.plans.id, schema.sites.planId))
    .where(and(eq(schema.sites.slug, slug), eq(schema.sites.status, "published")))
    .limit(1);
  if (!row) return null;
  // A page takes itself down on its take-down day: from then on it is not there, for anyone.
  return isSiteLive(row.site, localDateOf(now, row.plan.tz)) ? row : null;
}

async function findGuest(site: Site, plan: Plan, token: unknown): Promise<Guest | null> {
  // Shape first: junk never reaches the database, and never appears in a query error.
  if (!isToken(token)) return null;
  const db = await getDb();
  const held = { site: toPublicSite(site, "guest"), plan: visitorPlan(plan, "guest") };

  // The household's link. The party must belong to this page's plan.
  const [party] = await db
    .select()
    .from(schema.parties)
    .where(and(eq(schema.parties.guestToken, token), eq(schema.parties.planId, plan.id)))
    .limit(1);
  if (party) return { ...held, party: toPublicParty(party), person: null };

  // One person's own link.
  const [own] = await db
    .select({ person: schema.people, party: schema.parties })
    .from(schema.people)
    .innerJoin(schema.parties, and(eq(schema.parties.id, schema.people.partyId), eq(schema.parties.planId, schema.people.planId)))
    .where(and(eq(schema.people.guestToken, token), eq(schema.people.planId, plan.id)))
    .limit(1);
  return own ? { ...held, party: toPublicParty(own.party), person: guestPerson(own.person) } : null;
}

/**
 * The guest a personal link belongs to, or null. Null covers every miss alike: no such page,
 * a page that is not published or has passed its take-down day, a token that is not one, a
 * token of another plan.
 *
 * What comes back is safe to hold: `party.id`, `person?.id` and `plan.id` are the ids a guest
 * action writes with, and `plan.ownerId` loads the plan (see VisitorPlan).
 *
 * Call rateLimit() first in a guest action. Guessing a token is hopeless (256 random bits);
 * the limit is there for the work each try costs.
 */
export async function findGuestByToken(slug: string, token: unknown, options: VisitorOptions = {}): Promise<Guest | null> {
  const found = await findPublishedSite(slug, options.now ?? new Date());
  if (!found) return null;
  return findGuest(found.site, found.plan, token);
}

export type SiteVisitor =
  /** No such page, it is not published, or its take-down day has come. Render the not-found page. */
  | { state: "not_found" }
  /** The page asks for its passcode and this browser has not entered it. Show only the passcode form. */
  | { state: "locked"; title: string }
  | {
      state: "open";
      /**
       * "guest": opened a personal link, or entered the passcode. Sees guests-only sections.
       * "everyone": has only the address. Decide what they see with sectionIsVisibleTo().
       */
      viewer: "everyone" | "guest";
      /** The page, already cut down to the sections this visitor may see. */
      site: PublicSite;
      plan: VisitorPlan;
      /** Whose link it is, when it is a personal link. */
      party: PublicParty | null;
      person: GuestPerson | null;
    };

/**
 * What the visitor of /[slug] (or /[slug]/g/[guestToken]) may see, per product spec 9.3:
 *  - a personal link always opens its own page, as a guest;
 *  - a page with a passcode is locked until this browser has entered it, then open as a guest;
 *  - a page without one is open to anyone with the address, as "everyone";
 *  - from its take-down day on (sites.unpublishOn), a page is not found, for every visitor.
 * Everything in the answer is safe to hold in a page (see the note at the top of this file).
 * Reads cookies, so call it inside <Suspense> or in an action.
 */
export async function visitorFor(slug: string, guestToken?: unknown, options: VisitorOptions = {}): Promise<SiteVisitor> {
  const found = await findPublishedSite(slug, options.now ?? new Date());
  if (!found) return { state: "not_found" };
  const { site, plan } = found;

  if (guestToken !== undefined) {
    const guest = await findGuest(site, plan, guestToken);
    // A wrong token is not a reason to show the ordinary page: the address was wrong.
    if (!guest) return { state: "not_found" };
    return { state: "open", viewer: "guest", site: guest.site, plan: guest.plan, party: guest.party, person: guest.person };
  }

  if (site.access === "passcode") {
    // A page set to "passcode" with none stored stays shut: nobody can have entered it.
    if (!(await isSiteUnlocked(site))) return { state: "locked", title: site.title };
    return { state: "open", viewer: "guest", site: toPublicSite(site, "guest"), plan: visitorPlan(plan, "guest"), party: null, person: null };
  }
  return { state: "open", viewer: "everyone", site: toPublicSite(site, "everyone"), plan: visitorPlan(plan, "everyone"), party: null, person: null };
}

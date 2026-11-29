import "server-only";

import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { dietFieldText } from "@/features/people/words";
import { findPlanData } from "@/features/plans/queries";
import { planViewFrom } from "@/features/plans/view";
import type { PlanView } from "@/features/plans/view-types";
import { planPeopleStars, seedFromId } from "@/lib/constellation";
import type { RsvpAnswers, UnitSystem } from "@/lib/domain";
import { toPublicPlanData, visitorFor, type PublicPlanData } from "@/lib/guest";
import type { PlanData } from "@/lib/plan-data";
import { sharePageModel, type SharePageInput, type SharePageModel } from "./model";

// What a share page starts from: who is looking, and the page worked out for them.
//
//   const loaded = await loadSharePage(slug, guestToken, { now });
//   loaded.state   "not_found" | "locked" | "open"
//   loaded.page    everything the page shows (./model)
//
// This is the one place on the public side that holds a PlanData, and it holds it for the
// length of one function: the rows are turned into the public copy (toPublicPlanData), a few
// safe answers are worked out from them, and they are dropped. What leaves this file is the
// page's model and nothing else. The safe answers, and why each is safe:
//
//   shape      who has said yes, star by star, with no id and no name: for a visitor who has
//              only the address and may not hold the list of people. It says no more than the
//              count the page already shows.
//   own        what the people of THIS household told the host themselves (what they cannot
//              eat, their answers, their note), so their own page can show it back. Never
//              anybody else's.
//   flights    the search for flights the planner has for this household, as links to open.
//              A link carries the search (airports, dates, how many), never a name, a code or
//              a price (see ProposalWithLinks in the plan view).
//   units      the organizer's units, for the forecast: a visitor has no settings.

/** A seller's site to open for this household's flights. */
export type FlightLink = { name: string; blurb: string; url: string };

export type GuestExtras = {
  /** What each person of this household has on record about food, as the text of a field. Keyed by person id. */
  diet: Record<string, string>;
  /** Their answers to her own questions, and their note to her. */
  answers: RsvpAnswers;
  message: string | null;
  /** The flight search for this household. Null when nothing is proposed for them. */
  flights: { summary: string; covered: boolean; coveredBy: string | null; links: FlightLink[] } | null;
};

export type LoadedSharePage =
  /** No such page, not up, taken down, past its day, or a link that is not one. All the same answer. */
  | { state: "not_found" }
  /** The page asks for its passcode and this browser has not entered it. */
  | { state: "locked"; slug: string; title: string }
  | {
      state: "open";
      page: SharePageModel;
      /** The personal link's token, when this is one: it goes back with every guest action. */
      token: string | null;
      units: UnitSystem;
      /** Only with a household's link. */
      extras: GuestExtras | null;
    };

type Owner = { id: string; home: PlanData["plan"]["origin"]; homeAirportIata: string | null; units: UnitSystem; timeStyle: "12h_with_24h" | "12h" | "24h"; militaryStyle: "1441" | "14:41" };

async function ownerOf(ownerId: string): Promise<Owner | null> {
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.users.id, home: schema.users.home, homeAirportIata: schema.users.homeAirportIata, units: schema.users.units, timeStyle: schema.users.timeStyle, militaryStyle: schema.users.militaryStyle })
    .from(schema.users)
    .where(eq(schema.users.id, ownerId))
    .limit(1);
  return row ?? null;
}

/** Who has said yes, star by star: the plan's figure for a visitor who may hold no names. */
export function anonymousShape(rows: Pick<PlanData, "plan" | "people">): NonNullable<SharePageInput["shape"]> {
  return planPeopleStars({ seed: seedFromId(rows.plan.id), people: rows.people }).stars.map((star) => ({ lit: star.state === "lit", mag: star.mag ?? 2 }));
}

function extrasFor(rows: PlanData, partyId: string, personId: string | null, view: PlanView<"booking"> | null): GuestExtras {
  const own = rows.people.filter((person) => person.partyId === partyId && (!personId || person.id === personId));
  const diet: Record<string, string> = {};
  for (const person of own) diet[person.id] = dietFieldText(person);
  const answered = own.find((person) => Object.keys(person.rsvpAnswers ?? {}).length > 0);
  const noted = own.find((person) => person.messageToHost);
  const proposal = view?.booking.flight.proposals.find((candidate) => candidate.partyIds.length === 1 && candidate.partyIds[0] === partyId) ?? view?.booking.flight.proposals.find((candidate) => candidate.partyIds.includes(partyId)) ?? null;
  return {
    diet,
    answers: answered?.rsvpAnswers ?? {},
    message: noted?.messageToHost ?? null,
    flights: proposal
      ? {
          summary: proposal.summary,
          covered: proposal.status === "covered",
          coveredBy: proposal.coveredBy ?? null,
          links: proposal.links.filter((link) => link.prefilled).slice(0, 3).map((link) => ({ name: link.name, blurb: link.blurb, url: link.url })),
        }
      : null,
  };
}

export type LoadOptions = {
  now: Date;
  /** Count this as one opening of the page (the organizer's "opened 31 times"). Only the page itself asks for it. */
  count?: boolean;
  /** Work out the flight search for the household too (the "How are you getting there?" screen). */
  flights?: boolean;
};

/**
 * The page at `slug` as this visitor may see it. With `guestToken`, the page of the household
 * (or the person) the link belongs to. Reads cookies and the database: call it inside
 * <Suspense>, in an action or in a route handler.
 */
export async function loadSharePage(slug: string, guestToken: string | undefined, options: LoadOptions): Promise<LoadedSharePage> {
  const { now } = options;
  const visitor = await visitorFor(slug, guestToken, { now });
  if (visitor.state === "not_found") return { state: "not_found" };
  if (visitor.state === "locked") return { state: "locked", slug, title: visitor.title };

  const [rows, owner] = await Promise.all([findPlanData({ id: visitor.plan.ownerId }, visitor.plan.id), ownerOf(visitor.plan.ownerId)]);
  if (!rows || !rows.site || !owner) return { state: "not_found" };

  const data: PublicPlanData = toPublicPlanData(rows, visitor.viewer);
  const page = sharePageModel({
    data,
    party: visitor.party,
    personId: visitor.person?.id ?? null,
    now,
    shape: visitor.viewer === "everyone" ? anonymousShape(rows) : undefined,
  });

  let extras: GuestExtras | null = null;
  if (visitor.party) {
    const view = options.flights ? planViewFrom(rows, owner, { now, include: ["booking"] }) : null;
    extras = extrasFor(rows, visitor.party.id, visitor.person?.id ?? null, view);
  }

  if (options.count) {
    // A plain counter, no tracking of people. A page that cannot count is still a page.
    try {
      const db = await getDb();
      await db
        .update(schema.sites)
        .set({ viewCount: sql`${schema.sites.viewCount} + 1`, updatedAt: sql`${schema.sites.updatedAt}` })
        .where(eq(schema.sites.id, rows.site.id));
    } catch (error) {
      console.error("[share page] could not count a view:", error instanceof Error ? error.message : error);
    }
  }

  return { state: "open", page, token: visitor.party && guestToken ? guestToken : null, units: owner.units, extras };
}

/**
 * The same page for the Share page tool's "Look it over": as a guest will see it (through the
 * first household that is not the organizer's own), or as anyone with the address will. Built
 * from the plan view's two public copies, so the preview and the real page cannot differ.
 */
export function previewSharePage(view: PlanView<"sharePage">, as: "guest" | "anyone", now: Date): SharePageModel | null {
  const sharePage = view.sharePage;
  if (!sharePage) return null;
  if (as === "anyone") return sharePageModel({ data: sharePage.asAnyone, now, shape: anonymousShape(view.data) });
  const data = sharePage.asGuest;
  const organizers = new Set(data.people.filter((person) => person.role === "organizer").map((person) => person.partyId));
  const party = data.parties.find((candidate) => !organizers.has(candidate.id) && data.people.some((person) => person.partyId === candidate.id)) ?? null;
  return sharePageModel({ data, party, now });
}

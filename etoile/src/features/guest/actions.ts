"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Person } from "@/db/schema";
import { readDiet, readFlight } from "@/features/people/words";
import { fail, formText, invalid, ok, type ActionResult } from "@/lib/action";
import { parseConfirmation } from "@/lib/booking/parse";
import { validateRsvpAnswers, type PlaceRef, type RsvpAnswers } from "@/lib/domain";
import { checkSitePasscode, findGuestByToken, visitorFor, type Guest } from "@/lib/guest";
import { newId } from "@/lib/ids";
import { airportByIata, airportPlaceByIata } from "@/lib/places";
import { describeWait, rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { UNKNOWN_ADDRESS, clientIp } from "@/lib/request";
import { addDays, compareDates, isLocalDate, localDateOf, zonedToUtc } from "@/lib/time";
import { matchName } from "./names";

// Everything a guest can do on a plan's page. Guests never sign in: each action is told which
// page (`slug`) and whose link (`token`), and that pair is the whole permission.
//
// Every action that carries a link
//   1. finds the household the link belongs to with findGuestByToken(): a token of another
//      plan, a page that is not up or has been taken down, and plain junk are all the same
//      answer, "This link doesn't work any more". Junk never reaches the database, and a miss
//      stores nothing: a stranger with no link cannot fill a table or use up anybody's tries;
//   2. counts the try against that household's own link, and nobody else's: one household
//      pressing too often cannot shut the page for the others (finding S9);
//   3. trusts no id from the browser: a person must be in that household, a thing to bring
//      must be on that plan's list;
//   4. writes, calls refresh(), and returns an ActionResult.
//
// The two actions without a link (the name form) are the only ones a stranger can reach. They
// count every try per page and address and per page, once the page is known to exist, and
// they never say who is on the list (finding S1): see findMyself.

const MINUTE = 60_000;
const LINK_GONE = "This link doesn’t work any more. Ask whoever sent it to you for a new one.";
const tooManyTries = (retryAfterMs: number) => `Too many tries. Wait ${describeWait(retryAfterMs)} and try again.`;

type Household = { guest: Guest; members: Person[] };

/** The household a form's link belongs to, with its people. A sentence instead when the try is refused. */
async function householdFor(scope: string, formData: FormData, limit = 30): Promise<Household | string> {
  const slug = formText(formData, "slug").toLowerCase();
  const token = formText(formData, "token");
  // The link first: a slug or a token that is not one is refused on its shape alone, and no
  // miss is counted or stored anywhere.
  const guest = await findGuestByToken(slug, token);
  if (!guest) return LINK_GONE;
  // Then the try, against this household's own link.
  const tries = await rateLimit(rateLimitKey(scope, slug, token), { limit, windowMs: 10 * MINUTE });
  if (!tries.ok) return tooManyTries(tries.retryAfterMs);
  const db = await getDb();
  const people = await db
    .select()
    .from(schema.people)
    .where(and(eq(schema.people.planId, guest.plan.id), eq(schema.people.partyId, guest.party.id)));
  // One person's own link answers for that person alone.
  const members = (guest.person ? people.filter((person) => person.id === guest.person?.id) : people).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { guest, members };
}

/** True once the plan's last day has passed where it happens: nothing is asked of anyone any more. */
function isOver(plan: Pick<Guest["plan"], "startDate" | "endDate" | "tz">, now: Date): boolean {
  const last = plan.endDate ?? plan.startDate;
  return Boolean(last && compareDates(localDateOf(now, plan.tz), last) > 0);
}

const hasSection = (guest: Guest, type: string) => guest.site.sections.some((section) => section.type === type);

// --- replying ---------------------------------------------------------------------------------------

const replySchema = z.enum(["yes", "no", "maybe"], "Choose “I’m coming” or “Can’t make it”");

export type GuestReplyResult = ActionResult<{ replies: Record<string, "yes" | "no" | "maybe"> }>;

/**
 * A household replies through its own link.
 *
 * Fields
 *   slug, token
 *   reply              "yes" | "no" | "maybe": the answer for everyone the link is for
 *   reply:<personId>   the same for one person (wins over `reply`); a person outside the household is ignored
 *   questions          "1" when the form also carries her questions
 *   q:<questionId>     an answer to one of her own questions (repeat the field for "pick any")
 *   message            a note for the host; optional
 */
export async function replyAsGuest(_prev: GuestReplyResult | null, formData: FormData): Promise<GuestReplyResult> {
  const found = await householdFor("guest-reply", formData);
  if (typeof found === "string") return fail(found);
  const { guest, members } = found;
  if (!guest.site.repliesOpen || !hasSection(guest, "rsvp") || isOver(guest.plan, new Date())) return fail("Replies are closed now. Tell the host yourself.");
  if (members.length === 0) return fail(LINK_GONE);

  const everyone = formText(formData, "reply");
  const replies: Record<string, "yes" | "no" | "maybe"> = {};
  for (const member of members) {
    const sent = formText(formData, `reply:${member.id}`) || everyone;
    if (!sent) continue;
    const parsed = replySchema.safeParse(sent);
    if (!parsed.success) return invalid(parsed.error);
    if (parsed.data === "maybe" && !guest.site.allowMaybe) return fail("Choose “I’m coming” or “Can’t make it”.");
    replies[member.id] = parsed.data;
  }
  if (Object.keys(replies).length === 0) return fail("Choose “I’m coming” or “Can’t make it”.");

  // Her own questions, when the form carried them. The built-in ones (food, arriving, a ride)
  // have their own screens and write to the person and the arrival instead.
  let answers: RsvpAnswers | null = null;
  if (formText(formData, "questions") === "1") {
    const own = guest.site.rsvpQuestions.filter((question) => !question.builtIn);
    const given: Record<string, unknown> = {};
    for (const question of own) {
      const all = formData.getAll(`q:${question.id}`).filter((value): value is string => typeof value === "string");
      if (question.type === "multi") given[question.id] = all.filter(Boolean);
      else if (all.length > 0) given[question.id] = all[0];
    }
    const anyYes = Object.values(replies).includes("yes");
    const checked = validateRsvpAnswers(anyYes ? own : own.map((question) => ({ ...question, required: false })), given);
    if (!checked.ok) {
      const fieldErrors: Record<string, string[]> = {};
      for (const [id, message] of Object.entries(checked.errors)) fieldErrors[`q:${id}`] = [message];
      return fail("One of the questions still needs an answer.", { fieldErrors });
    }
    answers = checked.answers;
  }
  const message = formText(formData, "message").slice(0, 1000);

  const db = await getDb();
  const now = new Date();
  await db.transaction(async (tx) => {
    let first = true;
    for (const member of members) {
      const reply = replies[member.id];
      if (!reply) continue;
      await tx
        .update(schema.people)
        .set({
          rsvpStatus: reply,
          rsvpAt: now,
          rsvpVia: "personal_link",
          needsHostConfirmation: false,
          ...(answers ? { rsvpAnswers: { ...member.rsvpAnswers, ...answers } } : {}),
          ...(first && formData.has("message") ? { messageToHost: message || null } : {}),
        })
        .where(and(eq(schema.people.id, member.id), eq(schema.people.planId, guest.plan.id)));
      first = false;
    }
  });

  refresh();
  return ok({ replies });
}

// --- replying without a link ("Which one are you?") -------------------------------------------------
//
// Anyone with the page's address can call these two, so neither may be a way to learn who is
// invited or what they answered (finding S1):
//
//   - a name matches only when it is typed whole (./names): no prefixes, no first name alone;
//   - there are two answers and no others. "You can reply here" (ok, with nothing in it: the
//     form greets the visitor with what they typed themselves), and one sentence for everything
//     else: not on the list, more than one person, already replied through a link or to the
//     host, replies closed, names hidden. Never the stored name, never the reply;
//   - with names hidden on the page, or replies closed, nothing is matched at all;
//   - a reply taken this way is marked for the organizer to confirm (needsHostConfirmation):
//     Who's coming shows it as "Replied on the page, without their link", and it never
//     overwrites an answer that came through a link or from the organizer.

/** The one sentence for every try that cannot reply here. It says nothing about why. */
const NOT_HERE = "We can’t take a reply for that name here. Type your first and last name, as on your invitation. If you have your own link, or you’ve already replied, use your link or tell the host.";

type Listed = Pick<Person, "id" | "name" | "rsvpStatus" | "rsvpVia">;

type NameForm = { planId: string; allowMaybe: boolean; people: Listed[] };

/**
 * The list a typed name is matched against, for a page that takes replies by name right now.
 * Null, with nothing counted and nothing stored, when the address is not a page that is up
 * and open to this visitor. A sentence when this page or this address has tried too often.
 */
async function nameFormFor(slug: string): Promise<NameForm | string | null> {
  const visitor = await visitorFor(slug);
  if (visitor.state !== "open") return null;
  // The page exists and this visitor may open it: now the try is counted, for this address
  // and for the page. The page's ceiling is what bounds guessing names from many addresses.
  const ip = await clientIp();
  if (ip !== UNKNOWN_ADDRESS) {
    const mine = await rateLimit(rateLimitKey("guest-who", slug, ip), { limit: 12, windowMs: 10 * MINUTE });
    if (!mine.ok) return tooManyTries(mine.retryAfterMs);
  }
  const page = await rateLimit(rateLimitKey("guest-who-page", slug), { limit: 120, windowMs: 10 * MINUTE });
  if (!page.ok) return tooManyTries(page.retryAfterMs);

  const { site, plan } = visitor;
  const takesReplies = site.repliesOpen && site.sections.some((section) => section.type === "rsvp") && !isOver(plan, new Date());
  // Names hidden on the page: the form would confirm a guess, so it answers nobody.
  if (!takesReplies || site.whoIsComing === "hidden") return { planId: plan.id, allowMaybe: site.allowMaybe, people: [] };
  const db = await getDb();
  const people = await db
    .select({ id: schema.people.id, name: schema.people.name, rsvpStatus: schema.people.rsvpStatus, rsvpVia: schema.people.rsvpVia })
    .from(schema.people)
    .where(eq(schema.people.planId, plan.id));
  return { planId: plan.id, allowMaybe: site.allowMaybe, people };
}

/** A reply that came through someone's own link, or from the organizer, is theirs: a name typed on the page may not change it. */
const settledElsewhere = (person: Listed) => (person.rsvpStatus === "yes" || person.rsvpStatus === "no" || person.rsvpStatus === "maybe") && person.rsvpVia !== "site_form";

/** The person a typed name may reply for here, or null: one whole-name match, not settled elsewhere. */
function whoMayReply(name: string, list: NameForm): Listed | null {
  const match = matchName(name, list.people);
  return match.kind === "one" && !settledElsewhere(match.person) ? match.person : null;
}

/** Ok means only "you can reply here". The form greets the visitor with the name they typed. */
export type FindMyselfResult = ActionResult;

/**
 * "Which one are you?": a visitor without a link types their name. Says whether a reply can be
 * taken for that name here, and nothing else. Fields: slug, name.
 */
export async function findMyself(_prev: FindMyselfResult | null, formData: FormData): Promise<FindMyselfResult> {
  const slug = formText(formData, "slug").toLowerCase();
  const name = formText(formData, "name").slice(0, 120);
  const values = { name };
  if (name.length < 2) return fail("Type your name as it would be on the invitation.", { fieldErrors: { name: ["Type your name"] }, values });
  const list = await nameFormFor(slug);
  if (typeof list === "string") return fail(list, { values });
  if (!list || !whoMayReply(name, list)) return fail(NOT_HERE, { fieldErrors: { name: [NOT_HERE] }, values });
  return ok();
}

export type ReplyByNameResult = ActionResult<{ reply: "yes" | "no" | "maybe" }>;

/**
 * A visitor without a link replies for the name they typed. Fields: slug, name, reply.
 * The name is matched again here; nothing the browser kept from findMyself is trusted. The
 * reply is saved as unconfirmed: the organizer sees that it came from the page, by name.
 */
export async function replyByName(_prev: ReplyByNameResult | null, formData: FormData): Promise<ReplyByNameResult> {
  const slug = formText(formData, "slug").toLowerCase();
  const name = formText(formData, "name").slice(0, 120);
  const parsed = replySchema.safeParse(formText(formData, "reply"));
  if (!parsed.success) return invalid(parsed.error);
  const list = await nameFormFor(slug);
  if (typeof list === "string") return fail(list);
  const person = list ? whoMayReply(name, list) : null;
  if (!list || !person) return fail(NOT_HERE);
  if (parsed.data === "maybe" && !list.allowMaybe) return fail("Choose “I’m coming” or “Can’t make it”.");
  // One name's answer cannot be flipped back and forth all day, from however many addresses.
  const flips = await rateLimit(rateLimitKey("guest-who-person", slug, person.id), { limit: 6, windowMs: 60 * MINUTE });
  if (!flips.ok) return fail(tooManyTries(flips.retryAfterMs));

  const db = await getDb();
  await db
    .update(schema.people)
    .set({ rsvpStatus: parsed.data, rsvpAt: new Date(), rsvpVia: "site_form", needsHostConfirmation: true })
    .where(and(eq(schema.people.id, person.id), eq(schema.people.planId, list.planId)));
  refresh();
  return ok({ reply: parsed.data });
}

// --- how a household arrives ------------------------------------------------------------------------

const GUEST_MODES = ["flight", "drive", "train", "bus", "other", "local"] as const;

const arrivalSchema = z
  .object({
    direction: z.enum(["arrival", "departure"], "Say whether this is the way there or the way home"),
    mode: z.enum(GUEST_MODES, "Choose how you’re travelling"),
    date: z.string().refine((value) => value === "" || isLocalDate(value), "Choose a real day"),
    time: z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 4:00 PM"),
    flight: z.string().max(40, "Use a shorter flight number"),
    from: z.string().max(80, "Use a shorter place name"),
    ride: z.enum(["", "yes", "no"], "Choose yes or no"),
  })
  .refine((value) => value.time === "" || value.date !== "", { message: "Choose the day too", path: ["date"] });

export type GuestArrivalResult = ActionResult<{ arrivalId: string }>;

/** The airport this plan's arrivals already use, when they all use the same one. */
async function usualAirport(planId: string, direction: "arrival" | "departure", destination: PlaceRef | null): Promise<PlaceRef | null> {
  if (destination?.kind === "airport") return destination;
  const db = await getDb();
  const rows = await db
    .select({ toPlace: schema.arrivals.toPlace })
    .from(schema.arrivals)
    .where(and(eq(schema.arrivals.planId, planId), eq(schema.arrivals.direction, direction)));
  const airports = rows.map((row) => row.toPlace).filter((place): place is PlaceRef => Boolean(place && place.kind === "airport" && place.iata));
  const codes = new Set(airports.map((place) => place.iata));
  return codes.size === 1 ? airports[0] : null;
}

/**
 * A household says how it gets there (or home): "AS 1054, lands 4:10 PM", or "driving, about
 * 4 PM". One per household per direction: saving again changes it. It shows on the
 * organizer's list as told by the guest.
 *
 * Fields
 *   slug, token
 *   direction   "arrival" | "departure"
 *   mode        "flight" | "drive" | "train" | "bus" | "other" | "local" (they live nearby)
 *   date, time  the day and the time at the plan's place (YYYY-MM-DD, HH:mm); both optional
 *   flight      "AS 1054", when flying; optional
 *   from        where they are coming from; optional
 *   airport     the code of the airport they land at, when a pasted confirmation gave one; optional
 *   ride        "yes" | "no": do they need a ride from there; optional
 *
 * When the household's travel already comes from a flight the organizer saved, the flight is
 * the truth: only the answer about the ride is taken.
 */
export async function saveGuestArrival(_prev: GuestArrivalResult | null, formData: FormData): Promise<GuestArrivalResult> {
  const values = {
    direction: formText(formData, "direction") || "arrival",
    mode: formText(formData, "mode"),
    date: formText(formData, "date"),
    time: formText(formData, "time"),
    flight: formText(formData, "flight"),
    from: formText(formData, "from"),
    ride: formText(formData, "ride"),
  };
  const found = await householdFor("guest-arrival", formData);
  if (typeof found === "string") return fail(found, { values });
  const { guest, members } = found;
  const parsed = arrivalSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const input = parsed.data;
  const plan = guest.plan;

  // A day far from the plan is a slip of the thumb (the wrong month, the wrong year).
  if (input.date && plan.startDate) {
    const last = plan.endDate ?? plan.startDate;
    if (compareDates(input.date, addDays(plan.startDate, -30)) < 0 || compareDates(input.date, addDays(last, 30)) > 0) {
      return fail("That day is a long way from the trip. Check it and try again.", { fieldErrors: { date: ["Check the day"] }, values });
    }
  }

  const db = await getDb();
  const [existing] = await db
    .select()
    .from(schema.arrivals)
    .where(and(eq(schema.arrivals.planId, plan.id), eq(schema.arrivals.partyId, guest.party.id), eq(schema.arrivals.direction, input.direction)))
    .limit(1);

  const asked = input.ride === "yes" ? ("needs_ride" as const) : input.ride === "no" ? ("not_needed" as const) : null;
  /** Keep what the organizer has arranged ("Rob is driving") when the guest only repeats that they need a ride. */
  const rideNeed = (current: string) => {
    if (!asked) return undefined;
    if (asked === "needs_ride" && ["needs_ride", "driver_assigned", "rideshare"].includes(current)) return undefined;
    if (asked === "not_needed" && ["not_needed", "rental_car", "own_car"].includes(current)) return undefined;
    return asked;
  };

  if (existing?.bookingId) {
    const need = rideNeed(existing.rideNeed);
    if (need) await db.update(schema.arrivals).set({ rideNeed: need }).where(eq(schema.arrivals.id, existing.id));
    refresh();
    return ok({ arrivalId: existing.id });
  }

  const here = input.mode === "local";
  let airport: PlaceRef | null = null;
  if (input.mode === "flight") {
    const code = formText(formData, "airport").toUpperCase();
    airport = (/^[A-Z]{3}$/.test(code) && airportByIata(code) ? (airportPlaceByIata(code) ?? null) : null) ?? (await usualAirport(plan.id, input.direction, plan.destination));
  }
  const tz = airport?.tz ?? plan.tz;
  let scheduledAt: Date | null = null;
  if (!here && input.date && input.time) {
    try {
      scheduledAt = zonedToUtc(`${input.date}T${input.time}`, tz);
    } catch {
      return fail("That day and time don’t exist there. Check them and try again.", { fieldErrors: { time: ["Check the day and the time"] }, values });
    }
  }
  const flight = input.mode === "flight" ? readFlight(input.flight) : { carrier: null, number: null };
  const row = {
    mode: input.mode,
    carrier: flight.carrier,
    number: flight.number,
    fromLabel: here ? null : input.from || null,
    toPlace: airport,
    scheduledAt,
    tz: scheduledAt ? tz : null,
    expectedAt: null,
    source: "guest" as const,
    // Everyone in the household who has not said no.
    personIds: members.filter((member) => member.rsvpStatus !== "no").map((member) => member.id),
  };

  let arrivalId: string;
  if (existing) {
    const need = here ? "not_needed" : rideNeed(existing.rideNeed);
    await db
      .update(schema.arrivals)
      .set({ ...row, ...(need ? { rideNeed: need } : {}) })
      .where(eq(schema.arrivals.id, existing.id));
    arrivalId = existing.id;
  } else {
    arrivalId = newId();
    await db.insert(schema.arrivals).values({ id: arrivalId, planId: plan.id, partyId: guest.party.id, direction: input.direction, ...row, rideNeed: here ? "not_needed" : (asked ?? "unknown") });
  }

  refresh();
  return ok({ arrivalId });
}

export type ReadConfirmationResult = ActionResult<{ flight: string; date: string; time: string; from: string; airport: string }>;

/**
 * Reads a pasted flight confirmation and hands back the flight that lands at the plan's place,
 * for the guest to check before saving. Nothing is stored, and the pasted words are not kept.
 * Fields: slug, token, text, direction.
 */
export async function readGuestConfirmation(_prev: ReadConfirmationResult | null, formData: FormData): Promise<ReadConfirmationResult> {
  const found = await householdFor("guest-paste", formData, 10);
  if (typeof found === "string") return fail(found);
  const { guest } = found;
  const text = formText(formData, "text");
  const departing = formText(formData, "direction") === "departure";
  const NOTHING = "We couldn’t find a flight in that. Type the flight number and the time instead.";
  if (text.length < 12) return fail("Paste the whole confirmation email, or type the flight number instead.", { fieldErrors: { text: ["Paste the whole confirmation"] } });

  const parsed = parseConfirmation(text, { kind: "flight", referenceDate: guest.plan.startDate ?? undefined, isAirportCode: (code) => Boolean(airportByIata(code)) });
  const segments = parsed.kind === "flight" ? (parsed.segments ?? []) : [];
  if (segments.length === 0) return fail(NOTHING, { fieldErrors: { text: ["No flight found in that"] } });

  // The way there ends with the last flight that lands by the day after the plan starts; the
  // way home starts with the first flight that leaves after that.
  const start = guest.plan.startDate;
  const turn = start ? addDays(start, 1) : null;
  const outbound = turn ? segments.filter((segment) => !segment.arriveDate || compareDates(segment.arriveDate, turn) <= 0) : segments;
  const home = turn ? segments.filter((segment) => segment.departDate && compareDates(segment.departDate, turn) > 0) : [];
  const journey = departing ? home : outbound.length > 0 ? outbound : segments;
  const chosen = departing ? journey[0] : journey[journey.length - 1];
  if (!chosen) return fail(departing ? "We couldn’t find the flight home in that. Type it instead." : NOTHING, { fieldErrors: { text: ["No flight found in that"] } });

  const first = journey[0];
  const far = departing ? journey[journey.length - 1] : first;
  const farCode = departing ? far.destinationIata : far.originIata;
  const farAirport = farCode ? airportByIata(farCode) : undefined;
  return ok({
    flight: [chosen.airlineIata, chosen.flightNumber].filter(Boolean).join(" "),
    date: (departing ? chosen.departDate : chosen.arriveDate) ?? "",
    time: (departing ? chosen.departTime : chosen.arriveTime) ?? "",
    from: farAirport?.city || farCode || "",
    airport: (departing ? chosen.originIata : chosen.destinationIata) ?? "",
  });
}

// --- what they cannot eat ---------------------------------------------------------------------------

export type GuestDietResult = ActionResult<{ saved: number }>;

/**
 * A household says what each of its people cannot eat. Fields: slug, token, and one
 * `diet:<personId>` for each person ("nut allergy", "vegetarian", "nothing"). A person outside
 * the household is ignored.
 */
export async function saveGuestDiet(_prev: GuestDietResult | null, formData: FormData): Promise<GuestDietResult> {
  const found = await householdFor("guest-diet", formData);
  if (typeof found === "string") return fail(found);
  const { guest, members } = found;
  const values: Record<string, string> = {};
  const db = await getDb();
  let saved = 0;
  for (const member of members) {
    const field = `diet:${member.id}`;
    if (!formData.has(field)) continue;
    const text = formText(formData, field);
    values[field] = text;
    if (text.length > 500) return fail("Keep that shorter.", { fieldErrors: { [field]: ["Keep this shorter"] }, values });
    const diet = readDiet(text);
    await db
      .update(schema.people)
      .set({ dietaryTags: diet.tags, dietaryNote: diet.note })
      .where(and(eq(schema.people.id, member.id), eq(schema.people.planId, guest.plan.id)));
    saved += 1;
  }
  if (saved === 0) return fail(LINK_GONE);
  refresh();
  return ok({ saved });
}

// --- the bring list ---------------------------------------------------------------------------------

export type BringResult = ActionResult<{ taskId: string; taken: boolean }>;

/**
 * A household takes something from the bring list, or puts it back.
 * Fields: slug, token, taskId, take ("1" to take it, "0" to put it back).
 */
export async function takeBringItem(_prev: BringResult | null, formData: FormData): Promise<BringResult> {
  const found = await householdFor("guest-bring", formData);
  if (typeof found === "string") return fail(found);
  const { guest, members } = found;
  if (!hasSection(guest, "bring") || members.length === 0) return fail("That list isn’t on the page any more.");

  const taskId = formText(formData, "taskId");
  const take = formText(formData, "take") !== "0";
  const db = await getDb();
  // The thing must be on THIS plan's bring list: an id from the browser proves nothing.
  const [task] = taskId
    ? await db
        .select()
        .from(schema.tasks)
        .where(and(eq(schema.tasks.id, taskId), eq(schema.tasks.planId, guest.plan.id), eq(schema.tasks.kind, "bring")))
        .limit(1)
    : [];
  if (!task) return fail("That’s no longer on the list.");

  const mine = task.claimedByPersonId !== null && members.some((member) => member.id === task.claimedByPersonId);
  // Taken means taken by someone still coming: what a guest who has since said "Can't make it"
  // was bringing is open again, and another household may take it (decision 9).
  let taken = task.claimedByPersonId !== null || Boolean(task.claimedByName);
  if (task.claimedByPersonId !== null && !mine) {
    const [by] = await db
      .select({ rsvpStatus: schema.people.rsvpStatus })
      .from(schema.people)
      .where(and(eq(schema.people.id, task.claimedByPersonId), eq(schema.people.planId, guest.plan.id)))
      .limit(1);
    if (!by || by.rsvpStatus === "no") taken = false;
  }
  if (take) {
    if (taken && !mine) return fail("Someone else has that one now.");
    if (!mine) {
      // The one who brings it: a grown-up who is coming, if the household has one.
      const adults = members.filter((member) => member.ageGroup === "adult");
      const who = adults.find((member) => member.rsvpStatus === "yes") ?? adults[0] ?? members[0];
      await db.update(schema.tasks).set({ claimedByPersonId: who.id, claimedByName: null }).where(eq(schema.tasks.id, task.id));
    }
  } else {
    if (!mine) return fail(taken ? "Someone else is bringing that one." : "Nobody had taken that yet.");
    await db.update(schema.tasks).set({ claimedByPersonId: null, claimedByName: null }).where(eq(schema.tasks.id, task.id));
  }
  refresh();
  return ok({ taskId: task.id, taken: take });
}

// --- the passcode -----------------------------------------------------------------------------------

/**
 * A visitor enters a page's passcode. Fields: slug, passcode. checkSitePasscode() counts the
 * tries itself (per page and address, and per page) and never says which pages exist.
 */
export async function enterPasscode(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const result = await checkSitePasscode(formText(formData, "slug"), formText(formData, "passcode"));
  if (result.ok) {
    refresh();
    return ok();
  }
  if (result.reason === "too_many_tries") return fail(tooManyTries(result.retryAfterMs));
  if (result.reason === "locked_today") return fail(`Too many wrong tries today. If you were sent your own link, open that: it never asks for the passcode. Otherwise try again in ${describeWait(result.retryAfterMs)}.`);
  if (result.reason === "busy") return fail("We’re busy for a moment. Try again in a few seconds.");
  return fail("That isn’t the passcode. Check it with whoever sent you the link.", { fieldErrors: { passcode: ["That isn’t the passcode"] } });
}

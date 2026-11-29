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
import { firstNameOf } from "@/lib/people/text";
import { airportByIata, airportPlaceByIata } from "@/lib/places";
import { describeWait, rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { UNKNOWN_ADDRESS, clientIp } from "@/lib/request";
import { addDays, compareDates, isLocalDate, zonedToUtc } from "@/lib/time";
import { matchName } from "./names";

// Everything a guest can do on a plan's page. Guests never sign in: each action is told which
// page (`slug`) and whose link (`token`), and that pair is the whole permission.
//
// Every action here
//   1. counts the try, twice (per page and address, then per page alone) before any work;
//   2. finds the household the link belongs to with findGuestByToken(): a token of another
//      plan, a page that is not up or has been taken down, and plain junk are all the same
//      answer, "This link doesn't work any more";
//   3. trusts no id from the browser: a person must be in that household, a thing to bring
//      must be on that plan's list;
//   4. writes, calls refresh(), and returns an ActionResult.

const MINUTE = 60_000;
const LINK_GONE = "This link doesn’t work any more. Ask whoever sent it to you for a new one.";

/** Counts one try against a page. Returns the sentence to show when it is one too many. */
async function tooMany(scope: string, slug: string, limits: { mine: number; page: number } = { mine: 30, page: 400 }): Promise<string | null> {
  const ip = await clientIp();
  if (ip !== UNKNOWN_ADDRESS) {
    const mine = await rateLimit(rateLimitKey(scope, slug, ip), { limit: limits.mine, windowMs: 10 * MINUTE });
    if (!mine.ok) return `Too many tries. Wait ${describeWait(mine.retryAfterMs)} and try again.`;
  }
  const page = await rateLimit(rateLimitKey(`${scope}-page`, slug), { limit: limits.page, windowMs: 10 * MINUTE });
  if (!page.ok) return `Too many tries. Wait ${describeWait(page.retryAfterMs)} and try again.`;
  return null;
}

type Household = { guest: Guest; members: Person[] };

/** The household a form's link belongs to, with its people. A sentence instead when the try is refused. */
async function householdFor(scope: string, formData: FormData, limits?: { mine: number; page: number }): Promise<Household | string> {
  const slug = formText(formData, "slug").toLowerCase();
  const wait = await tooMany(scope, slug, limits);
  if (wait) return wait;
  const guest = await findGuestByToken(slug, formText(formData, "token"));
  if (!guest) return LINK_GONE;
  const db = await getDb();
  const people = await db
    .select()
    .from(schema.people)
    .where(and(eq(schema.people.planId, guest.plan.id), eq(schema.people.partyId, guest.party.id)));
  // One person's own link answers for that person alone.
  const members = (guest.person ? people.filter((person) => person.id === guest.person?.id) : people).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { guest, members };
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
  if (!guest.site.repliesOpen || !hasSection(guest, "rsvp")) return fail("Replies are closed now. Tell the host yourself.");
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

const NOT_ON_LIST = "We couldn’t find that name on the list. Try the name on your invitation, or ask the host for your own link.";

type Listed = Pick<Person, "id" | "name" | "rsvpStatus" | "rsvpVia">;

/** The people of the page at `slug`, for a visitor who may open it. Null when they may not. */
async function listFor(slug: string): Promise<{ planId: string; open: boolean; allowMaybe: boolean; people: Listed[] } | null> {
  const visitor = await visitorFor(slug);
  if (visitor.state !== "open") return null;
  const db = await getDb();
  const people = await db
    .select({ id: schema.people.id, name: schema.people.name, rsvpStatus: schema.people.rsvpStatus, rsvpVia: schema.people.rsvpVia })
    .from(schema.people)
    .where(eq(schema.people.planId, visitor.plan.id));
  const open = visitor.site.repliesOpen && visitor.site.sections.some((section) => section.type === "rsvp");
  return { planId: visitor.plan.id, open, allowMaybe: visitor.site.allowMaybe, people };
}

/** A reply that came through someone's own link, or from the organizer, is theirs: a name typed on the page may not change it. */
const settledElsewhere = (person: Listed) => (person.rsvpStatus === "yes" || person.rsvpStatus === "no" || person.rsvpStatus === "maybe") && person.rsvpVia !== "site_form";

export type FindMyselfResult = ActionResult<{ first: string; reply: "yes" | "no" | "maybe" | "none"; canReply: boolean }>;

/**
 * "Which one are you?": a visitor without a link types their name. Says whether it is on the
 * list (matched generously: a first name is enough when only one person has it) and whether
 * they can still reply here. Fields: slug, name.
 */
export async function findMyself(_prev: FindMyselfResult | null, formData: FormData): Promise<FindMyselfResult> {
  const slug = formText(formData, "slug").toLowerCase();
  const name = formText(formData, "name").slice(0, 120);
  const values = { name };
  const wait = await tooMany("guest-who", slug, { mine: 12, page: 120 });
  if (wait) return fail(wait, { values });
  if (name.length < 2) return fail("Type your name as it would be on the invitation.", { fieldErrors: { name: ["Type your name"] }, values });
  const list = await listFor(slug);
  if (!list) return fail("This page isn’t taking replies right now.", { values });
  const match = matchName(name, list.people);
  if (match.kind === "none") return fail(NOT_ON_LIST, { fieldErrors: { name: ["That name isn’t on the list"] }, values });
  if (match.kind === "several") return fail("More than one person has that name. Type your full name.", { fieldErrors: { name: ["Type your full name"] }, values });
  const person = match.person;
  const reply = person.rsvpStatus === "yes" || person.rsvpStatus === "no" || person.rsvpStatus === "maybe" ? person.rsvpStatus : "none";
  return ok({ first: firstNameOf(person.name), reply, canReply: list.open && !settledElsewhere(person) });
}

export type ReplyByNameResult = ActionResult<{ first: string; reply: "yes" | "no" | "maybe" }>;

/**
 * A visitor without a link replies for the name they typed. Fields: slug, name, reply.
 * The name is matched again here; nothing the browser kept from findMyself is trusted.
 */
export async function replyByName(_prev: ReplyByNameResult | null, formData: FormData): Promise<ReplyByNameResult> {
  const slug = formText(formData, "slug").toLowerCase();
  const name = formText(formData, "name").slice(0, 120);
  const wait = await tooMany("guest-who", slug, { mine: 12, page: 120 });
  if (wait) return fail(wait);
  const parsed = replySchema.safeParse(formText(formData, "reply"));
  if (!parsed.success) return invalid(parsed.error);
  const list = await listFor(slug);
  if (!list || !list.open) return fail("This page isn’t taking replies right now.");
  if (parsed.data === "maybe" && !list.allowMaybe) return fail("Choose “I’m coming” or “Can’t make it”.");
  const match = matchName(name, list.people);
  if (match.kind !== "one") return fail(match.kind === "several" ? "More than one person has that name. Type your full name." : NOT_ON_LIST);
  const person = match.person;
  if (settledElsewhere(person)) return fail(`${firstNameOf(person.name)} has already replied. To change it, use your own link or tell the host.`);

  const db = await getDb();
  await db
    .update(schema.people)
    .set({ rsvpStatus: parsed.data, rsvpAt: new Date(), rsvpVia: "site_form" })
    .where(and(eq(schema.people.id, person.id), eq(schema.people.planId, list.planId)));
  refresh();
  return ok({ first: firstNameOf(person.name), reply: parsed.data });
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
  const found = await householdFor("guest-paste", formData, { mine: 10, page: 100 });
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
  const taken = task.claimedByPersonId !== null || Boolean(task.claimedByName);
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
  if (result.reason === "too_many_tries") return fail(`Too many tries. Wait ${describeWait(result.retryAfterMs)} and try again.`);
  if (result.reason === "busy") return fail("We’re busy for a moment. Try again in a few seconds.");
  return fail("That isn’t the passcode. Check it with whoever sent you the link.", { fieldErrors: { passcode: ["That isn’t the passcode"] } });
}

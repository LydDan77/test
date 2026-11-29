"use server";

// Who's coming: everything that changes the people of a plan, their replies, their private
// links and how they arrive. Every action is a public POST endpoint, so each one checks the
// person and the plan itself, and every id the browser sent against that plan, before it
// writes anything.
//
//   addPeople            a household at a time, from a list of names
//   updatePerson         one fact about a person (name, contact, age, food, needs, driving, work, note)
//   updateHousehold      a household's name, where it comes from, a note
//   recordReply          a reply on someone's behalf (one person, or the whole household)
//   markInvited          the household has been sent its link
//   newHouseholdLink     a new private link; the old one stops working
//   removePersonFromPlan one person, with everything that names them
//   removeHousehold      a household and its people
//   saveArrival          how a household arrives (or goes home), typed in by hand
//   removeArrival        takes a hand-typed arrival away again
//   markArrival          on the day: landed, picked up, here

import { and, eq, max } from "drizzle-orm";
import type { Route } from "next";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { NewPerson } from "@/db/schema";
import { removePerson } from "@/db/people";
import { MAX_PEOPLE, parseNameLines } from "@/features/plans/new-plan";
import { loadPlanData } from "@/features/plans/queries";
import { fail, formText, invalid, ok, type ActionResult } from "@/lib/action";
import { findPartyInPlan, findPersonInPlan, requirePlan, requireUser } from "@/lib/auth";
import { placeRefSchema, type PlaceRef } from "@/lib/domain";
import { newId, newToken } from "@/lib/ids";
import { templateConfig } from "@/lib/templates";
import { isLocalDate, zonedToUtc } from "@/lib/time";
import { REPLY_CHOICES, arrivalDayProblem, firstName, householdNameFor, looksLikeEmail, looksLikePhone, readContact, readDiet, readFlight, splitPastedNames, whatGoesWith } from "./words";

const GONE_PARTY = (party: string) => `That ${party} is no longer part of this plan.`;
const GONE_PERSON = "That person is no longer part of this plan.";

/** A place a form sent: the JSON a place field hands over, or the words typed instead. */
function readPlace(formData: FormData, name: string, fallbackTz: string): { ok: true; place: PlaceRef | null } | { ok: false } {
  const sent = formText(formData, name);
  if (sent) {
    let raw: unknown;
    try {
      raw = JSON.parse(sent);
    } catch {
      return { ok: false };
    }
    const parsed = placeRefSchema.safeParse(raw);
    return parsed.success ? { ok: true, place: parsed.data } : { ok: false };
  }
  const typed = formText(formData, `${name}Text`);
  if (typed.length > 200) return { ok: false };
  // Used as typed: it has no coordinates, which is how the rest of the app knows it is unmatched.
  return { ok: true, place: typed ? { kind: "venue", name: typed, tz: fallbackTz } : null };
}

// --- add people -----------------------------------------------------------------------------------

const addSchema = z.object({
  names: z.string().min(1, "Enter at least one name").max(20_000, "That is too many names for one go"),
  partyName: z.string().max(120, "Use a shorter name"),
});

const detailSchema = z
  .array(
    z.object({
      name: z.string().max(200),
      contact: z.string().max(200).optional(),
      age: z.enum(["adult", "child"]).optional(),
      diet: z.string().max(300).optional(),
    }),
  )
  .max(200);

export type AddPeopleResult = ActionResult<{
  /** The household they joined or made. When each person was added on their own, the first of them. */
  partyId: string;
  partyName: string;
  /** How many households, groups or teams were made: 0 when they joined one that was there, 1 together, one each otherwise. */
  made: number;
  added: string[];
  skipped: string[];
}>;

/**
 * Adds people to a plan, a household at a time.
 *
 * Fields
 *   planId
 *   names         one per line; a pasted list works ("Ruth, Walt", "Name <email>", "Ruth and Walt Hartley")
 *   partyId       an existing household to add them to; left out, a new household is made
 *   partyName     optional name for the new household; left out, one is made from the names
 *   suggestedName the name the form said it would use ("we’ll call it …"), so that promise is kept
 *   together      "1": one household for all of them. "0": each person on their own, with their
 *                 own link and their own arrival (a pasted list of attendees). Left out: together
 *                 for a family get-together, each on their own for a trip or work (finding T9)
 *   origin / originText   optional: where they are coming from (the JSON of a place field, or the words typed)
 *   details       optional JSON: [{ name, contact?, age?: "adult" | "child", diet? }], matched to the names
 *
 * Nothing but a name is required. Someone who is already on the list (the same name) is not
 * added twice; their names come back in `skipped`.
 */
export async function addPeople(_prev: AddPeopleResult | null, formData: FormData): Promise<AddPeopleResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const words = templateConfig(plan).words;

  const values = {
    // formText keeps the line breaks of a list and drops what nobody typed.
    names: formText(formData, "names"),
    partyName: formText(formData, "partyName"),
    originText: formText(formData, "originText"),
  };
  const parsed = addSchema.safeParse({ names: values.names, partyName: values.partyName });
  if (!parsed.success) return invalid(parsed.error, values);

  const family = plan.template === "family_event";
  const named = parseNameLines(splitPastedNames(parsed.data.names, { family }));
  if (named.length === 0) return fail("Enter at least one name.", { fieldErrors: { names: ["Enter at least one name"] }, values });

  // The optional extras, matched to the names by what was typed.
  let details: z.infer<typeof detailSchema> = [];
  const sentDetails = formText(formData, "details");
  if (sentDetails) {
    try {
      const read = detailSchema.safeParse(JSON.parse(sentDetails));
      if (read.success) details = read.data;
    } catch {
      // Extras that cannot be read are left out; the names still go in.
    }
  }
  const detailFor = new Map(details.map((detail) => [detail.name.trim().toLowerCase(), detail]));

  const partyIdSent = formText(formData, "partyId");
  const existingParty = partyIdSent ? await findPartyInPlan(plan.id, partyIdSent) : null;
  if (partyIdSent && !existingParty) return fail(GONE_PARTY(words.party), { values });

  const origin = readPlace(formData, "origin", plan.origin.tz);
  if (!origin.ok) return fail("Choose the place from the list again.", { fieldErrors: { origin: ["Choose the place from the list again"] }, values });

  const db = await getDb();
  const already = await db.select({ name: schema.people.name }).from(schema.people).where(eq(schema.people.planId, plan.id));
  const taken = new Set(already.map((person) => person.name.trim().toLowerCase()));
  const fresh = named.filter((person) => !taken.has(person.name.toLowerCase()));
  const skipped = named.filter((person) => taken.has(person.name.toLowerCase())).map((person) => person.name);
  if (fresh.length === 0) {
    const who = skipped.length === 1 ? `${skipped[0]} is` : "Everyone on that list is";
    return fail(`${who} already on the list.`, { fieldErrors: { names: [`${who} already on the list`] }, values });
  }
  if (already.length + fresh.length > MAX_PEOPLE) return fail(`A plan holds up to ${MAX_PEOPLE} people.`, { values });

  // One household for all of them, or each on their own: a household's link, its reply and its
  // arrival are shared, which is right for a family and wrong for 29 colleagues.
  const sentTogether = formText(formData, "together");
  const together = Boolean(existingParty) || fresh.length === 1 || (sentTogether ? sentTogether === "1" : family);

  const freshNames = fresh.map((person) => person.name);
  const partyId = existingParty?.id ?? newId();
  let partyName = existingParty?.name ?? parsed.data.partyName.trim();
  const parties = existingParty ? [] : await db.select({ name: schema.parties.name }).from(schema.parties).where(eq(schema.parties.planId, plan.id));
  const nameTaken = (name: string) => parties.some((party) => party.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!partyName && together) {
    // The name the form promised ("we’ll call it …"), when it is still free; otherwise one made here.
    const promised = formText(formData, "suggestedName").replace(/\s+/g, " ").trim().slice(0, 120);
    partyName = promised && !nameTaken(promised) ? promised : householdNameFor(freshNames, { party: words.party, family });
    // Two "Hartley household"s cannot be told apart: the second is named after its people.
    if (nameTaken(partyName)) partyName = householdNameFor(freshNames, { party: words.party, family: false });
  }

  // Someone added to the household of the person planning comes with her: there is nobody to
  // send a link to, so they are not left "not asked yet" for ever (finding F30).
  const withHost = existingParty ? (await db.select({ role: schema.people.role }).from(schema.people).where(and(eq(schema.people.planId, plan.id), eq(schema.people.partyId, existingParty.id)))).some((member) => member.role === "organizer") : false;
  const comingWithHer = withHost ? { rsvpStatus: "yes" as const, rsvpAt: new Date(), rsvpVia: "organizer" as const } : {};

  const rows: NewPerson[] = [];
  const partyOf: string[] = [];
  for (const person of fresh) {
    const detail = detailFor.get(person.name.toLowerCase());
    const contact = readContact(detail?.contact ?? "");
    if (contact === "invalid") {
      return fail(`Check the phone number or email for ${firstName(person.name)}.`, { fieldErrors: { details: [`Check the phone number or email for ${firstName(person.name)}`] }, values });
    }
    const diet = readDiet(detail?.diet ?? "");
    const ownParty = together ? partyId : rows.length === 0 ? partyId : newId();
    partyOf.push(ownParty);
    rows.push({
      planId: plan.id,
      partyId: ownParty,
      name: person.name,
      email: contact.email ?? person.email,
      phone: contact.phone,
      role: "guest",
      ageGroup: detail?.age === "child" ? "child" : "adult",
      dietaryTags: diet.tags,
      dietaryNote: diet.note,
      ...comingWithHer,
    });
  }

  await db.transaction(async (tx) => {
    if (!existingParty) {
      const [last] = await tx.select({ value: max(schema.parties.sortOrder) }).from(schema.parties).where(eq(schema.parties.planId, plan.id));
      const next = (last?.value ?? -1) + 1;
      if (together) {
        await tx.insert(schema.parties).values({ id: partyId, planId: plan.id, name: partyName, origin: origin.place, sortOrder: next });
      } else {
        // Each on their own: a household of one, named after its one person, which the list shows as a person.
        await tx.insert(schema.parties).values(rows.map((row, index) => ({ id: partyOf[index], planId: plan.id, name: row.name, origin: origin.place, sortOrder: next + index })));
      }
    }
    await tx.insert(schema.people).values(rows);
  });

  refresh();
  return ok({ partyId, partyName: together ? partyName : freshNames[0], made: existingParty ? 0 : together ? 1 : rows.length, added: freshNames, skipped });
}

// --- one fact about a person -----------------------------------------------------------------------

const PERSON_FIELDS = ["name", "contact", "age", "diet", "access", "driving", "work", "note"] as const;

/** A whole number in a range, or nothing: "" reads as null. */
const optionalWhole = (min: number, maximum: number, message: string) =>
  z
    .string()
    .refine((value) => value === "" || (/^\d{1,3}$/.test(value) && Number(value) >= min && Number(value) <= maximum), message)
    .transform((value) => (value === "" ? null : Number(value)));

const personSchemas = {
  name: z.object({ name: z.string().min(1, "Enter a name").max(120, "Use a shorter name") }),
  contact: z.object({
    phone: z.string().max(40, "Use a shorter phone number").refine((value) => value === "" || looksLikePhone(value), "Enter a phone number, digits only is fine"),
    email: z.string().max(200, "Use a shorter email").refine((value) => value === "" || looksLikeEmail(value), "Enter an email address like ruth@example.com"),
  }),
  age: z.object({
    ageGroup: z.enum(["adult", "child", "infant"], "Choose one"),
    childAge: optionalWhole(0, 17, "Enter an age from 0 to 17"),
  }),
  diet: z.object({ diet: z.string().max(300, "Keep it to a line or two") }),
  access: z.object({ access: z.string().max(500, "Keep it to a line or two") }),
  driving: z.object({
    canDrive: z.enum(["yes", "no"], "Choose one"),
    vehicleSeats: optionalWhole(1, 20, "Enter how many passengers fit, from 1 to 20"),
  }),
  work: z.object({ team: z.string().max(80, "Use a shorter team name"), jobTitle: z.string().max(120, "Use a shorter title") }),
  note: z.object({ privateNotes: z.string().max(2000, "Keep the note under 2,000 characters") }),
};

export type PersonResult = ActionResult<{ personId: string }>;

/**
 * Changes one fact about a person. `field` says which group of inputs was sent:
 *   name     name
 *   contact  phone, email            (either may be empty)
 *   age      ageGroup ("adult" | "child" | "infant"), childAge
 *   diet     diet                    (free text: "nuts, vegetarian"; read by readDiet)
 *   access   access                  (anything to plan around)
 *   driving  canDrive ("yes" | "no"), vehicleSeats
 *   work     team, jobTitle
 *   note     privateNotes            (the organizer's own note; never shown to anyone else)
 */
export async function updatePerson(_prev: PersonResult | null, formData: FormData): Promise<PersonResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));

  const field = z.enum(PERSON_FIELDS).safeParse(formText(formData, "field"));
  if (!field.success) return fail("We couldn’t tell what you were changing. Try again.");

  const values: Record<string, string> = {};
  // formText keeps the line breaks of a note.
  for (const name of Object.keys(personSchemas[field.data].shape)) values[name] = formText(formData, name);

  const person = await findPersonInPlan(plan.id, formText(formData, "personId"));
  if (!person) return fail(GONE_PERSON, { values });

  let change: Partial<NewPerson>;
  switch (field.data) {
    case "name": {
      const parsed = personSchemas.name.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      change = { name: parsed.data.name.replace(/\s+/g, " ") };
      break;
    }
    case "contact": {
      const parsed = personSchemas.contact.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      change = { phone: parsed.data.phone || null, email: parsed.data.email ? parsed.data.email.toLowerCase() : null };
      break;
    }
    case "age": {
      const parsed = personSchemas.age.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      const grownUp = parsed.data.ageGroup === "adult";
      change = { ageGroup: parsed.data.ageGroup, childAge: grownUp ? null : parsed.data.childAge };
      break;
    }
    case "diet": {
      const parsed = personSchemas.diet.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      const diet = readDiet(parsed.data.diet);
      change = { dietaryTags: diet.tags, dietaryNote: diet.note };
      break;
    }
    case "access": {
      const parsed = personSchemas.access.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      change = { accessNote: parsed.data.access || null };
      break;
    }
    case "driving": {
      const parsed = personSchemas.driving.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      const drives = parsed.data.canDrive === "yes";
      change = { canDrive: drives, vehicleSeats: drives ? parsed.data.vehicleSeats : null };
      break;
    }
    case "work": {
      const parsed = personSchemas.work.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      change = { team: parsed.data.team || null, jobTitle: parsed.data.jobTitle || null };
      break;
    }
    case "note": {
      const parsed = personSchemas.note.safeParse(values);
      if (!parsed.success) return invalid(parsed.error, values);
      change = { privateNotes: parsed.data.privateNotes || null };
      break;
    }
  }

  const db = await getDb();
  await db
    .update(schema.people)
    .set(change)
    .where(and(eq(schema.people.id, person.id), eq(schema.people.planId, plan.id)));

  refresh();
  return ok({ personId: person.id });
}

// --- a household -----------------------------------------------------------------------------------

const householdSchemas = {
  name: z.object({ name: z.string().min(1, "Enter a name").max(120, "Use a shorter name") }),
  note: z.object({ notes: z.string().max(2000, "Keep the note under 2,000 characters") }),
};

export type HouseholdResult = ActionResult<{ partyId: string }>;

/**
 * Changes a household (or group, or team). `field` says what was sent:
 *   name    name
 *   origin  origin / originText   (where they are coming from; both empty clears it)
 *   note    notes                 (the organizer's own note)
 */
export async function updateHousehold(_prev: HouseholdResult | null, formData: FormData): Promise<HouseholdResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const words = templateConfig(plan).words;

  const field = z.enum(["name", "origin", "note"]).safeParse(formText(formData, "field"));
  if (!field.success) return fail("We couldn’t tell what you were changing. Try again.");
  const values: Record<string, string> = { name: formText(formData, "name"), notes: formText(formData, "notes"), originText: formText(formData, "originText") };

  const party = await findPartyInPlan(plan.id, formText(formData, "partyId"));
  if (!party) return fail(GONE_PARTY(words.party), { values });

  let change: { name?: string; origin?: PlaceRef | null; notes?: string | null };
  if (field.data === "name") {
    const parsed = householdSchemas.name.safeParse(values);
    if (!parsed.success) return invalid(parsed.error, values);
    change = { name: parsed.data.name.replace(/\s+/g, " ") };
  } else if (field.data === "note") {
    const parsed = householdSchemas.note.safeParse(values);
    if (!parsed.success) return invalid(parsed.error, values);
    change = { notes: parsed.data.notes || null };
  } else {
    const origin = readPlace(formData, "origin", plan.origin.tz);
    if (!origin.ok) return fail("Choose the place from the list again.", { fieldErrors: { origin: ["Choose the place from the list again"] }, values });
    change = { origin: origin.place };
  }

  const db = await getDb();
  await db
    .update(schema.parties)
    .set(change)
    .where(and(eq(schema.parties.id, party.id), eq(schema.parties.planId, plan.id)));

  refresh();
  return ok({ partyId: party.id });
}

// --- replies ---------------------------------------------------------------------------------------

export type ReplyResult = ActionResult<{ changed: number }>;

/**
 * Records a reply on someone's behalf: they told her in the family chat, not on the page.
 *
 * Fields: planId; `personId` for one person or `partyId` for everyone in a household (the
 * organizer herself is left as she is: her reply is changed by name);
 * `reply`: "yes" | "no" | "maybe" | "none" ("none" puts them back to no reply yet).
 */
export async function recordReply(_prev: ReplyResult | null, formData: FormData): Promise<ReplyResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const words = templateConfig(plan).words;

  const reply = z.enum(REPLY_CHOICES).safeParse(formText(formData, "reply"));
  if (!reply.success) return fail("Choose one of the answers.");

  const personIdSent = formText(formData, "personId");
  const partyIdSent = formText(formData, "partyId");
  const db = await getDb();

  let ids: string[];
  if (personIdSent) {
    const person = await findPersonInPlan(plan.id, personIdSent);
    if (!person) return fail(GONE_PERSON);
    ids = [person.id];
  } else {
    const party = await findPartyInPlan(plan.id, partyIdSent);
    if (!party) return fail(GONE_PARTY(words.party));
    const members = await db
      .select({ id: schema.people.id, role: schema.people.role })
      .from(schema.people)
      .where(and(eq(schema.people.planId, plan.id), eq(schema.people.partyId, party.id)));
    // "A reply for them" is for the people she is asking: her own reply is hers to change, by name.
    ids = members.filter((member) => member.role !== "organizer").map((member) => member.id);
    if (ids.length === 0) return fail(`Nobody is in that ${words.party} yet.`);
  }

  const now = new Date();
  let changed = 0;
  await db.transaction(async (tx) => {
    for (const id of ids) {
      const where = and(eq(schema.people.id, id), eq(schema.people.planId, plan.id));
      if (reply.data === "none") {
        // Back to "no reply yet". Someone who was never sent the page stays that way.
        const [row] = await tx.select({ status: schema.people.rsvpStatus }).from(schema.people).where(where).limit(1);
        if (!row || row.status === "invited" || row.status === "not_invited") continue;
        await tx.update(schema.people).set({ rsvpStatus: "invited", rsvpAt: null, rsvpVia: null, needsHostConfirmation: false }).where(where);
      } else {
        await tx.update(schema.people).set({ rsvpStatus: reply.data, rsvpAt: now, rsvpVia: "organizer", needsHostConfirmation: false }).where(where);
      }
      changed += 1;
    }
  });

  refresh();
  return ok({ changed });
}

/**
 * The household has been sent its link (she copied it, or shared it from her phone): everyone
 * in it who had not been asked now counts as asked. Fields: planId, partyId.
 */
export async function markInvited(_prev: ReplyResult | null, formData: FormData): Promise<ReplyResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const party = await findPartyInPlan(plan.id, formText(formData, "partyId"));
  if (!party) return fail(GONE_PARTY(templateConfig(plan).words.party));

  const db = await getDb();
  const rows = await db
    .update(schema.people)
    .set({ rsvpStatus: "invited" })
    .where(and(eq(schema.people.planId, plan.id), eq(schema.people.partyId, party.id), eq(schema.people.rsvpStatus, "not_invited")))
    .returning({ id: schema.people.id });

  if (rows.length > 0) refresh();
  return ok({ changed: rows.length });
}

// --- the private link ------------------------------------------------------------------------------

export type LinkResult = ActionResult<{ partyId: string }>;

/**
 * Gives a household a new private link. The old one stops working at once: the token is the
 * permission, and it is replaced. Fields: planId, partyId.
 */
export async function newHouseholdLink(_prev: LinkResult | null, formData: FormData): Promise<LinkResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const party = await findPartyInPlan(plan.id, formText(formData, "partyId"));
  if (!party) return fail(GONE_PARTY(templateConfig(plan).words.party));

  const db = await getDb();
  await db
    .update(schema.parties)
    .set({ guestToken: newToken() })
    .where(and(eq(schema.parties.id, party.id), eq(schema.parties.planId, plan.id)));

  refresh();
  return ok({ partyId: party.id });
}

// --- removing --------------------------------------------------------------------------------------

export type RemoveResult = ActionResult;

const YOURSELF = "That’s you. The person planning stays on the list.";

/**
 * Takes one person off the plan, with every mention of them (removePerson() of "@/db/people").
 * Refused, with the reason, for the organizer and for anyone with payments recorded. A
 * household left with nobody in it goes too. On success the browser is sent back to the list.
 * Fields: planId, personId.
 */
export async function removePersonFromPlan(_prev: RemoveResult | null, formData: FormData): Promise<RemoveResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const person = await findPersonInPlan(plan.id, formText(formData, "personId"));
  if (!person) return fail(GONE_PERSON);
  if (person.role === "organizer") return fail(YOURSELF);

  const result = await removePerson(plan.id, person.id);
  if (!result.ok) {
    if (result.reason === "not_found") return fail(GONE_PERSON);
    return fail(`${firstName(person.name)} has payments recorded in Money. Sort those out there first.`);
  }

  // A household of one goes with its one person.
  const db = await getDb();
  const left = await db
    .select({ id: schema.people.id })
    .from(schema.people)
    .where(and(eq(schema.people.planId, plan.id), eq(schema.people.partyId, person.partyId)))
    .limit(1);
  if (left.length === 0) await db.delete(schema.parties).where(and(eq(schema.parties.id, person.partyId), eq(schema.parties.planId, plan.id)));

  redirect(`/plans/${plan.id}/people` as Route);
}

/**
 * Takes a whole household off the plan: its people (each with every mention of them), its
 * private link and how it arrives. Refused when the organizer is in it, or when anyone in it
 * has payments recorded; then nothing is removed. Fields: planId, partyId.
 */
export async function removeHousehold(_prev: RemoveResult | null, formData: FormData): Promise<RemoveResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const words = templateConfig(plan).words;
  const party = await findPartyInPlan(plan.id, formText(formData, "partyId"));
  if (!party) return fail(GONE_PARTY(words.party));

  const data = await loadPlanData(user, plan.id);
  const members = data.people.filter((person) => person.partyId === party.id);
  if (members.some((person) => person.role === "organizer")) return fail(`You’re in this ${words.party}. The person planning stays on the list.`);
  // Checked for everyone before anyone goes, so a household is never half removed.
  const goes = whatGoesWith(data, members.map((person) => person.id), { household: true });
  if (goes.blocked) return fail(goes.blocked);

  for (const member of members) {
    const result = await removePerson(plan.id, member.id);
    if (!result.ok && result.reason === "has_money") {
      refresh();
      return fail(`${firstName(member.name)} has payments recorded in Money. Sort those out there first.`);
    }
  }
  const db = await getDb();
  await db.delete(schema.parties).where(and(eq(schema.parties.id, party.id), eq(schema.parties.planId, plan.id)));

  redirect(`/plans/${plan.id}/people` as Route);
}

// --- how a household arrives -----------------------------------------------------------------------

const HAND_MODES = ["flight", "drive", "other", "local"] as const;
const RIDE_ANSWERS = ["needs_ride", "not_needed", "unknown"] as const;

const arrivalSchema = z
  .object({
    direction: z.enum(["arrival", "departure"], "Say whether this is the way there or the way home"),
    mode: z.enum(HAND_MODES, "Choose how they are travelling"),
    date: z.string().refine((value) => value === "" || isLocalDate(value), "Choose a real day"),
    time: z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 4:00 PM"),
    flight: z.string().max(40, "Use a shorter flight number"),
    from: z.string().max(80, "Use a shorter place name"),
    rideNeed: z.enum(["", ...RIDE_ANSWERS], "Choose one of the answers"),
  })
  .refine((value) => value.time === "" || value.date !== "", { message: "Choose the day too", path: ["date"] });

/** The stored ride answers that mean the same as each of the three the form offers. */
const SAME_ANSWER: Record<(typeof RIDE_ANSWERS)[number], readonly string[]> = {
  needs_ride: ["needs_ride", "driver_assigned", "rideshare"],
  not_needed: ["not_needed", "rental_car", "own_car"],
  unknown: ["unknown"],
};

export type ArrivalResult = ActionResult<{ arrivalId: string }>;

/**
 * Records how a household arrives, or goes home, as typed in by hand ("Driving, about 4 PM",
 * or a flight number and a time). One per household per direction: saving again changes it.
 *
 * Fields
 *   planId, partyId
 *   direction   "arrival" | "departure"
 *   mode        "flight" | "drive" | "other" | "local" (they live there)
 *   date, time  the day and the time at the plan's place (YYYY-MM-DD, HH:mm); both optional
 *   flight      "AS 1054", when flying; optional
 *   from        where they are coming from (or going to); optional
 *   airport     the JSON of an airport field; optional
 *   rideNeed    "needs_ride" | "not_needed" | "unknown"; optional
 *
 * When the household's travel already comes from a flight on record, the flight is the truth:
 * only the ride answer is saved, and the rest is changed in Flights.
 */
export async function saveArrival(_prev: ArrivalResult | null, formData: FormData): Promise<ArrivalResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const words = templateConfig(plan).words;

  const values = {
    direction: formText(formData, "direction"),
    mode: formText(formData, "mode"),
    date: formText(formData, "date"),
    time: formText(formData, "time"),
    flight: formText(formData, "flight"),
    from: formText(formData, "from"),
    rideNeed: formText(formData, "rideNeed"),
  };
  const parsed = arrivalSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const input = parsed.data;

  const party = await findPartyInPlan(plan.id, formText(formData, "partyId"));
  if (!party) return fail(GONE_PARTY(words.party), { values });

  // A day well outside the trip is a slip of the thumb (the wrong month): say so instead of
  // putting a household on the list seven weeks early (finding F17).
  const outside = arrivalDayProblem(input.date, plan);
  if (outside) return fail(outside, { fieldErrors: { date: [outside] }, values });

  let airport: PlaceRef | null = null;
  const sentAirport = formText(formData, "airport");
  if (sentAirport && input.mode === "flight") {
    try {
      const read = placeRefSchema.safeParse(JSON.parse(sentAirport));
      if (read.success) airport = read.data;
    } catch {
      // An airport that cannot be read is left out; the board says "Airport not known yet".
    }
    if (!airport) return fail("Choose the airport from the list again.", { fieldErrors: { airport: ["Choose the airport from the list again"] }, values });
  }

  const db = await getDb();
  const [existing] = await db
    .select()
    .from(schema.arrivals)
    .where(and(eq(schema.arrivals.planId, plan.id), eq(schema.arrivals.partyId, party.id), eq(schema.arrivals.direction, input.direction)))
    .limit(1);

  // Keep a finer answer the Rides tool stored ("renting a car") when the form says the same thing ("no ride needed").
  const rideNeed = (current: string) => (input.rideNeed === "" || SAME_ANSWER[input.rideNeed].includes(current) ? undefined : input.rideNeed);

  if (existing?.bookingId) {
    const need = rideNeed(existing.rideNeed);
    if (need) await db.update(schema.arrivals).set({ rideNeed: need }).where(eq(schema.arrivals.id, existing.id));
    refresh();
    return ok({ arrivalId: existing.id });
  }

  const here = input.mode === "local";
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
    // A time typed by hand replaces any "now 5:05 PM" that was entered against the old one.
    expectedAt: null,
    source: "organizer" as const,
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
    await db.insert(schema.arrivals).values({
      id: arrivalId,
      planId: plan.id,
      partyId: party.id,
      personIds: [],
      direction: input.direction,
      ...row,
      rideNeed: here ? "not_needed" : input.rideNeed || "unknown",
    });
  }

  refresh();
  return ok({ arrivalId });
}

async function findArrivalInPlan(planId: string, arrivalId: string) {
  if (!arrivalId) return null;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.arrivals)
    .where(and(eq(schema.arrivals.id, arrivalId), eq(schema.arrivals.planId, planId)))
    .limit(1);
  return row ?? null;
}

const GONE_ARRIVAL = "That is no longer on the list.";

/**
 * Takes an arrival that was typed in by hand (or by a guest) away again. One that comes from a
 * flight on record is not removed here: the flight is changed in Flights. Fields: planId, arrivalId.
 */
export async function removeArrival(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const arrival = await findArrivalInPlan(plan.id, formText(formData, "arrivalId"));
  if (!arrival) return fail(GONE_ARRIVAL);
  if (arrival.bookingId) return fail("This comes from a flight you saved. Change the flight in Flights.");

  const db = await getDb();
  await db.delete(schema.arrivals).where(and(eq(schema.arrivals.id, arrival.id), eq(schema.arrivals.planId, plan.id)));

  refresh();
  return ok();
}

/**
 * On the day: where a household has got to. `status`: "landed", "picked_up", "arrived", or
 * "scheduled" to take a mark back. Fields: planId, arrivalId, status.
 */
export async function markArrival(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const status = z.enum(["scheduled", "landed", "picked_up", "arrived"]).safeParse(formText(formData, "status"));
  if (!status.success) return fail("Choose one of the answers.");
  const arrival = await findArrivalInPlan(plan.id, formText(formData, "arrivalId"));
  if (!arrival) return fail(GONE_ARRIVAL);

  const db = await getDb();
  const undo = status.data === "scheduled";
  await db
    .update(schema.arrivals)
    .set({ status: status.data, statusAt: undo ? null : new Date(), statusBy: undo ? null : user.name })
    .where(and(eq(schema.arrivals.id, arrival.id), eq(schema.arrivals.planId, plan.id)));

  refresh();
  return ok();
}

"use server";

import { and, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { isUniqueViolation } from "@/db/errors";
import type { Plan, Site } from "@/db/schema";
import { defaultUnpublishOn } from "@/features/plans/internal";
import { fail, formText, ok, type ActionResult } from "@/lib/action";
import { requirePlan, requireUser } from "@/lib/auth";
import { GUESTS_ONLY_SECTION_TYPES, isSiteLive, readSectionContent, rsvpQuestionsSchema, siteSectionsSchema, type RsvpQuestion, type SiteSection } from "@/lib/domain";
import { SITE_SECTION_TYPES, WHO_IS_COMING_LEVELS } from "@/lib/domain/enums";
import { PASSCODE_DIGITS_MIN_LENGTH, PASSCODE_MAX_LENGTH, PASSCODE_MIN_LENGTH, addressIsHeld, holdAddress, pageAddress, requestOrigin, setSitePasscode } from "@/lib/guest";
import { newId } from "@/lib/ids";
import { slugProblem, slugify } from "@/lib/slugs";
import { addDays, compareDates, isLocalDate, localDateOf } from "@/lib/time";
import { BUILT_IN_QUESTIONS, addressSentence } from "./words";

// The Share page tool: what the page shows, the few words that are hers to write, what guests
// are asked when they reply, the page's address and passcode, and putting it up and taking it
// down. Every action: who is asking, the plan only if it is hers, validate, write, refresh().
//
// A plan's page is one row (sites). Its parts are a list inside that row (sites.sections), so
// nothing here takes an id from the browser except the plan's own: a part is named by its kind.

type Owned = { plan: Plan; site: Site };

const NO_PAGE = "This plan has no page yet.";

/** The plan and its page, only if the plan is the signed-in person's. Not theirs: the not-found page. */
async function ownPage(formData: FormData): Promise<Owned | null> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const db = await getDb();
  const [site] = await db.select().from(schema.sites).where(eq(schema.sites.planId, plan.id)).limit(1);
  return site ? { plan, site } : null;
}

async function saveSections(site: Site, sections: SiteSection[], extra: Partial<typeof schema.sites.$inferInsert> = {}): Promise<boolean> {
  const checked = siteSectionsSchema.safeParse(sections);
  if (!checked.success) return false;
  const db = await getDb();
  await db
    .update(schema.sites)
    .set({ sections: checked.data, ...extra })
    .where(eq(schema.sites.id, site.id));
  return true;
}

const sectionType = z.enum(SITE_SECTION_TYPES, "Choose a part of the page");

// --- what shows -------------------------------------------------------------------------------------

/**
 * Switches one part of the page on or off. Fields: planId, type (a section's kind), enabled
 * ("1" or "0"). The invitation at the top is the page: it cannot be switched off.
 */
export async function setSectionShown(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  if (!own) return fail(NO_PAGE);
  const type = sectionType.safeParse(formText(formData, "type"));
  if (!type.success) return fail("That isn’t a part of the page.");
  if (type.data === "cover") return fail("The invitation is the top of the page. It’s always there.");
  const enabled = formText(formData, "enabled") === "1";

  const sections = own.site.sections.map((section) => (section.type === type.data ? { ...section, enabled } : section));
  if (!sections.some((section) => section.type === type.data)) {
    // A page made before this part existed: add it, for guests only until she says otherwise.
    sections.push({ type: type.data, enabled, visibility: GUESTS_ONLY_SECTION_TYPES.has(type.data) || type.data === "who" ? "guests" : "everyone", content: {} });
  }
  // The reply buttons and the page taking replies are one switch.
  const saved = await saveSections(own.site, sections, type.data === "rsvp" ? { repliesOpen: enabled } : {});
  if (!saved) return fail("That couldn’t be saved. Try again.");
  refresh();
  return ok();
}

/**
 * Says who may see one part: anyone with the address ("everyone"), or only people who opened
 * their own link or entered the passcode ("guests"). Fields: planId, type, visibility.
 */
export async function setSectionAudience(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  if (!own) return fail(NO_PAGE);
  const type = sectionType.safeParse(formText(formData, "type"));
  const visibility = z.enum(["everyone", "guests"]).safeParse(formText(formData, "visibility"));
  if (!type.success || !visibility.success) return fail("Choose who can see it.");
  if (visibility.data === "everyone" && GUESTS_ONLY_SECTION_TYPES.has(type.data)) return fail("Who lands when is only ever for people with their own link.");
  if (!own.site.sections.some((section) => section.type === type.data)) return fail("That part isn’t on the page.");
  const saved = await saveSections(
    own.site,
    own.site.sections.map((section) => (section.type === type.data ? { ...section, visibility: visibility.data } : section)),
  );
  if (!saved) return fail("That couldn’t be saved. Try again.");
  refresh();
  return ok();
}

/** How much of the guest list guests see: first names, full names, a count, or nothing. Fields: planId, level. */
export async function setWhoShows(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  if (!own) return fail(NO_PAGE);
  const level = z.enum(WHO_IS_COMING_LEVELS).safeParse(formText(formData, "level"));
  if (!level.success) return fail("Choose how names are shown.");
  const db = await getDb();
  await db.update(schema.sites).set({ whoIsComing: level.data }).where(eq(schema.sites.id, own.site.id));
  refresh();
  return ok();
}

// --- her own words ----------------------------------------------------------------------------------

const wordsSchema = z.object({
  welcome: z.string().max(2000, "Keep the welcome under 2,000 letters"),
  pinned: z.string().max(500, "Keep the note under 500 letters"),
  bring: z.string().max(300, "Keep this under 300 letters"),
});

export type WordsResult = ActionResult;

/**
 * The few words that are hers to write. Fields: planId, welcome (shown under "The details"),
 * pinned (a note at the top of the page, with the day she wrote it), bring (a line over the
 * bring list). An empty field takes its words off the page.
 */
export async function savePageWords(_prev: WordsResult | null, formData: FormData): Promise<WordsResult> {
  const own = await ownPage(formData);
  const values = { welcome: formText(formData, "welcome"), pinned: formText(formData, "pinned"), bring: formText(formData, "bring") };
  if (!own) return fail(NO_PAGE, { values });
  const parsed = wordsSchema.safeParse(values);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fieldErrors[String(issue.path[0])] ??= []).push(issue.message);
    return fail(parsed.error.issues[0]?.message ?? "Check what you wrote.", { fieldErrors, values });
  }
  const { welcome, pinned, bring } = parsed.data;

  const sections = own.site.sections.map((section): SiteSection => {
    if (section.type === "details") {
      const { text: _text, ...rest } = section.content;
      void _text;
      return { ...section, content: welcome ? { ...rest, text: welcome } : rest };
    }
    if (section.type === "bring") {
      const { note: _note, ...rest } = section.content;
      void _note;
      return { ...section, content: bring ? { ...rest, note: bring } : rest };
    }
    return section;
  });
  // A note keeps the day it was written unless its words change.
  const before = own.site.announcement;
  const announcement = !pinned ? null : before && before.text === pinned ? before : { text: pinned, postedAt: new Date().toISOString() };
  const saved = await saveSections(own.site, sections, { announcement });
  if (!saved) return fail("That couldn’t be saved. Try again.", { values });
  refresh();
  return ok();
}

const contactSchema = z.object({
  name: z.string().max(120, "Use a shorter name"),
  phone: z
    .string()
    .max(40, "Use a shorter number")
    .refine((value) => value === "" || /^[+()\d][\d\s().+-]{5,}$/.test(value), "Enter a phone number, like 612-555-0142"),
});

/**
 * Who guests should ask, at the foot of the page. Fields: planId, name, phone (optional; shown
 * as a "Text" button, and only to people with their own link). No name takes it off the page.
 */
export async function savePageContact(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  const values = { name: formText(formData, "name"), phone: formText(formData, "phone") };
  if (!own) return fail(NO_PAGE, { values });
  const parsed = contactSchema.safeParse(values);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fieldErrors[String(issue.path[0])] ??= []).push(issue.message);
    return fail(parsed.error.issues[0]?.message ?? "Check what you entered.", { fieldErrors, values });
  }
  const { name, phone } = parsed.data;
  if (!name && phone) return fail("Add the name that goes with that number.", { fieldErrors: { name: ["Add a name"] }, values });

  const sections = own.site.sections.map((section): SiteSection => {
    if (section.type !== "contact") return section;
    const others = (readSectionContent("contact", section.content)?.people ?? []).slice(1);
    const first = name ? [{ name, ...(phone ? { phone } : {}) }] : [];
    return { ...section, content: { ...section.content, people: [...first, ...others] } };
  });
  const saved = await saveSections(own.site, sections);
  if (!saved) return fail("That couldn’t be saved. Try again.", { values });
  refresh();
  return ok();
}

// --- replies ----------------------------------------------------------------------------------------

/**
 * What guests are asked when they reply, and the day replies are wanted by.
 *
 * Fields
 *   planId
 *   replyBy   a day (YYYY-MM-DD), or empty for no day
 *   diet, arrival, ride   "on" to ask the built-in question
 *   own       one question of her own, answered in a line of text; empty to ask none
 *   maybe     "on" to let people say "not sure yet"
 */
export async function saveReplySettings(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  const values = { replyBy: formText(formData, "replyBy"), own: formText(formData, "own") };
  if (!own) return fail(NO_PAGE, { values });
  const { plan, site } = own;

  const replyBy = values.replyBy;
  if (replyBy && !isLocalDate(replyBy)) return fail("Choose a real day.", { fieldErrors: { replyBy: ["Choose a real day"] }, values });
  const last = plan.endDate ?? plan.startDate;
  if (replyBy && last && compareDates(replyBy, last) > 0) return fail("Choose a day before the trip ends.", { fieldErrors: { replyBy: ["Choose a day before the trip ends"] }, values });
  if (values.own.length > 200) return fail("Keep your question under 200 letters.", { fieldErrors: { own: ["Keep it shorter"] }, values });

  const before = site.rsvpQuestions;
  const questions: RsvpQuestion[] = [];
  for (const builtIn of BUILT_IN_QUESTIONS) {
    if (formText(formData, builtIn.field) !== "on") continue;
    // The same question keeps its id, so answers already given stay attached to it.
    const kept = before.find((question) => question.builtIn === builtIn.builtIn);
    questions.push(kept ?? { id: newId(), label: builtIn.label, type: builtIn.type, required: false, builtIn: builtIn.builtIn });
  }
  const others = before.filter((question) => !question.builtIn);
  const firstText = others.findIndex((question) => question.type === "text");
  if (values.own) {
    if (firstText >= 0) others[firstText] = { ...others[firstText], label: values.own };
    else others.unshift({ id: newId(), label: values.own, type: "text", required: false });
  } else if (firstText >= 0) {
    others.splice(firstText, 1);
  }
  const checked = rsvpQuestionsSchema.safeParse([...questions, ...others]);
  if (!checked.success) return fail("Those questions couldn’t be saved. Try again.", { values });

  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(schema.sites)
      .set({ rsvpQuestions: checked.data, replyDeadline: replyBy || null, allowMaybe: formText(formData, "maybe") === "on" })
      .where(eq(schema.sites.id, site.id));
    // One reply-by day for the whole plan: Who's coming and Heads up read the plan's.
    await tx
      .update(schema.plans)
      .set({ replyDeadline: replyBy || null })
      .where(eq(schema.plans.id, plan.id));
  });
  refresh();
  return ok();
}

// --- the address ------------------------------------------------------------------------------------

export type AddressResult = ActionResult<{ slug: string; address: string; same: boolean }>;

async function addressProblem(plan: Plan, typed: string, origin: string): Promise<{ slug: string; sentence: string | null; same: boolean }> {
  const slug = slugify(typed);
  const problem = slugProblem(slug);
  if (problem) return { slug, sentence: addressSentence(problem, slug, origin), same: false };
  const db = await getDb();
  const [taken] = await db
    .select({ id: schema.sites.id })
    .from(schema.sites)
    .where(and(eq(schema.sites.slug, slug), ne(schema.sites.planId, plan.id)))
    .limit(1);
  // An address somebody else gave up lately reads as taken too: links to it are still out
  // there, in a group chat or on a fridge, and must not start opening a stranger's page (S17).
  if (taken || (await addressIsHeld(slug, plan.ownerId))) return { slug, sentence: addressSentence("taken", slug, origin), same: false };
  const [mine] = await db.select({ slug: schema.sites.slug }).from(schema.sites).where(eq(schema.sites.planId, plan.id)).limit(1);
  return { slug, sentence: null, same: mine?.slug === slug };
}

/**
 * Says whether an address can be the page's, as she types it: too short, not allowed, taken,
 * or free. Nothing is saved. Fields: planId, address (anything: it is turned into address form).
 */
export async function checkPageAddress(_prev: AddressResult | null, formData: FormData): Promise<AddressResult> {
  const own = await ownPage(formData);
  const typed = formText(formData, "address").slice(0, 200);
  if (!own) return fail(NO_PAGE, { values: { address: typed } });
  const origin = await requestOrigin();
  const checked = await addressProblem(own.plan, typed, origin);
  if (checked.sentence) return fail(checked.sentence, { fieldErrors: { address: [checked.sentence] }, values: { address: typed } });
  return ok({ slug: checked.slug, address: pageAddress(origin, checked.slug).shown, same: checked.same });
}

/**
 * Changes the page's address. Every link already sent, each household's own included, starts
 * with the address, so they all change with it. The address it had is kept out of anybody
 * else's reach for 90 days (she can take it back herself at any time). Fields: planId, address.
 */
export async function savePageAddress(_prev: AddressResult | null, formData: FormData): Promise<AddressResult> {
  const own = await ownPage(formData);
  const typed = formText(formData, "address").slice(0, 200);
  const values = { address: typed };
  if (!own) return fail(NO_PAGE, { values });
  const origin = await requestOrigin();
  const checked = await addressProblem(own.plan, typed, origin);
  if (checked.sentence) return fail(checked.sentence, { fieldErrors: { address: [checked.sentence] }, values });
  if (!checked.same) {
    const db = await getDb();
    try {
      await db.update(schema.sites).set({ slug: checked.slug }).where(eq(schema.sites.id, own.site.id));
    } catch (error) {
      // Someone took it between the check and the save: the unique index has the last word.
      if (!isUniqueViolation(error)) throw error;
      const sentence = addressSentence("taken", checked.slug, origin);
      return fail(sentence, { fieldErrors: { address: [sentence] }, values });
    }
    await holdAddress(own.site.slug, own.plan.ownerId);
  }
  refresh();
  return ok({ slug: checked.slug, address: pageAddress(origin, checked.slug).shown, same: checked.same });
}

// --- the passcode -----------------------------------------------------------------------------------

/**
 * Sets, changes or removes the page's passcode. Fields: planId, on ("1" to ask for one, "0"
 * for anyone with the address), passcode (when on). Setting a new one ends every browser that
 * was remembered with the old one.
 */
export async function savePagePasscode(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  if (!own) return fail(NO_PAGE);
  const on = formText(formData, "on") === "1";
  const passcode = formText(formData, "passcode");
  if (on && !passcode && own.site.passcodeHash && own.site.access === "passcode") {
    // Left empty with one already set: keep the one that is there.
    refresh();
    return ok();
  }
  const result = await setSitePasscode(own.plan.id, on ? passcode : null);
  if (!result.ok) {
    const sentence =
      result.reason === "too_short"
        ? `Use at least ${PASSCODE_MIN_LENGTH} letters or numbers. A short one is easy to guess.`
        : result.reason === "digits_only"
          ? `Add a letter or two, or use at least ${PASSCODE_DIGITS_MIN_LENGTH} numbers. A date or a house number is the first thing anyone tries.`
          : result.reason === "too_long"
            ? `Use ${PASSCODE_MAX_LENGTH} letters or fewer.`
            : result.reason === "busy"
              ? "We’re busy for a moment. Try again in a few seconds."
              : NO_PAGE;
    return fail(sentence, result.reason === "too_short" || result.reason === "digits_only" || result.reason === "too_long" ? { fieldErrors: { passcode: [sentence] } } : {});
  }
  refresh();
  return ok();
}

// --- up and down ------------------------------------------------------------------------------------

/**
 * Puts the page up: from now on anyone with the address can open it (and, with a passcode,
 * anyone who has that too). Fields: planId.
 */
export async function putPageUp(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  if (!own) return fail(NO_PAGE);
  const { plan, site } = own;
  // A page that asks for a passcode nobody has set would be shut to everyone.
  if (site.access === "passcode" && !site.passcodeHash) return fail("Choose a passcode first, or switch it off. Until then nobody could open the page.", { fieldErrors: { passcode: ["Choose a passcode first"] } });

  const today = localDateOf(new Date(), plan.tz);
  // A take-down day that has already come would take the page straight down again.
  const unpublishOn = site.unpublishOn && compareDates(site.unpublishOn, today) <= 0 ? addDays(today, 30) : site.unpublishOn;
  const db = await getDb();
  await db
    .update(schema.sites)
    .set({ status: "published", publishedAt: site.status === "published" && site.publishedAt ? site.publishedAt : new Date(), unpublishOn })
    .where(eq(schema.sites.id, site.id));
  refresh();
  return ok();
}

/** Takes the page down: the address and every household's link answer "This page isn't available". Fields: planId. */
export async function takePageDown(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  if (!own) return fail(NO_PAGE);
  const db = await getDb();
  await db.update(schema.sites).set({ status: "unpublished" }).where(eq(schema.sites.id, own.site.id));
  refresh();
  return ok();
}

/**
 * Whether the page comes down by itself after the trip. Fields: planId, keep ("1" to keep it
 * up until she takes it down, "0" to take it down 30 days after the last day).
 */
export async function setTakeDownDay(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const own = await ownPage(formData);
  if (!own) return fail(NO_PAGE);
  const { plan, site } = own;
  const keep = formText(formData, "keep") === "1";
  const today = localDateOf(new Date(), plan.tz);
  let unpublishOn: string | null = null;
  if (!keep) {
    const byDefault = defaultUnpublishOn(plan);
    // Never a day that has already come: that would take a page that is up straight down.
    unpublishOn = byDefault && compareDates(byDefault, today) > 0 ? byDefault : isSiteLive(site, today) ? addDays(today, 30) : byDefault;
  }
  const db = await getDb();
  await db.update(schema.sites).set({ unpublishOn }).where(eq(schema.sites.id, site.id));
  refresh();
  return ok();
}

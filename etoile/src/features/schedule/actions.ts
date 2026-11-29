"use server";

// Schedule: what she adds to the trip's days by hand. Booked things are never stored here:
// they are read from their bookings every time and changed in their own tool. Every action is a
// public POST endpoint, so each one checks the person and the plan itself, and every id the
// browser sent against that plan, before it writes anything.
//
//   addScheduleItem      something on a day: what, when, where, who, and whether the page shows it
//   updateScheduleItem   the same answers for something that is already there
//   removeScheduleItem   takes it off the schedule (and off the page)

import { and, count, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { ItineraryItem, Plan } from "@/db/schema";
import { fail, formText, invalid, ok, type ActionResult } from "@/lib/action";
import { peopleInPlan, requirePlan, requireUser } from "@/lib/auth";
import { httpUrlSchema, placeRefSchema, type PlaceRef } from "@/lib/domain";
import { isId } from "@/lib/ids";
import { templateConfig } from "@/lib/templates";
import { addDays, isLocalDate, zonedToUtc } from "@/lib/time";
import { placeForSchedule } from "./model";
import { scheduleRoutes } from "./routes";

/** The most things one plan's schedule holds by hand. A guard, not a limit anyone should meet. */
const MOST_ITEMS = 400;
const GONE = "That’s no longer on the schedule.";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const itemSchema = z.object({
  day: z.string().refine(isLocalDate, "Choose the day again"),
  title: z.string().min(1, "Say what’s happening").max(120, "Use a shorter name"),
  when: z.enum(["time", "all_day", "none"], "Say when it is"),
  startTime: z.string().refine((value) => value === "" || TIME.test(value), "Enter a time like 6:00 PM"),
  endTime: z.string().refine((value) => value === "" || TIME.test(value), "Enter a time like 8:00 PM"),
  who: z.enum(["everyone", "some"], "Say who it’s for"),
  description: z.string().max(500, "Keep the line about it under 500 letters"),
  link: z.string().max(2000, "Use a shorter web address"),
  room: z.string().max(80, "Use a shorter name for the room"),
  owner: z.string().max(120, "Use a shorter name"),
});

export type ScheduleItemResult = ActionResult<{ itemId: string; day: string }>;

/** The longest something may run past midnight and still be read as one evening, in minutes. */
const LONGEST_OVERNIGHT = 12 * 60;

/**
 * True when an end that is earlier on the clock than the start can be read as "after midnight":
 * it starts at noon or later, and runs no more than twelve hours (9:00 PM to 1:00 AM; a night
 * shift from 10:00 PM to 6:00 AM). Anything else is taken for a mistake and asked about.
 */
function endsAfterMidnight(startTime: string, endTime: string): boolean {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const length = minutes(endTime) + 24 * 60 - minutes(startTime);
  return minutes(startTime) >= 12 * 60 && length <= LONGEST_OVERNIGHT;
}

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
    // A schedule item's place may be shown on the plan's page: it never carries notes or a phone number.
    return parsed.success ? { ok: true, place: placeForSchedule(parsed.data) } : { ok: false };
  }
  const typed = formText(formData, `${name}Text`).replace(/\s+/g, " ");
  if (typed.length > 200) return { ok: false };
  // Used as typed: it has no coordinates, which is how the rest of the app knows it is unmatched.
  return { ok: true, place: typed ? { kind: "venue", name: typed, tz: fallbackTz } : null };
}

type Written = Pick<
  ItineraryItem,
  "title" | "localDate" | "startsAt" | "startTz" | "endsAt" | "endTz" | "allDay" | "place" | "personIds" | "visibility" | "isKeyMoment" | "description" | "link" | "room" | "owner"
>;

/**
 * Reads the form both actions share and turns it into the columns to write, or into the
 * sentences to show beside the fields.
 *
 * Fields
 *   day            the local date it sits on (YYYY-MM-DD)
 *   title          what is happening
 *   when           "time" (with startTime, and endTime if it has one), "all_day" or "none"
 *   startTime, endTime   local times (HH:mm) at the place where it happens
 *   place / placeText    where: the JSON of a place field, or the words typed
 *   who            "everyone", or "some" with one `personIds` field per person
 *   onPage         present when guests may see it on the plan's page
 *   keyMoment      present when it is one of the plan's key moments
 *   description, link, room, owner   optional
 */
async function readItem(plan: Plan, formData: FormData, existing: ItineraryItem | null): Promise<{ ok: true; item: Written } | { ok: false; result: ScheduleItemResult }> {
  const values = {
    day: formText(formData, "day"),
    title: formText(formData, "title").replace(/\s+/g, " "),
    when: formText(formData, "when") || "time",
    startTime: formText(formData, "startTime"),
    endTime: formText(formData, "endTime"),
    who: formText(formData, "who") || "everyone",
    description: formText(formData, "description"),
    link: formText(formData, "link"),
    room: formText(formData, "room").replace(/\s+/g, " "),
    owner: formText(formData, "owner").replace(/\s+/g, " "),
    placeText: formText(formData, "placeText"),
  };
  const parsed = itemSchema.safeParse(values);
  if (!parsed.success) return { ok: false, result: invalid(parsed.error, values) };
  const input = parsed.data;
  const refuse = (field: string, message: string) => ({ ok: false as const, result: fail(`${message}.`, { fieldErrors: { [field]: [message] }, values }) });

  if (input.when === "time" && !input.startTime) return refuse("startTime", "Enter the time it starts, or choose “All day”");
  if (input.when === "time" && input.endTime && input.endTime === input.startTime) return refuse("endTime", "It ends when it starts. Change one of the times, or leave the end empty");
  // An end earlier on the clock is "after midnight" for an evening (9:00 PM to 1:00 AM). A
  // breakfast from 8:00 AM to 7:00 AM is a slip: stored, it would run 23 hours and clash with
  // everything on the next morning.
  if (input.when === "time" && input.endTime && input.endTime < input.startTime && !endsAfterMidnight(input.startTime, input.endTime)) {
    return refuse("endTime", "It ends before it starts. Change one of the times, or leave the end empty");
  }

  let link: string | null = null;
  if (input.link) {
    // People type "example.com": that is a web address to them.
    const typed = /^[a-z][a-z0-9+.-]*:/i.test(input.link) ? input.link : `https://${input.link}`;
    const checked = httpUrlSchema.safeParse(typed);
    if (!checked.success) return refuse("link", "Use a web address, like https://example.com");
    link = checked.data;
  }

  const where = readPlace(formData, "place", plan.tz);
  if (!where.ok) return refuse("place", "Choose the place from the list again");

  // Who it is for. An id only counts if that person is on this plan's list.
  let personIds: string[] = [];
  if (input.who === "some") {
    const sent = formData.getAll("personIds").filter((value): value is string => typeof value === "string");
    personIds = await peopleInPlan(plan.id, sent);
    if (personIds.length === 0) return refuse("who", "Tick at least one person, or choose “Everyone”");
    const db = await getDb();
    const [{ total }] = await db.select({ total: count() }).from(schema.people).where(eq(schema.people.planId, plan.id));
    // Everybody ticked is "everyone": whoever joins the list later is included too.
    if (personIds.length >= total) personIds = [];
  }

  // The time is read on the clocks of the place where it happens; the plan's own when no place says.
  const tz = where.place?.tz ?? plan.tz;
  let startsAt: Date | null = null;
  let endsAt: Date | null = null;
  if (input.when === "time") {
    try {
      startsAt = zonedToUtc(`${input.day}T${input.startTime}`, tz);
      if (input.endTime) {
        // An end that is earlier on the clock is after midnight: a party from 9:00 PM to 1:00 AM.
        const endDay = input.endTime < input.startTime ? addDays(input.day, 1) : input.day;
        endsAt = zonedToUtc(`${endDay}T${input.endTime}`, tz);
      }
    } catch {
      return refuse("startTime", "Enter a time like 6:00 PM");
    }
  }

  const onPage = formData.has("onPage");
  return {
    ok: true,
    item: {
      title: input.title,
      localDate: input.day,
      startsAt,
      startTz: tz,
      endsAt,
      endTz: endsAt ? tz : null,
      allDay: input.when === "all_day",
      place: where.place,
      personIds,
      // "guests" (only people with their own link) is kept when it was set elsewhere; this form only says shown or not.
      visibility: onPage ? (existing?.visibility === "guests" ? "guests" : "public") : "private",
      isKeyMoment: formData.has("keyMoment"),
      description: input.description || null,
      link,
      room: input.room || null,
      owner: input.owner || null,
    },
  };
}

/**
 * Adds something to a day of the plan. See readItem() for the fields; `planId` says which plan.
 * On a work event it is stored as a session, anywhere else as an event.
 */
export async function addScheduleItem(_prev: ScheduleItemResult | null, formData: FormData): Promise<ScheduleItemResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));

  const read = await readItem(plan, formData, null);
  if (!read.ok) return read.result;

  const db = await getDb();
  const [{ total }] = await db.select({ total: count() }).from(schema.itineraryItems).where(eq(schema.itineraryItems.planId, plan.id));
  if (total >= MOST_ITEMS) return fail(`A schedule holds up to ${MOST_ITEMS} things. Remove one you no longer need first.`);

  const [row] = await db
    .insert(schema.itineraryItems)
    .values({ planId: plan.id, type: templateConfig(plan).key === "work_event" ? "session" : "event", status: "confirmed", ...read.item })
    .returning({ id: schema.itineraryItems.id });

  refresh();
  return ok({ itemId: row.id, day: read.item.localDate });
}

async function findItem(planId: string, itemId: string): Promise<ItineraryItem | null> {
  // Junk never reaches the database, and an item of another plan is the same answer as none.
  if (!isId(itemId)) return null;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.itineraryItems)
    .where(and(eq(schema.itineraryItems.id, itemId), eq(schema.itineraryItems.planId, planId)))
    .limit(1);
  return row ?? null;
}

/** Changes something she added. Fields: `planId`, `itemId`, and everything readItem() reads. */
export async function updateScheduleItem(_prev: ScheduleItemResult | null, formData: FormData): Promise<ScheduleItemResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const existing = await findItem(plan.id, formText(formData, "itemId"));
  if (!existing) return fail(GONE);

  const read = await readItem(plan, formData, existing);
  if (!read.ok) return read.result;
  const next = read.item;

  // A published agenda marks what moved: when, where or what it is called.
  const moved =
    next.title !== existing.title ||
    next.localDate !== existing.localDate ||
    next.allDay !== existing.allDay ||
    (next.startsAt?.getTime() ?? null) !== (existing.startsAt?.getTime() ?? null) ||
    (next.endsAt?.getTime() ?? null) !== (existing.endsAt?.getTime() ?? null) ||
    (next.place?.name ?? null) !== (existing.place?.name ?? null) ||
    (next.room ?? null) !== (existing.room ?? null);

  const db = await getDb();
  await db
    .update(schema.itineraryItems)
    .set({ ...next, ...(moved ? { changedAt: new Date() } : {}) })
    .where(and(eq(schema.itineraryItems.id, existing.id), eq(schema.itineraryItems.planId, plan.id)));

  refresh();
  return ok({ itemId: existing.id, day: next.localDate });
}

export type ScheduleRemoveResult = ActionResult;

/**
 * Takes something she added off the schedule, and so off the plan's page. Fields: `planId`,
 * `itemId`. On success the browser goes back to the schedule, so only a refusal comes back.
 */
export async function removeScheduleItem(_prev: ScheduleRemoveResult | null, formData: FormData): Promise<ScheduleRemoveResult> {
  const user = await requireUser();
  const plan = await requirePlan(user, formText(formData, "planId"));
  const existing = await findItem(plan.id, formText(formData, "itemId"));
  if (!existing) return fail(GONE);

  const db = await getDb();
  await db.delete(schema.itineraryItems).where(and(eq(schema.itineraryItems.id, existing.id), eq(schema.itineraryItems.planId, plan.id)));

  refresh();
  redirect(scheduleRoutes(plan.id).list);
}

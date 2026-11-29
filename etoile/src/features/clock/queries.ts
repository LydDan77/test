import "server-only";

import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { SessionUser } from "@/lib/auth";
import type { ClockSource, PlaceRef } from "@/lib/domain";
import { getCurrentConditions } from "@/lib/intel/providers";
import type { CurrentConditionsSignal, SourceResult } from "@/lib/intel/signals";
import { localDateOf } from "@/lib/time";
import { clockName, clockNote, clockReason, isClockVisible, type ClockReason, type ClockTrip } from "./rules";

export type ClockListItem = {
  id: string;
  /** Name, zone, and latitude and longitude for sunrise and sunset. */
  place: PlaceRef;
  /** What the person renamed it to, or null. */
  label: string | null;
  /** What to call it: the label when there is one, otherwise the place's name. */
  name: string;
  /** Who she said is there, in her own words ("Megan · until June"), or null. */
  note: string | null;
  /** Why the place is on her clocks: home, someone is there, a trip of hers, or she just keeps it. */
  reason: ClockReason;
  tz: string;
  isHome: boolean;
  source: ClockSource;
  /** The plan this clock came from, to show as a tag. Null for home and hand-added clocks. */
  plan: { id: string; title: string } | null;
  pinned: boolean;
  /** Local date a plan's clock leaves Home (the plan's last day plus a week), unless pinned. */
  expiresOn: string | null;
  sortOrder: number;
};

/**
 * The user's clocks as Home shows them: the home clock first, then the rest in the person's
 * order. Plan clocks that have run out (a week after the plan ended) or that the person removed
 * are left out. One query.
 *
 * Pass `now` from `await requestNow()` in a page; "today" is today at the user's home.
 */
export async function listClocks(
  user: Pick<SessionUser, "id" | "home">,
  options: { now?: Date } = {},
): Promise<ClockListItem[]> {
  const db = await getDb();
  const today = localDateOf(options.now ?? new Date(), user.home.tz);
  const rows = await db
    .select({ clock: schema.clocks, planTitle: schema.plans.title })
    .from(schema.clocks)
    .leftJoin(schema.plans, eq(schema.plans.id, schema.clocks.planId))
    .where(eq(schema.clocks.userId, user.id))
    .orderBy(asc(schema.clocks.sortOrder), asc(schema.clocks.createdAt), asc(schema.clocks.id));

  return rows
    .filter(({ clock }) => isClockVisible(clock, today))
    .map(({ clock, planTitle }): ClockListItem => ({
      id: clock.id,
      place: clock.place,
      label: clock.label,
      name: clockName(clock),
      note: clockNote(clock),
      reason: clockReason(clock),
      tz: clock.place.tz,
      isHome: clock.isHome,
      source: clock.source,
      plan: clock.source === "plan" && clock.planId && planTitle !== null ? { id: clock.planId, title: planTitle } : null,
      pinned: clock.pinned,
      expiresOn: clock.expiresOn,
      sortOrder: clock.sortOrder,
    }))
    // Home leads, whatever its number; the sort is stable, so the rest keep the query's order.
    .sort((a, b) => Number(b.isHome) - Number(a.isHome));
}

/**
 * Her plans that are not put away, soonest first (the ones without dates last), as
 * tripForClock() reads them: which trip a place could be on her clocks for. One query.
 */
export async function listClockTrips(user: Pick<SessionUser, "id">): Promise<ClockTrip[]> {
  const db = await getDb();
  const plans = await db
    .select({
      id: schema.plans.id,
      title: schema.plans.title,
      destination: schema.plans.destination,
      startDate: schema.plans.startDate,
      endDate: schema.plans.endDate,
      archivedAt: schema.plans.archivedAt,
    })
    .from(schema.plans)
    .where(eq(schema.plans.ownerId, user.id))
    .orderBy(asc(schema.plans.startDate), asc(schema.plans.createdAt), asc(schema.plans.id));
  return plans.filter((plan) => plan.archivedAt === null);
}

/** How long the world-clock screen waits for one clock's weather before leaving the plain sky. */
const READING_TIME_LIMIT_MS = 4_000;

/**
 * The weather behind one clock: what getCurrentConditions() answers for its place, or null
 * when it was not asked (she turned the clocks' weather off, or the place has no
 * coordinates) or did not answer within a few seconds. Never throws, so a clock is never held
 * back or broken by its weather: stream each clock's reading in its own <Suspense>.
 *
 *   const reading = await loadClockReading(user, clock.place, { now });
 *   <ClockPane reading={reading} … />
 */
export async function loadClockReading(
  user: Pick<SessionUser, "units" | "clockShowsWeather">,
  place: Pick<PlaceRef, "lat" | "lon" | "tz">,
  options: { now: Date },
): Promise<SourceResult<CurrentConditionsSignal> | null> {
  if (!user.clockShowsWeather || place.lat === undefined || place.lon === undefined) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), READING_TIME_LIMIT_MS);
  });
  try {
    return await Promise.race([getCurrentConditions(place, { units: user.units, now: options.now }).catch(() => null), slow]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

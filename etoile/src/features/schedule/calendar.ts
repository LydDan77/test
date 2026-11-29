// The schedule as calendar entries: the whole trip as one file, and each thing by itself.
// Pure. What a calendar may say about a booking is decided in @/lib/calendar (the title, the
// times and the place: never a code, a price or a private note); this only chooses which
// things go in.

import { calendarItemFromTimeline, calendarItemsForBooking, calendarLinks, localTimeLine, type CalendarItem, type CalendarLink } from "@/lib/calendar";
import { toEpochMs } from "@/lib/time";
import type { ScheduleView } from "./model";
import { dayWords } from "./words";

function sortKey(item: CalendarItem): number {
  if (item.start && !item.allDay) return toEpochMs(item.start.at);
  return item.localDate ? Date.parse(`${item.localDate}T00:00:00Z`) : Number.MAX_SAFE_INTEGER;
}

/**
 * Everything of a plan that belongs in its organizer's own calendar, in time order:
 *  - each booking that is settled (booked or done), with the same entries and the same ids as
 *    the booking's own calendar file, so adding both never makes two of anything;
 *  - everything she added by hand that has a day. One she called off is marked cancelled.
 * Things that are only planned are left out: a calendar should not show a flight nobody bought.
 */
export function calendarItemsOf(view: ScheduleView): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const booking of view.data.bookings) {
    if (booking.status !== "booked" && booking.status !== "done") continue;
    items.push(...calendarItemsForBooking(booking));
  }
  for (const item of view.schedule.timeline) {
    if (item.itemId === null) continue;
    items.push(calendarItemFromTimeline(item));
  }
  return items.sort((a, b) => sortKey(a) - sortKey(b) || a.title.localeCompare(b.title));
}

/** One of those entries by its id, or null. */
export function findCalendarItem(view: ScheduleView, id: string): CalendarItem | null {
  return calendarItemsOf(view).find((item) => item.id === id) ?? null;
}

export type CalendarChoice = {
  id: string;
  title: string;
  /** "Thu, Dec 24, 6:00 PM – 8:00 PM EST", or the day for something that lasts all day. */
  when: string;
  links: CalendarLink[];
};

/**
 * Each thing with its "add to calendar" links, for adding one at a time. A work plan gets the
 * work Outlook; everyone else the personal one.
 */
export function calendarChoices(view: ScheduleView): CalendarChoice[] {
  const work = view.plan.template === "work";
  return calendarItemsOf(view)
    .filter((item) => !item.cancelled)
    .map((item) => ({
      id: item.id,
      title: item.title,
      when: localTimeLine(item) ?? (item.localDate ? dayWords(item.localDate) : ""),
      links: calendarLinks(item).filter((link) => link.provider === "google" || link.provider === (work ? "outlook_work" : "outlook_personal")),
    }));
}

/** A file name for the calendar: "Hartley-Family-Christmas.ics". */
export function calendarFileName(title: string): string {
  const name = title
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${name || "schedule"}.ics`;
}

// The addresses of Schedule, of the things to do, and of the screens they link to. Pure.

import type { Route } from "next";
import type { BookingKind } from "@/lib/domain";
import { TOOL_FOR_KIND, type PlanTool } from "@/lib/templates";

/** The id a day's heading carries on the schedule, so a link can land on that day. */
export function dayAnchor(date: string): string {
  return `d-${date}`;
}

export function scheduleRoutes(planId: string) {
  const base = `/plans/${planId}`;
  const list = `${base}/schedule`;
  return {
    /** The trip itself. */
    hub: base as Route,
    /** Schedule: the trip day by day. */
    list: list as Route,
    /** The same screen, opened at one day. */
    day: (date: string) => `${list}#${dayAnchor(date)}` as Route,
    /** Add something: "Pick a day", or with a day "Add it". */
    add: (day?: string | null) => (day ? `${list}/add?day=${day}` : `${list}/add`) as Route,
    /** Something she added: change it, add it to a calendar, remove it. */
    item: (itemId: string) => `${list}/${itemId}` as Route,
    /** The things to do, to pack and to bring. */
    todo: `${list}/to-do` as Route,
    /** The schedule in ink on white, for a printer. */
    print: `${list}/print` as Route,
    /**
     * The calendar file: the whole trip, or with a key one thing of it. A route handler, not a
     * page: link to it with `external`.
     */
    calendarFile: (key?: string) => `/api/plan-calendar/${planId}${key ? `?item=${encodeURIComponent(key)}` : ""}`,
    /** Another tool of the same plan. */
    tool: (tool: PlanTool) => `${base}/${tool}` as Route,
    /** A booking's own screen in its tool. Send ahead keeps its things on the tool's own screen. */
    booking: (kind: BookingKind, bookingId: string) => (kind === "shipment" ? `${base}/${TOOL_FOR_KIND.shipment}` : `${base}/${TOOL_FOR_KIND[kind]}/${bookingId}`) as Route,
  };
}

export type ScheduleRoutes = ReturnType<typeof scheduleRoutes>;

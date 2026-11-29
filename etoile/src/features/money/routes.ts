// The addresses of Money, and of the screens it links to. Pure.

import type { Route } from "next";
import type { BookingKind } from "@/lib/domain";
import { TOOL_FOR_KIND, type PlanTool } from "@/lib/templates";

export function moneyRoutes(planId: string) {
  const base = `/plans/${planId}`;
  const list = `${base}/money`;
  return {
    /** The trip itself. */
    hub: base as Route,
    /** Money: what it cost, who paid, who owes whom. */
    list: list as Route,
    /** Add a cost: "Add a cost", then with `step=2` "Split it". With a booking: its price, with its answers filled in. */
    add: (step: 1 | 2 = 1, bookingId?: string) => {
      const query = [bookingId ? `booking=${encodeURIComponent(bookingId)}` : null, step === 2 ? "step=2" : null].filter(Boolean).join("&");
      return (query ? `${list}/add?${query}` : `${list}/add`) as Route;
    },
    /** The price of something booked, opened at "Who's sharing it?", to share it another way than the usual. */
    addBooking: (bookingId: string) => `${list}/add?booking=${encodeURIComponent(bookingId)}&step=2` as Route,
    /** At work: the plan's project code, where it is typed. */
    projectCode: `${list}/project-code` as Route,
    /** One cost: change it, or remove it. */
    cost: (expenseId: string) => `${list}/${expenseId}` as Route,
    /**
     * The costs as a file for a spreadsheet or an expense system. A route handler, not a page:
     * link to it with `external` and `download`.
     */
    file: `/api/plan-expenses/${planId}`,
    /** The plan's budget, where it is changed (the plan's own settings). */
    budget: `${base}/settings?change=budget` as Route,
    /** Another tool of the same plan. */
    tool: (tool: PlanTool) => `${base}/${tool}` as Route,
    /** A booking's own screen in its tool. Send ahead keeps its things on the tool's own screen. */
    booking: (kind: BookingKind, bookingId: string) => (kind === "shipment" ? `${base}/${TOOL_FOR_KIND.shipment}` : `${base}/${TOOL_FOR_KIND[kind]}/${bookingId}`) as Route,
  };
}

export type MoneyRoutes = ReturnType<typeof moneyRoutes>;

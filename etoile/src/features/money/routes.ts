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
    /** Add a cost: "Add a cost", then with `step=2` "Split it". */
    add: (step: 1 | 2 = 1) => (step === 2 ? `${list}/add?step=2` : `${list}/add`) as Route,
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

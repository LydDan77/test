// Gaps and conflicts in the schedule (product spec 10.5: C1 to C8).
//
// detectConflicts() in @/lib/itinerary finds them and writes the sentence and what to do about
// it; this turns each one into a heads-up item with a button to the screen where it is fixed.
// They speak from the moment they exist until the day they are about has passed.

import { compareDates, zonedToUtc } from "@/lib/time";
import type { ConflictKind } from "@/lib/itinerary";
import type { ToolKey } from "@/lib/readiness";
import type { RuleId } from "../briefing-types";
import { appAction, planHref, planSource, SEVERITY_RANK, type PlanFacts, type RuleItem } from "./types";

export type ConflictsInput = Pick<PlanFacts, "plan" | "now" | "today" | "phase" | "conflicts">;

/** Where each kind of problem is fixed, and what its button says. */
const FIX: Record<ConflictKind, { tool: ToolKey; label: string }> = {
  no_bed: { tool: "stay", label: "Open Stay" },
  overlap: { tool: "schedule", label: "Open the schedule" },
  tight_connection: { tool: "flights", label: "Open your flights" },
  car_return: { tool: "car", label: "Open Car" },
  early_arrival: { tool: "stay", label: "Open Stay" },
  seats: { tool: "rides", label: "Open Rides" },
  lands_another_day: { tool: "schedule", label: "Open the schedule" },
  clocks_change: { tool: "schedule", label: "Open the schedule" },
  ride_before_landing: { tool: "rides", label: "Open Rides" },
  car_before_landing: { tool: "car", label: "Open Car" },
  arrives_after_check_in: { tool: "stay", label: "Open Stay" },
  long_wait_after_check_out: { tool: "schedule", label: "Open the schedule" },
};

/**
 * One item per gap or conflict in the schedule.
 *
 *   conflictsRule(planFacts(data, { now }))
 *   // [{ ruleId: "C1", headline: "Nowhere to stay on the night of Dec 22.", detail: "Add a stay for that night, …", … }]
 */
export function conflictsRule(facts: ConflictsInput): RuleItem[] {
  const { plan, now, today } = facts;
  if (facts.phase === "draft" || facts.phase === "archived" || facts.phase === "after") return [];
  const items: RuleItem[] = [];
  for (const conflict of facts.conflicts) {
    if (conflict.date && compareDates(conflict.date, today) < 0) continue;
    const fix = FIX[conflict.kind];
    items.push({
      ruleId: (conflict.rule ?? "C9") as RuleId,
      subject: `conflict:${conflict.key}`,
      category: "conflict",
      severity: conflict.level,
      bucket: { rank: SEVERITY_RANK[conflict.level], label: conflict.kind },
      headline: conflict.sentence,
      detail: conflict.action,
      explain: "Two things on the schedule do not fit together, or something is missing between them.",
      affects: {
        ...(conflict.date ? { date: conflict.date } : {}),
        ...(conflict.bookingIds[0] ? { bookingId: conflict.bookingIds[0] } : {}),
        ...(conflict.itemKeys[0] ? { timelineKey: conflict.itemKeys[0] } : {}),
        ...(conflict.personIds.length ? { personIds: conflict.personIds } : {}),
      },
      when: conflict.date ? zonedToUtc(`${conflict.date}T12:00`, plan.tz) : null,
      directness: "booking",
      confidence: "plan",
      action: appAction(fix.label, planHref(plan.id, fix.tool)),
      source: planSource(now),
    });
  }
  return items;
}

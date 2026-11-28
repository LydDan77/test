import { BedDouble, CalendarDays, Car, CarTaxiFront, Globe, Package, Plane, UsersRound, Utensils, Wallet, type LucideIcon } from "lucide-react";
import type { PlanTool } from "@/lib/templates";

// The ten tools of a plan: what people call each one, its icon, and the order they always
// appear in (DESIGN.md section 7, "Tile"). The keys are the route segments under
// /plans/[planId]/ (PLAN_TOOLS in src/lib/templates.ts; tools.test.ts keeps the two in step).

export type ToolMeta = { key: PlanTool; name: string; icon: LucideIcon };

export const TOOLS: readonly ToolMeta[] = [
  { key: "flights", name: "Flights", icon: Plane },
  { key: "stay", name: "Stay", icon: BedDouble },
  { key: "car", name: "Car", icon: Car },
  { key: "rides", name: "Rides", icon: CarTaxiFront },
  { key: "food", name: "Food", icon: Utensils },
  { key: "send-ahead", name: "Send ahead", icon: Package },
  { key: "people", name: "Who’s coming", icon: UsersRound },
  { key: "schedule", name: "Schedule", icon: CalendarDays },
  { key: "money", name: "Money", icon: Wallet },
  { key: "page", name: "Share page", icon: Globe },
];

const BY_KEY = new Map<PlanTool, ToolMeta>(TOOLS.map((tool) => [tool.key, tool]));

/** The name and icon of one tool. */
export function toolMeta(key: PlanTool): ToolMeta {
  const meta = BY_KEY.get(key);
  if (!meta) throw new Error(`Unknown tool: ${key}`);
  return meta;
}

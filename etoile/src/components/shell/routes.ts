import type { Route } from "next";

// Where the five tabs go, and which of them a page belongs to. Pure: no React here.
// (DESIGN.md section 10: Home, Trips, New, Heads up, You. Always the same five.)

export type TabKey = "home" | "trips" | "new" | "heads-up" | "you";

export type Tab = {
  key: TabKey;
  href: Route;
  /** The word under the icon on a phone. */
  label: string;
  /** The words on a wide screen's rail, when they differ. */
  longLabel?: string;
};

export const TABS: readonly Tab[] = [
  { key: "home", href: "/", label: "Home" },
  { key: "trips", href: "/plans", label: "Trips" },
  { key: "new", href: "/plans/new", label: "New", longLabel: "Plan something new" },
  { key: "heads-up", href: "/heads-up", label: "Heads up" },
  { key: "you", href: "/you", label: "You" },
];

function segments(pathname: string): string[] {
  return pathname.split(/[?#]/)[0].split("/").filter(Boolean);
}

/**
 * The tab a page belongs to, or null for a page that belongs to none (a share page, an auth
 * page). A trip and everything inside it belong to Trips.
 */
export function tabFor(pathname: string): TabKey | null {
  const [first, second] = segments(pathname);
  if (first === undefined) return "home";
  if (first === "plans") return second === "new" ? "new" : "trips";
  if (first === "heads-up") return "heads-up";
  if (first === "you") return "you";
  return null;
}

/**
 * True for a screen that stands alone, with no tabs: depth is never more than three (tab, trip,
 * tool), and a tool opens over the trip as a short flow with back and close, where the tab bar
 * steps aside. So anything under /plans/<id>/… has no tabs.
 *
 * A screen elsewhere that stands alone (Your sky, the world clock) says so itself by rendering
 * <FlowScaffold> or <StandaloneScreen>; this rule only saves those under a trip from a flash of
 * the tab bar while the page loads.
 */
export function standsAlone(pathname: string): boolean {
  const [first, second, third] = segments(pathname);
  return first === "plans" && second !== undefined && second !== "new" && third !== undefined;
}

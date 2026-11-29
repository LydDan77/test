// The addresses of the Share page tool. Pure.

import type { Route } from "next";

/**
 * The word in the tool's address: /plans/<id>/page. Its route folder is the dynamic
 * `[tool]` (see the note in src/app/(app)/plans/[planId]/[tool]/page.tsx), which answers to
 * this word and no other.
 */
export const TOOL_SEGMENT = "page";

export function siteRoutes(planId: string) {
  const base = `/plans/${planId}`;
  const tool = `${base}/${TOOL_SEGMENT}`;
  return {
    /** The trip itself. */
    hub: base as Route,
    /** Step 1: choose what shows. */
    tool: tool as Route,
    /** Step 2: look it over, as a guest sees it or as anyone with the address does. */
    look: (as?: "guest" | "anyone") => (as === "anyone" ? `${tool}/look?as=anyone` : `${tool}/look`) as Route,
    /** Step 3: the address, a QR code and every household's own link. */
    share: `${tool}/share` as Route,
    /** The same step, arrived at from "Put the page up": the page's star is seen coming on. */
    justUp: `${tool}/share?up=1` as Route,
    // The small screens behind each "Change".
    words: `${tool}/words` as Route,
    contact: `${tool}/contact` as Route,
    replies: `${tool}/replies` as Route,
    address: `${tool}/address` as Route,
    passcode: `${tool}/passcode` as Route,
    // Other tools of the same plan.
    people: `${base}/people` as Route,
    send: `${base}/people/send` as Route,
    stay: `${base}/stay` as Route,
    schedule: `${base}/schedule` as Route,
  };
}

export type SiteRoutes = ReturnType<typeof siteRoutes>;

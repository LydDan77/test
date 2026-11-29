"use client";

import { useEffect } from "react";

/**
 * Lands the schedule on the day its address names (`…/schedule#d-2026-12-24`): after adding or
 * changing something, the row that changed is what she sees. The days stream in after the
 * page itself, so the browser's own jump to the anchor finds nothing; this runs once they are
 * there. A day that is folded away with the days before today is unfolded first. It jumps, it
 * does not glide: nothing moves under reduced motion.
 */
export function ScrollToDay() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!/^d-\d{4}-\d{2}-\d{2}$/.test(id)) return;
    // Next keeps the page you came from in the document, hidden: take the day that is showing.
    for (const day of Array.from(document.querySelectorAll<HTMLElement>(`[id="${id}"]`))) {
      const fold = day.closest("details");
      if (fold && !fold.open && fold.getClientRects().length > 0) fold.open = true;
      if (day.getClientRects().length === 0) continue;
      day.scrollIntoView({ block: "start" });
      return;
    }
  }, []);
  return null;
}

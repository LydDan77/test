"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    /** Defined by the inline scripts in src/app/layout.tsx. */
    __etoileHydrated?: () => void;
    __etoileAlive?: () => void;
  }
}

/**
 * Tells the inline scripts in src/app/layout.tsx that React is now running on this page: the
 * form guard lets forms through, and motion stays on (a page whose scripts never arrive has it
 * taken away, so that no picture waits for ever to draw itself). Rendered once, in the root
 * layout. Renders nothing.
 */
export function HydrationMarker() {
  useEffect(() => {
    window.__etoileHydrated?.();
    window.__etoileAlive?.();
  }, []);
  return null;
}

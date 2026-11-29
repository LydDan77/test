"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NeedsYouBadge } from "./chrome";
import { askNeedsYou } from "./needs-you-action";
import { standsAlone, tabFor } from "./routes";

// The count on the Heads up tab, kept true as she moves about.
//
// It starts as the number the server drew with the page. The tabs belong to the layout, which
// is not drawn again on a page change, so when she arrives on another screen that shows the
// tabs the number is asked for again (one small request). A plan deleted on its settings screen
// is then gone from the bell by the time she lands on Trips, not one page later.
//
// If the question fails, the number she has stays: a stale count is better than none, and the
// next page asks again.

export function LiveNeedsYou({ count }: { count: number }) {
  const pathname = usePathname();
  const [known, setKnown] = useState({ drawn: count, now: count });
  // The server drew the layout again (an action refreshed the page): that number is the newest.
  if (known.drawn !== count) setKnown({ drawn: count, now: count });
  const arrivedAt = useRef(pathname);

  useEffect(() => {
    if (arrivedAt.current === pathname) return; // the page she opened: the server has just counted
    arrivedAt.current = pathname;
    // Only where the tabs are showing: a tab's own screen, or a trip. Tools stand alone.
    if (tabFor(pathname) === null || standsAlone(pathname)) return;
    let left = false;
    askNeedsYou()
      .then((now) => {
        if (!left && Number.isInteger(now)) setKnown((was) => (was.now === now ? was : { ...was, now }));
      })
      .catch(() => {});
    return () => {
      left = true;
    };
  }, [pathname]);

  return <NeedsYouBadge count={known.now} />;
}

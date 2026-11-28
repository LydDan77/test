"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Travel day is about this minute: how long until she leaves, which stop is next, who has
// landed. So while the screen is open and in view it asks the server again once a minute, on
// the minute, and whenever she comes back to the tab. Nothing moves when it does: the parts
// that are already on screen stay until the new ones are ready.

const MINUTE = 60_000;

export function KeepFresh() {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      clearTimeout(timer);
      // a little after the minute turns, so "from now" has changed when we look
      timer = setTimeout(
        () => {
          if (document.visibilityState === "visible") router.refresh();
          again();
        },
        MINUTE - (Date.now() % MINUTE) + 400,
      );
    };
    const back = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    again();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [router]);
  return null;
}

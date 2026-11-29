"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ReachBar } from "@/components/ui/page-parts";

// The reply, kept within reach on a computer. The two answers live on the invitation at the
// top of the page; once that has scrolled out of sight, a small bar at the foot of the window
// offers the way back to them. One line and one button: pressing it brings the invitation (or
// "Which one are you?") back into view and puts the keyboard on the first answer, so the guest
// still sees their own star come on. Shown only from 960 wide (see <ReachBar>), and only while
// a reply is still wanted.

export function ReplyReach({
  watch,
  to,
  focus,
  label,
  children,
}: {
  /** The id of what must be out of sight before the bar shows: the invitation. */
  watch: string;
  /** The id of what the button brings back. */
  to: string;
  /** Inside it, what takes the keyboard (a selector): the first answer, or the name field. */
  focus: string;
  /** The words on the button: "Reply". */
  label: string;
  /** The line beside it: "Are you coming, Tom?" */
  children: string;
}) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const cover = document.getElementById(watch);
    if (!cover || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting));
    observer.observe(cover);
    return () => observer.disconnect();
  }, [watch]);

  if (!away) return null;
  return (
    <ReachBar
      label="Your reply"
      action={
        <Button
          kind="light"
          onClick={() => {
            const target = document.getElementById(to);
            if (!target) return;
            const smooth = document.documentElement.classList.contains("motion");
            target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
            target.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
          }}
        >
          {label}
        </Button>
      }
    >
      {children}
    </ReachBar>
  );
}

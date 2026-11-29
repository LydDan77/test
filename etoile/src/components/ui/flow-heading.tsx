"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { focusHeading, focusIsNowhere, openSheet } from "@/components/shell/focus";
import { cx } from "./cx";

// The question of a step (the <h1> of <FlowIntro>), as a part that knows when it has changed.
//
// A flow often moves to its next step without the address changing: "Paste your confirmation."
// becomes "Check what we found." on the same screen, and the pinned button under the person's
// finger becomes that step's button. Nothing was announced, and the keyboard stayed at the foot
// of the screen, past everything the new step asks her to check.
//
// So when the question's words change while it is on screen, and the keyboard is on the pinned
// button or on nothing, the keyboard is put on the question: it is read out, and the next Tab
// press starts at the top of the new step. If she is somewhere else in the step (a row she
// just changed), she is left where she is.

export function FlowHeading({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const said = useRef<string | null>(null);

  // After every render: the words are whatever the caller passed, read from the page itself.
  useEffect(() => {
    const heading = ref.current;
    if (!heading) return;
    const words = heading.textContent ?? "";
    const before = said.current;
    said.current = words;
    if (before === null || before === words || openSheet()) return;
    const active = document.activeElement;
    if (focusIsNowhere() || active?.closest("[data-flow-action]")) focusHeading(heading);
  });

  return (
    <h1 ref={ref} className={cx("moment text-28 outline-none", className)}>
      {children}
    </h1>
  );
}

"use client";

import { useState } from "react";
import { cx } from "@/components/ui/cx";
import "./sky.css";

// The glass tag on Home's plate: "3 things left". It cannot be pressed, so it is glass.
// When its words change while the page is open (she booked the car: "2 things left") the new
// words rise into place over 480ms and are announced politely (DESIGN.md sections 11 and 13).
// With reduced motion they simply change.

export function ChangingTag({ children, className }: { children: string; className?: string }) {
  // Counted from the words the page opened with, so those do not rise.
  const [seen, setSeen] = useState({ words: children, changes: 0 });
  if (seen.words !== children) setSeen({ words: children, changes: seen.changes + 1 });
  return (
    <span className={cx("sk-glass", className)} aria-live="polite">
      {/* the words are replaced, the tag stays: that is what a screen reader hears as a change */}
      <span key={seen.changes} className={seen.changes > 0 ? "sk-changed" : undefined}>
        {children}
      </span>
    </span>
  );
}

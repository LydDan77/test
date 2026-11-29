"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { firstWrongField, focusIsNowhere, focusShowingHeading, isEntry, isShown, openSheet, showingMain } from "./focus";

// Where the keyboard is, and what a screen reader hears, when the screen changes under a
// person (DESIGN.md section 13, rules 9 and 10). Rendered once, in the root layout, so every
// screen gets it without doing anything. Renders nothing.
//
// It answers three moments:
//
//  1. A page change. The keyboard is put on the new page's <h1> as soon as that heading is
//     drawn (a page may still be loading when its address changes). A heading that takes the
//     focus is read out, so every page announces itself once, by one name, and the next Tab
//     press starts at the top of the page instead of on nothing. The framework's own
//     announcer is switched off (globals.css): it read the tab's name before the new page had
//     set it, and so named the page just left.
//
//  2. The pressed thing is gone. After an action the button that was pressed is often removed
//     or replaced, or was disabled while it worked, and the keyboard falls to <body>. If the
//     button is back (enabled again) it gets the keyboard back, and its new words are read
//     ("You're coming"); otherwise the keyboard goes to the heading of what is showing.
//
//  3. A mistake has just been shown under a field while the keyboard was on a button (she
//     pressed "Fill in the rest"). The keyboard is put on the first field that needs fixing.
//     The sentence itself is spoken by the field (role="alert", ui/field).
//
// It never takes the keyboard away from a field she is typing in, never acts after she has
// pressed Tab or touched the screen (she has gone her own way), and never scrolls the page.

const WAIT_MS = 8000; // how long a page may take to show its heading, or an action to finish

type Want = { why: "arrived" | "lost"; until: number; back: HTMLElement | null };

type Keeper = { arrived: () => void };

function startKeeping(): { keeper: Keeper; stop: () => void } {
  let want: Want | null = null;
  /** What last had the keyboard, while it may still be taken away from under her. */
  let last: HTMLElement | null = null;
  let frame = 0;
  /** The words of each mistake already dealt with. */
  const said = new WeakMap<Element, string>();
  for (const error of Array.from(document.querySelectorAll("[data-field-error]"))) said.set(error, error.textContent ?? "");

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(settle);
  };

  function lookForLoss() {
    if (want || !last || !focusIsNowhere()) return;
    // gone, hidden with its page, or switched off under her finger
    if (!isShown(last) || last.matches(":disabled")) {
      want = { why: "lost", until: performance.now() + WAIT_MS, back: last };
      last = null;
    }
  }

  function lookForMistakes() {
    let fresh = false;
    for (const error of Array.from(document.querySelectorAll("[data-field-error]"))) {
      const words = error.textContent ?? "";
      if (said.get(error) === words) continue;
      // A form that is still working has not answered yet: what it shows is the last answer.
      if (error.closest("form")?.querySelector('[aria-busy="true"]')) continue;
      said.set(error, words);
      if (isShown(error)) fresh = true;
    }
    if (!fresh) return;
    const active = document.activeElement;
    // She is in a field: the sentence is spoken, and the keyboard stays where she is typing.
    if (isEntry(active) && isShown(active)) return;
    const field = firstWrongField();
    if (!field) return;
    field.focus();
    want = null;
  }

  function settle() {
    frame = 0;
    lookForLoss();
    lookForMistakes();
    if (!want) return;
    const home = openSheet() ?? showingMain();
    if (!home) return;
    const active = document.activeElement;
    // The page (or she) has already put the keyboard somewhere in what is showing.
    if (active instanceof HTMLElement && isShown(active) && home.contains(active)) {
      want = null;
      return;
    }
    const expired = performance.now() > want.until;
    if (want.why === "lost" && want.back && isShown(want.back) && home.contains(want.back)) {
      if (!want.back.matches(":disabled")) {
        // The button she pressed is ready again: she is back where she was.
        want.back.focus({ preventScroll: true });
        want = null;
        return;
      }
      // Still working. Wait for it, but not for ever.
      if (!expired) return;
    }
    if (focusShowingHeading() || expired) want = null;
  }

  const onFocusIn = (event: FocusEvent) => {
    if (event.target instanceof HTMLElement) last = event.target;
  };
  const onFocusOut = (event: FocusEvent) => {
    const target = event.target;
    if (event.relatedTarget || !(target instanceof HTMLElement)) return;
    // A frame later: if it is still there and still usable, she let go of it herself (pressed
    // empty paper, went to another window) and nothing was lost.
    requestAnimationFrame(() => {
      if (last === target && isShown(target) && !target.matches(":disabled")) last = null;
    });
  };
  // She has gone her own way: whatever was about to be done for her is dropped.
  const onPointerDown = () => {
    want = null;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab") want = null;
  };
  // A form sent again may fail with the very same sentence: it is a new answer all the same.
  const onSubmit = (event: Event) => {
    if (!(event.target instanceof HTMLFormElement)) return;
    for (const error of Array.from(event.target.querySelectorAll("[data-field-error]"))) said.delete(error);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "style", "disabled", "aria-busy", "aria-invalid", "open"] });
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("submit", onSubmit, true);
  // A wait that ends with nothing changing on the page still ends.
  const tick = setInterval(() => {
    if (want) schedule();
  }, 1000);

  return {
    keeper: {
      arrived() {
        want = { why: "arrived", until: performance.now() + WAIT_MS, back: null };
        schedule();
      },
    },
    stop() {
      observer.disconnect();
      clearInterval(tick);
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("submit", onSubmit, true);
    },
  };
}

/**
 * Keeps the keyboard somewhere sensible. Reads the address, so on a page whose address is not
 * known until the request it waits for it: render it inside <Suspense fallback={null}>.
 */
export function PageFocus() {
  const pathname = usePathname();
  const keeper = useRef<Keeper | null>(null);
  const shown = useRef(pathname);

  useEffect(() => {
    const kept = startKeeping();
    keeper.current = kept.keeper;
    return () => {
      keeper.current = null;
      kept.stop();
    };
  }, []);

  useEffect(() => {
    // Not on the first page of a visit: the browser has announced that one itself.
    if (shown.current === pathname) return;
    shown.current = pathname;
    keeper.current?.arrived();
  }, [pathname]);

  return null;
}

"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import { StarGlyph } from "./star-glyph";

// A quiet word from the app (DESIGN.md section 7, "Toast"): a 52px ink pill, 100px above the
// bottom of the screen, with the lit star and 17px bold words ("Your minivan is booked.").
// The words are never cut: a long sentence, or large text, wraps and the pill grows.
// It stays 2.6 seconds. Only for good news that a star has come on; a mistake or a failure is
// never a toast (say it beside the field, or with <ErrorState>).
//
//   const toast = useToast();
//   toast("Your minivan is booked.");
//
// The provider is in the root layout, so this works on every page. The words are announced
// politely to a screen reader (role="status").

const STAY_MS = 2600;
const LEAVE_MS = 600; // the 420ms it takes to leave, and a breath

type Shown = { id: number; text: string; leaving: boolean };

const ToastContext = createContext<(text: string) => void>(() => {});

/** Returns `toast(text)`. */
export function useToast(): (text: string) => void {
  return useContext(ToastContext);
}

/** The pill itself. Use `useToast()`; this is exported for the gallery. */
export function ToastPill({ children, leaving = false, className }: { children: ReactNode; leaving?: boolean; className?: string }) {
  return (
    <div
      className={cx(
        // The disc of night behind the star is night in both themes: on the dark theme's pale pill it shows, on the ink pill it disappears.
        "flex min-h-[52px] max-w-full items-center gap-2.5 rounded-[26px] bg-primary py-3 pr-5 pl-3.5 text-17 leading-[1.3] font-bold text-on-primary shadow-float [--star-sky:#0E1730]",
        leaving ? "motion:animate-toast-out" : "motion:animate-toast-in",
        className,
      )}
    >
      <StarGlyph kind="lit" className="size-[26px]" />
      <span className="min-w-0 text-balance">{children}</span>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const nextId = useRef(0);

  const toast = useCallback((text: string) => {
    nextId.current += 1;
    setShown({ id: nextId.current, text, leaving: false });
  }, []);

  const id = shown?.id;
  useEffect(() => {
    if (id === undefined) return;
    const leave = setTimeout(() => setShown((now) => (now && now.id === id ? { ...now, leaving: true } : now)), STAY_MS);
    const gone = setTimeout(() => setShown((now) => (now && now.id === id ? null : now)), STAY_MS + LEAVE_MS);
    return () => {
      clearTimeout(leave);
      clearTimeout(gone);
    };
  }, [id]);

  return (
    <ToastContext value={toast}>
      {children}
      {/* Always in the document, so that a screen reader hears the words when they arrive. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(100px+env(safe-area-inset-bottom))] z-60 flex justify-center px-4"
      >
        {shown ? (
          <ToastPill key={shown.id} leaving={shown.leaving}>
            {shown.text}
          </ToastPill>
        ) : null}
      </div>
    </ToastContext>
  );
}

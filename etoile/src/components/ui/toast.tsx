"use client";

import { Check } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import { StarGlyph } from "./star-glyph";

// A quiet word from the app (DESIGN.md section 7, "Toast"): a 52px ink pill, 100px above the
// bottom of the screen, with 17px bold words ("Your minivan is booked."). The words are never
// cut: a long sentence, or large text, wraps and the pill grows. It stays 2.6 seconds.
//
// It is how a saved action is heard as well as seen: the words are announced politely to a
// screen reader (role="status"), wherever the keyboard is. Say one whenever she has done
// something and the screen would otherwise only change quietly.
//
//   const toast = useToast();
//   toast("Your minivan is booked.");                     a star has come on: the lit star
//   toast("Added to Sat Dec 19.", { mark: "tick" });      saved, and nothing was lit: a tick
//
// A star is a yes, so the lit star is only for that (a thing settled, a person coming).
// Anything else that was saved ("Saved.", "The page is up.", "Added to Sat Dec 19.") takes the
// tick. Never for a mistake or a failure (say it beside the field, or with <ErrorState>), and
// never to repeat, word for word, what the screen's own title already says.
//
// The provider is in the root layout, so this works on every page.

const STAY_MS = 2600;
const LEAVE_MS = 600; // the 420ms it takes to leave, and a breath

/** What leads the words: the lit star (a star has come on) or a tick (saved; nothing was lit). */
export type ToastMark = "star" | "tick";
export type ToastOptions = { mark?: ToastMark };

type Shown = { id: number; text: string; mark: ToastMark; leaving: boolean };

type Say = (text: string, options?: ToastOptions) => void;

const ToastContext = createContext<Say>(() => {});

/** Returns `toast(text, { mark })`. */
export function useToast(): Say {
  return useContext(ToastContext);
}

/** The pill itself. Use `useToast()`; this is exported for the gallery. */
export function ToastPill({ children, mark = "star", leaving = false, className }: { children: ReactNode; mark?: ToastMark; leaving?: boolean; className?: string }) {
  return (
    <div
      className={cx(
        // The disc of night behind the star is night in both themes: on the dark theme's pale pill it shows, on the ink pill it disappears.
        "flex min-h-[52px] max-w-full items-center gap-2.5 rounded-[26px] bg-primary py-3 pr-5 pl-3.5 text-17 leading-[1.3] font-bold text-on-primary shadow-float [--star-sky:#0E1730]",
        leaving ? "motion:animate-toast-out" : "motion:animate-toast-in",
        className,
      )}
    >
      {mark === "tick" ? (
        // a tick on paper's own terms: the pill's words colour, on a disc of the pill's ink
        <span aria-hidden="true" className="grid size-[26px] flex-none place-items-center rounded-full bg-on-primary text-primary">
          <Check className="size-4" strokeWidth={3} />
        </span>
      ) : (
        <StarGlyph kind="lit" className="size-[26px]" />
      )}
      <span className="min-w-0 text-balance">{children}</span>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const nextId = useRef(0);

  const toast = useCallback<Say>((text, options) => {
    nextId.current += 1;
    setShown({ id: nextId.current, text, mark: options?.mark ?? "star", leaving: false });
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
          <ToastPill key={shown.id} mark={shown.mark} leaving={shown.leaving}>
            {shown.text}
          </ToastPill>
        ) : null}
      </div>
    </ToastContext>
  );
}

"use client";

import { BellOff, Check, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { NoteFoot, QuietAction } from "@/components/ui/heads-up-parts";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import type { BriefingCategory, BriefingSectionKey } from "@/lib/intel/briefing-types";
import { dismissHeadsUp, markHeadsUpDone, muteHeadsUpKind, restoreHeadsUp, unmuteHeadsUpKind, type HeadsUpResult, type MuteResult } from "./actions";
import { useBoard } from "./board";
import { KIND_NOTES } from "./words";

// What she can do with a Heads up note itself, as the one quiet line at the foot of its card:
//
//   Why am I seeing this?                                   Done
//
// "Why am I seeing this?" opens a sheet with the reason and where the fact came from, and the
// two ways to see less: "Not for me" (put this one away) and "Stop weather notes" (the whole
// kind, for this plan). "Done" puts the note away at once. Whatever she puts away can be
// undone in place, and is listed at the foot of the screen (<PutAwayRow>, below).
//
// A plan's next thing (under "Needs you") cannot be put away: it leaves when the thing is
// done. Its card has the question and nothing else.

export type NoteFacts = {
  key: string;
  /** The value band it is in now: stored with the mark, so it can come back if things get worse. */
  bucket: string;
  headline: string;
  planId: string;
  planTitle: string;
  category: BriefingCategory;
};

export function NoteControls({
  note,
  section,
  index,
  glow = false,
  putAway,
  mute,
  kicker,
  why,
  source,
  children,
}: {
  note: NoteFacts;
  /** Where its card stands, so that the Undo strip can stand there after it. */
  section: BriefingSectionKey;
  index: number;
  /** On the gold card. */
  glow?: boolean;
  /** False for a plan's next thing. */
  putAway: boolean;
  /** False when stopping the kind would not hide this note. */
  mute: boolean;
  /** The sheet's quiet first line: the note's level and kind, made on the server. */
  kicker: ReactNode;
  /** The reason, and where the fact came from and when: made on the server. */
  why: ReactNode;
  /** Where she can check for herself, when there is such a place. */
  source?: { name: string; url: string } | null;
  /** The card's own button, above the line. */
  children?: ReactNode;
}) {
  const { setLast } = useBoard();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"done" | "dismissed" | "kind" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function put(how: "done" | "dismissed", formData: FormData) {
    setBusy(how);
    setProblem(null);
    const result: HeadsUpResult = how === "done" ? await markHeadsUpDone(null, formData) : await dismissHeadsUp(null, formData);
    setBusy(null);
    if (!result.ok) return setProblem(result.error);
    setOpen(false);
    setLast({ what: "note", how, key: note.key, section, index, headline: note.headline });
  }

  async function stopKind(formData: FormData) {
    setBusy("kind");
    setProblem(null);
    const result: MuteResult = await muteHeadsUpKind(null, formData);
    setBusy(null);
    if (!result.ok) return setProblem(result.error);
    setOpen(false);
    setLast({ what: "kind", key: note.key, section, index, headline: note.headline, planId: note.planId, planTitle: note.planTitle, category: note.category });
  }

  const marks = (
    <>
      <input type="hidden" name="key" value={note.key} />
      <input type="hidden" name="bucket" value={note.bucket} />
    </>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col items-start">
      {children}
      <NoteFoot glow={glow} className={children ? "mt-3.5" : undefined}>
        <QuietAction
          on={glow ? "glow" : "card"}
          aria-haspopup="dialog"
          onClick={() => {
            setMounted(true);
            setOpen(true);
          }}
        >
          Why am I seeing this?
        </QuietAction>
        {putAway ? (
          <form action={put.bind(null, "done")}>
            {marks}
            <QuietAction kind="pill" type="submit" busy={busy === "done"} aria-label={`Done: ${note.headline}`}>
              Done
            </QuietAction>
          </form>
        ) : null}
      </NoteFoot>
      {problem && !open ? <Problem>{problem}</Problem> : null}

      {/* made the first time it is asked for: thirty notes are not thirty dialogs */}
      {mounted ? (
        <Sheet open={open} onClose={() => setOpen(false)} focus="first" kicker={kicker} title="Why am I seeing this?" sub={why}>
          <Answer likely icon={Check} title="Got it" sub="Leave this note where it is" onClick={() => setOpen(false)} />
          {putAway ? (
            <form action={put.bind(null, "dismissed")}>
              {marks}
              <Answer type="submit" icon={X} title="Not for me" sub="Put this note away" aria-busy={busy === "dismissed" || undefined} />
            </form>
          ) : null}
          {putAway && mute ? (
            <form action={stopKind}>
              <input type="hidden" name="planId" value={note.planId} />
              <input type="hidden" name="category" value={note.category} />
              <Answer type="submit" icon={BellOff} title={`Stop ${KIND_NOTES[note.category]}`} sub={`For ${note.planTitle} only. You can turn them back on at the foot of Heads up.`} aria-busy={busy === "kind" || undefined} />
            </form>
          ) : null}
          {source ? (
            <QuietAction href={source.url} external className="self-start">
              Check it yourself at {source.name}
            </QuietAction>
          ) : null}
          {problem ? <Problem>{problem}</Problem> : null}
        </Sheet>
      ) : null}
    </div>
  );
}

/* ---------- the list at the foot: what was put away, and what was stopped ---------- */

/** "Bring it back", for one note in the list of things put away. */
export function BringBack({ itemKey, headline }: { itemKey: string; headline: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function restore(formData: FormData) {
    setBusy(true);
    setProblem(null);
    const result = await restoreHeadsUp(null, formData);
    setBusy(false);
    if (!result.ok) setProblem(result.error);
  }
  return (
    <form action={restore} className="flex flex-col items-end">
      <input type="hidden" name="key" value={itemKey} />
      <Button type="submit" busy={busy} busyLabel="Bringing it back…" aria-label={`Bring it back: ${headline}`}>
        Bring it back
      </Button>
      {problem ? <Problem>{problem}</Problem> : null}
    </form>
  );
}

/** "Show them again", for one kind of note she stopped for one plan. */
export function ShowAgain({ planId, category, what }: { planId: string; category: BriefingCategory; /** "weather notes for Hartley Family Christmas" */ what: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function unmute(formData: FormData) {
    setBusy(true);
    setProblem(null);
    const result = await unmuteHeadsUpKind(null, formData);
    setBusy(false);
    if (!result.ok) setProblem(result.error);
  }
  return (
    <form action={unmute} className="flex flex-col items-end">
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="category" value={category} />
      <Button type="submit" busy={busy} busyLabel="Turning them on…" aria-label={`Show them again: ${what}`}>
        Show them again
      </Button>
      {problem ? <Problem>{problem}</Problem> : null}
    </form>
  );
}

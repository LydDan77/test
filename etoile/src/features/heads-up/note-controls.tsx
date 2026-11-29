"use client";

import { Check } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, RoundButton } from "@/components/ui/button";
import type { BriefingCategory } from "@/lib/intel/briefing-types";
import { markHeadsUpDone, restoreHeadsUp, unmuteHeadsUpKind } from "./actions";
import { useBoard } from "./board";

// What she can do with a Heads up note itself: put it away. One round button with a tick, in
// the corner of its card (finding D15: a card is its picture, its title, one line, the two
// quiet lines and at most one button; nothing else).
//
// Putting a note away is done at once and can be undone where the card stood: a quiet strip
// takes its place, with Undo and, for a kind of note that can be stopped, "Stop weather notes"
// (the whole kind, for that plan). Everything put away is also listed at the foot of the
// screen (<BringBack>, <ShowAgain> below).
//
// A plan's next thing (under "Needs you") cannot be put away: it leaves when the thing is
// done. Its card has no corner button.

export type NoteFacts = {
  key: string;
  /** The value band it is in now: stored with the mark, so it can come back if things get worse. */
  bucket: string;
  headline: string;
  planId: string;
  planTitle: string;
  category: BriefingCategory;
};

/** What to say when the answer never came back (no signal, a server that is down): nothing was stored. */
const NOT_SAVED = "We couldn’t put that away just now. Nothing changed. Try again in a moment.";

/**
 * The tick in a note's corner: "Put this away". `group` and `index` say where its card stands,
 * so that the Undo strip can stand there after it; `mute` is false when stopping the whole
 * kind would not hide this note (an official warning is never stopped).
 */
export function PutAwayButton({ note, group, index, mute }: { note: NoteFacts; group: string; index: number; mute: boolean }) {
  const { setLast, setFailed } = useBoard();
  const [busy, setBusy] = useState(false);

  async function putAway(formData: FormData) {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    let error: string | null = null;
    try {
      const result = await markHeadsUpDone(null, formData);
      if (!result.ok) error = result.error;
    } catch (thrown) {
      // Next's own signals (a redirect to sign-in when the session has ended) travel as errors: let them through.
      unstable_rethrow(thrown);
      error = NOT_SAVED;
    }
    setBusy(false);
    if (error) return setFailed({ key: note.key, message: error });
    setLast({ what: "note", key: note.key, group, index, headline: note.headline, stop: mute ? { planId: note.planId, planTitle: note.planTitle, category: note.category } : null });
  }

  return (
    <form action={putAway}>
      <input type="hidden" name="key" value={note.key} />
      <input type="hidden" name="bucket" value={note.bucket} />
      <RoundButton kind="quiet" icon={Check} type="submit" label={`Put this away: ${note.headline}`} aria-busy={busy || undefined} />
    </form>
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

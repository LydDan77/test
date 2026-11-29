"use client";

import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { PutAwayStrip, QuietAction } from "@/components/ui/heads-up-parts";
import { Section, SectionHead } from "@/components/ui/section";
import type { BriefingCategory } from "@/lib/intel/briefing-types";
import { muteHeadsUpKind, restoreHeadsUp, unmuteHeadsUpKind } from "./actions";
import { KIND_NOTES, kindNotesFirst } from "./words";

// The Heads up list as it is on screen: its groups, each a short stack of cards, and the one
// thing the server cannot know: what she put away a moment ago.
//
// The cards themselves are made on the server (src/features/heads-up/screen.tsx) and handed in
// whole. This keeps the last thing put away, so that where its card stood there is a quiet
// strip saying so, with Undo ("the last one undoable in place"). Everything put away, that one
// included, is also in the list at the foot of the screen.
//
//   <HeadsUpBoard>
//     <NoteSection group="today" title="Today" notes={…} shown={2} />
//     <NoteSection group="needs_you" title="Needs you" star notes={…} shown={7} />
//     <NoteSection group="good_to_know" title="Good to know" notes={…} shown={4} more="See 5 more" />
//     …
//   </HeadsUpBoard>

/** A kind of note, for one plan: what "Stop weather notes" stops. */
type Kind = { planId: string; planTitle: string; category: BriefingCategory };

/** Where a note stood when it was put away, and what was done. */
export type LastPutAway = {
  /** The key of the note whose card was pressed. The strip shows while that note is not in the list. */
  key: string;
  /** The group its card stood in ("today", "good_to_know" …). */
  group: string;
  /** Its place in its group. */
  index: number;
  headline: string;
} & (
  | { what: "note"; /** The kind she may stop from the strip, or null when stopping it would do nothing for this note. */ stop: Kind | null }
  /** A whole kind was stopped for one plan, from this note's strip. */
  | ({ what: "kind" } & Kind)
);

type Board = {
  last: LastPutAway | null;
  setLast: (last: LastPutAway | null) => void;
  /** A note that could not be put away, and why: said under its card. */
  failed: { key: string; message: string } | null;
  setFailed: (failed: { key: string; message: string } | null) => void;
};

const BoardContext = createContext<Board>({ last: null, setLast: () => {}, failed: null, setFailed: () => {} });

/** What a note's own button tells the board when she puts it away. */
export function useBoard(): Board {
  return use(BoardContext);
}

export function HeadsUpBoard({ children }: { children: ReactNode }) {
  const [last, setLast] = useState<LastPutAway | null>(null);
  const [failed, setFailed] = useState<Board["failed"]>(null);
  return <BoardContext value={{ last, setLast, failed, setFailed }}>{children}</BoardContext>;
}

/** The strip that stands where a note was: what happened, Undo, and (once) the way to stop that kind of note. */
function Undo({ last }: { last: LastPutAway }) {
  const { setLast } = useBoard();
  const [busy, setBusy] = useState<"undo" | "stop" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const button = useRef<HTMLFormElement>(null);

  // The card she pressed is gone, and the keyboard's focus went with it: bring it here. The
  // same when "Stop weather notes" has done its work and left the strip.
  useEffect(() => {
    button.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [last.what]);

  async function undo(formData: FormData) {
    setBusy("undo");
    setProblem(null);
    const result = last.what === "kind" ? await unmuteHeadsUpKind(null, formData) : await restoreHeadsUp(null, formData);
    setBusy(null);
    if (result.ok) setLast(null);
    else setProblem(result.error);
  }

  async function stop(formData: FormData) {
    if (last.what !== "note" || !last.stop) return;
    setBusy("stop");
    setProblem(null);
    const result = await muteHeadsUpKind(null, formData);
    setBusy(null);
    if (result.ok) setLast({ what: "kind", key: last.key, group: last.group, index: last.index, headline: last.headline, ...last.stop });
    else setProblem(result.error);
  }

  const kind = last.what === "kind" ? last : last.stop;
  return (
    <div>
      <PutAwayStrip
        action={
          <div className="flex flex-wrap items-center justify-end gap-x-4">
            {last.what === "note" && last.stop ? (
              <form action={stop}>
                <input type="hidden" name="planId" value={last.stop.planId} />
                <input type="hidden" name="category" value={last.stop.category} />
                <QuietAction on="fill" type="submit" busy={busy === "stop"} aria-label={`Stop ${KIND_NOTES[last.stop.category]} for ${last.stop.planTitle}`}>
                  Stop {KIND_NOTES[last.stop.category]}
                </QuietAction>
              </form>
            ) : null}
            <form ref={button} action={undo}>
              {last.what === "kind" && kind ? (
                <>
                  <input type="hidden" name="planId" value={kind.planId} />
                  <input type="hidden" name="category" value={kind.category} />
                </>
              ) : (
                <input type="hidden" name="key" value={last.key} />
              )}
              <QuietAction kind="pill" on="fill" type="submit" busy={busy === "undo"}>
                Undo
              </QuietAction>
            </form>
          </div>
        }
      >
        {last.what === "kind" ? (
          <>
            <strong>{kindNotesFirst(last.category)} are off</strong> for {last.planTitle}. Turn them back on at the foot of Heads up.
          </>
        ) : (
          <>
            <strong>Put away.</strong> {last.headline}
          </>
        )}
      </PutAwayStrip>
      {problem ? <Problem className="px-1">{problem}</Problem> : null}
    </div>
  );
}

export type BoardNote = { key: string; node: ReactNode };

/**
 * One group of Heads up: its heading and its cards, 10 apart. The first `shown` cards show and
 * the rest wait behind one pill. A group with nothing in it is not drawn at all, unless the
 * note she just put away stood in it: then its strip stands there, with Undo.
 */
export function NoteSection({
  group,
  title,
  star = false,
  notes,
  shown,
  more,
}: {
  /** Which group this is: "today", "needs_you", "left", "good_to_know", "in_the_news". */
  group: string;
  /** "Today", "Needs you", "Also left to do", "Good to know", "In the news". */
  title: string;
  /** The ringed star before the words: only for "Needs you". */
  star?: boolean;
  /** The group's cards, most pressing first, each made on the server. */
  notes: readonly BoardNote[];
  /** How many show before the pill. */
  shown: number;
  /** The pill's words when they are not "See N more": "See these 4". */
  more?: string;
}) {
  const { last, failed } = useBoard();
  const gone = last && last.group === group && !notes.some((note) => note.key === last.key) ? last : null;
  if (notes.length === 0 && !gone) return null;

  const cards: BoardNote[] = notes.map((note) => ({
    key: note.key,
    node:
      failed?.key === note.key ? (
        <>
          {note.node}
          <Problem className="px-1">{failed.message}</Problem>
        </>
      ) : (
        note.node
      ),
  }));
  const at = gone ? Math.min(gone.index, cards.length) : -1;
  if (gone) cards.splice(at, 0, { key: `undo:${gone.key}`, node: <Undo last={gone} /> });
  // The strip takes the place of the card that left: it never pushes another card behind the fold.
  const head = cards.slice(0, gone ? Math.max(shown + 1, at + 1) : shown);
  const rest = cards.slice(head.length);
  const id = `h-${group}`;

  return (
    <Section aria-labelledby={id}>
      <SectionHead id={id} title={title} star={star} />
      {head.length > 0 ? (
        <div className="flex flex-col gap-2.5">
          {head.map((card) => (
            <div key={card.key}>{card.node}</div>
          ))}
        </div>
      ) : null}
      {rest.length > 0 ? (
        <MoreFold className={head.length > 0 ? "mt-2.5" : undefined} more={more ?? `See ${rest.length} more`} fewer="Show fewer">
          <div className="mt-2.5 flex flex-col gap-2.5">
            {rest.map((card) => (
              <div key={card.key}>{card.node}</div>
            ))}
          </div>
        </MoreFold>
      ) : null}
    </Section>
  );
}

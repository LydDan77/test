"use client";

import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { PutAwayStrip, QuietAction } from "@/components/ui/heads-up-parts";
import { Section, SectionHead } from "@/components/ui/section";
import type { BriefingCategory, BriefingSectionKey } from "@/lib/intel/briefing-types";
import { restoreHeadsUp, unmuteHeadsUpKind } from "./actions";
import { kindNotesFirst } from "./words";

// The Heads up list as it is on screen: the three groups, each a short stack of cards, and the
// one thing the server cannot know: what she put away a moment ago.
//
// The cards themselves are made on the server (src/features/heads-up/screen.tsx) and handed in
// whole. This keeps the last thing put away, so that where its card stood there is a quiet
// strip saying so, with Undo ("the last one undoable in place"). Everything put away, that one
// included, is also in the list at the foot of the screen.
//
//   <HeadsUpBoard>
//     <NoteSection sectionKey="needs_you" title="Needs you" star notes={…} shown={7} />
//     <NoteSection sectionKey="good_to_know" title="Good to know" notes={…} shown={4} />
//     …
//   </HeadsUpBoard>

/** Where a note stood when it was put away, and what was done. */
export type LastPutAway = {
  /** The key of the note whose card was pressed. The strip shows while that note is not in the list. */
  key: string;
  section: BriefingSectionKey;
  /** Its place in its group. */
  index: number;
  headline: string;
} & (
  | { what: "note"; how: "done" | "dismissed" }
  /** A whole kind was stopped for one plan, from this note's card. */
  | { what: "kind"; planId: string; planTitle: string; category: BriefingCategory }
);

type Board = { last: LastPutAway | null; setLast: (last: LastPutAway | null) => void };

const BoardContext = createContext<Board>({ last: null, setLast: () => {} });

/** What a note's own controls tell the board when she puts it away. */
export function useBoard(): Board {
  return use(BoardContext);
}

export function HeadsUpBoard({ children }: { children: ReactNode }) {
  const [last, setLast] = useState<LastPutAway | null>(null);
  return <BoardContext value={{ last, setLast }}>{children}</BoardContext>;
}

/** The strip that stands where a note was: what happened, and Undo. */
function Undo({ last }: { last: LastPutAway }) {
  const { setLast } = useBoard();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const button = useRef<HTMLFormElement>(null);

  // The card she pressed is gone, and the keyboard's focus went with it: bring it here.
  useEffect(() => {
    button.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);

  async function undo(formData: FormData) {
    setBusy(true);
    setProblem(null);
    const result = last.what === "kind" ? await unmuteHeadsUpKind(null, formData) : await restoreHeadsUp(null, formData);
    setBusy(false);
    if (result.ok) setLast(null);
    else setProblem(result.error);
  }

  return (
    <div>
      <PutAwayStrip
        action={
          <form ref={button} action={undo}>
            {last.what === "kind" ? (
              <>
                <input type="hidden" name="planId" value={last.planId} />
                <input type="hidden" name="category" value={last.category} />
              </>
            ) : (
              <input type="hidden" name="key" value={last.key} />
            )}
            <QuietAction kind="pill" on="fill" type="submit" busy={busy}>
              Undo
            </QuietAction>
          </form>
        }
      >
        {last.what === "kind" ? (
          <>
            <strong>{kindNotesFirst(last.category)} are off</strong> for {last.planTitle}.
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
  sectionKey,
  title,
  star = false,
  notes,
  shown,
}: {
  sectionKey: BriefingSectionKey;
  /** "Needs you", "Good to know", "In the news". */
  title: string;
  /** The ringed star before the words: only for "Needs you". */
  star?: boolean;
  /** The group's cards, most pressing first, each made on the server. */
  notes: readonly BoardNote[];
  /** How many show before "See N more". */
  shown: number;
}) {
  const { last } = useBoard();
  const gone = last && last.section === sectionKey && !notes.some((note) => note.key === last.key) ? last : null;
  if (notes.length === 0 && !gone) return null;

  const cards: BoardNote[] = notes.map((note) => ({ key: note.key, node: note.node }));
  const at = gone ? Math.min(gone.index, cards.length) : -1;
  if (gone) cards.splice(at, 0, { key: `undo:${gone.key}`, node: <Undo last={gone} /> });
  // The strip takes the place of the card that left: it never pushes another card behind the fold.
  const head = cards.slice(0, gone ? Math.max(shown + 1, at + 1) : shown);
  const rest = cards.slice(head.length);
  const id = `h-${sectionKey}`;

  return (
    <Section aria-labelledby={id}>
      <SectionHead id={id} title={title} star={star} />
      <div className="flex flex-col gap-2.5">
        {head.map((card) => (
          <div key={card.key}>{card.node}</div>
        ))}
      </div>
      {rest.length > 0 ? (
        <MoreFold className="mt-2.5" more={`See ${rest.length} more`} fewer="Show fewer">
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

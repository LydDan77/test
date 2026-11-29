"use client";

import { Check, HandCoins, Plus, Send, Undo2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";
import type { ActionResult } from "@/lib/action";
import { addBookingCost, markClaims, markPaid, undoPaid } from "./actions";
import type { OweLine } from "./model";

// The one-tap buttons of Money: a payment was made (<SettleCards>), it was not after all, the
// price of something booked goes into Money, the claims were handed in. Each sends its few fields to its
// action and stays busy until the screen shows the change; a refusal is said in a sentence
// right under the button, never as a toast.

type Act<T extends object> = (prev: ActionResult<T> | null, formData: FormData) => Promise<ActionResult<T>>;

function useAct<T extends object>(action: Act<T>, fields: Record<string, string>) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function run() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) form.set(name, value);
      const result = await action(null, form);
      if (!result.ok) setError(result.error);
    });
  }
  return { run, pending, error };
}

type SettleGroup = { currency: string; label: string | null; lines: OweLine[] };
/** A payment she marked as paid on this visit: kept where it stood, with the way to take it back. */
type Marked = { line: OweLine; index: number; label: string | null; settlementId: string };

/**
 * The payments that settle up, as cards: each a sentence, what it is made of, "Mark as paid"
 * and a message to send. A payment she marks does not vanish: for this visit its card stays
 * where it was, ticked ("Paid: $1,410.46 from the Seattle Hartleys."), with "Undo" beside it,
 * and says so aloud. When none is left to pay, the list ends with "All settled."
 */
export function SettleCards({ planId, title, groups }: { planId: string; /** The plan's name, for the share sheet. */ title: string; groups: SettleGroup[] }) {
  const [marked, setMarked] = useState<Marked[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [, startTransition] = useTransition();

  function run(key: string, work: () => Promise<string | null>) {
    if (busy) return;
    setBusy(key);
    setProblems((now) => ({ ...now, [key]: "" }));
    startTransition(async () => {
      const problem = await work();
      setBusy(null);
      if (problem) setProblems((now) => ({ ...now, [key]: problem }));
    });
  }

  function mark(line: OweLine, index: number, label: string | null) {
    run(line.key, async () => {
      const form = new FormData();
      for (const [name, value] of Object.entries({ planId, fromId: line.fromId, toId: line.toId, currency: line.currency })) form.set(name, value);
      const result = await markPaid(null, form);
      if (!result.ok) return result.error;
      setMarked((now) => [...now.filter((one) => one.line.key !== line.key), { line, index, label, settlementId: result.settlementId }]);
      return null;
    });
  }

  function undo(paid: Marked) {
    run(paid.line.key, async () => {
      const form = new FormData();
      form.set("planId", planId);
      form.set("settlementId", paid.settlementId);
      const result = await undoPaid(null, form);
      if (!result.ok) return result.error;
      setMarked((now) => now.filter((one) => one !== paid));
      return null;
    });
  }

  // What the plan still owes (from the server), with what was marked on this visit put back
  // where it stood. One that is owed again (undone lower down, or in another tab) is simply owed.
  const owed = new Set(groups.flatMap((group) => group.lines.map((line) => line.key)));
  const kept = marked.filter((one) => !owed.has(one.line.key));
  const currencies = [...new Set([...groups.map((group) => group.currency), ...kept.map((one) => one.line.currency)])];
  const shown = currencies
    .map((currency) => {
      const group = groups.find((one) => one.currency === currency);
      const cards: { line: OweLine; paid: Marked | null }[] = (group?.lines ?? []).map((line) => ({ line, paid: null }));
      const mine = kept.filter((one) => one.line.currency === currency).sort((a, b) => a.index - b.index);
      for (const paid of mine) cards.splice(Math.min(paid.index, cards.length), 0, { line: paid.line, paid });
      return { currency, label: group?.label ?? mine[0]?.label ?? null, cards };
    })
    .filter((group) => group.cards.length > 0);
  const left = shown.reduce((total, group) => total + group.cards.filter((card) => !card.paid).length, 0);

  return (
    <>
      {shown.map((group) => (
        <div key={group.currency} className="mt-2.5 first-of-type:mt-0">
          {group.label ? <h3 className="mb-2 text-15 font-bold text-ink-2">{group.label}</h3> : null}
          <ul className="flex flex-col gap-2.5">
            {group.cards.map(({ line, paid }, index) =>
              paid ? (
                <ItemCard
                  key={line.key}
                  as="li"
                  icon={Check}
                  title={line.paidWords}
                  sub="Marked as paid just now."
                  action={
                    <div className="flex w-full flex-col gap-2">
                      {/* Said aloud as the card changes: what was recorded. */}
                      <span role="status" className="sr-only">
                        {line.paidWords}
                      </span>
                      <Button block icon={Undo2} busy={busy === line.key} busyLabel="Undoing…" onClick={() => undo(paid)} aria-label={`Undo: ${line.paidWords}`}>
                        Undo
                      </Button>
                      {problems[line.key] ? <Problem className="mt-0">{problems[line.key]}</Problem> : null}
                    </div>
                  }
                />
              ) : (
                <ItemCard
                  key={line.key}
                  as="li"
                  icon={HandCoins}
                  title={line.sentence}
                  sub={[line.who ? `${line.who}.` : null, line.what].filter(Boolean).join(" ") || undefined}
                  action={
                    <div className="flex w-full flex-col gap-2">
                      <Button block icon={Check} busy={busy === line.key} busyLabel="Saving…" onClick={() => mark(line, index, group.label)} aria-label={`Mark as paid: ${line.sentence}`}>
                        Mark as paid
                      </Button>
                      {problems[line.key] ? <Problem className="mt-0">{problems[line.key]}</Problem> : null}
                      <ShareOrCopyButton block icon="send" title={title} text={line.message} copied="Copied to paste">
                        Send a message<span className="sr-only"> to {line.messageFor}</span>
                      </ShareOrCopyButton>
                    </div>
                  }
                />
              ),
            )}
          </ul>
        </div>
      ))}
      {left === 0 ? <ItemCard className={shown.length > 0 ? "mt-2.5" : undefined} icon={Check} align="center" title="All settled." sub="Nobody owes anybody anything." /> : null}
    </>
  );
}

/** "Undo": a payment was marked as paid by mistake, and is owed again. */
export function UndoPaid({ planId, settlementId, what }: { planId: string; settlementId: string; /** "The Seattle Hartleys paid you $1,410.47." */ what: string }) {
  const act = useAct(undoPaid, { planId, settlementId });
  return (
    <span className="flex flex-col items-end">
      <Button icon={Undo2} busy={act.pending} busyLabel="Undoing…" onClick={act.run} aria-label={`Undo: ${what}`}>
        Undo
      </Button>
      {act.error ? <Problem>{act.error}</Problem> : null}
    </span>
  );
}

/** "Add it to Money": the price of something that is booked becomes a cost, in one tap. */
export function AddBookingCost({ planId, bookingId, what }: { planId: string; bookingId: string; /** "Alamo, $612.40" */ what: string }) {
  const act = useAct(addBookingCost, { planId, bookingId });
  return (
    <span className="flex max-w-full flex-col items-start">
      <Button icon={Plus} busy={act.pending} busyLabel="Adding…" onClick={act.run} aria-label={`Add it to Money: ${what}`}>
        Add it to Money
      </Button>
      {act.error ? <Problem>{act.error}</Problem> : null}
    </span>
  );
}

/** At work: "Mark these as submitted", then "Mark them as paid back". */
export function MarkClaims({ planId, to, children }: { planId: string; to: "submitted" | "reimbursed"; children: string }) {
  const act = useAct(markClaims, { planId, to });
  return (
    <div className="mt-2.5">
      <Button block icon={to === "submitted" ? Send : Check} busy={act.pending} busyLabel="Saving…" onClick={act.run}>
        {children}
      </Button>
      {act.error ? <Problem>{act.error}</Problem> : null}
    </div>
  );
}

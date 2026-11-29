"use client";

import { Check, Plus, Send, Undo2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action";
import { addBookingCost, markClaims, markPaid, undoPaid } from "./actions";

// The one-tap buttons of Money: a payment was made, it was not after all, the price of
// something booked goes into Money, the claims were handed in. Each sends its few fields to its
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

/** "Mark as paid": one of the payments that settle up has been made. */
export function MarkPaid({ planId, fromId, toId, currency, what }: { planId: string; fromId: string; toId: string; currency: string; /** The payment, for a screen reader: "The Seattle Hartleys owe you $1,410.47." */ what: string }) {
  const act = useAct(markPaid, { planId, fromId, toId, currency });
  return (
    <>
      <Button block icon={Check} busy={act.pending} busyLabel="Saving…" onClick={act.run} aria-label={`Mark as paid: ${what}`}>
        Mark as paid
      </Button>
      {act.error ? <Problem className="mt-0">{act.error}</Problem> : null}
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

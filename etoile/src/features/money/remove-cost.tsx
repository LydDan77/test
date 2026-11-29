"use client";

import { Trash2, X } from "lucide-react";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { removeCost } from "./actions";

// "Remove it", behind a sheet that says what goes with it: the cost leaves Money and the
// payments that settle up are worked out again; nothing that was booked is touched.

export function RemoveCost({
  planId,
  expenseId,
  title,
  lines,
  after = "This can’t be undone",
}: {
  planId: string;
  expenseId: string;
  /** What is being removed: "Dockside Pizza Co." */
  title: string;
  /** What goes with it, a sentence each. */
  lines: string[];
  /** What is true once it is gone, under "Yes, remove it". */
  after?: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    if (pending) return;
    startTransition(async () => {
      const form = new FormData();
      form.set("planId", planId);
      form.set("expenseId", expenseId);
      // On success the action sends the browser back to Money, so only a refusal comes back.
      const result = await removeCost(null, form);
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <>
      <Button
        icon={Trash2}
        block
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Remove it from Money
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Remove ${title}?`} sub={lines.join(" ")}>
        <Answer likely icon={Trash2} title="Yes, remove it" sub={after} onClick={remove} aria-busy={pending || undefined} />
        <Answer icon={X} title="Keep it" sub="Nothing changes" onClick={() => setOpen(false)} />
        {error ? <Problem>{error}</Problem> : null}
      </Sheet>
    </>
  );
}

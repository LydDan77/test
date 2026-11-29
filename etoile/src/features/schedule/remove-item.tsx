"use client";

import { Trash2, X } from "lucide-react";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { removeScheduleItem } from "./actions";

// "Remove it", behind a sheet that says what goes with it: it comes off the schedule and off
// the plan's page, and nothing that was booked is touched.

export function RemoveItem({ planId, itemId, title, lines }: { planId: string; itemId: string; /** What is being removed: "Christmas Eve dinner". */ title: string; /** What goes with it, a sentence each. */ lines: string[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    if (pending) return;
    startTransition(async () => {
      const form = new FormData();
      form.set("planId", planId);
      form.set("itemId", itemId);
      // On success the action sends the browser back to the schedule, so only a refusal comes back.
      const result = await removeScheduleItem(null, form);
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
        Remove it from the schedule
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Remove ${title}?`} sub={lines.join(" ")}>
        <Answer likely icon={Trash2} title="Yes, remove it" sub="This can’t be undone" onClick={remove} aria-busy={pending || undefined} />
        <Answer icon={X} title="Keep it" sub="Nothing changes" onClick={() => setOpen(false)} />
        {error ? <Problem>{error}</Problem> : null}
      </Sheet>
    </>
  );
}

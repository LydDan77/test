"use client";

import { Check, RefreshCw, Trash2, X } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { updatePlan } from "@/features/plans/actions";
import { markArrival, newHouseholdLink, removeArrival, removeHousehold, removePersonFromPlan } from "./actions";

// The small things on Who's coming that ask one question before they do something: remove a
// person or a household, get a new link, mark where someone has got to. Each is a button and,
// where the answer cannot be taken back, a sheet that says what will happen first.

function formOf(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

/**
 * "Remove …", behind a sheet that says what goes with them. When money is recorded against
 * them the sheet says so and offers the way to Money instead.
 */
export function RemoveControl({
  planId,
  personId,
  partyId,
  label,
  title,
  lines,
  blocked,
  yes,
  keep,
  moneyHref,
}: {
  planId: string;
  /** One person … */
  personId?: string;
  /** … or a whole household. */
  partyId?: string;
  /** The words on the button: "Remove Ruth from this plan". */
  label: string;
  /** The sheet's question: "Remove Ruth?" */
  title: string;
  /** What goes with them, a sentence each. */
  lines: string[];
  /** Set when they cannot be removed yet. */
  blocked: string | null;
  /** "Yes, remove Ruth" */
  yes: string;
  /** "Keep Ruth" */
  keep: string;
  moneyHref: Route;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    if (pending) return;
    startTransition(async () => {
      // On success the action sends the browser back to the list, so only a refusal comes back.
      const result = personId ? await removePersonFromPlan(null, formOf({ planId, personId })) : await removeHousehold(null, formOf({ planId, partyId: partyId ?? "" }));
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
        {label}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title} sub={blocked ?? `This takes away: ${lines.join(" ")}`}>
        {blocked ? (
          <>
            <Answer likely icon={Check} title="Open Money" sub="Sort out the payments first" href={moneyHref} />
            <Answer icon={X} title={keep} onClick={() => setOpen(false)} />
          </>
        ) : (
          <>
            <Answer likely icon={Trash2} title={yes} sub="This can’t be undone" onClick={remove} aria-busy={pending || undefined} />
            <Answer icon={X} title={keep} sub="Nothing changes" onClick={() => setOpen(false)} />
          </>
        )}
        {error ? <Problem>{error}</Problem> : null}
      </Sheet>
    </>
  );
}

/** "Get a new link": the old one stops working, and the sheet says so before anything happens. */
export function NewLinkControl({ planId, partyId, who }: { planId: string; partyId: string; /** "the Seattle Hartleys" */ who: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function renew() {
    if (pending) return;
    startTransition(async () => {
      const result = await newHouseholdLink(null, formOf({ planId, partyId }));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // In the same transition as the refreshed screen, so "that's a new link" is never said
      // while the old one is still showing.
      startTransition(() => {
        setDone(true);
        setOpen(false);
      });
    });
  }

  return (
    <>
      <Button
        kind="outline"
        icon={RefreshCw}
        block
        onClick={() => {
          setError(null);
          setDone(false);
          setOpen(true);
        }}
      >
        Get a new link
      </Button>
      <p role="status" className={done ? "mt-2 text-15 text-ink-2" : "sr-only"}>
        {done ? "That’s a new link. The old one has stopped working, so send this one." : ""}
      </p>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={`Get a new link for ${who}?`}
        sub="The link they have now stops working straight away. Anyone who has it will need the new one from you."
      >
        <Answer likely icon={RefreshCw} title="Get a new link" sub="The old one stops working" onClick={renew} aria-busy={pending || undefined} />
        <Answer icon={X} title="Keep this one" sub="Nothing changes" onClick={() => setOpen(false)} />
        {error ? <Problem>{error}</Problem> : null}
      </Sheet>
    </>
  );
}

/** "It's just me": the plan is for one, so nobody needs inviting. */
export function JustMeButton({ planId }: { planId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button
        size="main"
        busy={pending}
        busyLabel="Saving…"
        onClick={() =>
          startTransition(async () => {
            const result = await updatePlan(null, formOf({ planId, people: "1" }));
            setError(result.ok ? null : result.error);
          })
        }
      >
        It’s just me
      </Button>
      {error ? <Problem>{error}</Problem> : null}
    </>
  );
}

const MARKS = [
  { status: "landed", label: "Landed" },
  { status: "picked_up", label: "Picked up" },
  { status: "arrived", label: "Here" },
] as const;

/** On the day: where a household has got to. Three soft buttons, and a way to take a mark back. */
export function MarkArrival({ planId, arrivalId, current }: { planId: string; arrivalId: string; /** The mark on record: "landed", "picked_up", "arrived", or anything else for none. */ current: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const mark = (status: string) =>
    startTransition(async () => {
      const result = await markArrival(null, formOf({ planId, arrivalId, status }));
      setError(result.ok ? null : result.error);
    });
  const marked = MARKS.some((entry) => entry.status === current);
  return (
    <>
      <div className="flex flex-wrap gap-2.5">
        {MARKS.map((entry) => (
          <Button key={entry.status} kind={entry.status === current ? "outline" : "soft"} icon={entry.status === current ? Check : undefined} aria-pressed={entry.status === current} busy={pending} onClick={() => mark(entry.status)}>
            {entry.label}
          </Button>
        ))}
      </div>
      {marked ? (
        <Button className="mt-2.5" onClick={() => mark("scheduled")} busy={pending}>
          Take that back
        </Button>
      ) : null}
      {error ? <Problem>{error}</Problem> : null}
    </>
  );
}

/** "Remove this", for an arrival typed in by hand. Afterwards the browser goes back to the list. */
export function RemoveArrival({ planId, arrivalId, doneHref, label }: { planId: string; arrivalId: string; doneHref: Route; label: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button
        icon={Trash2}
        size="main"
        busy={pending}
        busyLabel="Removing it…"
        onClick={() =>
          startTransition(async () => {
            const result = await removeArrival(null, formOf({ planId, arrivalId }));
            if (!result.ok) setError(result.error);
            else router.push(doneHref);
          })
        }
      >
        {label}
      </Button>
      {error ? <Problem>{error}</Problem> : null}
    </>
  );
}

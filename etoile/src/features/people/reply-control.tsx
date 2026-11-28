"use client";

import { Check, CircleHelp, Undo2, X } from "lucide-react";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, ChangeButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { useToast } from "@/components/ui/toast";
import { recordReply } from "./actions";
import type { ReplyChoice } from "./words";

// A reply recorded on someone's behalf: they said it in the family chat, not on the page. One
// question in a sheet, three answers at most, the likely one first.

export function ReplyControl({
  planId,
  personId,
  partyId,
  who,
  many = false,
  replied,
  trigger = "change",
  children,
}: {
  planId: string;
  /** One person … */
  personId?: string;
  /** … or everyone in a household. */
  partyId?: string;
  /** Who it is about, as it reads inside a sentence: "Ruth", "the Seattle Hartleys", "Dana and Chris". */
  who: string;
  /** More than one person: "Are … coming?" */
  many?: boolean;
  /** They have a reply on record now, so the third answer takes it back. */
  replied: boolean;
  /** "change": the Change pill beside a filled-in answer. "button": a soft button with `children` as its words. */
  trigger?: "change" | "button";
  children?: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const subject = who[0].toUpperCase() + who.slice(1);

  function answer(reply: ReplyChoice) {
    if (pending) return;
    const form = new FormData();
    form.set("planId", planId);
    if (personId) form.set("personId", personId);
    else if (partyId) form.set("partyId", partyId);
    form.set("reply", reply);
    startTransition(async () => {
      const result = await recordReply(null, form);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      // A yes lights a star: the one kind of news a toast is for.
      if (reply === "yes") toast(`${subject} ${many ? "are" : "is"} coming.`);
    });
  }

  const show = () => {
    setError(null);
    setOpen(true);
  };

  return (
    <>
      {trigger === "change" ? (
        <ChangeButton what={`${who}’s reply`} onClick={show} />
      ) : (
        <Button onClick={show} block>
          {children ?? "Record a reply"}
        </Button>
      )}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        kicker="Record a reply"
        title={`${many ? "Are" : "Is"} ${who} coming?`}
        sub={`Put down what ${many ? "they" : who} told you. It can still be changed from their own link.`}
      >
        <Answer likely icon={Check} title={many ? "Yes, they’re coming" : `Yes, ${who} is coming`} sub="Counts them in for beds, seats and food" onClick={() => answer("yes")} aria-busy={pending || undefined} />
        <Answer icon={X} title={many ? "No, they can’t make it" : `No, ${who} can’t make it`} sub="Takes them out of the counts" onClick={() => answer("no")} />
        {replied ? (
          <Answer icon={Undo2} title="No reply yet" sub="Take the reply back" onClick={() => answer("none")} />
        ) : (
          <Answer icon={CircleHelp} title="Maybe" sub="Not sure yet. Still counted in for now" onClick={() => answer("maybe")} />
        )}
        {error ? <Problem>{error}</Problem> : null}
      </Sheet>
    </>
  );
}

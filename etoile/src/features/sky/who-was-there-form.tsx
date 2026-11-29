"use client";

import { useActionState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice-inputs";
import { RowList } from "@/components/ui/rows";
import { saveWhoWasThere, type WhoWasThereState } from "./actions";
import type { UnsureGuest } from "./keep";

// The one question of "Who was there?": a tick box for each guest who never said for sure, and
// one button that says what it saves. Nobody is ticked for her: she knows who came.

export function WhoWasThereForm({ planId, guests }: { planId: string; guests: readonly UnsureGuest[] }) {
  const [state, formAction, pending] = useActionState<WhoWasThereState, FormData>(saveWhoWasThere, null);
  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <RowList as="ul" aria-label="Guests who never said for sure">
        {guests.map((guest) => (
          <li key={guest.id}>
            <Checkbox name="came" value={guest.id} label={guest.name} sub={guest.said === "Maybe" ? "Said maybe" : "Never replied"} />
          </li>
        ))}
      </RowList>
      <div className="mt-7 flex">
        <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Saving…">
          Save who was there
        </Button>
      </div>
      {state && !state.ok ? <Problem>{state.error}</Problem> : null}
    </form>
  );
}

"use client";

import { Search } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { addStay, type AddStayResult } from "./actions";

// "Look for another place": a second stay starts as a search of its own, already filled in.

export function AddStayButton({ planId }: { planId: string }) {
  const [state, action, pending] = useActionState<AddStayResult | null, FormData>(addStay, null);
  const failed = state && !state.ok ? state : null;
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="planId" value={planId} />
      <Button type="submit" kind="outline" icon={Search} busy={pending} busyLabel="One moment…">
        Look for another place
      </Button>
      {failed ? (
        <p role="alert" className="text-15 text-ink">
          {failed.error}
        </p>
      ) : null}
    </form>
  );
}

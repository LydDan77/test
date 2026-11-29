"use client";

import { Undo2, X } from "lucide-react";
import { useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { setKindNeeded, type KindNeededResult } from "./actions";

// "We don't need a car for this trip", and the way back from it ("We need a car after all"):
// one quiet button at the foot of a tool. The answer is kept on the plan, so the tool is no
// longer a thing left and its tile says "Not needed" (decision 13).

export function KindNeededButton({ planId, kind, needed, children }: { planId: string; kind: string; /** False to say it is not needed; true to bring it back. */ needed: boolean; children: ReactNode }) {
  const [state, formAction, pending] = useActionState<KindNeededResult | null, FormData>(setKindNeeded, null);
  const failed = state && !state.ok ? state : null;
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="needed" value={needed ? "1" : "0"} />
      <Button type="submit" kind="soft" size="main" icon={needed ? Undo2 : X} busy={pending} busyLabel="One moment…">
        {children}
      </Button>
      {failed ? (
        <p role="alert" className="text-15 text-ink">
          {failed.error}
        </p>
      ) : null}
    </form>
  );
}

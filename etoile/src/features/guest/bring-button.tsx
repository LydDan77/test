"use client";

import { useActionState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, ChangeButton } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { takeBringItem, type BringResult } from "./actions";

// "I'll bring it": one thing from the bring list, taken by this household, and the way to put
// it back. A form of its own for each thing, so a tap before the page's scripts have arrived
// is still a tap.

export function BringButton({ slug, token, taskId, title, mode, filled }: { slug: string; token: string; taskId: string; /** What the thing is, for a screen reader. */ title: string; mode: "take" | "release"; /** The one filled button of the page. */ filled?: boolean }) {
  const toast = useToast();
  const [state, formAction, pending] = useActionState<BringResult | null, FormData>(async (prev, formData) => {
    const result = await takeBringItem(prev, formData);
    // The row changes quietly under the thumb: say it too (finding A6). Nothing was lit, so a tick.
    if (result.ok) toast(result.taken ? "Thanks. That one’s yours to bring." : "It’s back on the list.", { mark: "tick" });
    return result;
  }, null);
  const failed = state && !state.ok ? state.error : null;
  return (
    <form action={formAction} className="flex max-w-full flex-col items-end">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="take" value={mode === "take" ? "1" : "0"} />
      {mode === "take" ? (
        <Button kind={filled ? "primary" : "soft"} type="submit" busy={pending} busyLabel="Saving…" aria-label={`I’ll bring ${title}`}>
          I’ll bring it
        </Button>
      ) : (
        <ChangeButton what={`who brings ${title}`} type="submit" aria-disabled={pending || undefined}>
          Not me
        </ChangeButton>
      )}
      {failed ? <Problem className="text-right">{failed}</Problem> : null}
    </form>
  );
}

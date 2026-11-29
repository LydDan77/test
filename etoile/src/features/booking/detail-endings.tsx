"use client";

import { Ban, Trash2, Undo2 } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { cancelBooking, removeBooking, type BookingChangeResult } from "./actions";

// The two ways a booking ends, each behind one question in a sheet: "Cancel it" (it stays on
// record as canceled, and what it settled is left to do again) and "Remove it" (it is taken
// off the plan). Neither cancels anything with the seller, and both sheets say so.

export function BookingEndings({ planId, bookingId, title, canCancel }: { planId: string; bookingId: string; /** "AS 1054 SEA to MCO" */ title: string; /** Only a booking that is booked can be called off. */ canCancel: boolean }) {
  const [asking, setAsking] = useState<"cancel" | "remove" | null>(null);
  const [cancelled, cancel, cancelling] = useActionState<BookingChangeResult | null, FormData>(cancelBooking, null);
  const [removed, remove, removing] = useActionState<BookingChangeResult | null, FormData>(removeBooking, null);
  const failed = cancelled && !cancelled.ok ? cancelled : removed && !removed.ok ? removed : null;
  const ids = (
    <>
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="bookingId" value={bookingId} />
    </>
  );
  return (
    <div className="flex flex-col gap-2.5">
      {canCancel ? (
        <Button kind="soft" size="main" icon={Ban} onClick={() => setAsking("cancel")}>
          Cancel it
        </Button>
      ) : null}
      <Button kind="soft" size="main" icon={Trash2} onClick={() => setAsking("remove")}>
        Remove it
      </Button>

      <Sheet open={asking === "cancel"} onClose={() => setAsking(null)} kicker={title} title="Did you cancel it?" sub="We’ll mark it canceled and put it back on your list of things to book. Its cost stays under Money: take it off there if you got the money back. This doesn’t cancel anything with the seller.">
        <form action={cancel}>
          {ids}
          <Answer likely icon={Ban} title="Yes, it’s canceled" sub="Mark it canceled here" type="submit" aria-disabled={cancelling || undefined} />
        </form>
        <Answer icon={Undo2} title="No, keep it" sub="Nothing changes" onClick={() => setAsking(null)} />
        {failed ? (
          <p role="alert" className="text-15 text-ink">
            {failed.error}
          </p>
        ) : null}
      </Sheet>

      <Sheet open={asking === "remove"} onClose={() => setAsking(null)} kicker={title} title="Take it off the plan?" sub="It goes from this trip for good, with everything you saved about it and its cost under Money. This doesn’t cancel anything with the seller.">
        <form action={remove}>
          {ids}
          <Answer likely icon={Trash2} title="Yes, remove it" sub="Take it off this trip" type="submit" aria-disabled={removing || undefined} />
        </form>
        <Answer icon={Undo2} title="No, keep it" sub="Nothing changes" onClick={() => setAsking(null)} />
        {failed ? (
          <p role="alert" className="text-15 text-ink">
            {failed.error}
          </p>
        ) : null}
      </Sheet>
    </div>
  );
}

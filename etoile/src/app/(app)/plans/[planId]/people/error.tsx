"use client";

import { CloudOff, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";

// Who's coming could not be put together. What happened, what is safe, a filled "Try again"
// and a soft way out. No star, no gold, no red.
//
// An error boundary is a client component, and the flow's scaffold cannot be one (it brings the
// shell's server parts with it). So this one screen lays out the flow's own column itself: 430
// wide and centred at every width, as every screen of a tool is.

export default function PeopleError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("[who's coming] could not be shown:", error.digest ?? error.message);
  }, [error]);
  return (
    <main className="mx-auto w-full max-w-[430px] px-4 pt-10 pb-[calc(40px+env(safe-area-inset-bottom))]">
      <ErrorState
        headingLevel="h1"
        icon={CloudOff}
        title="We couldn’t open who’s coming just now."
        action={
          <Button kind="primary" size="main" icon={RotateCw} onClick={() => retry()}>
            Try again
          </Button>
        }
        second={
          <Button size="main" href="/plans">
            Back to Trips
          </Button>
        }
      >
        Nothing was lost: everyone on the list and every reply is saved. It usually works again in a moment.
      </ErrorState>
    </main>
  );
}

"use client";

import { CloudOff, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { PlainScreen } from "@/components/ui/plain-screen";
import { ErrorState } from "@/components/ui/states";

// Something went wrong while the new-plan questions were on screen (finding A1: a mistake in
// one step must never take the whole app away). What happened, what is safe, a filled way to
// start the questions again and a soft way out. No star, no gold, no red.
//
// An error boundary is a client component, so this screen is built on <PlainScreen>, which
// reads nothing from the session. What she had answered is kept by the flow itself (in the
// browser, for this tab), so "Try again" finds her answers where she left them.

export default function NewPlanError({ error, retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  useEffect(() => {
    const detail = error instanceof Error ? ((error as Error & { digest?: string }).digest ?? error.message) : String(error);
    console.error("[new plan] a step could not be shown:", detail);
  }, [error]);
  const again = retry ?? reset;
  return (
    <PlainScreen>
      <ErrorState
        headingLevel="h1"
        icon={CloudOff}
        title="That step didn’t open just now."
        action={
          again ? (
            <Button kind="primary" size="main" icon={RotateCw} onClick={() => again()}>
              Try again
            </Button>
          ) : (
            <Button kind="primary" size="main" href="/plans/new">
              Start again
            </Button>
          )
        }
        second={
          <Button size="main" href="/plans">
            Back to Trips
          </Button>
        }
      >
        Something went wrong on our side, not yours. Nothing was made yet, and your other trips are safe. What you had answered is still here.
      </ErrorState>
    </PlainScreen>
  );
}

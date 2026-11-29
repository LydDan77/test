"use client";

import { CloudOff, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";

// Something went wrong while Heads up was being put together (the list itself never throws for
// a source that is down: this is for anything else). What happened, what is safe, a filled
// "Try again" and a soft way out. No star, no gold, no red, and never "all clear".
//
// An error boundary is a client component, and <Page> cannot be one (its top bar reads the
// session on the server). So this one screen lays out the page's column itself: the same 430px
// column on a phone, and the same 720px column beside the rail from 960.

export default function HeadsUpError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[heads-up] could not be shown:", error.digest ?? error.message);
  }, [error]);
  return (
    <main className="mx-auto w-full max-w-[430px] px-4 pt-10 pb-[calc(116px+env(safe-area-inset-bottom))] rail:mx-0 rail:ml-[264px] rail:w-auto rail:max-w-none rail:px-[max(48px,calc((100vw_-_264px_-_720px)_/_2))] rail:pb-[72px]">
      <ErrorState
        headingLevel="h1"
        icon={CloudOff}
        title="Heads up is not available right now."
        action={
          <Button kind="primary" size="main" icon={RotateCw} onClick={reset}>
            Try again
          </Button>
        }
        second={
          <Button size="main" href="/plans">
            Open your trips
          </Button>
        }
      >
        We couldn’t check on your plans just now. Nothing was lost, and everything in your trips is where you left it.
      </ErrorState>
    </main>
  );
}

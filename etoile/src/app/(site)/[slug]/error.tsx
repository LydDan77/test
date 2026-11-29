"use client";

import { CloudOff, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { PageColumn } from "@/components/ui/page-parts";
import { ErrorState } from "@/components/ui/states";

// Something went wrong while a shared page was being put together. What happened, what is
// safe, and a filled "Try again". No star, no gold, no red.

export default function SharedPageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[share page] could not be shown:", error.digest ?? error.message);
  }, [error]);
  return (
    <PageColumn pad>
      <ErrorState
        headingLevel="h1"
        icon={CloudOff}
        title="We couldn’t open this page just now."
        action={
          <Button kind="primary" size="main" icon={RotateCw} onClick={reset}>
            Try again
          </Button>
        }
      >
        Nothing was lost: any reply you sent is saved. It usually works again in a moment.
      </ErrorState>
    </PageColumn>
  );
}

"use client";

import { ArrowLeft, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { YourSkyEmpty } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { skyPlace } from "@/lib/sky";

// Something went wrong while Your sky was being put together. It is still a page of night,
// never a blank one: what happened, what is safe, and one white button to try again. Whose
// home it is is not known here, so the sky is the one over nowhere in particular.

export default function YourSkyError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[your sky] could not be shown:", error.digest ?? error.message);
  }, [error]);
  return (
    <YourSkyEmpty
      home={skyPlace({ name: "home", tz: "UTC" }, { kind: "none" })}
      back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to You" href="/you" />}
      kicker="Your kept trips are safe."
      title="We couldn’t open your sky just now."
      action={
        <Button kind="light" size="main" icon={RotateCw} onClick={reset}>
          Try again
        </Button>
      }
    >
      <span role="alert">Nothing was lost: every trip you finished is still kept. It usually works again in a moment.</span>
    </YourSkyEmpty>
  );
}

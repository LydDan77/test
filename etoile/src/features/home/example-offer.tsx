"use client";

import { useActionState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { lookAroundExample, type ExampleResult } from "./actions";

// "Look around the example", for someone who removed the example and has nothing planned: one
// press brings it back and opens it. A plain form, so it works before the page's scripts arrive.

export function ExampleOffer() {
  const [state, action, pending] = useActionState<ExampleResult | null, FormData>(lookAroundExample, null);
  const failed = state && !state.ok ? state : null;
  return (
    <form action={action} className="flex flex-col items-start">
      <Button type="submit" busy={pending} busyLabel="Opening the example…">
        Look around the example
      </Button>
      {failed ? <Problem>{failed.error}</Problem> : null}
    </form>
  );
}

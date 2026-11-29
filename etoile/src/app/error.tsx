"use client";

import { CloudOff, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { PlainScreen } from "@/components/ui/plain-screen";
import { ErrorState } from "@/components/ui/states";

// Something went wrong on a page that has no error screen of its own (a trip, Heads up and
// Your sky have theirs). What happened, what is safe, a filled "Try again" and a soft way
// home, in the app's look and the chosen theme. Without this file the framework shows its own
// white "This page couldn't load".
//
// An error boundary is a client component, so this screen is built on <PlainScreen>, which
// reads nothing from the session.

export default function AppError({ error, retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  useEffect(() => {
    const detail = error instanceof Error ? ((error as Error & { digest?: string }).digest ?? error.message) : String(error);
    console.error("[app] a page could not be shown:", detail);
  }, [error]);
  const again = retry ?? reset;
  return (
    <PlainScreen>
      <ErrorState
        headingLevel="h1"
        icon={CloudOff}
        title="That didn’t work just now."
        action={
          again ? (
            <Button kind="primary" size="main" icon={RotateCw} onClick={() => again()}>
              Try again
            </Button>
          ) : undefined
        }
        second={
          <Button size="main" href="/">
            Go home
          </Button>
        }
      >
        Something went wrong on our side, not yours. Your trips are safe and where you left them. It usually works on the second try.
      </ErrorState>
    </PlainScreen>
  );
}

"use client";

import { House } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { confirmHomeGuess } from "@/features/settings/actions";

// "Is Chicago home?" (decision 12, finding D9). A new account's home is only a guess from her
// phone's clock: a zone's city, with no coordinates and no country. The guess is never used
// as if it were known, so her own clock has no weather and her trips do not know where they
// start. She is asked once, kindly, on paper under her clocks (a sky carries no buttons):
//
//   Is Chicago home?
//   We guessed it from your phone's clock. …
//   [ Yes, it is ]  [ Change ]
//
// "Yes" looks that city up and saves it as her home, as if she had chosen it from the list.
// If it cannot be found for certain she lands on "Where's home?" with the guess typed in, to
// choose it herself. "Change" goes straight there. Once her home is known the card is gone:
// render it only while the home has no coordinates (hasCoordinates(user.home) is false).
//
//   {hasCoordinates(user.home) ? null : <HomeQuestion guess={user.home.name} />}

const HOME = "/you/home";

export function HomeQuestion({ guess, className }: { /** The guessed city: "Chicago". */ guess: string; className?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  function yes() {
    if (pending) return;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await confirmHomeGuess();
        if (!result.ok) return setProblem(result.error);
        // Not found for certain: she chooses it herself, with the guess already typed in.
        if (!result.chosen) return router.push(HOME);
        toast(`${result.name} is home.`, { mark: "tick" });
      } catch (error) {
        // Next's own signals (a redirect to sign-in when the session has ended) travel as errors: let them through.
        unstable_rethrow(error);
        setProblem("We couldn’t save that just now. Nothing changed. Try again in a moment.");
      }
    });
  }

  return (
    <div className={className}>
      <ItemCard
        icon={House}
        headingLevel="h3"
        title={`Is ${guess} home?`}
        sub="We guessed it from your phone’s clock. Your own clock, its weather and where your trips start all go by your home city."
        action={
          <div className="flex flex-wrap gap-2.5">
            <Button onClick={yes} busy={pending} busyLabel="Saving…" aria-label={`Yes, ${guess} is home`}>
              Yes, it is
            </Button>
            <Button href={HOME} aria-label="Change your home city">
              Change
            </Button>
          </div>
        }
      />
      {problem ? <Problem className="px-1">{problem}</Problem> : null}
    </div>
  );
}

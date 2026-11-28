"use client";

import { ArrowRight, BellPlus } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { Section, SectionHead } from "@/components/ui/section";
import { dismissNextStep, takeNextStep, type NextStepResult } from "./actions";
import { iconFor } from "./icons";
import type { IconName } from "./types";

// What to do next, offered right where a booking was saved: each step already filled in, with
// one button to take it and one to say it is not needed (which is remembered). They are
// suggestions, so every card is white and every button soft: nothing here takes the glow.

export type StepCard = {
  ruleKey: string;
  icon: IconName;
  /** "The Seattle Hartleys land at MCO on Sat, Dec 19 at 6:50 PM. Plan a ride for 7:20 PM." */
  sentence: string;
  /** "Plan the ride", "Remind me". */
  actionLabel: string;
  /** A reminder stays on this screen; the others open their tool. */
  stays: boolean;
};

function StepButtons({ planId, step, onDone }: { planId: string; step: StepCard; onDone: (said: string) => void }) {
  // What happened is said from inside the action: once it is done the step is no longer
  // proposed, this card is gone with it, and an effect here would never get to run.
  const [taken, take, taking] = useActionState<NextStepResult | null, FormData>(async (previous, formData) => {
    const result = await takeNextStep(previous, formData);
    if (result.ok && result.done === "reminder") onDone("It’s on your list for this trip. We’ll remind you.");
    return result;
  }, null);
  const [waved, wave, waving] = useActionState<NextStepResult | null, FormData>(async (previous, formData) => {
    const result = await dismissNextStep(previous, formData);
    if (result.ok && result.done === "dismissed") onDone("Okay. We won’t suggest that again.");
    return result;
  }, null);
  const failed = taken && !taken.ok ? taken : waved && !waved.ok ? waved : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <form action={take}>
          <input type="hidden" name="planId" value={planId} />
          <input type="hidden" name="ruleKey" value={step.ruleKey} />
          <Button type="submit" kind="soft" icon={step.stays ? BellPlus : undefined} iconEnd={step.stays ? undefined : ArrowRight} busy={taking} busyLabel="One moment…">
            {step.actionLabel}
          </Button>
        </form>
        <form action={wave}>
          <input type="hidden" name="planId" value={planId} />
          <input type="hidden" name="ruleKey" value={step.ruleKey} />
          <Button type="submit" kind="outline" busy={waving} busyLabel="One moment…" aria-label={`Not needed: ${step.sentence}`}>
            Not needed
          </Button>
        </form>
      </div>
      {failed ? (
        <p role="alert" className="text-15 text-ink">
          {failed.error}
        </p>
      ) : null}
    </div>
  );
}

export function NextSteps({ planId, steps, title = "What’s next" }: { planId: string; steps: StepCard[]; title?: string }) {
  const [said, setSaid] = useState("");
  if (steps.length === 0 && !said) return null;
  return (
    <Section gap="tight" aria-labelledby="h-next">
      <SectionHead id="h-next" title={title} />
      <div className="flex flex-col gap-2.5">
        {steps.map((step) => (
          <ItemCard key={step.ruleKey} icon={iconFor(step.icon)} title={step.sentence} action={<StepButtons planId={planId} step={step} onDone={setSaid} />} />
        ))}
      </div>
      <p role="status" className={said ? "mt-2.5 px-1 text-15 text-ink-2" : "sr-only"}>
        {said}
      </p>
    </Section>
  );
}

"use client";

import { ArrowRight, BellPlus } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { Section, SectionHead } from "@/components/ui/section";
import { dismissNextStep, takeNextStep, type NextStepResult } from "./actions";
import { iconFor } from "./icons";
import type { IconName } from "./types";

// What follows from a tool, offered on its own screen: two steps at most, each already filled
// in, with one button to take it. A step for a whole tool (the car) also has "No car needed",
// which is a real answer and is kept. They are suggestions, so every card is white and every
// button soft: nothing here takes the glow.

export type StepCard = {
  ruleKey: string;
  icon: IconName;
  /** "The Seattle Hartleys land at MCO on Sat, Dec 19 at 6:50 PM. Plan a ride for 7:20 PM." */
  sentence: string;
  /** "Plan the ride", "Remind me". */
  actionLabel: string;
  /** A reminder stays on this screen; the others open their tool. */
  stays: boolean;
  /** The words of its second button, when "not needed" is a real answer for it ("No car needed"). Left out, there is none. */
  notNeeded?: string;
};

function StepButtons({ planId, step, onDone }: { planId: string; step: StepCard; onDone: (said: string) => void }) {
  // What happened is said from inside the action: once it is done the step is no longer
  // proposed, this card is gone with it, and an effect here would never get to run.
  const [taken, take, taking] = useActionState<NextStepResult | null, FormData>(async (previous, formData) => {
    const result = await takeNextStep(previous, formData);
    // Only what is true: the app sends nothing, it shows the to-do in Heads up when its day is near.
    if (result.ok && result.done === "reminder") onDone("It’s on your list for this trip. Heads up will show it when the day is near.");
    return result;
  }, null);
  const [waved, wave, waving] = useActionState<NextStepResult | null, FormData>(async (previous, formData) => {
    const result = await dismissNextStep(previous, formData);
    if (result.ok && result.done === "dismissed") onDone("Okay. It’s off the list for this trip.");
    return result;
  }, null);
  const failed = taken && !taken.ok ? taken : waved && !waved.ok ? waved : null;
  // Two cards can carry the same button: each one's name says which it is ("Remind me: check in for UA 1722").
  const about = step.sentence.replace(/[.!?]+$/, "").replace(/^[A-Z](?=[a-z’' ])/, (first) => first.toLowerCase());
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <form action={take}>
          <input type="hidden" name="planId" value={planId} />
          <input type="hidden" name="ruleKey" value={step.ruleKey} />
          <Button type="submit" kind="soft" icon={step.stays ? BellPlus : undefined} iconEnd={step.stays ? undefined : ArrowRight} busy={taking} busyLabel="One moment…" aria-label={`${step.actionLabel}: ${about}`}>
            {step.actionLabel}
          </Button>
        </form>
        {step.notNeeded ? (
          <form action={wave}>
            <input type="hidden" name="planId" value={planId} />
            <input type="hidden" name="ruleKey" value={step.ruleKey} />
            <Button type="submit" kind="outline" busy={waving} busyLabel="One moment…" aria-label={`${step.notNeeded}: ${about}`}>
              {step.notNeeded}
            </Button>
          </form>
        ) : null}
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

"use client";

import { Check, Search, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RadioCards, Segmented } from "@/components/ui/choice-inputs";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { useToast } from "@/components/ui/toast";

// The parts of the gallery that have to be pressed to be seen.

export function SheetDemo({ openAtStart = false }: { openAtStart?: boolean }) {
  const [open, setOpen] = useState(openAtStart);
  const [answer, setAnswer] = useState<string | null>(null);
  const choose = (what: string) => () => {
    setAnswer(what);
    setOpen(false);
  };
  return (
    <>
      <Button kind="soft" onClick={() => setOpen(true)}>
        Open the sheet
      </Button>
      <p aria-live="polite" className="mt-2.5 text-15 text-ink-2">
        {answer ? `You answered: ${answer}.` : "Escape, the veil or an answer closes it. Focus comes back to this button."}
      </p>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="Welcome back from Kayak" title="Did you book it?" sub="Tell us how it went and we’ll take it from here.">
        <Answer likely icon={Check} title="Yes, I booked it" sub="Next: paste the confirmation" onClick={choose("Yes, I booked it")} />
        <Answer icon={Search} title="Still looking" sub="We’ll keep your search ready" onClick={choose("Still looking")} />
        <Answer icon={Undo2} title="Not this one" sub="Try Expedia or Turo instead" onClick={choose("Not this one")} />
      </Sheet>
    </>
  );
}

export function ToastDemo() {
  const toast = useToast();
  return (
    <Button kind="soft" onClick={() => toast("Your minivan is booked.")}>
      Say “Your minivan is booked.”
    </Button>
  );
}

export function BusyDemo() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      kind="primary"
      size="main"
      busy={busy}
      busyLabel="Opening Kayak…"
      onClick={() => {
        setBusy(true);
        setTimeout(() => setBusy(false), 2400);
      }}
    >
      Find a minivan
    </Button>
  );
}

export function ControlledChoices() {
  const [ride, setRide] = useState("pickup");
  const [trip, setTrip] = useState("round");
  const [people, setPeople] = useState(9);
  return (
    <div className="flex flex-col gap-[22px]">
      <Segmented
        label="Which way"
        name="demo-trip"
        value={trip}
        onChange={setTrip}
        options={[
          { value: "one", label: "One way" },
          { value: "round", label: "Round trip" },
        ]}
        hint={`Chosen: ${trip === "one" ? "one way" : "round trip"}.`}
      />
      <NumberStepper label="How many people" name="demo-people" min={1} max={40} value={people} onChange={setPeople} unit={["person", "people"]} hint={`${people} ${people === 1 ? "seat" : "seats"} to find.`} />
      <RadioCards
        label="How will Megan get to the house?"
        name="demo-ride"
        value={ride}
        onChange={setRide}
        options={[
          { value: "pickup", title: "We’ll pick them up", sub: "Adds a stop to travel day" },
          { value: "book", title: "Book them a car", sub: "Opens Uber or Lyft, filled in" },
          { value: "own", title: "They’ve got it" },
        ]}
      />
    </div>
  );
}

"use client";

import { Check, Search, Trash2, Undo2 } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioCards, Segmented, Switch } from "@/components/ui/choice-inputs";
import { FieldStack, TextArea, TextInput } from "@/components/ui/field";
import { NumberStepper } from "@/components/ui/number-stepper";
import { AirportField } from "@/components/ui/place-field";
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
      {/* focus="first": the likely answer does no harm, so the keyboard may start on it */}
      <Sheet open={open} onClose={() => setOpen(false)} focus="first" kicker="Welcome back from Kayak" title="Did you book it?" sub="Tell us how it went and we’ll take it from here.">
        <Answer likely icon={Check} title="Yes, I booked it" sub="Next: paste the confirmation" onClick={choose("Yes, I booked it")} />
        <Answer icon={Search} title="Still looking" sub="We’ll keep your search ready" onClick={choose("Still looking")} />
        <Answer icon={Undo2} title="Not this one" sub="Try Expedia or Turo instead" onClick={choose("Not this one")} />
      </Sheet>
    </>
  );
}

/** A question that removes something: the keyboard starts on the question, never on "Yes". */
export function DeleteSheetDemo() {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  return (
    <>
      <Button kind="soft" icon={Trash2} onClick={() => setOpen(true)}>
        Delete this plan
      </Button>
      <p aria-live="polite" className="mt-2.5 text-15 text-ink-2">
        {gone ? "The plan was deleted." : "The plan is still here. Enter twice on the button must leave it here."}
      </p>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="Christmas in Orlando copy" title="Delete this plan for good?" sub="Everything in it is removed. It cannot be undone.">
        <Answer
          likely
          icon={Check}
          title="Yes, delete it"
          sub="Everything in it is removed"
          onClick={() => {
            setGone(true);
            setOpen(false);
          }}
        />
        <Answer icon={Undo2} title="Keep it" sub="Nothing changes" onClick={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

/** A sheet with a place field in it stands tall, so the list of places has the screen under the field. */
export function PlaceSheetDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind="soft" onClick={() => setOpen(true)}>
        Change flying from
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Where are you flying from?" sub="The airport you’d rather leave from.">
        <AirportField label="Flying from" name="demo-from" placeholder="MSP" />
        <Button kind="primary" size="main" onClick={() => setOpen(false)}>
          Use this airport
        </Button>
      </Sheet>
    </>
  );
}

export function ToastDemo() {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-3">
      <Button kind="soft" onClick={() => toast("Your minivan is booked.")}>
        Say “Your minivan is booked.”
      </Button>
      <Button kind="soft" onClick={() => toast("Added to Sat Dec 19.", { mark: "tick" })}>
        Say “Added to Sat Dec 19.”
      </Button>
    </div>
  );
}

// --- where the keyboard goes (/dev/kit/focus) ---------------------------------------------------

/** The pressed button is replaced by another: the keyboard goes to the page's heading, not to nothing. */
export function GoneButtonDemo() {
  const [up, setUp] = useState(false);
  return (
    <div>
      <p className="mb-3 text-17 text-ink-2">{up ? "It’s up now." : "The page is not up yet."}</p>
      {up ? (
        <Button key="share" kind="soft" onClick={() => setUp(false)}>
          Share it
        </Button>
      ) : (
        <Button key="put" kind="primary" onClick={() => setUp(true)}>
          Put the page up
        </Button>
      )}
    </div>
  );
}

/** The pressed button is switched off while it works: when it is back, so is the keyboard, and its new words are read. */
export function WorkingButtonDemo() {
  const [state, setState] = useState<"ask" | "working" | "coming">("ask");
  return (
    <button
      type="button"
      disabled={state === "working"}
      aria-pressed={state === "coming"}
      onClick={() => {
        if (state === "coming") return setState("ask");
        setState("working");
        setTimeout(() => setState("coming"), 700);
      }}
      className="inline-flex min-h-[52px] items-center rounded-pill bg-surface-2 px-[22px] text-17 font-bold text-ink disabled:text-ink-3"
    >
      {state === "coming" ? "You’re coming" : state === "working" ? "Saving…" : "We’re coming"}
    </button>
  );
}

/** A mistake shown after a button was pressed: it is spoken, and the keyboard is put on the field. */
export function MistakeDemo() {
  const [tries, setTries] = useState(0);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<{ pasted?: string; name?: string } | null>(null);
  const [read, setRead] = useState(false);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTries(tries + 1);
        const wrong: { pasted?: string; name?: string } = {};
        if (!name.trim()) wrong.name = "Say whose booking it is.";
        if (!/[A-Z0-9]{6}/.test(text)) wrong.pasted = text.trim() ? "We couldn’t find a confirmation number in that. It’s usually six letters and numbers, like K7QX2M." : "Paste the confirmation first.";
        setError(wrong.name || wrong.pasted ? wrong : null);
        setRead(!wrong.name && !wrong.pasted);
      }}
    >
      <FieldStack>
        <TextInput label="Whose booking" name="demo-whose" value={name} onChange={(event) => setName(event.target.value)} error={error?.name} />
        <TextArea label="Confirmation" name="demo-pasted" value={text} onChange={(event) => setText(event.target.value)} error={error?.pasted} rows={3} />
      </FieldStack>
      <Button type="submit" kind="primary" className="mt-5">
        Fill in the rest
      </Button>
      <p role="status" className="mt-2.5 text-15 text-ink-2">
        {read ? "Read. Nothing was wrong." : tries > 0 ? `Tried ${tries} ${tries === 1 ? "time" : "times"}.` : ""}
      </p>
    </form>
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

/**
 * Choices a component holds, inside a form with an action. React resets a form once its action
 * has run; a held choice must come through that as it is, on screen and in the next save
 * (hand-over H-7: a radio held checked came back unchecked, and the next save went without it).
 */
export function HeldChoicesDemo() {
  const [ride, setRide] = useState("pickup");
  const [trip, setTrip] = useState("round");
  const [text, setText] = useState(false);
  const [tell, setTell] = useState(true);
  // What the form really sent, each time: the proof is in the second save.
  const [sent, save, saving] = useActionState<string[], FormData>(async (before, formData) => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    const line = ["held-ride", "held-trip", "held-text", "held-tell"].map((name) => `${name.slice(5)}=${String(formData.get(name) ?? "off")}`).join(", ");
    return [...before, line];
  }, []);
  return (
    <form action={save} className="flex flex-col gap-[22px]">
      <RadioCards
        label="How will Megan get to the house?"
        name="held-ride"
        value={ride}
        onChange={setRide}
        options={[
          { value: "pickup", title: "We’ll pick them up" },
          { value: "book", title: "Book them a car" },
          { value: "own", title: "They’ve got it" },
        ]}
      />
      <Segmented
        label="Which way"
        name="held-trip"
        value={trip}
        onChange={setTrip}
        options={[
          { value: "one", label: "One way" },
          { value: "round", label: "Round trip" },
        ]}
      />
      <Switch name="held-text" label="Text me the night before" checked={text} onChange={(event) => setText(event.target.checked)} />
      <Checkbox name="held-tell" label="Tell everyone when I leave home" checked={tell} onChange={(event) => setTell(event.target.checked)} />
      <Button type="submit" kind="primary" busy={saving} busyLabel="Saving…">
        Save the choices
      </Button>
      <p role="status" className="text-15 text-ink-2">
        {sent.length === 0 ? "Nothing saved yet. Change a choice, save, and save again: both saves must carry it." : `Save ${sent.length} sent: ${sent[sent.length - 1]}.`}
      </p>
    </form>
  );
}

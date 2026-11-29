"use client";

import { Car, CarTaxiFront, KeyRound, ThumbsUp, Trash2, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import { createContext, useActionState, useContext, useId, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, type ButtonKind, type ButtonSize } from "@/components/ui/button";
import { ChoiceRow } from "@/components/ui/rows";
import { Fields } from "@/features/booking/fields";
import type { FieldSpec, FormValues } from "@/features/booking/types";
import { keepRide, removeRide, settleRides, startCar, theyHaveIt, type RideResult } from "./actions";

// The parts of Rides that answer a press: the big choices of "Choose rides", and a form with
// its one main button (who drives and when; a ride for another moment).
//
// A flow's scaffold can only be drawn by the server, and the main button sits in the scaffold's
// pinned slot, away from the form it sends. So <RideForm> wraps the whole scaffold and keeps
// the form's state; <RideFields> and <RideSubmit>, drawn inside it, find that state.

type FormAction = (previous: RideResult | null, formData: FormData) => Promise<RideResult>;

const OFFLINE = "We couldn’t save that just now. Check your connection and try again.";

/** True for the error Next throws to move to another page: that is how a save that worked ends. */
function isRedirect(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "digest" in error && String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT"));
}

/** What a form sent, to put back after a failure. */
function typed(formData: FormData): FormValues {
  const values: FormValues = {};
  for (const name of new Set(formData.keys())) {
    if (name.startsWith("$ACTION")) continue;
    values[name] = formData.getAll(name).filter((entry): entry is string => typeof entry === "string").join(",");
  }
  return values;
}

/** An action that never leaves the screen blank: a dropped connection comes back as a sentence. */
function useRideAction(action: FormAction) {
  return useActionState<{ result: RideResult; n: number } | null, FormData>(async (previous, formData) => {
    const n = (previous?.n ?? 0) + 1;
    try {
      return { result: await action(null, formData), n };
    } catch (error) {
      if (isRedirect(error)) throw error;
      return { result: { ok: false, error: OFFLINE, values: typed(formData) }, n };
    }
  }, null);
}

// --- a form and its pinned button ------------------------------------------------------------------

type FormState = { formId: string; state: { result: RideResult; n: number } | null; formAction: (formData: FormData) => void; pending: boolean };
const FormContext = createContext<FormState | null>(null);

function useForm(): FormState {
  const form = useContext(FormContext);
  if (!form) throw new Error("This part belongs inside <RideForm>");
  return form;
}

/** Keeps one form's state for the parts inside it. Wrap the step's whole scaffold in it. */
export function RideForm({ action, children }: { action: FormAction; children: ReactNode }) {
  const formId = useId();
  const [state, formAction, pending] = useRideAction(action);
  return <FormContext value={{ formId, state, formAction, pending }}>{children}</FormContext>;
}

/**
 * The form itself, described as fields (the booking flow's own <Fields>). What was typed comes
 * back after a mistake, with a sentence under the field that has it.
 */
export function RideFields({ label, fields, values }: { /** For a screen reader: what the form is. */ label: string; fields: readonly FieldSpec[]; /** What each field starts out holding; a value no field shows is sent along unseen. */ values: FormValues }) {
  const form = useForm();
  const failed = form.state && !form.state.result.ok ? form.state.result : null;
  return (
    <form id={form.formId} action={form.formAction} aria-label={label} className="mt-[22px]" key={form.state?.n ?? 0}>
      <Fields fields={fields} values={failed?.values ? { ...values, ...failed.values } : values} errors={failed?.fieldErrors} />
      {failed && !failed.fieldErrors ? <Problem className="mt-4">{failed.error}</Problem> : null}
      {failed?.fieldErrors ? (
        <p role="alert" className="sr-only">
          {failed.error}
        </p>
      ) : null}
    </form>
  );
}

/** The form's one main button, for the scaffold's pinned slot. */
export function RideSubmit({ busyLabel, children }: { busyLabel: string; children: ReactNode }) {
  const form = useForm();
  return (
    <Button kind="primary" size="main" type="submit" form={form.formId} busy={form.pending} busyLabel={busyLabel}>
      {children}
    </Button>
  );
}

// --- the big choices -------------------------------------------------------------------------------

export type RideChoice = {
  /** "pickup" goes on to a form; the others are answers saved at once. */
  how: "pickup" | "car" | "own" | "rental" | "remove";
  title: string;
  sub: string;
  /** Where "pickup" goes. */
  href?: string;
};

const ICONS: Record<RideChoice["how"], LucideIcon> = { pickup: Car, car: CarTaxiFront, own: ThumbsUp, rental: KeyRound, remove: Trash2 };

function AnswerRow({ planId, rideKey, choice, selected }: { planId: string; rideKey: string; choice: RideChoice; selected: boolean | undefined }) {
  const action: FormAction = choice.how === "car" ? startCar : choice.how === "remove" ? removeRide : theyHaveIt;
  const [state, formAction, pending] = useRideAction(action);
  const failed = state && !state.result.ok ? state.result : null;
  return (
    <form action={formAction}>
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="ride" value={rideKey} />
      {choice.how === "own" || choice.how === "rental" ? <input type="hidden" name="how" value={choice.how} /> : null}
      <ChoiceRow
        type="submit"
        icon={ICONS[choice.how]}
        title={choice.title}
        sub={pending ? "Saving…" : choice.sub}
        selected={selected}
        aria-pressed={selected}
        aria-busy={pending || undefined}
        // A second press while the first is on its way would send the answer twice.
        onClick={(event) => {
          if (pending) event.preventDefault();
        }}
      />
      {failed ? <Problem className="mt-2 px-1">{failed.error}</Problem> : null}
    </form>
  );
}

/**
 * The big choices of one ride: "We'll pick them up", "Book them a car", "They've got it" (and
 * the rental car, when one is booked for them). With a choice already made, that one carries a
 * tick and the others an empty ring.
 */
export function RideChoices({ planId, rideKey, choices, current }: { planId: string; rideKey: string; choices: readonly RideChoice[]; /** The choice on record, when there is one. */ current: RideChoice["how"] | null }) {
  return (
    <div className="flex flex-col gap-2.5">
      {choices.map((choice) => {
        const selected = current === null ? undefined : current === choice.how;
        return choice.how === "pickup" && choice.href ? (
          <ChoiceRow key={choice.how} href={choice.href as Route} icon={ICONS.pickup} title={choice.title} sub={choice.sub} selected={selected} aria-current={selected ? "true" : undefined} />
        ) : (
          <AnswerRow key={choice.how} planId={planId} rideKey={rideKey} choice={choice} selected={selected} />
        );
      })}
    </div>
  );
}

// --- a ride nobody counts on any more ---------------------------------------------------------------

/** "Take it off" and "Keep it", for a pickup whose people said they no longer need it. */
export function OrphanAnswers({ planId, rideKey, who, first }: { planId: string; rideKey: string; /** "Paul and Renée", for the buttons' own names. */ who: string; /** True for the first such card on the screen: its "Take it off" is the filled button. */ first: boolean }) {
  const [removed, remove, removing] = useRideAction(removeRide);
  const [kept, keep, keeping] = useRideAction(keepRide);
  const failed = removed && !removed.result.ok ? removed.result : kept && !kept.result.ok ? kept.result : null;
  const ids = (
    <>
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="ride" value={rideKey} />
    </>
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <form action={remove}>
          {ids}
          <Button type="submit" kind={first ? "primary" : "soft"} icon={Trash2} busy={removing} busyLabel="Taking it off…" aria-label={`Take it off: the ride for ${who}`}>
            Take it off
          </Button>
        </form>
        <form action={keep}>
          {ids}
          <Button type="submit" kind="soft" busy={keeping} busyLabel="Saving…" aria-label={`Keep it: the ride for ${who}`}>
            Keep it
          </Button>
        </form>
      </div>
      {failed ? <Problem>{failed.error}</Problem> : null}
    </div>
  );
}

// --- nothing (more) to arrange ---------------------------------------------------------------------

/**
 * "That's everything" / "We don't need rides": the ride a new plan was waiting for is let go.
 * With `none` the trip needs no rides at all.
 */
export function SettleRidesButton({ planId, none = false, kind = "soft", size = "main", children }: { planId: string; none?: boolean; kind?: ButtonKind; size?: ButtonSize; children: ReactNode }) {
  const [state, formAction, pending] = useRideAction(settleRides);
  const failed = state && !state.result.ok ? state.result : null;
  return (
    <form action={formAction} className="flex flex-col">
      <input type="hidden" name="planId" value={planId} />
      {none ? <input type="hidden" name="none" value="1" /> : null}
      <Button kind={kind} size={size} type="submit" busy={pending} busyLabel="Saving…">
        {children}
      </Button>
      {failed ? <Problem className="mt-2">{failed.error}</Problem> : null}
    </form>
  );
}

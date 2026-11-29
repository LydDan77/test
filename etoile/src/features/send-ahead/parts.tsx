"use client";

import { Ban, Check, Mail, Search, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { createContext, useActionState, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, MoreButton, type ButtonKind, type ButtonSize } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { FieldStack, Select, TextArea, TextInput } from "@/components/ui/field";
import { ChoiceRow, WhereRow } from "@/components/ui/rows";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { Status } from "@/components/ui/status";
import { Fields } from "@/features/booking/fields";
import type { FieldSpec, FormValues } from "@/features/booking/types";
import type { ActionFailure, ActionResult } from "@/lib/action";
import { answerCarrier, lookInside, openCarrier, removeSending, whoCarries, type InsideWarning, type TrackingResult } from "./actions";
import { sendIcon, type SendIcon } from "./icons";
import type { CarrierVisit } from "./model";

// The parts of Send ahead that answer a press: a form with its one pinned button, the big
// choices saved at one tap, the carriers with the one question on coming back, the field that
// reads what is inside as it is typed, and the one that names the carrier of a tracking number.
//
// A flow's scaffold can only be drawn by the server, and the main button sits in the scaffold's
// pinned slot, away from the form it sends. So <SendForm> wraps the whole scaffold and keeps
// the form's state; <SendFields> and <SendSubmit>, drawn inside it, find that state.

type AnyResult = ActionResult<Record<string, unknown>>;
/** A form action as these parts call it: always fresh (`previous` is never read back), whatever it returns besides ok. */
type FormAction = (previous: null, formData: FormData) => Promise<AnyResult>;
type Held = { result: AnyResult; n: number } | null;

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
function useSend(action: FormAction) {
  return useActionState<Held, FormData>(async (previous, formData) => {
    const n = (previous?.n ?? 0) + 1;
    try {
      return { result: await action(null, formData), n };
    } catch (error) {
      if (isRedirect(error)) throw error;
      const failure: ActionFailure = { ok: false, error: OFFLINE, values: typed(formData) };
      return { result: failure, n };
    }
  }, null);
}

const failureOf = (state: Held): ActionFailure | null => (state && !state.result.ok ? (state.result as ActionFailure) : null);

function Hidden({ fields }: { fields: Record<string, string | undefined> }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (value === undefined ? null : <input key={name} type="hidden" name={name} value={value} />))}
    </>
  );
}

// --- a form and its pinned button ------------------------------------------------------------------

type FormState = { formId: string; state: Held; formAction: (formData: FormData) => void; pending: boolean };
const FormContext = createContext<FormState | null>(null);

function useForm(): FormState {
  const form = useContext(FormContext);
  if (!form) throw new Error("This part belongs inside <SendForm>");
  return form;
}

/** Keeps one form's state for the parts inside it. Wrap the step's whole scaffold in it. */
export function SendForm({ action, children }: { action: FormAction; children: ReactNode }) {
  const formId = useId();
  const [state, formAction, pending] = useSend(action);
  return <FormContext value={{ formId, state, formAction, pending }}>{children}</FormContext>;
}

/**
 * The form itself: what is sent unseen (which plan, which thing), fields described as data
 * (the booking flow's own <Fields>), and any field of its own (`first`, before them). What was
 * typed comes back after a mistake, with a sentence under the field that has it.
 */
export function SendFields({
  label,
  hidden,
  fields = [],
  values = {},
  first,
  children,
}: {
  /** For a screen reader: what the form is. */
  label: string;
  hidden: Record<string, string | undefined>;
  fields?: readonly FieldSpec[];
  /** What each field starts out holding. */
  values?: FormValues;
  first?: ReactNode;
  children?: ReactNode;
}) {
  const form = useForm();
  const failed = failureOf(form.state);
  // Only the fields drawn here take their values back: <Fields> would carry anything else along unseen, twice.
  const names = new Set(fields.map((field) => field.name));
  const held = Object.fromEntries(Object.entries({ ...values, ...(failed?.values ?? {}) }).filter(([name]) => names.has(name)));
  return (
    <form id={form.formId} action={form.formAction} aria-label={label} className="mt-[22px]" key={form.state?.n ?? 0}>
      <Hidden fields={hidden} />
      <FieldStack>
        {first}
        {fields.length > 0 ? <Fields fields={fields} values={held} errors={failed?.fieldErrors} /> : null}
        {children}
      </FieldStack>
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
export function SendSubmit({ busyLabel = "Saving…", children }: { busyLabel?: string; children: ReactNode }) {
  const form = useForm();
  return (
    <Button kind="primary" size="main" type="submit" form={form.formId} busy={form.pending} busyLabel={busyLabel}>
      {children}
    </Button>
  );
}

// --- what is inside, read as it is typed -----------------------------------------------------------

const CHECK_AFTER_MS = 400;

function Warnings({ warnings }: { warnings: readonly InsideWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="mt-3 flex flex-col gap-2.5">
      {warnings.map((warning) => (
        <ItemCard key={warning.title} icon={warning.blocked ? Ban : TriangleAlert} headingLevel="h3" title={warning.title} sub={`${warning.text} ${warning.instead}`} />
      ))}
    </div>
  );
}

/**
 * "What's inside": one line, and under it, as she types, what in it should not travel this way
 * (batteries, liquids, anything a carrier refuses), in plain words with what to do instead.
 * The warnings never stop her: they are said, and the save goes through.
 */
export function InsideField({ label, example, value, abroad, warnings: known }: { label: string; example: string; value: string; abroad: boolean; /** The warnings what is on record calls for. */ warnings: readonly InsideWarning[] }) {
  const form = useForm();
  const failed = failureOf(form.state);
  const [warnings, setWarnings] = useState<readonly InsideWarning[]>(known);
  const [, startCheck] = useTransition();
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  function check(text: string) {
    if (timer.current) clearTimeout(timer.current);
    const turn = ++latest.current;
    timer.current = setTimeout(() => {
      startCheck(async () => {
        try {
          const found = await lookInside({ inside: text, abroad });
          // An answer to an earlier keystroke says nothing about what is typed now.
          if (found.ok && turn === latest.current) setWarnings(found.warnings);
        } catch {
          // No connection: the save reads the contents again anyway.
        }
      });
    }, CHECK_AFTER_MS);
  }

  return (
    <div>
      <TextInput
        name="inside"
        label={label}
        optional
        placeholder={example}
        defaultValue={failed?.values?.inside ?? value}
        error={failed?.fieldErrors?.inside?.[0]}
        hint="One line is plenty."
        autoComplete="off"
        maxLength={200}
        onChange={(event) => check(event.target.value)}
      />
      {/* Announced when it changes: a warning that appears is news. */}
      <div aria-live="polite">
        <Warnings warnings={warnings} />
      </div>
    </div>
  );
}

/** The warnings of a thing on record, as its own screen shows them. */
export function InsideWarnings({ warnings }: { warnings: readonly InsideWarning[] }) {
  return <Warnings warnings={warnings} />;
}

// --- the tracking number ---------------------------------------------------------------------------

const CARRIERS: readonly { value: string; label: string }[] = [
  { value: "ups", label: "UPS" },
  { value: "fedex", label: "FedEx" },
  { value: "usps", label: "USPS" },
  { value: "dhl", label: "DHL" },
  { value: "amazon", label: "Amazon" },
  { value: "ontrac", label: "OnTrac" },
  { value: "canadapost", label: "Canada Post" },
  { value: "royalmail", label: "Royal Mail" },
];

type Seen = { carrier: string | null; sure: boolean; message: string | null };

/**
 * The tracking number, pasted. The carrier is named under the field as soon as its shape says
 * who it is; a number that looks mistyped says so, and is saved only when she says it is right.
 */
export function TrackingFields({ count, nouns, value, carrier }: { /** How many boxes: one number each. */ count: number; nouns: string; value: string; carrier: string }) {
  const form = useForm();
  const failed = failureOf(form.state);
  const canInsist = Boolean(failed && (form.state?.result as TrackingResult).canInsist);
  const [seen, setSeen] = useState<Seen | null>(null);
  // What the last save said is about what was typed then: once she types again, it has had its say.
  const [retyped, setRetyped] = useState(false);
  const [, startCheck] = useTransition();
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  function check(text: string) {
    setRetyped(true);
    if (timer.current) clearTimeout(timer.current);
    const turn = ++latest.current;
    timer.current = setTimeout(() => {
      startCheck(async () => {
        try {
          const found = await whoCarries({ tracking: text });
          if (found.ok && turn === latest.current) setSeen({ carrier: found.carrier, sure: found.sure, message: found.message });
        } catch {
          // No connection: the save recognises the carrier again anyway.
        }
      });
    }, CHECK_AFTER_MS);
  }

  const error = retyped ? undefined : failed?.fieldErrors?.tracking?.[0];
  const typedValue = failed?.values?.tracking ?? value;
  const common = { name: "tracking", defaultValue: typedValue, error, autoComplete: "off", autoCapitalize: "characters", spellCheck: false } as const;
  return (
    <>
      <div>
        {count > 1 ? (
          <TextArea {...common} label="Tracking numbers" hint={`One on each line, for your ${count} ${nouns}.`} rows={count + 1} placeholder="1Z999AA10123456784" onChange={(event) => check(event.target.value)} />
        ) : (
          <TextInput {...common} label="Tracking number" placeholder="1Z999AA10123456784" onChange={(event) => check(event.target.value)} />
        )}
        {/* The carrier, named as soon as the number's shape says who it is. */}
        <div role="status" className="mt-2.5 empty:hidden">
          {!error && seen?.carrier && seen.sure ? <Status kind="done">That’s a {seen.carrier} number.</Status> : null}
          {!error && seen && !seen.sure && seen.message ? <Status kind="wait">{seen.message}</Status> : null}
        </div>
        {canInsist && !retyped ? (
          <Button type="submit" form={form.formId} name="anyway" value="1" className="mt-3">
            Save it as it is
          </Button>
        ) : null}
      </div>
      <Select name="carrier" label="Who’s carrying it?" optional placeholder="Work it out from the number" options={CARRIERS} defaultValue={failed?.values?.carrier ?? carrier} error={failed?.fieldErrors?.carrier?.[0]} />
    </>
  );
}

// --- one tap ---------------------------------------------------------------------------------------

/**
 * One of a few big choices, saved at one tap ("A UPS counter", "UPS 2nd Day Air", "On its
 * way"). With `selected` set, the one on record carries a tick and the others an empty ring.
 */
export function TapChoice({
  action,
  fields,
  icon,
  title,
  sub,
  selected,
}: {
  action: FormAction;
  /** What the tap sends: which plan, which thing, which answer. */
  fields: Record<string, string | undefined>;
  icon: SendIcon;
  title: string;
  sub?: string;
  selected?: boolean;
}) {
  const [state, formAction, pending] = useSend(action);
  const failed = failureOf(state);
  return (
    <form action={formAction}>
      <Hidden fields={fields} />
      <ChoiceRow
        type="submit"
        icon={sendIcon(icon)}
        title={title}
        sub={pending ? "Saving…" : sub}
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

/** A button that does one thing at one tap ("They said yes", "It arrived", "Plan the way home"). */
export function TapButton({
  action,
  fields,
  kind = "soft",
  size = "mid",
  icon,
  busyLabel = "Saving…",
  className,
  children,
}: {
  action: FormAction;
  fields: Record<string, string | undefined>;
  kind?: ButtonKind;
  size?: ButtonSize;
  icon?: SendIcon;
  busyLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useSend(action);
  const failed = failureOf(state);
  return (
    <form action={formAction} className={className ?? (size === "main" ? "flex flex-col" : "flex max-w-full flex-col items-start")}>
      <Hidden fields={fields} />
      <Button kind={kind} size={size} type="submit" icon={icon ? sendIcon(icon) : undefined} busy={pending} busyLabel={busyLabel}>
        {children}
      </Button>
      {failed ? <Problem>{failed.error}</Problem> : null}
    </form>
  );
}

// --- the carriers, and the one question on coming back ---------------------------------------------

export type CarrierRow = { provider: string; name: string; line: string; url: string };

const HOW_MANY_CARRIERS = 3;

const never = () => () => {};
/** False on the server and until this page's scripts have taken the HTML over; true from then on. */
function useAlive(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

function listOr(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/**
 * Who to send it with: each carrier a row that opens their own site in a new tab. The same tap
 * puts the visit on record, so the one question ("Did you book it?") is still waiting if she
 * closes this tab and comes back tomorrow. It is asked once: every answer is saved before the
 * sheet closes.
 */
export function CarrierRows({
  planId,
  box,
  carriers,
  asking,
  lookedAt,
  trackHref,
}: {
  planId: string;
  box: string;
  carriers: readonly CarrierRow[];
  /** A visit she has not answered about yet (from the database: it survives the tab). */
  asking: CarrierVisit | null;
  /** Where she last said she was still looking. */
  lookedAt: CarrierVisit | null;
  /** Where "Yes, I booked it" goes: the tracking number. */
  trackHref: string;
}) {
  const router = useRouter();
  // A row is a plain link until this is alive, and a tap on a plain link would open the carrier
  // with nothing to put the visit on record. For that instant the rows do not take taps.
  const alive = useAlive();
  const [all, setAll] = useState(false);
  const [made, setMade] = useState<CarrierVisit | null>(null);
  const [answered, setAnswered] = useState<string[]>([]);
  const [kept, setKept] = useState<CarrierVisit | null>(null);
  const visit = [made, asking].find((candidate): candidate is CarrierVisit => candidate !== null && !answered.includes(candidate.handoffId)) ?? null;
  // A visit waiting from before (she closed the tab, and is back): ask straight away.
  const [question, setQuestion] = useState(asking !== null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [answering, startAnswer] = useTransition();
  const [, startOpen] = useTransition();
  const away = useRef<"no" | "going" | "gone">("no");

  useEffect(() => {
    // She is "gone" once this tab loses the screen or the focus after a carrier was opened, and
    // back when it has them again. Then the one question.
    const leave = () => {
      if (away.current === "going") away.current = "gone";
    };
    const back = () => {
      if (away.current !== "gone" || document.visibilityState !== "visible") return;
      away.current = "no";
      setQuestion(true);
    };
    const seen = () => (document.visibilityState === "hidden" ? leave() : back());
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    window.addEventListener("pageshow", back);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      window.removeEventListener("pageshow", back);
    };
  }, []);

  function goTo(carrier: CarrierRow) {
    // The link opens by itself (a real link, a new tab). This only puts the visit on record.
    away.current = "going";
    setTrouble(null);
    setMade({ handoffId: "", provider: carrier.provider, name: carrier.name });
    startOpen(async () => {
      try {
        const result = await openCarrier({ planId, box, provider: carrier.provider });
        if (result.ok) setMade(result.visit);
      } catch {
        // No connection: the answer records the visit again before it is saved.
      }
    });
  }

  function answer(outcome: "booked" | "still_looking" | "not_this_one") {
    if (!visit || answering) return;
    setTrouble(null);
    startAnswer(async () => {
      try {
        // A visit made a moment ago may not have its id back yet: wait for the record first.
        let handoffId = visit.handoffId;
        if (!handoffId) {
          const opened = await openCarrier({ planId, box, provider: visit.provider });
          if (!opened.ok) {
            setTrouble("We couldn’t save your answer just now. Try again.");
            return;
          }
          handoffId = opened.visit.handoffId;
        }
        const result = await answerCarrier({ planId, handoffId, outcome });
        if (!result.ok) {
          setTrouble("We couldn’t save your answer just now. Try again.");
          return;
        }
        setAnswered((ids) => [...ids, handoffId]);
        setMade(null);
        setQuestion(false);
        if (outcome === "booked") router.push(trackHref as Route);
        else if (outcome === "still_looking") setKept({ ...visit, handoffId });
        else setKept(null);
      } catch {
        setTrouble("We couldn’t save your answer just now. Check your connection and try again.");
      }
    });
  }

  const stillOn = kept ?? (visit ? null : lookedAt);
  const others = carriers.filter((carrier) => carrier.provider !== visit?.provider).map((carrier) => carrier.name);
  const shown = all ? carriers : carriers.slice(0, HOW_MANY_CARRIERS);

  return (
    <>
      {stillOn ? (
        <Status kind="going" className="mb-2.5">
          Still looking. You last looked on {stillOn.name}.
        </Status>
      ) : null}
      <div className={alive ? "flex flex-col gap-2.5" : "pointer-events-none flex flex-col gap-2.5"}>
        {shown.map((carrier) => (
          <WhereRow key={carrier.provider} href={carrier.url} external name={carrier.name} sub={carrier.line} aria-label={`${carrier.name}: ${carrier.line} Opens in a new tab.`} onClick={() => goTo(carrier)} />
        ))}
        {!all && carriers.length > HOW_MANY_CARRIERS ? <MoreButton onClick={() => setAll(true)}>More ways to send it</MoreButton> : null}
      </div>

      <Sheet open={question && visit !== null} onClose={() => setQuestion(false)} focus="first" kicker={visit ? `Welcome back from ${visit.name}` : undefined} title="Did you book it?" sub="Tell us how it went and we’ll take it from here.">
        <Answer likely icon={Check} title="Yes, I booked it" sub="Next: add the tracking number" aria-disabled={answering || undefined} onClick={() => answer("booked")} />
        <Answer icon={Search} title="Still looking" sub="We’ll keep everything ready" aria-disabled={answering || undefined} onClick={() => answer("still_looking")} />
        <Answer icon={Undo2} title="Not this one" sub={others.length > 0 ? `Try ${listOr(others.slice(0, 2))} instead` : "Back to the label"} aria-disabled={answering || undefined} onClick={() => answer("not_this_one")} />
        {trouble ? (
          <p role="alert" className="text-15 text-ink">
            {trouble}
          </p>
        ) : null}
      </Sheet>
    </>
  );
}

// --- small things ----------------------------------------------------------------------------------

/** Opens her own mail app with the note already written. The app sends nothing itself. */
export function MailButton({ href, children }: { /** A mailto: address, with the subject and the note. */ href: string; children: ReactNode }) {
  return (
    <Button
      kind="soft"
      icon={Mail}
      onClick={() => {
        if (href.startsWith("mailto:")) window.location.href = href;
      }}
    >
      {children}
    </Button>
  );
}

/** "Not sending this after all": asked once more in a sheet, because it cannot be taken back. */
export function RemoveButton({ planId, box, what }: { planId: string; box: string; /** "the box", "the 2 bags". */ what: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useSend(removeSending);
  const failed = failureOf(state);
  return (
    <>
      <Button kind="soft" size="main" icon={Trash2} onClick={() => setOpen(true)}>
        Not sending this after all
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Take it off the trip?" sub={`We’ll forget ${what}, its dates and its tracking. Nothing is cancelled with a carrier: that part is yours.`}>
        <form action={formAction} className="contents">
          <Hidden fields={{ planId, box }} />
          <Answer likely type="submit" icon={Trash2} title="Yes, take it off" sub={pending ? "Taking it off…" : "It leaves the trip for good"} aria-busy={pending || undefined} />
        </form>
        <Answer icon={Undo2} title="Keep it" sub="Nothing changes" onClick={() => setOpen(false)} />
        {failed ? (
          <p role="alert" className="text-15 text-ink">
            {failed.error}
          </p>
        ) : null}
      </Sheet>
    </>
  );
}

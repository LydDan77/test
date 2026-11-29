"use client";

import { ClipboardPaste, Info, Keyboard, RotateCw } from "lucide-react";
import { createContext, useActionState, useContext, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FieldStack, TextArea } from "@/components/ui/field";
import { ItemCard } from "@/components/ui/card";
import { LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { readConfirmation, saveBooking, type ReadConfirmationResult, type SaveResult } from "./actions";
import { Fields } from "./fields";
import type { FieldSpec, FormSpec, FormValues } from "./types";

// "Save it" (states.png, first two phones): paste the confirmation and the app reads it and
// fills in what it found for her to check; anything it was unsure of says "Check this". She
// can type instead. A mistake is a sentence under its field. If the save itself fails, the
// screen says so, holds everything she entered, and offers to try again.
//
// The step has four faces (paste, check what was found, type it in, the save failed), each a
// whole <FlowScaffold> with its own question. A scaffold can only be drawn by the server, so
// the server draws all four and hands them to <SaveFlow> as slots; this file keeps the state,
// shows the face that matches it, and provides the parts inside them that need that state
// (the form, the buttons). See SaveScreen in ./tool-screen.tsx.

export type SaveFlowProps = {
  planId: string;
  kind: string;
  /** "b-<id>", "p-<key>" or "new"; empty when `bookingId` names a booking already on record. */
  target: string;
  bookingId: string | null;
  /** The visit to a seller this answer came from. */
  handoffId: string | null;
  form: FormSpec;
  /** Start on the form rather than on the paste field. */
  startTyping: boolean;
  /** The four faces, each a whole scaffold drawn by the server. */
  paste: ReactNode;
  found: ReactNode;
  typed: ReactNode;
  failure: ReactNode;
};

type Numbered<T> = { result: T; n: number } | null;

// --- kept for the session ----------------------------------------------------------------------------
// What a pasted confirmation gave and what she has corrected since are kept in this tab until
// the booking is saved, so a reload (or Back, then Forward) brings the form back as she left
// it (findings F25, T33). It never leaves the browser, and it is thrown away the moment the
// booking is saved or she starts over.

type Kept = { face: "found" | "typed"; values: FormValues; unsure: string[]; notes: string[] };

const keptKey = (planId: string, kind: string, target: string, bookingId: string | null) => `etoile:save:${planId}:${kind}:${bookingId ?? target}`;

/** What this tab holds under a key, as it was written: null on the server and until the page's scripts arrive. */
function rawKept(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

const never = () => () => {};

function parseKept(raw: string | null): Kept | null {
  try {
    const kept = raw ? (JSON.parse(raw) as Partial<Kept>) : null;
    if (!kept || (kept.face !== "found" && kept.face !== "typed") || typeof kept.values !== "object" || kept.values === null) return null;
    return { face: kept.face, values: kept.values as FormValues, unsure: Array.isArray(kept.unsure) ? kept.unsure : [], notes: Array.isArray(kept.notes) ? kept.notes : [] };
  } catch {
    return null;
  }
}

function writeKept(key: string, kept: Kept | null): void {
  try {
    if (kept) window.sessionStorage.setItem(key, JSON.stringify(kept));
    else window.sessionStorage.removeItem(key);
  } catch {
    // A browser that keeps nothing (private mode, storage full) simply does not bring the form back.
  }
}

type Flow = {
  ids: ReactNode;
  formId: string;
  form: FormSpec;
  editing: boolean;
  /** What the pasted confirmation gave, or what was brought back from before a reload. */
  found: Kept | null;
  /** Called as she types: what the form holds now is kept for the session. */
  keep: (values: FormValues) => void;
  read: Numbered<ReadConfirmationResult>;
  readAction: (formData: FormData) => void;
  reading: boolean;
  saved: Numbered<SaveResult>;
  saveAction: (formData: FormData) => void;
  saving: boolean;
  typeInstead: () => void;
  startOver: () => void;
  putAside: () => void;
};

const FlowContext = createContext<Flow | null>(null);

function useFlow(): Flow {
  const flow = useContext(FlowContext);
  if (!flow) throw new Error("This part belongs inside <SaveFlow>");
  return flow;
}

const TROUBLE = "We couldn’t read that just now. Check your connection and try again.";
const NOT_VALUES = ["planId", "kind", "target", "booking", "handoff"];

function typedValues(formData: FormData): FormValues {
  const typed: FormValues = {};
  for (const name of new Set(formData.keys())) {
    if (NOT_VALUES.includes(name) || name.startsWith("$ACTION")) continue;
    typed[name] = formData.getAll(name).filter((entry): entry is string => typeof entry === "string").join(",");
  }
  return typed;
}

function Flowing({ planId, kind, target, bookingId, handoffId, form, startTyping, paste, found: foundFace, typed, failure, onStartOver }: SaveFlowProps & { onStartOver: () => void }) {
  const formId = useId();
  const [typing, setTyping] = useState(startTyping);
  // A failure she has looked at and gone back from.
  const [aside, setAside] = useState(0);
  const storeKey = keptKey(planId, kind, target, bookingId);
  // Brought back after a reload: read once the page's scripts arrive (the server knows nothing of it).
  const raw = useSyncExternalStore(
    never,
    () => rawKept(storeKey),
    () => null,
  );
  const restored = useMemo(() => parseKept(raw), [raw]);

  const [read, readAction, reading] = useActionState<Numbered<ReadConfirmationResult>, FormData>(async (previous, formData) => {
    const n = (previous?.n ?? 0) + 1;
    try {
      const result = await readConfirmation(null, formData);
      if (result.ok) writeKept(storeKey, { face: "found", values: result.values, unsure: result.unsure, notes: result.notes });
      return { result, n };
    } catch {
      return { result: { ok: false, error: TROUBLE, fieldErrors: { text: [TROUBLE] }, values: { text: String(formData.get("text") ?? "") } }, n };
    }
  }, null);
  const [saved, saveAction, saving] = useActionState<Numbered<SaveResult>, FormData>(async (previous, formData) => {
    const n = (previous?.n ?? 0) + 1;
    const values = typedValues(formData);
    try {
      return { result: await saveBooking(null, formData), n };
    } catch (error) {
      // A redirect is how a save that worked ends: let it through, and keep nothing of the form.
      if (error && typeof error === "object" && "digest" in error && String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) {
        writeKept(storeKey, null);
        throw error;
      }
      return { result: { ok: false, error: "We couldn’t save your booking just now.", values }, n };
    }
  }, null);

  const justRead = read?.result.ok ? read.result : null;
  // The newest reading wins; with none in this visit, what was kept from before the reload.
  const found: Kept | null = justRead ? { face: "found", values: justRead.values, unsure: justRead.unsure, notes: justRead.notes } : restored;
  const wasRead = found?.face === "found";
  const saveFailed = saved && !saved.result.ok ? saved.result : null;
  const brokeDown = saveFailed !== null && !saveFailed.fieldErrors && saved !== null && saved.n !== aside;

  const flow: Flow = {
    ids: (
      <>
        <input type="hidden" name="planId" value={planId} />
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="target" value={target} />
        {bookingId ? <input type="hidden" name="booking" value={bookingId} /> : null}
        {handoffId ? <input type="hidden" name="handoff" value={handoffId} /> : null}
      </>
    ),
    formId,
    form,
    editing: bookingId !== null,
    found,
    keep: (values) => writeKept(storeKey, { face: found?.face === "found" ? "found" : "typed", values, unsure: found?.unsure ?? [], notes: found?.notes ?? [] }),
    read,
    readAction,
    reading,
    saved,
    saveAction,
    saving,
    typeInstead: () => setTyping(true),
    startOver: () => {
      writeKept(storeKey, null);
      onStartOver();
    },
    putAside: () => setAside(saved?.n ?? 0),
  };

  const face = brokeDown ? failure : wasRead ? foundFace : typing || saveFailed !== null || found?.face === "typed" ? typed : paste;
  return <FlowContext value={flow}>{face}</FlowContext>;
}

/** The save step: keeps what was pasted, read and typed, and shows the face that matches. */
export function SaveFlow(props: SaveFlowProps) {
  // Starting over (pasting a different confirmation) is a fresh flow: nothing read is kept.
  const [round, setRound] = useState(0);
  return <Flowing key={round} {...props} startTyping={round === 0 ? props.startTyping : false} onStartOver={() => setRound((now) => now + 1)} />;
}

// --- the parts inside the faces --------------------------------------------------------------------

/** The paste field. */
export function SavePaste() {
  const flow = useFlow();
  const failed = flow.read && !flow.read.result.ok ? flow.read.result : null;
  return (
    <>
      <form id={flow.formId} action={flow.readAction} className="mt-[22px]" key={`read-${flow.read?.n ?? 0}`} aria-label="Paste your confirmation">
        {flow.ids}
        <FieldStack>
          <TextArea
            label="Confirmation"
            name="text"
            rows={6}
            defaultValue={failed?.values?.text}
            placeholder="Thanks for booking with us! Your confirmation number is K7QX2M…"
            hint="The whole email or text is fine. Just the confirmation number works too."
            error={failed?.fieldErrors?.text?.[0] ?? (failed && !failed.fieldErrors ? failed.error : undefined)}
          />
        </FieldStack>
      </form>
      <div className="mt-5 flex">
        <Button kind="soft" icon={Keyboard} onClick={flow.typeInstead}>
          Type it in instead
        </Button>
      </div>
    </>
  );
}

/** The one main button of the paste face. */
export function SavePasteButton() {
  const flow = useFlow();
  return (
    <Button kind="primary" size="main" type="submit" form={flow.formId} busy={flow.reading} busyLabel="Reading it…">
      Fill in the rest
    </Button>
  );
}

/** The form to check and save: what was found (or what the search knows), every field hers to fix. */
export function SaveCheck({ noPaste = false }: { /** True where there is no confirmation to paste instead (a stay with family). */ noPaste?: boolean }) {
  const flow = useFlow();
  const found = flow.found;
  const failed = flow.saved && !flow.saved.result.ok ? flow.saved.result : null;
  const mistakes = failed?.fieldErrors;
  const values = failed?.values ?? found?.values ?? flow.form.values;
  const notes = failed ? [] : (found?.notes ?? []);
  const general = mistakes?.form?.[0];
  return (
    <>
      {notes.length > 0 ? (
        <Section gap="tight" aria-label="What we couldn’t find">
          <ItemCard icon={Info} headingLevel="h2" title={notes.length === 1 ? "One thing to look at" : "A few things to look at"} sub={notes.slice(0, 5).join(" ")} />
        </Section>
      ) : null}
      <form
        id={flow.formId}
        action={flow.saveAction}
        className="mt-[22px]"
        // Drawn again when what it starts from changes: a failed save, or the form brought back after a reload.
        key={`save-${flow.saved?.n ?? 0}-${found ? "kept" : "new"}`}
        aria-label={flow.editing ? "Change this booking" : "Save the booking"}
        onChange={(event) => flow.keep(typedValues(new FormData(event.currentTarget)))}
      >
        {flow.ids}
        <Fields fields={flow.form.fields} values={values} errors={mistakes} unsure={failed ? [] : (found?.unsure ?? [])} />
        {general ? (
          <p role="alert" className="mt-4 text-15 text-ink">
            {general}
          </p>
        ) : mistakes ? (
          <p role="alert" className="sr-only">
            {failed?.error}
          </p>
        ) : null}
      </form>
      {flow.editing || noPaste ? null : (
        <div className="mt-5 flex">
          <Button kind="soft" icon={ClipboardPaste} onClick={flow.startOver}>
            {found?.face === "found" ? "Paste a different one" : "Paste the confirmation instead"}
          </Button>
        </div>
      )}
    </>
  );
}

/** The one main button of the two checking faces. */
export function SaveButton({ label }: { /** Instead of "Save the booking", where nothing was booked (a stay with family). */ label?: string }) {
  const flow = useFlow();
  return (
    <Button kind="primary" size="main" type="submit" form={flow.formId} busy={flow.saving} busyLabel="Saving…">
      {flow.editing ? "Save the changes" : (label ?? "Save the booking")}
    </Button>
  );
}

/** What a field holds, said plainly, for "What we're holding for you". */
function said(field: Exclude<FieldSpec, { type: "repeat" }>, value: string): string | null {
  if (!value) return null;
  switch (field.type) {
    case "check":
      return value === "on" ? "Yes" : null;
    case "people": {
      const ids = value.split(",");
      const names = field.people.filter((person) => ids.includes(person.id)).map((person) => person.name.split(/\s+/)[0]);
      return names.length > 0 ? names.join(", ") : null;
    }
    case "select":
    case "segmented":
      return field.options.find((option) => option.value === value)?.label ?? value;
    case "choice":
      return field.options.find((option) => option.value === value)?.title ?? value;
    case "airport":
    case "place":
      try {
        const place = JSON.parse(value) as { name?: string; iata?: string };
        return place.iata ? `${place.name ?? place.iata} (${place.iata})` : (place.name ?? null);
      } catch {
        return null;
      }
    case "date": {
      // "Mon Dec 21" (no comma): a calendar date has no zone, so it is read at noon UTC and written in UTC.
      const at = new Date(`${value}T12:00:00Z`);
      return Number.isNaN(at.getTime()) ? value : at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).replace(",", "");
    }
    case "time": {
      const match = /^(\d{2}):(\d{2})$/.exec(value);
      if (!match) return value;
      const hour = Number(match[1]);
      return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;
    }
    default:
      return value;
  }
}

function heldRows(fields: readonly FieldSpec[], values: FormValues): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  for (const field of fields) {
    if (field.type === "repeat") {
      const count = Number(values[`${field.name}.count`]) || 0;
      for (let index = 0; index < count; index += 1) {
        const parts = field.fields
          .map((inner) => (inner.type === "repeat" ? null : said(inner, values[`${field.name}.${index}.${inner.name}`] ?? "")))
          .filter((part): part is string => Boolean(part));
        if (parts.length > 0) rows.push({ label: `${field.itemLabel} ${index + 1}`, value: parts.join(" · ") });
      }
      continue;
    }
    const value = said(field, values[field.name] ?? "");
    if (value) rows.push({ label: field.label, value });
  }
  return rows;
}

/** The failure face's body: a filled "Try again", a soft way back, then what is being held. */
export function SaveFailure() {
  const flow = useFlow();
  const values = flow.saved && !flow.saved.result.ok ? (flow.saved.result.values ?? {}) : {};
  const held = heldRows(flow.form.fields, values);
  return (
    <>
      <form action={flow.saveAction} className="mt-5 flex flex-col gap-2.5" aria-label="Try again">
        {flow.ids}
        {Object.entries(values).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <Button kind="primary" size="main" type="submit" icon={RotateCw} busy={flow.saving} busyLabel="Saving…">
          Try again
        </Button>
        <Button kind="soft" size="main" onClick={flow.putAside}>
          Go back and check it
        </Button>
      </form>
      {held.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-holding">
          <SectionHead id="h-holding" title="What we’re holding for you" />
          <LookList>
            {held.map((row) => (
              <LookRow key={row.label} icon={Info} label={row.label} value={row.value} />
            ))}
          </LookList>
        </Section>
      ) : null}
    </>
  );
}

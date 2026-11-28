"use client";

import { useActionState, useState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, ChangeButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice-inputs";
import { FieldStack, TextArea, TextInput } from "@/components/ui/field";
import { PlaceField } from "@/components/ui/place-field";
import { Sheet } from "@/components/ui/sheet";
import type { ActionResult } from "@/lib/action";
import type { PlaceRef } from "@/lib/domain";

// "Change", beside something the app already knows: the pill opens a sheet with one small form
// (three fields at most), and saving closes it. The fields are described as plain data, so a
// server component can say what to ask without any client code of its own.
//
//   <FactChange what="Ruth’s phone and email" title="How do you reach Ruth?" action={updatePerson}
//     hidden={{ planId, personId, field: "contact" }}
//     fields={[{ kind: "tel", name: "phone", label: "Phone", optional: true, value: person.phone ?? "" }, …]} />

export type FactField =
  | { kind: "text" | "tel" | "email" | "number"; name: string; label: string; optional?: boolean; hint?: string; placeholder?: string; value?: string; autoComplete?: string }
  | { kind: "textarea"; name: string; label: string; optional?: boolean; hint?: string; placeholder?: string; value?: string; rows?: number }
  | { kind: "choice"; name: string; label: string; hint?: string; options: { value: string; label: string }[]; value: string }
  | { kind: "place"; name: string; label: string; optional?: boolean; hint?: string; placeholder?: string; place?: PlaceRef | null };

/** Any of this feature's form actions. (The first argument is the previous result, which none of them read.) */
type FormAction = (prev: never, formData: FormData) => Promise<ActionResult<object>>;

type Props = {
  /** What is being changed, for a screen reader: "Ruth’s phone and email". */
  what: string;
  /** The question the sheet asks. */
  title: string;
  /** One sentence under it. */
  sub?: string;
  action: FormAction;
  /** Sent with the form: the plan, the person or household, and which fact this is. */
  hidden: Record<string, string>;
  fields: FactField[];
  /** The words on the button that saves. */
  save?: string;
  /** "change": the Change pill. "button": a soft button with these words. */
  trigger?: "change" | "button";
  triggerLabel?: string;
};

export function FactChange(props: Props) {
  const [open, setOpen] = useState(false);
  // A new form each time the sheet opens: a mistake from last time is not shown again.
  const [opens, setOpens] = useState(0);
  const show = () => {
    setOpens((count) => count + 1);
    setOpen(true);
  };
  return (
    <>
      {props.trigger === "button" ? (
        <Button onClick={show} block>
          {props.triggerLabel ?? "Change"}
        </Button>
      ) : (
        <ChangeButton what={props.what} onClick={show}>
          {props.triggerLabel}
        </ChangeButton>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title={props.title} sub={props.sub}>
        {open ? <FactForm key={opens} {...props} onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}

function FactForm({ action, hidden, fields, save = "Save it", onDone }: Props & { onDone: () => void }) {
  const [state, formAction, pending] = useActionState(async (_prev: ActionResult<object> | null, formData: FormData) => {
    const result = await action(null as never, formData);
    if (result.ok) onDone();
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  const errorOf = (name: string) => failed?.fieldErrors?.[name]?.[0];
  const typed = (name: string, fallback: string | undefined) => failed?.values?.[name] ?? fallback ?? "";
  const named = failed ? fields.some((field) => errorOf(field.name)) : false;

  return (
    <form action={formAction} className="flex flex-col">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} readOnly />
      ))}
      <FieldStack>
        {fields.map((field) => {
          switch (field.kind) {
            case "textarea":
              return <TextArea key={field.name} name={field.name} label={field.label} optional={field.optional} hint={field.hint} placeholder={field.placeholder} rows={field.rows ?? 4} defaultValue={typed(field.name, field.value)} error={errorOf(field.name)} />;
            case "choice":
              return <Segmented key={field.name} name={field.name} label={field.label} hint={field.hint} options={field.options} defaultValue={typed(field.name, field.value)} error={errorOf(field.name)} />;
            case "place":
              return <PlaceField key={field.name} name={field.name} label={field.label} optional={field.optional} hint={field.hint} placeholder={field.placeholder} defaultValue={field.place ?? null} error={errorOf(field.name)} />;
            default:
              return (
                <TextInput
                  key={field.name}
                  name={field.name}
                  type={field.kind === "number" ? "text" : field.kind}
                  inputMode={field.kind === "number" ? "numeric" : undefined}
                  label={field.label}
                  optional={field.optional}
                  hint={field.hint}
                  placeholder={field.placeholder}
                  autoComplete={field.autoComplete ?? "off"}
                  defaultValue={typed(field.name, field.value)}
                  error={errorOf(field.name)}
                />
              );
          }
        })}
      </FieldStack>
      {failed && !named ? <Problem className="mt-4">{failed.error}</Problem> : null}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Saving…" className="mt-6">
        {save}
      </Button>
      <Button size="main" onClick={onDone} className="mt-2.5">
        Leave it as it is
      </Button>
    </form>
  );
}

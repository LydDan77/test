"use client";

import { Plane } from "lucide-react";
import { createContext, useActionState, useContext, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice-inputs";
import { ChoiceRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { answerAsk, type ChangeResult } from "./actions";
import { Fields } from "./fields";
import type { AskSpec } from "./types";

// The one thing a tool asks before its search can be shown (Flights: "Which airport are you
// flying from?"): the field on the page, the likely answers as one tap each, and one main
// button. Nothing here is a sheet, and nothing else on the screen can be pressed by mistake.
//
// The screen is a <FlowScaffold>, which only the server can draw, so the server draws it and
// hands it to <AskFlow> as children; this file keeps the form's state and gives the scaffold
// the two parts that need it: <AskFields> in its body and <AskButton> as its pinned button.

type Asking = {
  ids: ReactNode;
  formId: string;
  ask: AskSpec;
  state: ChangeResult | null;
  formAction: (formData: FormData) => void;
  pending: boolean;
  remember: boolean;
  setRemember: (on: boolean) => void;
};

const AskContext = createContext<Asking | null>(null);

function useAsk(): Asking {
  const asking = useContext(AskContext);
  if (!asking) throw new Error("This part belongs inside <AskFlow>");
  return asking;
}

export function AskFlow({ planId, kind, target, ask, children }: { planId: string; kind: string; target: string; ask: AskSpec; children: ReactNode }) {
  const formId = useId();
  const [state, formAction, pending] = useActionState<ChangeResult | null, FormData>(answerAsk, null);
  const [remember, setRemember] = useState(true);
  const ids = (
    <>
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="target" value={target} />
      <input type="hidden" name="row" value={ask.rowKey} />
    </>
  );
  return <AskContext value={{ ids, formId, ask, state, formAction, pending, remember, setRemember }}>{children}</AskContext>;
}

/** The answers to take with one tap, then the field for any other answer. */
export function AskFields() {
  const { ids, formId, ask, state, formAction, pending, remember, setRemember } = useAsk();
  const failed = state && !state.ok ? state : null;
  // What she typed comes back after a mistake. The tick box is this component's own: it is not
  // carried along a second time as a hidden value.
  const { remember: _sent, ...typed } = failed?.values ?? {};
  void _sent;
  const values = failed?.values ? { ...ask.values, ...typed } : ask.values;
  const keep = ask.remember && remember ? <input type="hidden" name="remember" value="on" /> : null;
  return (
    <>
      {ask.suggestions.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-offered">
          <SectionHead id="h-offered" title={ask.suggestionsTitle ?? "The likely ones"} />
          <div className="flex flex-col gap-2.5">
            {ask.suggestions.map((suggestion) => (
              <form key={suggestion.key} action={formAction}>
                {ids}
                {Object.entries(suggestion.values).map(([name, value]) => (
                  <input key={name} type="hidden" name={name} value={value} />
                ))}
                {keep}
                <ChoiceRow type="submit" icon={Plane} title={suggestion.title} sub={suggestion.sub} aria-disabled={pending || undefined} />
              </form>
            ))}
          </div>
        </Section>
      ) : null}
      <form id={formId} action={formAction} className="mt-7 flex flex-col gap-[22px]" key={failed ? JSON.stringify(failed.values ?? {}) : "first"} aria-label={ask.title}>
        {ids}
        <Fields fields={ask.fields} values={values} errors={failed?.fieldErrors} />
        {ask.remember ? <Checkbox name="remember" value="on" label={ask.remember.label} sub={ask.remember.sub} checked={remember} onChange={(event) => setRemember(event.currentTarget.checked)} /> : null}
        {failed && !failed.fieldErrors ? (
          <p role="alert" className="text-15 text-ink">
            {failed.error}
          </p>
        ) : null}
      </form>
    </>
  );
}

/** The step's one main button. */
export function AskButton() {
  const { formId, ask, pending } = useAsk();
  return (
    <Button kind="primary" size="main" type="submit" form={formId} busy={pending} busyLabel="Saving…">
      {ask.button}
    </Button>
  );
}

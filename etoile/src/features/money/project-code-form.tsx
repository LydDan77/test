"use client";

import { useActionState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { FieldStack, TextInput } from "@/components/ui/field";
import { setProjectCode, type ProjectCodeResult } from "./actions";

// The one field of "What's the project code?". On success the action sends the browser back to
// Money, so only a refusal comes back: the sentence appears under the field and what was typed
// stays typed.

export function ProjectCodeForm({ planId, code }: { planId: string; /** The code so far; empty while there is none. */ code: string }) {
  const [state, formAction, pending] = useActionState<ProjectCodeResult | null, FormData>(setProjectCode, null);
  const failed = state && !state.ok ? state : null;
  const mistake = failed?.fieldErrors?.projectCode?.[0];
  return (
    <form action={formAction} noValidate className="mt-6 flex flex-col">
      <input type="hidden" name="planId" value={planId} readOnly />
      <FieldStack>
        <TextInput
          label="Project code"
          name="projectCode"
          defaultValue={failed?.values?.projectCode ?? code}
          placeholder="ACME-2027"
          hint="As finance writes it. Leave it empty to take the code off."
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={60}
          error={mistake}
        />
      </FieldStack>
      {failed && !mistake ? <Problem className="mt-4">{failed.error}</Problem> : null}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Saving…" className="mt-6">
        Save the project code
      </Button>
    </form>
  );
}

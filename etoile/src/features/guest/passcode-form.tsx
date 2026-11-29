"use client";

import { useActionState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { FieldStack, TextInput } from "@/components/ui/field";
import type { ActionResult } from "@/lib/action";
import { enterPasscode } from "./actions";

// The gate of a page with a passcode: one field and one button. The right passcode opens the
// page in place (the action refreshes it) and this browser is remembered for 30 days.

export function PasscodeForm({ slug }: { slug: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(enterPasscode, null);
  const failed = state && !state.ok ? state : null;
  const wrong = failed?.fieldErrors?.passcode ? failed.error : undefined;
  return (
    <form action={formAction}>
      <input type="hidden" name="slug" value={slug} />
      <FieldStack>
        <TextInput label="Passcode" name="passcode" type="password" autoComplete="off" required maxLength={64} error={wrong} hint="Whoever sent you the link has it." />
        {failed && !wrong ? <Problem>{failed.error}</Problem> : null}
        <Button kind="primary" size="main" type="submit" busy={pending} busyLabel="Opening…">
          Open the page
        </Button>
      </FieldStack>
    </form>
  );
}

"use client";

import { CircleAlert } from "lucide-react";
import { useActionState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { FieldStack, TextInput } from "@/components/ui/field";
import type { AuthFormState } from "./actions";

// The sign-in and sign-up form, in the app's look: fields from the design system, one filled
// button that says what it does, and a mistake explained in a sentence beside its field
// (never red, never colour alone).
//
// Each mistake is said once, in the app's own words. The browser's own bubbles ("Please
// lengthen this text to 10 characters or more") are switched off (noValidate): the server
// checks the same things and answers with a sentence under the field, which is spoken as it
// appears. The line above the button is only for a failure that belongs to no field (a wrong
// email or password, too many tries): when a field carries the sentence, it is not repeated.
//
// What must stay as it is, whatever else changes: scripts/shot.mjs and the shared steps in
// e2e/support/account.ts find this form by its password field and its inputs by their type
// (password, email, text), not by labels or button names. Keep it ONE <form> that contains the
// password input(s), an email input (type="email") and the name as text input(s), submitted by
// Enter; a show-password button must be type="button". Every field is rendered with the form:
// never stream one in later.

type Action = (prev: AuthFormState, formData: FormData) => Promise<AuthFormState>;

const noSubscription = () => () => {};
/** The browser's IANA time zone, or "" on the server and during hydration. */
function useBrowserTimeZone(): string {
  return useSyncExternalStore(
    noSubscription,
    () => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
      } catch {
        return "";
      }
    },
    () => "",
  );
}
function useBrowserLocale(): string {
  return useSyncExternalStore(
    noSubscription,
    () => navigator.language ?? "",
    () => "",
  );
}

/** A field's message as a finished sentence: "Enter your name" is given its full stop. */
function sentence(message: string | undefined): string | undefined {
  const words = message?.trim();
  if (!words) return undefined;
  return /[.!?…]$/.test(words) ? words : `${words}.`;
}

export function AuthForm({
  action,
  mode,
  next,
}: {
  action: Action;
  mode: "sign-in" | "sign-up";
  /** Sign-in only: the path to go to afterwards, already validated by the page. */
  next?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const timeZone = useBrowserTimeZone();
  const locale = useBrowserLocale();
  const fieldError = (field: string) => sentence(state?.fieldErrors?.[field]?.[0]);
  // The fields this form shows. A failure about one of them is said there, and only there.
  const fields = mode === "sign-up" ? ["name", "email", "password"] : ["email", "password"];
  const saidByAField = fields.some((field) => fieldError(field));

  return (
    <form action={formAction} noValidate className="flex w-full flex-col">
      <FieldStack>
        {mode === "sign-up" && (
          <>
            <TextInput label="Name" name="name" required maxLength={80} autoComplete="name" placeholder="Lydia" defaultValue={state?.values?.name} error={fieldError("name")} />
            {/* Sent so the account starts with the right home clock, units and currency. */}
            <input type="hidden" name="timeZone" value={timeZone} readOnly />
            <input type="hidden" name="locale" value={locale} readOnly />
          </>
        )}
        <TextInput
          label="Email"
          name="email"
          type="email"
          required
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@example.com"
          defaultValue={state?.values?.email}
          error={fieldError("email")}
        />
        <TextInput
          label="Password"
          name="password"
          type="password"
          required
          minLength={mode === "sign-up" ? 10 : undefined}
          maxLength={256}
          autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
          hint={mode === "sign-up" ? "At least 10 characters." : undefined}
          error={fieldError("password")}
        />
      </FieldStack>
      {/* Where to go after signing in. The action validates it again (safeNextPath). */}
      {mode === "sign-in" && <input type="hidden" name="next" value={next ?? "/"} readOnly />}
      {/* role="alert" announces the message when it appears. An icon and a sentence in ink. */}
      {state && !state.ok && !saidByAField && (
        <p role="alert" className="mt-5 flex items-start gap-2 text-15 font-semibold text-ink">
          <CircleAlert className="mt-px size-5 flex-none" strokeWidth={2} aria-hidden="true" />
          <span>{state.error}</span>
        </p>
      )}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel={mode === "sign-up" ? "Creating your account…" : "Signing you in…"} className="mt-6">
        {mode === "sign-up" ? "Create account" : "Sign in"}
      </Button>
    </form>
  );
}

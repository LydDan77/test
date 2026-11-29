"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice-inputs";
import { DateInput, FieldStack, TextArea, TextInput } from "@/components/ui/field";
import { SwitchList } from "@/components/ui/page-parts";
import { Status } from "@/components/ui/status";
import type { ActionResult } from "@/lib/action";
import { pageAddress } from "@/lib/guest/address";
import { slugProblem, slugify } from "@/lib/slugs";
import { checkPageAddress, savePageAddress, savePageContact, savePagePasscode, savePageWords, saveReplySettings, type AddressResult } from "./actions";
import { BUILT_IN_QUESTIONS, addressSentence } from "./words";

// The Share page tool's small forms, one to a screen: her words, who to ask, what guests are
// asked, the address, the passcode. Saved, each goes back to "Choose what shows", where the
// row now says what she wrote.

/** Goes back to the tool once a form has saved. */
function useBack(state: ActionResult | null, back: Route) {
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) router.replace(back);
  }, [state, router, back]);
}

const onlySummary = (failed: Extract<ActionResult, { ok: false }> | null) => (failed && !Object.keys(failed.fieldErrors ?? {}).length ? <Problem>{failed.error}</Problem> : null);

export function WordsForm({ planId, back, welcome, pinned, bring, audience }: { planId: string; back: Route; welcome: string; pinned: string; bring: string; /** "the family", "the team" */ audience: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(savePageWords, null);
  const failed = state && !state.ok ? state : null;
  useBack(state, back);
  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <FieldStack>
        <TextArea
          label="Your welcome"
          optional
          name="welcome"
          rows={5}
          maxLength={2000}
          defaultValue={failed?.values?.welcome ?? welcome}
          placeholder="A week at the lake house, all of us under one roof. Come for the whole week or whatever part you can."
          hint={`The first thing ${audience} reads under the invitation.`}
          error={failed?.fieldErrors?.welcome?.[0]}
        />
        <TextArea label="A note pinned to the top" optional name="pinned" rows={2} maxLength={500} defaultValue={failed?.values?.pinned ?? pinned} placeholder="Dinner moved to 7." hint="For news. It shows the day you wrote it." error={failed?.fieldErrors?.pinned?.[0]} />
        <TextInput label="A line about what to bring" optional name="bring" maxLength={300} defaultValue={failed?.values?.bring ?? bring} placeholder="Nut-free, please." hint="Shown over the bring list." error={failed?.fieldErrors?.bring?.[0]} />
        {onlySummary(failed)}
        <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
          Save your words
        </Button>
      </FieldStack>
    </form>
  );
}

export function ContactForm({ planId, back, name, phone }: { planId: string; back: Route; name: string; phone: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(savePageContact, null);
  const failed = state && !state.ok ? state : null;
  useBack(state, back);
  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <FieldStack>
        <TextInput label="Name" optional name="name" autoComplete="given-name" maxLength={120} defaultValue={failed?.values?.name ?? name} placeholder="Lydia" error={failed?.fieldErrors?.name?.[0]} />
        <TextInput
          label="Phone number"
          optional
          name="phone"
          type="tel"
          autoComplete="tel"
          maxLength={40}
          defaultValue={failed?.values?.phone ?? phone}
          placeholder="612-555-0142"
          hint="Only people with their own link see it, as a “Text” button. Anyone else sees the name alone."
          error={failed?.fieldErrors?.phone?.[0]}
        />
        {onlySummary(failed)}
        <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
          Save who to ask
        </Button>
      </FieldStack>
    </form>
  );
}

export function RepliesForm({
  planId,
  back,
  replyBy,
  asks,
  own,
  maybe,
  maxDate,
}: {
  planId: string;
  back: Route;
  replyBy: string;
  asks: { diet: boolean; arrival: boolean; ride: boolean };
  own: string;
  maybe: boolean;
  maxDate?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(saveReplySettings, null);
  const failed = state && !state.ok ? state : null;
  useBack(state, back);
  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <FieldStack>
        <DateInput label="Reply by" optional name="replyBy" max={maxDate} defaultValue={failed?.values?.replyBy ?? replyBy} hint="The page says this day. Replies after it still count." error={failed?.fieldErrors?.replyBy?.[0]} />
        <fieldset>
          <legend className="mb-2 text-15 font-bold">Also ask them</legend>
          <SwitchList>
            {BUILT_IN_QUESTIONS.map((question) => (
              <Switch key={question.field} name={question.field} label={question.ask} sub={question.sub} defaultChecked={asks[question.field]} />
            ))}
          </SwitchList>
        </fieldset>
        <TextInput label="A question of your own" optional name="own" maxLength={200} defaultValue={failed?.values?.own ?? own} placeholder="Which nights are you staying?" hint="They answer in a line of their own words." error={failed?.fieldErrors?.own?.[0]} />
        <SwitchList aria-label="Other answers">
          <Switch name="maybe" label="Let people say “not sure yet”" sub="A third answer beside “I’m coming” and “Can’t make it”" defaultChecked={maybe} />
        </SwitchList>
        {onlySummary(failed)}
        <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
          Save these questions
        </Button>
      </FieldStack>
    </form>
  );
}

/** How long she must stop typing before the address is checked against everyone else's. */
const CHECK_AFTER_MS = 350;

export function AddressForm({ planId, back, slug, origin }: { planId: string; back: Route; slug: string; /** Where the app is really served from, so the address reads as it will. */ origin: string }) {
  const [state, formAction, pending] = useActionState<AddressResult | null, FormData>(savePageAddress, null);
  const failed = state && !state.ok ? state : null;
  useBack(state, back);

  const [typed, setTyped] = useState(failed?.values?.address ?? slug);
  const [checked, setChecked] = useState<{ for: string; result: AddressResult } | null>(null);
  const [, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const candidate = slugify(typed);
  // What can be said at once, with no round trip: the shape of the address, and reserved words.
  const shape = slugProblem(candidate);
  const answer = checked && checked.for === candidate ? checked.result : null;
  const sentence = shape ? addressSentence(shape, candidate, origin) : answer && !answer.ok ? answer.error : failed && slugify(failed.values?.address ?? "") === candidate ? failed.error : null;
  const free = !shape && answer?.ok ? answer : null;

  function type(value: string) {
    setTyped(value);
    if (timer.current) clearTimeout(timer.current);
    const next = slugify(value);
    if (slugProblem(next)) return;
    timer.current = setTimeout(() => {
      startTransition(async () => {
        const data = new FormData();
        data.set("planId", planId);
        data.set("address", value);
        const result = await checkPageAddress(null, data);
        setChecked({ for: next, result });
      });
    }, CHECK_AFTER_MS);
  }

  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <FieldStack>
        <TextInput
          label="The page’s address"
          name="address"
          value={typed}
          onChange={(event) => type(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={80}
          hint={candidate && !sentence ? `It will read ${pageAddress(origin, candidate).shown}` : "Something short that people can say out loud."}
          error={sentence ?? undefined}
        />
        <p className="min-h-6" role="status">
          {free ? <Status kind="done">{free.same ? "That’s the address it has now." : `${free.address} is free.`}</Status> : null}
        </p>
        <Button kind="primary" size="main" type="submit" disabled={Boolean(shape)} busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
          Use this address
        </Button>
      </FieldStack>
    </form>
  );
}

export function PasscodeSetupForm({ planId, back, on, hasPasscode }: { planId: string; back: Route; on: boolean; hasPasscode: boolean }) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(savePagePasscode, null);
  const failed = state && !state.ok ? state : null;
  useBack(state, back);
  const [asks, setAsks] = useState(on);
  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="on" value={asks ? "1" : "0"} />
      <FieldStack>
        <SwitchList aria-label="Passcode">
          <Switch name="asks" label="Ask for a passcode" sub={asks ? "The address alone opens nothing" : "Anyone with the address can open the page"} checked={asks} onChange={(event) => setAsks(event.target.checked)} />
        </SwitchList>
        {asks ? (
          <TextInput
            label={hasPasscode ? "A new passcode" : "The passcode"}
            optional={hasPasscode}
            name="passcode"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            minLength={6}
            maxLength={64}
            placeholder="lake house"
            hint={hasPasscode ? "Leave it empty to keep the one you have. A new one asks everybody again." : "At least 6 letters or numbers: a word or two you can say in the group chat. People with their own link never need it."}
            error={failed?.fieldErrors?.passcode?.[0]}
          />
        ) : null}
        {onlySummary(failed)}
        {/* The button says what will happen (finding D33): with the switch off, saving opens the page to anyone with the address. */}
        <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
          {asks ? "Save the passcode" : "Save without a passcode"}
        </Button>
      </FieldStack>
    </form>
  );
}

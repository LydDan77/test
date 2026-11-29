"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useState, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/ui/field";
import { AirportField, PlaceField } from "@/components/ui/place-field";
import type { ActionResult } from "@/lib/action";
import type { PlaceRef } from "@/lib/domain";
import { updateHome, updatePhone, updateSettings } from "./actions";

// One thing about her, changed at a time: each form here is one question with one field and
// one main button that says what it saves. When it has worked she is back on You, where the
// row shows the new answer and a sentence beside it says it was saved. A mistake is said under
// its field, and what was typed stays.
//
// (The same shape as a trip's settings forms, src/features/plans/settings-forms.tsx.)

export type YouChange = "name" | "home" | "airport" | "phone";

type Action = (prev: null, formData: FormData) => Promise<ActionResult>;

/** Save, then back to You with a word about what changed. */
function useSave(action: Action, what: YouChange) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(async (_prev, formData) => {
    const result = await action(null, formData);
    if (result.ok) {
      setSaved(true);
      router.replace(`/you?saved=${what}` as Route);
    }
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  return { formAction, busy: pending || saved, failed, error: (field: string) => failed?.fieldErrors?.[field]?.[0] };
}

function Save({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <div className="mt-7 flex">
      <Button type="submit" kind="primary" size="main" busy={busy} busyLabel="Saving…">
        {children}
      </Button>
    </div>
  );
}

/** A failure that belongs to no field (the fields say their own). */
function Trouble({ failed, fields }: { failed: { error: string; fieldErrors?: Record<string, string[] | undefined> } | null; fields: readonly string[] }) {
  if (!failed) return null;
  if (fields.some((field) => failed.fieldErrors?.[field]?.length)) return null;
  return <Problem>{failed.error}</Problem>;
}

const sentence = (text: string | undefined) => (text ? (/[.?!]$/.test(text) ? text : `${text}.`) : undefined);

export function ChangeNameForm({ name }: { name: string }) {
  const save = useSave(updateSettings, "name");
  return (
    <form action={save.formAction} noValidate className="mt-6">
      <TextInput label="Your name" name="name" defaultValue={save.failed?.values?.name ?? name} maxLength={80} autoComplete="name" error={sentence(save.error("name"))} />
      <Save busy={save.busy}>Save my name</Save>
      <Trouble failed={save.failed} fields={["name"]} />
    </form>
  );
}

export function ChangeHomeForm({ home, guessed }: { /** Her home, when it was chosen from the list before. */ home: PlaceRef | null; /** The city guessed from her phone's clock at sign-up, when she has not chosen one yet. */ guessed: string | null }) {
  const save = useSave(updateHome, "home");
  const [missing, setMissing] = useState(false);
  return (
    <form
      action={save.formAction}
      noValidate
      className="mt-6"
      onSubmit={(event) => {
        // Home is a place from the list: its zone, its sky and its airport come with it.
        const empty = !String(new FormData(event.currentTarget).get("place") ?? "");
        setMissing(empty);
        if (empty) event.preventDefault();
      }}
    >
      <PlaceField
        label="Home city"
        name="place"
        defaultValue={home}
        // Her home is only a guess so far: it is typed in for her, with the list open, so "yes"
        // is one tap on the right city and "no" is typing her own (decision 12).
        defaultText={guessed ?? undefined}
        placeholder="Minneapolis"
        hint={guessed ? `We guessed ${guessed} from your phone’s clock. Choose it from the list if that is right, or type your own city.` : "Type your city and choose it from the list."}
        error={missing ? "Choose your home city from the list." : sentence(save.error("place"))}
      />
      <Save busy={save.busy}>Save my home city</Save>
      <Trouble failed={save.failed} fields={["place"]} />
    </form>
  );
}

export function ChangeAirportForm({ airport }: { /** Her home airport as a place, or null when she has none. */ airport: PlaceRef | null }) {
  const save = useSave(updateSettings, "airport");
  const [code, setCode] = useState(airport?.iata ?? "");
  const [unchosen, setUnchosen] = useState(false);
  return (
    <form
      action={save.formAction}
      noValidate
      className="mt-6"
      onSubmit={(event) => {
        // Words in the field that were never chosen from the list are not an airport, and not "none" either.
        const typed = String(new FormData(event.currentTarget).get("airportText") ?? "").trim();
        const slip = typed !== "" && code === "";
        setUnchosen(slip);
        if (slip) event.preventDefault();
      }}
    >
      {/* the field hands back a place; the setting is the airport's code */}
      <input type="hidden" name="homeAirport" value={code} />
      <AirportField
        label="Airport"
        textName="airportText"
        defaultValue={airport}
        placeholder="MSP"
        optional
        hint="Its code, its city or part of its name. Leave it empty if you’d rather not have one."
        error={unchosen ? "Choose the airport from the list, or clear the field to have none." : sentence(save.error("homeAirport"))}
        onChange={(place) => {
          setCode(place?.iata ?? "");
          setUnchosen(false);
        }}
      />
      <Save busy={save.busy}>Save my airport</Save>
      <Trouble failed={save.failed} fields={["homeAirport"]} />
    </form>
  );
}

export function ChangePhoneForm({ phone }: { phone: string }) {
  const save = useSave(updatePhone, "phone");
  return (
    <form action={save.formAction} noValidate className="mt-6">
      <TextInput
        label="Phone number"
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        optional
        placeholder="612 555 0142"
        defaultValue={save.failed?.values?.phone ?? phone}
        maxLength={40}
        hint="Leave it empty to take your number away."
        error={save.error("phone")}
      />
      <Save busy={save.busy}>Save my number</Save>
      <Trouble failed={save.failed} fields={["phone"]} />
    </form>
  );
}

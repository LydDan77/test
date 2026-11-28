"use client";

import { useActionState, useMemo, useState } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice-inputs";
import { FieldStack, TextArea, TextInput } from "@/components/ui/field";
import { PlaceField } from "@/components/ui/place-field";
import { parseNameLines } from "@/features/plans/new-plan";
import { addPeople, type AddPeopleResult } from "./actions";
import { firstNamesOf, householdNameFor, listNames, splitPastedNames } from "./words";

// "Who are you inviting?": a household at a time. Names are the only thing asked for; a pasted
// list works. Where they are coming from, and a phone number, an age or what someone cannot eat,
// are there for whoever wants to give them, folded away so the step stays one question.

type Extra = { contact?: string; age?: "adult" | "child"; diet?: string };

export function AddPeopleForm({
  planId,
  party,
  words,
  family,
}: {
  planId: string;
  /** Adding to a household that is already there. Left out: a new household. */
  party?: { id: string; name: string };
  /** What this plan calls a household: "household", "group", "team". */
  words: { party: string };
  /** A family get-together: a new household is named after its family name. */
  family: boolean;
}) {
  const [names, setNames] = useState("");
  const [extras, setExtras] = useState<Record<string, Extra>>({});
  // The place field keeps its own words; a new one after each household starts it empty.
  const [round, setRound] = useState(0);

  const [state, formAction, pending] = useActionState(async (_prev: AddPeopleResult | null, formData: FormData) => {
    const result = await addPeople(null, formData);
    if (result.ok) {
      setNames("");
      setExtras({});
      setRound((count) => count + 1);
    }
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  const errorOf = (name: string) => failed?.fieldErrors?.[name]?.[0];

  // The same reading the server gives, so the count on the button and the extras match what is saved.
  const people = useMemo(() => parseNameLines(splitPastedNames(names)), [names]);
  const suggested = people.length > 1 ? householdNameFor(people.map((person) => person.name), { party: words.party, family }) : "";
  const details = people.map((person) => ({ name: person.name, ...extras[person.name.toLowerCase()] })).filter((detail) => detail.contact || detail.age || detail.diet);
  const setExtra = (name: string, change: Extra) => setExtras((all) => ({ ...all, [name.toLowerCase()]: { ...all[name.toLowerCase()], ...change } }));

  const added = state?.ok ? state : null;
  const addedWords = added ? `${listNames(firstNamesOf(added.added.map((name) => ({ name }))))} ${added.added.length === 1 ? "is" : "are"} on the list.` : "";
  const skippedWords = added && added.skipped.length > 0 ? ` ${listNames(added.skipped)} ${added.skipped.length === 1 ? "was" : "were"} already there.` : "";

  return (
    <form action={formAction} className="flex flex-col">
      <input type="hidden" name="planId" value={planId} readOnly />
      {party ? <input type="hidden" name="partyId" value={party.id} readOnly /> : null}
      <input type="hidden" name="details" value={details.length ? JSON.stringify(details) : ""} readOnly />
      <FieldStack>
        <TextArea
          label="Names"
          name="names"
          rows={4}
          required
          value={names}
          onChange={(event) => setNames(event.target.value)}
          placeholder={"Ruth Hartley\nWalt Hartley"}
          autoComplete="off"
          hint="One name per line. A list pasted from somewhere else works too."
          error={errorOf("names")}
        />
        {party ? null : (
          <PlaceField key={round} label="Where are they coming from?" optional name="origin" placeholder="Seattle" hint="So their flights are searched from the right airport." error={errorOf("origin")} />
        )}
        {!party && people.length > 1 ? (
          <TextInput label={`What should we call this ${words.party}?`} optional name="partyName" maxLength={120} defaultValue={failed?.values?.partyName} placeholder={suggested} autoComplete="off" hint={`Leave it empty and we’ll call it “${suggested}”.`} error={errorOf("partyName")} />
        ) : null}
      </FieldStack>

      {people.length > 0 ? (
        <MoreFold className="mt-5" more="Add a phone, an age or what they can’t eat" fewer="Hide these">
          <div className="mt-4 flex flex-col gap-6">
            {people.map((person) => {
              const extra = extras[person.name.toLowerCase()] ?? {};
              return (
                <fieldset key={person.name} className="min-w-0">
                  <legend className="mb-3 text-18 font-bold [overflow-wrap:anywhere]">{person.name}</legend>
                  <FieldStack>
                    <Segmented
                      label="A grown-up or a child?"
                      name={`age:${person.name}`}
                      value={extra.age ?? "adult"}
                      onChange={(value) => setExtra(person.name, { age: value === "child" ? "child" : "adult" })}
                      options={[
                        { value: "adult", label: "Grown-up" },
                        { value: "child", label: "Child" },
                      ]}
                    />
                    <TextInput label="Phone or email" optional value={extra.contact ?? ""} onChange={(event) => setExtra(person.name, { contact: event.target.value })} placeholder="206-555-0113" autoComplete="off" hint="Only you see this." />
                    <TextInput label="Anything they can’t eat?" optional value={extra.diet ?? ""} onChange={(event) => setExtra(person.name, { diet: event.target.value })} placeholder="Nuts, vegetarian" autoComplete="off" />
                  </FieldStack>
                </fieldset>
              );
            })}
          </div>
        </MoreFold>
      ) : null}

      {failed && !errorOf("names") && !errorOf("origin") && !errorOf("partyName") ? <Problem className="mt-4">{failed.error}</Problem> : null}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Adding them…" className="mt-6">
        {people.length === 0 ? "Add to the list" : people.length === 1 ? `Add ${people[0].name.split(/\s+/)[0]} to the list` : `Add these ${people.length} to the list`}
      </Button>
      {/* Said when it happens, and it stays while she adds the next household. */}
      <p role="status" className={added ? "mt-3 text-17 font-semibold text-ink" : "sr-only"}>
        {added ? `${addedWords}${skippedWords}` : ""}
      </p>
    </form>
  );
}

"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Segmented, Switch } from "@/components/ui/choice-inputs";
import { FieldStack, TextArea, TextInput } from "@/components/ui/field";
import { SwitchList } from "@/components/ui/page-parts";
import { PlaceField } from "@/components/ui/place-field";
import { parseNameLines } from "@/features/plans/new-plan";
import { addPeople, type AddPeopleResult } from "./actions";
import { firstName, firstNamesOf, householdNameFor, listNames, splitPastedNames } from "./words";

// "Who are you inviting?": names are the only thing asked for, one to a line; a pasted list
// works. For a family get-together the names typed together are one household (one link, one
// reply, one arrival for all of them). For a trip or for work each line is a person on their
// own, with their own link and their own arrival, unless she says they travel together: 29
// pasted attendees are 29 people, not one team named after the first (finding T9). Where they
// are coming from, and a phone number, an age or what someone cannot eat, are there for
// whoever wants to give them, folded away so the step stays one question.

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
  // A family's names are one household. Anyone else's are each their own until she says otherwise.
  const [travelTogether, setTravelTogether] = useState(false);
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

  // Added: the next household is typed where the last one was, so the keyboard goes back to
  // Names (finding A6). The line under the button has already said who is on the list. After
  // a tap on a phone the field is left alone: focusing it there would raise the keyboard over
  // the very line that says it worked.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state?.ok) return;
    const names = form.current?.querySelector<HTMLTextAreaElement>('textarea[name="names"]');
    if (!names) return;
    const byKeyboard = document.activeElement instanceof HTMLElement && document.activeElement.matches(":focus-visible");
    const touch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
    if (byKeyboard || !touch) names.focus();
  }, [state]);

  // The same reading the server gives, so the count on the button and the extras match what is saved.
  const people = useMemo(() => parseNameLines(splitPastedNames(names, { family })), [names, family]);
  const several = !party && people.length > 1;
  const together = Boolean(party) || people.length <= 1 || family || travelTogether;
  const suggested = several && together ? householdNameFor(people.map((person) => person.name), { party: words.party, family }) : "";
  const details = people.map((person) => ({ name: person.name, ...extras[person.name.toLowerCase()] })).filter((detail) => detail.contact || detail.age || detail.diet);
  const setExtra = (name: string, change: Extra) => setExtras((all) => ({ ...all, [name.toLowerCase()]: { ...all[name.toLowerCase()], ...change } }));

  const added = state?.ok ? state : null;
  const addedWho = added ? (added.added.length <= 4 ? listNames(firstNamesOf(added.added.map((name) => ({ name })))) : `${added.added.length} people`) : "";
  const addedWords = added ? `${addedWho} ${added.added.length === 1 ? "is" : "are"} on the list${added.made > 1 ? ", each with their own link" : ""}.` : "";
  const skippedWords = added && added.skipped.length > 0 ? ` ${listNames(added.skipped)} ${added.skipped.length === 1 ? "was" : "were"} already there.` : "";

  return (
    <form ref={form} action={formAction} className="flex flex-col">
      <input type="hidden" name="planId" value={planId} readOnly />
      {party ? <input type="hidden" name="partyId" value={party.id} readOnly /> : null}
      <input type="hidden" name="details" value={details.length ? JSON.stringify(details) : ""} readOnly />
      {party ? null : <input type="hidden" name="together" value={together ? "1" : "0"} readOnly />}
      {/* The name the field below promises ("we’ll call it …"), so the promise is kept whatever the server would have made up. */}
      {suggested ? <input type="hidden" name="suggestedName" value={suggested} readOnly /> : null}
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
          hint={family ? "One name per line. A list pasted from somewhere else works too." : "One name per line: each line is one person. A list pasted from somewhere else works too."}
          error={errorOf("names")}
        />
        {party ? null : (
          <PlaceField key={round} label="Where are they coming from?" optional name="origin" placeholder="Seattle" hint="So their flights are searched from the right airport." error={errorOf("origin")} />
        )}
        {several && !family ? (
          <SwitchList aria-label="How they travel">
            <Switch
              name="travelTogether"
              label="They travel together"
              sub={travelTogether ? `One ${words.party}: one link, one reply and one arrival for all ${people.length}` : `Off: each of the ${people.length} gets their own link and their own arrival`}
              checked={travelTogether}
              onChange={(event) => setTravelTogether(event.target.checked)}
            />
          </SwitchList>
        ) : null}
        {several && together ? (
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
        {people.length === 0
          ? "Add to the list"
          : people.length === 1
            ? `Add ${firstName(people[0].name)} to the list`
            : party
              ? `Add these ${people.length} to the list`
              : together
                ? `Add these ${people.length} as one ${words.party}`
                : `Add these ${people.length}, each on their own`}
      </Button>
      {/* Said when it happens, and it stays while she adds the next household. */}
      <p role="status" className={added ? "mt-3 text-17 font-semibold text-ink" : "sr-only"}>
        {added ? `${addedWords}${skippedWords}` : ""}
      </p>
    </form>
  );
}

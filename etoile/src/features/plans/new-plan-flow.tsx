"use client";

import { ArrowRight, CalendarDays, MapPin, UsersRound } from "lucide-react";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice-inputs";
import { DateInput, FieldStack, TextArea, TextInput } from "@/components/ui/field";
import { NumberStepper } from "@/components/ui/number-stepper";
import { PlaceField } from "@/components/ui/place-field";
import { ChoiceRow, LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import type { PlaceRef, PlanTemplate, WorkMode } from "@/lib/domain";
import { placeDetail, placeShortLabel } from "@/lib/places/labels";
import { formatDate, formatDateRange, nightsBetween, offsetFromHome, zonedToUtc } from "@/lib/time";
import { createPlan, type PlanResult } from "./actions";
import { MAX_PEOPLE, dateMistakes, nameList, parseNameLines, stepWithMistake, suggestPlanTitle, timeDifferenceSentence, type NewPlanStep } from "./new-plan";

// The new-plan flow (product spec 5.3 and 6.1; DESIGN.md section 7, "A guided flow"): four
// plain questions, one per screen, then the new trip. Where, when, who is coming, and its name.
//
// It is ONE form. Every step's fields stay in the page while another step is showing (hidden),
// so going back finds everything exactly as it was typed, and the last step sends the lot to
// createPlan. The step is in the address (`&step=2`): the phone's own back button goes back one
// question instead of out of the flow.
//
// The parts of a flow (its bar, its steps, its question) are drawn on the server and handed in
// as `heads`, one per step: they sit in a file that reads the session, which a client component
// cannot import. This component shows the head of the current step and owns the answers.

type Kind = { template: PlanTemplate; workMode: WorkMode | null };

/** The words of the fields, which differ by the kind of plan. Plain text: it crosses from the server. */
export type NewPlanWords = {
  /** An example for the place field: "Orlando". */
  example: string;
  /** The label of the count: "How many, counting you". */
  count: string;
  /** The label of the names box: "Their names". */
  names: string;
};

const NAMES_HINT = "One per line. An email after a name is fine. You can add people later too.";

const NEXT_LABELS = ["Next: the dates", "Next: who’s coming", "Next: its name", "Make this plan"] as const;

/** How many places to offer when the words typed could mean several. */
const MATCHES_SHOWN = 3;

/**
 * The places a name could mean, from the same list the place field asks. Empty when nothing
 * matches or the list cannot be asked: the flow then carries on with the words as typed.
 */
async function placesNamed(typed: string): Promise<PlaceRef[]> {
  try {
    const response = await fetch(`/api/places?q=${encodeURIComponent(typed)}`, { headers: { accept: "application/json" } });
    const body = (await response.json()) as { ok?: boolean; results?: { place: PlaceRef }[] } | null;
    if (!response.ok || !body?.ok) return [];
    return (body.results ?? []).slice(0, MATCHES_SHOWN).map((row) => row.place);
  } catch {
    return [];
  }
}

function clampStep(value: string | null): NewPlanStep {
  const step = Number(value);
  return step === 2 || step === 3 || step === 4 ? step : 1;
}

export function NewPlanFlow({
  template,
  workMode,
  home,
  today,
  defaultPeople,
  words,
  heads,
  whereNote,
  nameNote,
}: Kind & {
  /** The head of each of the four steps, in order: its bar, its step line and its question. */
  heads: readonly [ReactNode, ReactNode, ReactNode, ReactNode];
  words: NewPlanWords;
  /** One reassuring line under the place field, and one under the answers on the last step. */
  whereNote?: ReactNode;
  nameNote?: ReactNode;
  /** Where she lives: its name for a sentence, its zone for the time difference. */
  home: { name: string; tz: string };
  /** Today at home, as a local date. */
  today: string;
  /** The count this kind of plan usually starts with. */
  defaultPeople: number;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const formRef = useRef<HTMLFormElement>(null);

  // What has been answered. The place field keeps its own words; they are read from the form when a step ends.
  const [place, setPlace] = useState<PlaceRef | null>(null);
  const [placeText, setPlaceText] = useState("");
  const [unsure, setUnsure] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [people, setPeople] = useState(defaultPeople);
  const [names, setNames] = useState("");
  const [typedTitle, setTypedTitle] = useState<string | null>(null);
  const [mistakes, setMistakes] = useState<Record<string, string | undefined>>({});
  const [made, setMade] = useState(false);
  // Words typed in the place field without choosing from its list: the places they may mean.
  const [matches, setMatches] = useState<{ typed: string; places: PlaceRef[] } | null>(null);
  const [looking, setLooking] = useState(false);
  // The place field keeps its own words; a new key hands it a place chosen outside it.
  const [fieldKey, setFieldKey] = useState(0);

  const base = `/plans/new?template=${template}${workMode ? `&mode=${workMode}` : ""}`;
  const hrefOf = (step: NewPlanStep) => (step === 1 ? base : `${base}&step=${step}`) as Route;

  // A step can only be shown once the ones before it are answered (after a reload nothing is).
  const asked = clampStep(params.get("step"));
  const hasPlace = place !== null || placeText !== "";
  const hasDates = unsure || startDate !== "";
  const step: NewPlanStep = !hasPlace ? 1 : !hasDates && asked > 2 ? 2 : asked;

  const [state, formAction, pending] = useActionState<PlanResult | null, FormData>(async (prev, formData) => {
    const result = await createPlan(prev, formData);
    if (result.ok) {
      // The button stays busy until the new trip is showing.
      setMade(true);
      router.push(`/plans/${result.planId}` as Route);
      return result;
    }
    // Show a mistake the server found on the step where it was made.
    const first = stepWithMistake(result.fieldErrors);
    const found: Record<string, string | undefined> = {};
    for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) found[field] = messages?.[0];
    setMistakes(found);
    if (first !== 4) window.history.replaceState(null, "", hrefOf(first));
    return result;
  }, null);

  /** A mistake stops being said as soon as its field is changed. */
  function forget(...fields: string[]) {
    setMistakes((now) => (fields.some((field) => now[field]) ? Object.fromEntries(Object.entries(now).filter(([field]) => !fields.includes(field))) : now));
  }

  function go(next: NewPlanStep) {
    window.history.pushState(null, "", hrefOf(next));
  }

  // When a new step shows, the keyboard starts in its first field.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    const field = formRef.current?.querySelector<HTMLElement>(`[data-step="${step}"] :is(input:not([type="hidden"]), textarea)`);
    field?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);

  const named = parseNameLines(names);
  const suggested = suggestPlanTitle({ template, workMode, destination: place ?? (placeText ? { name: placeText, kind: "venue" } : null), startDate: unsure ? null : startDate || null, endDate: unsure ? null : endDate || startDate || null });
  const title = typedTitle ?? suggested;
  const placeWords = place ? placeShortLabel(place) : placeText;
  const lastDay = endDate || startDate;
  const nights = startDate && lastDay ? nightsBetween(startDate, lastDay) : 0;
  const datesWords = unsure || !startDate ? "Not sure yet" : formatDateRange(startDate, lastDay);

  function keepAsTyped(typed: string) {
    setPlace(null);
    setPlaceText(typed);
    setMatches(null);
    go(2);
  }

  function pickMatch(chosen: PlaceRef) {
    setPlace(chosen);
    setPlaceText("");
    setMatches(null);
    setFieldKey((key) => key + 1);
    go(2);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (step === 4) return; // the last step sends the form
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (step === 1) {
      const typed = String(data.get("placeText") ?? "").trim();
      if (!place && !typed) {
        setMistakes({ place: "Say where it is. A city is enough." });
        return;
      }
      setMistakes({});
      if (place) {
        setPlaceText("");
        setMatches(null);
        go(2);
        return;
      }
      // Typed, and nothing chosen from the list. Asked a second time with the same words, it is used as typed.
      if (matches?.typed === typed) {
        keepAsTyped(typed);
        return;
      }
      setLooking(true);
      void placesNamed(typed).then((places) => {
        setLooking(false);
        // Nothing by that name (or the list cannot be asked right now): the words stand as typed.
        if (places.length === 0) keepAsTyped(typed);
        else setMatches({ typed, places });
      });
    } else if (step === 2) {
      const found = dateMistakes({ startDate, endDate, unsure }, today);
      setMistakes(found);
      if (Object.keys(found).length === 0) go(3);
    } else {
      if (!Number.isInteger(people) || people < 1) {
        setMistakes({ people: "Count at least yourself." });
        return;
      }
      setMistakes({});
      go(4);
    }
  }

  const failed = state && !state.ok ? state : null;
  // The plan's first day at its own place, for how far its clocks are from home's.
  const difference = place ? timeDifferenceSentence(place.name, home.name, offsetFromHome(place.tz, home.tz, zonedToUtc(`${!unsure && startDate ? startDate : today}T12:00`, place.tz)).minutes) : null;

  return (
    <>
      {heads[step - 1]}
      <form id="new-plan" ref={formRef} action={formAction} onSubmit={onSubmit} noValidate className="mt-6">
        <input type="hidden" name="template" value={template} />
        <input type="hidden" name="workMode" value={workMode ?? ""} />

        <div data-step="1" hidden={step !== 1}>
          <PlaceField
            key={fieldKey}
            label="Place"
            name="place"
            placeholder={words.example}
            defaultValue={place}
            onChange={(chosen) => {
              setPlace(chosen);
              setMatches(null);
              forget("place");
            }}
            error={step === 1 ? mistakes.place : undefined}
          />
          {matches ? (
            <Section gap="tight" aria-labelledby="h-which">
              <SectionHead id="h-which" title="Which one?" live />
              <div className="flex flex-col gap-2.5">
                {matches.places.map((option, index) => (
                  <ChoiceRow key={index} icon={MapPin} title={option.name} sub={placeDetail(option) || undefined} onClick={() => pickMatch(option)} />
                ))}
                <ChoiceRow title={`Use “${matches.typed}” as typed`} sub="Its local time and weather wait until we know where it is" onClick={() => keepAsTyped(matches.typed)} />
              </div>
            </Section>
          ) : (
            whereNote
          )}
        </div>

        <div data-step="2" hidden={step !== 2}>
          <FieldStack>
            <DateInput
              label="First day"
              name="startDate"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                forget("startDate", "endDate");
              }}
              disabled={unsure}
              hint={difference ?? undefined}
              error={step === 2 ? mistakes.startDate : undefined}
            />
            <DateInput
              label="Last day"
              name="endDate"
              value={endDate}
              min={startDate || undefined}
              onChange={(event) => {
                setEndDate(event.target.value);
                forget("startDate", "endDate");
              }}
              disabled={unsure}
              hint={!unsure && startDate && lastDay && lastDay >= startDate ? (nights === 0 ? "One day." : `${nights} ${nights === 1 ? "night" : "nights"}, ${formatDate(startDate, { weekday: true })} to ${formatDate(lastDay, { weekday: true })}.`) : "Leave it empty for a single day."}
              error={step === 2 ? mistakes.endDate : undefined}
            />
            <Checkbox
              label="Not sure yet"
              sub="Plan the rest now and add the dates when you know them."
              checked={unsure}
              onChange={(event) => {
                setUnsure(event.target.checked);
                setMistakes({});
              }}
            />
          </FieldStack>
        </div>

        <div data-step="3" hidden={step !== 3}>
          <FieldStack>
            <NumberStepper
              label={words.count}
              name="people"
              min={1}
              max={MAX_PEOPLE}
              value={people}
              onChange={(count) => {
                setPeople(count);
                forget("people");
              }}
              unit={["person", "people"]}
              error={step === 3 ? mistakes.people : undefined}
            />
            <TextArea
              label={words.names}
              optional
              name="names"
              rows={5}
              value={names}
              placeholder={"Megan Hartley\nTom Hartley"}
              autoComplete="off"
              onChange={(event) => {
                setNames(event.target.value);
                forget("names");
                // The count follows the names when there are more of them (she is one more).
                const count = parseNameLines(event.target.value).length + 1;
                if (count > people) setPeople(Math.min(MAX_PEOPLE, count));
              }}
              hint={named.length > 0 ? `${named.length} ${named.length === 1 ? "name" : "names"} so far: ${nameList(named.map((person) => person.name))}.` : NAMES_HINT}
              error={step === 3 ? mistakes.names : undefined}
            />
          </FieldStack>
        </div>

        <div data-step="4" hidden={step !== 4}>
          <TextInput label="Name" name="title" value={title} maxLength={120} autoComplete="off" onChange={(event) => {
              setTypedTitle(event.target.value);
              forget("title");
            }}
            error={step === 4 ? mistakes.title : undefined}
          />
          <Section gap="tight" aria-labelledby="h-told">
            <SectionHead id="h-told" title="Here’s what you told us" />
            <LookList>
              <LookRow icon={MapPin} label="Where" value={placeWords} change={{ onClick: () => go(1) }} />
              <LookRow icon={CalendarDays} label="When" value={datesWords} sub={!unsure && startDate && nights > 0 ? `${nights} ${nights === 1 ? "night" : "nights"}` : undefined} change={{ onClick: () => go(2) }} />
              <LookRow
                icon={UsersRound}
                label="Who"
                value={people === 1 ? "Just you" : `${people} people, counting you`}
                sub={named.length > 0 ? nameList(named.map((person) => person.name)) : undefined}
                change={{ onClick: () => go(3) }}
              />
            </LookList>
            {nameNote}
          </Section>
        </div>

        {/* The one main button of the step, right under what was asked. */}
        <div className="mt-7 flex flex-col">
          <Button type="submit" kind="primary" size="main" iconEnd={ArrowRight} busy={pending || made || looking} busyLabel={looking ? "Looking it up…" : "Making your plan…"}>
            {NEXT_LABELS[step - 1]}
          </Button>
          {failed && step === 4 && stepWithMistake(failed.fieldErrors) === 4 && !mistakes.title ? <Problem>{failed.error}</Problem> : null}
        </div>
      </form>
    </>
  );
}

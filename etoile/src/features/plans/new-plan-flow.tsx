"use client";

import { ArrowRight, CalendarDays, House, MapPin, UsersRound } from "lucide-react";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useActionState, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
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
import {
  MAX_PEOPLE,
  dateMistakes,
  nameList,
  parseNameLines,
  planDate,
  readSavedAnswers,
  savedAnswersKey,
  stepWithMistake,
  suggestPlanTitle,
  timeDifferenceSentence,
  type NewPlanStep,
  type SavedAnswers,
} from "./new-plan";

// The new-plan flow (product spec 5.3 and 6.1; DESIGN.md section 7, "A guided flow"): four
// plain questions, one per screen, then the new trip. Where, when, who is coming, and its name.
//
// It is ONE form. Every step's fields stay in the page while another step is showing (hidden),
// so going back finds everything exactly as it was typed, and the last step sends the lot to
// createPlan. The step is in the address (`&step=2`): the phone's own back button goes back one
// question instead of out of the flow.
//
// What she has answered is also kept in the browser for this tab (sessionStorage), so a reload
// in the middle finds the place, the dates and the names where she left them (findings F26 and
// T32), and the address always names the step that is really showing.
//
// A date field reports every keystroke, a year half typed included ("0002-01-15"). Nothing
// here formats, counts or names a date before planDate() has said it is a real one (finding A1).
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
  /** The button that leads to the third question, in that question's own words: "Next: who’s going". */
  nextWho: string;
};

const NAMES_HINT = "One per line. An email after a name is fine. You can add people later too.";


/** How many places to offer when the words typed could mean several. */
const MATCHES_SHOWN = 3;

type Lookup = { places: PlaceRef[]; /** False when the list could not be asked at all: not the same as "nothing by that name". */ answered: boolean };

/**
 * The places a name could mean, from the same list the place field asks. `answered` is false
 * when the list cannot be asked right now (finding T38): the flow then says so, instead of
 * quietly carrying on as if no such place existed.
 */
async function placesNamed(typed: string): Promise<Lookup> {
  try {
    const response = await fetch(`/api/places?q=${encodeURIComponent(typed)}`, { headers: { accept: "application/json" } });
    const body = (await response.json()) as { ok?: boolean; unavailable?: boolean; results?: { place: PlaceRef }[] } | null;
    if (!response.ok || !body?.ok) return { places: [], answered: false };
    const places = (body.results ?? []).slice(0, MATCHES_SHOWN).map((row) => row.place);
    return { places, answered: !(body.unavailable && places.length === 0) };
  } catch {
    return { places: [], answered: false };
  }
}

function clampStep(value: string | null): NewPlanStep {
  const step = Number(value);
  return step === 2 || step === 3 || step === 4 ? step : 1;
}

/** Runs before the first paint in the browser, and not at all on the server. */
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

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
  /**
   * Where she lives: its name for a sentence, its zone for the time difference. `known` is
   * false while it is only the guess made from her phone's clock: the flow then asks where
   * she is starting from, once, and her answer becomes her home (decision 12).
   */
  home: { name: string; tz: string; known: boolean };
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
  const [origin, setOrigin] = useState<PlaceRef | null>(null);
  const [unsure, setUnsure] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [people, setPeople] = useState(defaultPeople);
  const [names, setNames] = useState("");
  const [typedTitle, setTypedTitle] = useState<string | null>(null);
  const [mistakes, setMistakes] = useState<Record<string, string | undefined>>({});
  const [made, setMade] = useState(false);
  // Words typed in the place field without choosing from its list: the places they may mean.
  const [matches, setMatches] = useState<{ typed: string; places: PlaceRef[]; answered: boolean } | null>(null);
  const [looking, setLooking] = useState(false);
  // The place fields keep their own words; a new key hands one a place chosen outside it.
  const [fieldKey, setFieldKey] = useState(0);
  // The places her guessed home may be, offered under "Starting from" as one-tap answers.
  const [homeGuesses, setHomeGuesses] = useState<PlaceRef[]>([]);
  // False until what was saved for this tab has been read back (before the first paint).
  const [ready, setReady] = useState(false);

  const base = `/plans/new?template=${template}${workMode ? `&mode=${workMode}` : ""}`;
  const hrefOf = (step: NewPlanStep) => (step === 1 ? base : `${base}&step=${step}`) as Route;
  const storageKey = savedAnswersKey(template, workMode);

  // A step can only be shown once the ones before it are answered.
  const asked = clampStep(params.get("step"));
  const hasPlace = place !== null || placeText !== "";
  const hasDates = unsure || planDate(startDate) !== null;
  const step: NewPlanStep = !hasPlace ? 1 : !hasDates && asked > 2 ? 2 : asked;

  // --- kept for this tab: a reload finds every answer where she left it ---------------------------
  useBeforePaint(() => {
    let saved: SavedAnswers | null = null;
    try {
      saved = readSavedAnswers(window.sessionStorage.getItem(storageKey), Date.now());
    } catch {
      saved = null; // storage is switched off: the flow simply starts empty
    }
    if (saved) {
      setPlace(saved.place);
      setPlaceText(saved.place ? "" : saved.placeText);
      setOrigin(saved.origin);
      setUnsure(saved.unsure);
      setStartDate(saved.startDate);
      setEndDate(saved.endDate);
      setPeople(saved.people ?? defaultPeople);
      setNames(saved.names);
      setTypedTitle(saved.title);
      setFieldKey((key) => key + 1);
    }
    setReady(true);
    // Once, when the flow opens: the kind of plan (and so the key) never changes while it is open.
  }, [storageKey, defaultPeople]);

  useEffect(() => {
    if (!ready || made) return;
    const answers: SavedAnswers = { at: Date.now(), place, placeText, origin, unsure, startDate, endDate, people, names, title: typedTitle };
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(answers));
    } catch {
      // storage is full or switched off: nothing is lost that was not already at risk
    }
  }, [ready, made, storageKey, place, placeText, origin, unsure, startDate, endDate, people, names, typedTitle]);

  // The address names the step that is showing. After a reload with nothing kept, or an address
  // typed by hand, that is not the step it asked for (finding T32): put the address right, so
  // that answering the first question does not then jump past the others.
  useEffect(() => {
    if (ready && !made && asked !== step) window.history.replaceState(null, "", hrefOf(step));
    // hrefOf only reads the kind of plan, which never changes while the flow is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, made, asked, step]);

  // Her home is only a guess: look the guess up once, so the likely answers are one tap away.
  useEffect(() => {
    if (home.known) return;
    let left = false;
    void placesNamed(home.name).then((found) => {
      if (!left) setHomeGuesses(found.places.filter((option) => option.tz === home.tz).slice(0, 2));
    });
    return () => {
      left = true;
    };
  }, [home.known, home.name, home.tz]);

  const [state, formAction, pending] = useActionState<PlanResult | null, FormData>(async (prev, formData) => {
    const result = await createPlan(prev, formData);
    if (result.ok) {
      // The button stays busy until the new trip is showing.
      setMade(true);
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // nothing to clear
      }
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

  // Dates as the rest of the screen may use them: real days in a real year, or nothing at all.
  const firstDay = unsure ? null : planDate(startDate);
  const lastDay = firstDay ? (planDate(endDate) ?? firstDay) : null;
  const inOrder = firstDay !== null && lastDay !== null && lastDay >= firstDay;

  const named = parseNameLines(names);
  const suggested = suggestPlanTitle({ template, workMode, destination: place ?? (placeText ? { name: placeText, kind: "venue" } : null), startDate: firstDay, endDate: inOrder ? lastDay : firstDay });
  const title = typedTitle ?? suggested;
  const placeWords = place ? placeShortLabel(place) : placeText;
  const nights = inOrder ? nightsBetween(firstDay, lastDay) : 0;
  const datesWords = inOrder ? formatDateRange(firstDay, lastDay) : firstDay ? formatDate(firstDay) : "Not sure yet";
  // Where she sets out from, for the look-over: her answer, or her home once it is known.
  const fromWords = origin ? placeShortLabel(origin) : home.known ? home.name : null;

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

  function pickOrigin(chosen: PlaceRef) {
    setOrigin(chosen);
    setFieldKey((key) => key + 1);
    forget("origin");
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (step === 4) {
      // The plan needs a name: an empty field is a question, not a wish for the suggestion (finding F27).
      if (title.trim() === "") {
        event.preventDefault();
        setMistakes({ title: "Give the plan a name." });
      }
      return; // the last step sends the form
    }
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
      void placesNamed(typed).then((found) => {
        setLooking(false);
        // Nothing by that name: the words stand as typed (a name of her own works too).
        if (found.answered && found.places.length === 0) keepAsTyped(typed);
        // Places it may mean, or no answer from the list at all: ask before carrying on.
        else setMatches({ typed, places: found.places, answered: found.answered });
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
  // The plan's first day at its own place, for how far its clocks are from home's. A place typed
  // by hand has no clocks of its own yet, and a place in her own town needs no such line.
  const from = origin ?? (home.known ? home : null);
  const fromTz = origin?.tz ?? home.tz;
  const sameTown = place !== null && from !== null && place.name.trim().toLowerCase() === from.name.trim().toLowerCase();
  const difference =
    place && place.lat !== undefined && !sameTown
      ? timeDifferenceSentence(place.name, from ? from.name : null, offsetFromHome(place.tz, fromTz, zonedToUtc(`${firstDay ?? today}T12:00`, place.tz)).minutes)
      : null;

  return (
    <>
      {heads[step - 1]}
      <form id="new-plan" ref={formRef} action={formAction} onSubmit={onSubmit} noValidate className="mt-6" aria-busy={!ready || undefined}>
        <input type="hidden" name="template" value={template} />
        <input type="hidden" name="workMode" value={workMode ?? ""} />
        {/* Sent only when the plan's name was on screen: the server then insists on one. */}
        <input type="hidden" name="named" value="1" />

        <div data-step="1" hidden={step !== 1}>
          {/* a mistake about the place stops being said as soon as she types (finding F28) */}
          <div onInput={() => forget("place")}>
            <PlaceField
              key={`place-${fieldKey}`}
              label="Place"
              name="place"
              placeholder={words.example}
              defaultValue={place ?? (placeText ? { kind: "venue", name: placeText, tz: home.tz } : null)}
              onChange={(chosen) => {
                setPlace(chosen);
                if (chosen === null) setPlaceText("");
                setMatches(null);
                forget("place");
              }}
              // said until a place is chosen: after that there is nothing left to explain
              hint={place ? undefined : "Not in the list? Type its name and press Next: we’ll use it as you typed it."}
              error={step === 1 ? mistakes.place : undefined}
            />
          </div>
          {matches ? (
            <Section gap="tight" aria-labelledby="h-which">
              <SectionHead id="h-which" title={matches.answered ? "Which one?" : "We couldn’t look that up just now."} live />
              <div className="flex flex-col gap-2.5">
                {matches.places.map((option, index) => (
                  <ChoiceRow key={index} icon={MapPin} title={option.name} sub={placeDetail(option) || undefined} onClick={() => pickMatch(option)} />
                ))}
                <ChoiceRow
                  title={`Use “${matches.typed}” as typed`}
                  sub={matches.answered ? "Its local time and weather wait until we know where it is" : "Carry on now and pick the place from the list later, in the trip’s settings. Or press Next to try again."}
                  onClick={() => keepAsTyped(matches.typed)}
                />
              </div>
            </Section>
          ) : (
            whereNote
          )}

          {/* Asked once, where it first matters: her home is only a guess until she has chosen it (decision 12). */}
          {home.known ? null : (
            <Section gap="tight" aria-label="Where you are starting from">
              <PlaceField
                key={`origin-${fieldKey}`}
                label="Where are you starting from?"
                optional
                name="origin"
                placeholder={home.name}
                defaultValue={origin}
                onChange={(chosen) => {
                  setOrigin(chosen);
                  forget("origin");
                }}
                hint={origin ? "We’ll remember this as your home. You can change it under You." : `Your home city. From your phone’s clock we’d guess ${home.name}: pick yours and we’ll know your airport and your time.`}
                error={step === 1 ? mistakes.origin : undefined}
              />
              {origin || homeGuesses.length === 0 ? null : (
                <div className="mt-2.5 flex flex-col gap-2.5">
                  {homeGuesses.map((option, index) => (
                    <ChoiceRow key={index} icon={House} title={option.name} sub={placeDetail(option) || undefined} onClick={() => pickOrigin(option)} />
                  ))}
                </div>
              )}
            </Section>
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
              min={planDate(startDate) ?? undefined}
              onChange={(event) => {
                setEndDate(event.target.value);
                forget("startDate", "endDate");
              }}
              disabled={unsure}
              hint={inOrder ? (nights === 0 ? "One day." : `${nights} ${nights === 1 ? "night" : "nights"}, ${formatDate(firstDay, { weekday: true })} to ${formatDate(lastDay, { weekday: true })}.`) : "Leave it empty for a single day."}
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
              <LookRow icon={MapPin} label="Where" value={placeWords} sub={fromWords ? `Starting from ${fromWords}` : undefined} change={{ onClick: () => go(1) }} />
              <LookRow icon={CalendarDays} label="When" value={datesWords} sub={nights > 0 ? `${nights} ${nights === 1 ? "night" : "nights"}` : undefined} change={{ onClick: () => go(2) }} />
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
            {["Next: the dates", words.nextWho, "Next: its name", "Make this plan"][step - 1]}
          </Button>
          {failed && step === 4 && stepWithMistake(failed.fieldErrors) === 4 && !mistakes.title ? <Problem>{failed.error}</Problem> : null}
        </div>
      </form>
    </>
  );
}

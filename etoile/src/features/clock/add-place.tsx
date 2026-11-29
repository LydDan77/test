"use client";

import { MapPin } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { FinePrint, Problem } from "@/components/ui/asides";
import { TextInput } from "@/components/ui/field";
import { ChoiceRow } from "@/components/ui/rows";
import { Section } from "@/components/ui/section";
import { SavedNote } from "@/components/ui/you-parts";
import type { PlaceRef } from "@/lib/domain";
import { differenceFromHome } from "@/lib/sky";
import { addClock } from "./actions";
import { MAX_MANUAL_CLOCKS } from "./rules";

// "Add a place", under the last clock (DESIGN.md section 9): a field with an example in it,
// which lists the cities that match as big rows, each with its difference from home
// ("England, United Kingdom · +6 hrs"). One tap on a row adds its clock; there is nothing else
// to fill in, and the zone comes with the place.
//
// The list is plain buttons under the field, not a pop-up: Tab (or the down arrow, or Enter)
// goes from the field into the list, and how many were found is said aloud. It asks
// /api/places, which answers only to a signed-in person.

type Found = { key: string; place: PlaceRef; /** "England, United Kingdom · +6 hrs" */ detail: string };
type Result = { query: string; state: "ready" | "unavailable" | "error"; items: Found[]; source: string | null; message?: string };
type Body = { ok?: boolean; error?: string; unavailable?: boolean; source?: string; results?: { place: PlaceRef; label: string; detail: string }[] };

const DEBOUNCE_MS = 200;
const MIN_LENGTH = 2;
const SHOWN = 6;
const TROUBLE = "We couldn’t search just now. Try again in a moment.";

async function search(query: string, homeTz: string, signal: AbortSignal): Promise<Result> {
  const response = await fetch(`/api/places?q=${encodeURIComponent(query)}`, { signal, headers: { accept: "application/json" } });
  const body = (await response.json().catch(() => null)) as Body | null;
  if (!response.ok || !body?.ok) return { query, state: "error", items: [], source: null, message: body?.error ?? TROUBLE };
  // The difference from home is worked out for this moment, when the answer arrives.
  const now = Date.now();
  const items = (body.results ?? []).slice(0, SHOWN).map((row, index) => ({
    key: `${row.place.name}-${row.place.lat ?? ""}-${row.place.lon ?? ""}-${index}`,
    place: row.place,
    detail: [row.detail, differenceFromHome(row.place.tz, homeTz, now)].filter(Boolean).join(" · "),
  }));
  return { query, state: body.unavailable ? "unavailable" : "ready", items, source: body.source ?? null };
}

export function AddPlace({
  homeTz,
  full,
  alone,
}: {
  /** Her home zone: each match says how far it is from home. */
  homeTz: string;
  /** She has as many places of her own as fit. */
  full: boolean;
  /** Home is her only clock so far. */
  alone: boolean;
}) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Busy only while the place is being stored. (The transition itself lasts longer: it also waits
  // for the screen to be drawn again with the new clock, and the next place must not wait for that.)
  const [adding, setAdding] = useState(false);
  const [, startAdding] = useTransition();
  const fieldRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const query = text.trim();
  const searching = query.length >= MIN_LENGTH;

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      search(query, homeTz, controller.signal)
        .then(setResult)
        .catch(() => {
          if (!controller.signal.aborted) setResult({ query, state: "error", items: [], source: null, message: TROUBLE });
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searching, homeTz]);

  const current = searching && result && result.query === query ? result : null;
  const items = current?.items ?? [];

  let message: string | null = null;
  if (searching && current === null) message = "Searching…";
  else if (current?.state === "error") message = current.message ?? TROUBLE;
  else if (current?.state === "unavailable") message = "We can’t look places up right now. Try again in a little while.";
  else if (current && items.length === 0) message = "No place by that name. Check the spelling, or try a city nearby.";

  const announce = !searching ? "" : message ? message : items.length === 1 ? "1 place found. Press Tab, then Enter to add it." : `${items.length} places found. Press Tab to go through them, then Enter to add one.`;

  function add(place: PlaceRef) {
    if (adding) return;
    setAdding(true);
    setError(null);
    setSaid(null);
    startAdding(async () => {
      const form = new FormData();
      form.set("place", JSON.stringify(place));
      try {
        const outcome = await addClock(null, form);
        if (outcome.ok) {
          setText("");
          setResult(null);
          setSaid(`${place.name} is on your clocks now.`);
          fieldRef.current?.querySelector("input")?.focus();
        } else setError(outcome.error);
      } catch (error) {
        // Next's own signals (a redirect to sign-in) travel as errors: let them through.
        unstable_rethrow(error);
        setError("We couldn’t add that place just now. Nothing changed. Try again in a moment.");
      } finally {
        setAdding(false);
      }
    });
  }

  if (full) {
    return (
      <Section aria-label="Add a place">
        <TextInput label="Add a place" placeholder="London" disabled hint={`That is the most places you can add yourself (${MAX_MANUAL_CLOCKS}). Remove one and there is room again.`} />
      </Section>
    );
  }

  return (
    <Section aria-label="Add a place">
      <div ref={fieldRef}>
        <TextInput
          label="Add a place"
          name="placeSearch"
          placeholder="London"
          value={text}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          hint={alone ? "Where family or work is. Type a city and choose it from the list." : "Type a city and choose it from the list."}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
            if (said) setSaid(null);
          }}
          onKeyDown={(event) => {
            // The field has nothing to send by itself: Enter and the down arrow go into the list.
            if (event.key !== "Enter" && event.key !== "ArrowDown") return;
            event.preventDefault();
            listRef.current?.querySelector("button")?.focus();
          }}
        />
      </div>

      {message ? <p className="mt-3 px-1 text-15 text-ink-2">{message}</p> : null}
      {items.length > 0 ? (
        <>
          <ul ref={listRef} aria-label="Places that match" className="mt-3 flex flex-col gap-2.5">
            {items.map((item) => (
              <li key={item.key}>
                <ChoiceRow
                  icon={MapPin}
                  title={item.place.name}
                  sub={item.detail}
                  aria-busy={adding || undefined}
                  onClick={() => add(item.place)}
                />
              </li>
            ))}
          </ul>
          {current?.source ? <FinePrint>{current.source}</FinePrint> : null}
        </>
      ) : null}
      <span role="status" className="sr-only">
        {announce}
      </span>
      <SavedNote>{said}</SavedNote>
      {error ? <Problem>{error}</Problem> : null}
    </Section>
  );
}

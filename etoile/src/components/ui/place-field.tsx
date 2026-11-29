"use client";

import { Check, MapPin, Plane, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { PlaceRef } from "@/lib/domain";
import { placeLabel } from "@/lib/places/labels";
import { cx } from "./cx";
import { FieldFrame, fieldBox, type FieldProps } from "./field";

// A place, and an airport: fields that look a name up as it is typed and hand back a PlaceRef
// (src/lib/domain), the form every place takes in the app. The zone comes with the place, so
// the app never asks anyone to choose a time zone.
//
//   <PlaceField label="Where to?" name="destination" placeholder="Orlando" />
//   <AirportField label="Flying into" name="airport" placeholder="MSP" />
//
// In a form, the chosen place is sent as JSON in the field called `name` (empty when nothing
// was chosen from the list) and what was typed in `${name}Text`. On the server, read the JSON
// with placeRefSchema: it came from a browser.
//
// It is a combobox: type, then Down and Up move through the list, Enter chooses, Escape closes
// it. The list is announced, and so is "nothing by that name". It asks /api/places and
// /api/airports, which answer only to a signed-in person.

type Suggestion = { key: string; title: string; detail: string; place: PlaceRef | null };
type Result = { query: string; state: "ready" | "unavailable" | "error"; items: Suggestion[]; message?: string };
type Kind = "place" | "airport";

const DEBOUNCE_MS = 180;
const MIN_LENGTH = 2;
/** A search that has not answered by now is not going to: say so, and let her go on with what she typed. */
const GIVE_UP_MS = 8000;
const TROUBLE = "We couldn’t search just now. Try again in a moment.";

function airportTitle(place: PlaceRef): string {
  return place.iata ? `${place.name} (${place.iata})` : place.name;
}

/** What the field shows once a place has been chosen. */
function shown(kind: Kind, place: PlaceRef): string {
  return kind === "airport" ? airportTitle(place) : placeLabel(place);
}

type PlacesBody = { ok?: boolean; error?: string; unavailable?: boolean; results?: { place: PlaceRef; label: string; detail: string }[] };
type AirportsBody = { ok?: boolean; error?: string; results?: { iata: string; city: string; countryName: string; place: PlaceRef }[] };

async function search(kind: Kind, query: string, signal: AbortSignal): Promise<Result> {
  const response = await fetch(`${kind === "airport" ? "/api/airports" : "/api/places"}?q=${encodeURIComponent(query)}`, {
    signal,
    headers: { accept: "application/json" },
  });
  const body = (await response.json().catch(() => null)) as PlacesBody | AirportsBody | null;
  if (!response.ok || !body?.ok) return { query, state: "error", items: [], message: body?.error ?? TROUBLE };
  if (kind === "airport") {
    const items = ((body as AirportsBody).results ?? []).map((row, index) => ({
      key: `${row.iata}-${index}`,
      title: airportTitle(row.place),
      detail: [row.city, row.countryName].filter(Boolean).join(", "),
      place: row.place,
    }));
    return { query, state: "ready", items };
  }
  const places = body as PlacesBody;
  const items = (places.results ?? []).map((row, index) => ({
    key: `${row.place.name}-${row.place.lat ?? ""}-${row.place.lon ?? ""}-${index}`,
    title: row.place.iata && row.place.kind === "airport" ? airportTitle(row.place) : row.place.name,
    detail: row.detail,
    place: row.place,
  }));
  return { query, state: places.unavailable ? "unavailable" : "ready", items };
}

type LookupProps = FieldProps & {
  /** The form field that carries the chosen place as JSON. */
  name?: string;
  /** The form field that carries what was typed. Default: `${name}Text`. */
  textName?: string;
  /** A place to start with. */
  defaultValue?: PlaceRef | null;
  /**
   * Words to start with, as if she had typed them, when no place is chosen yet: a guess to
   * confirm ("Chicago"). The list opens with what matches them, and nothing is chosen until she
   * picks from it.
   */
  defaultText?: string;
  /** Called with the chosen place, and with null when the words are changed afterwards. */
  onChange?: (place: PlaceRef | null) => void;
  /**
   * A few more words about each place in the list, after where it is: the world clock says how
   * far each is from home ("England, United Kingdom · +6 hrs").
   */
  describe?: (place: PlaceRef) => string | null | undefined;
  /** An example, not an instruction: "Orlando", "MSP". */
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
};

function Lookup({
  kind,
  icon: Icon,
  label,
  optional,
  hint,
  error,
  name,
  textName,
  defaultValue = null,
  defaultText = "",
  onChange,
  describe,
  placeholder,
  required,
  disabled,
  autoFocus,
  className,
}: LookupProps & { kind: Kind; icon: LucideIcon }) {
  const listId = useId();
  const [text, setText] = useState(() => (defaultValue ? shown(kind, defaultValue) : defaultText));
  const [place, setPlace] = useState<PlaceRef | null>(defaultValue);
  // Words that were put there for her open the list at once: they are a question, not an answer.
  const [open, setOpen] = useState(() => !defaultValue && defaultText.trim().length >= MIN_LENGTH);
  const [result, setResult] = useState<Result | null>(null);
  const [active, setActive] = useState<{ query: string; index: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const query = text.trim();
  const searching = open && place === null && query.length >= MIN_LENGTH;

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    let left = false; // she typed on, or closed the list: this answer is no longer wanted
    let waited: ReturnType<typeof setTimeout> | undefined;
    const trouble = () => setResult({ query, state: "error", items: [], message: TROUBLE });
    const timer = setTimeout(() => {
      // "Searching…" never stands for ever: a search that does not answer is given up on.
      waited = setTimeout(() => {
        if (left) return;
        left = true;
        controller.abort();
        trouble();
      }, GIVE_UP_MS);
      search(kind, query, controller.signal)
        .then((found) => {
          if (!left) setResult(found);
        })
        .catch(() => {
          if (!left) trouble();
        })
        .finally(() => clearTimeout(waited));
    }, DEBOUNCE_MS);
    return () => {
      left = true;
      clearTimeout(timer);
      clearTimeout(waited);
      controller.abort();
    };
  }, [kind, query, searching]);

  const current = searching && result && result.query === query ? result : null;
  const waiting = searching && current === null;
  const noun = kind === "airport" ? "airport" : "place";

  // The rows of the list. When the place service cannot be asked, the person may go on with
  // what they typed: that is offered as a row of its own.
  const options: Suggestion[] = current ? [...current.items] : [];
  if (current?.state === "unavailable") options.push({ key: "as-typed", title: `Use “${query}” as typed`, detail: "We’ll look it up later", place: null });

  const activeIndex = options.length === 0 ? -1 : active && active.query === query ? Math.min(active.index, options.length - 1) : 0;
  const optionId = (index: number) => `${listId}-option-${index}`;

  // The list is short and scrolls. Keep the row the arrows are on in view: past the sixth
  // result it would otherwise be below the fold of the list, out of sight. Only the list is
  // scrolled, never the page: a page that moved under a resting pointer would hand the choice
  // to whichever row slid beneath it.
  const activeId = open && activeIndex >= 0 ? optionId(activeIndex) : null;
  useEffect(() => {
    const row = activeId ? document.getElementById(activeId) : null;
    const list = row?.parentElement;
    if (!row || !list) return;
    const top = row.offsetTop - 6;
    const bottom = row.offsetTop + row.offsetHeight + 6;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [activeId]);
  // Where the pointer last was: a row takes the highlight when the pointer really moves onto
  // it, not when the list scrolls a row under a pointer that is standing still.
  const pointer = useRef<{ x: number; y: number } | null>(null);

  let message: string | null = null;
  if (waiting) message = "Searching…";
  else if (current?.state === "error") message = current.message ?? TROUBLE;
  else if (current?.state === "unavailable") message = "We can’t look places up right now.";
  else if (current && current.items.length === 0) message = kind === "airport" ? "No airport by that name. Try the city, or its three-letter code." : "No place by that name. Check the spelling, or try a city nearby.";

  const announce = !searching
    ? ""
    : message
      ? message
      : options.length === 1
        ? `1 ${noun} found. Press Enter to choose it.`
        : `${options.length} ${noun}s found. Use the up and down arrows, then Enter.`;

  function choose(option: Suggestion) {
    if (option.place) {
      setText(shown(kind, option.place));
      setPlace(option.place);
      onChange?.(option.place);
    }
    setOpen(false);
    inputRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!open) {
        setOpen(true);
        event.preventDefault();
        return;
      }
      if (options.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive({ query, index: (activeIndex + step + options.length) % options.length });
    } else if (event.key === "Enter") {
      if (searching && activeIndex >= 0) {
        // Choose from the list; do not send the form.
        event.preventDefault();
        choose(options[activeIndex]);
      }
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
      }
    }
  }

  const showList = searching && (options.length > 0 || message !== null);

  // In a sheet the field can be near the foot of the paper, and the list opens under it: when
  // it opens, the sheet is scrolled so the list is in view. (Only in a sheet. A page is never
  // scrolled for the list: see above.)
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = panelRef.current;
    if (showList && panel?.closest("dialog")) panel.scrollIntoView({ block: "nearest" });
  }, [showList, options.length]);

  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} className={className}>
      {(wire) => (
        // data-lookup: a sheet that holds one of these stands tall, so the list has room (ui/sheet-paper)
        <span data-lookup="" className="relative block">
          <Icon className={cx("pointer-events-none absolute top-[18px] left-4 size-5", disabled ? "text-ink-3" : "text-ink-2")} strokeWidth={2} aria-hidden="true" />
          <input
            ref={inputRef}
            id={wire.id}
            name={name ? (textName ?? `${name}Text`) : textName}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList && options.length > 0}
            aria-controls={listId}
            aria-activedescendant={showList && activeIndex >= 0 ? optionId(activeIndex) : undefined}
            aria-describedby={wire.describedBy}
            aria-invalid={wire.invalid}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            placeholder={placeholder}
            required={required}
            disabled={disabled}
            autoFocus={autoFocus}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setOpen(true);
              setActive(null);
              if (place) {
                setPlace(null);
                onChange?.(null);
              }
            }}
            onFocus={() => {
              if (place === null) setOpen(true);
            }}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
            className={fieldBox(Boolean(error), "pr-12 pl-[46px]")}
          />
          {place ? (
            // Chosen from the list: a tick, as well as the full name in the field.
            <span aria-hidden="true" className="pointer-events-none absolute top-4 right-4 grid size-6 place-items-center rounded-full bg-primary text-on-primary">
              <Check className="size-3.5" strokeWidth={3} />
            </span>
          ) : null}
          {name ? <input type="hidden" name={name} value={place ? JSON.stringify(place) : ""} /> : null}

          {/* The panel under the field: a sentence when there is one to say (it is not a row, so
              it stands outside the listbox), then the rows. */}
          <div
            ref={panelRef}
            hidden={!showList}
            // A press on the panel must not take focus from the field.
            onMouseDown={(event) => event.preventDefault()}
            className="absolute inset-x-0 top-full z-30 mt-2 flex max-h-[min(22rem,60dvh)] flex-col overflow-hidden rounded-tile bg-surface shadow-float motion:animate-pop"
          >
            {message ? <p className={cx("flex-none px-[18px] pt-3 text-15 text-ink-2", options.length > 0 ? "pb-1" : "pb-3")}>{message}</p> : null}
            <div id={listId} role="listbox" aria-label={typeof label === "string" ? label : undefined} hidden={options.length === 0} className="relative min-h-0 flex-1 overflow-y-auto p-1.5">
            {options.map((option, index) => (
              <div
                key={option.key}
                id={optionId(index)}
                role="option"
                aria-selected={index === activeIndex}
                tabIndex={-1}
                onMouseMove={(event) => {
                  const was = pointer.current;
                  pointer.current = { x: event.clientX, y: event.clientY };
                  if (was && was.x === event.clientX && was.y === event.clientY) return;
                  if (index !== activeIndex) setActive({ query, index });
                }}
                onClick={() => choose(option)}
                className={cx("flex min-h-14 cursor-pointer flex-col justify-center rounded-chip px-3 py-2", index === activeIndex && "bg-surface-2")}
              >
                <span className="text-17 leading-[1.3] font-bold">{option.title}</span>
                {option.detail || (option.place && describe) ? <span className="text-15 text-ink-2">{[option.detail, option.place ? describe?.(option.place) : null].filter(Boolean).join(" · ")}</span> : null}
              </div>
            ))}
            </div>
          </div>
          <span role="status" className="sr-only">
            {announce}
          </span>
        </span>
      )}
    </FieldFrame>
  );
}

/** A city or a town (and an airport, when its code is typed). Gives a PlaceRef. */
export function PlaceField(props: LookupProps): ReactNode {
  return <Lookup kind="place" icon={MapPin} {...props} />;
}

/** An airport, by code ("MSP"), city ("new york") or part of its name ("heathrow"). Gives a PlaceRef with `iata`. */
export function AirportField(props: LookupProps): ReactNode {
  return <Lookup kind="airport" icon={Plane} {...props} />;
}

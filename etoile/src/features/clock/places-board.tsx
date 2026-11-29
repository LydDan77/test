"use client";

import { ArrowUpDown, Check, House, Luggage, MapPin, Pin, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useActionState, useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/ui/field";
import { LookList, LookRow } from "@/components/ui/rows";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { OrderList, OrderRow, SavedNote } from "@/components/ui/you-parts";
import { removeClock, reorderClocks, setClockReason, type ClockResult } from "./actions";
import { CLOCK_NOTE_MAX, type ClockReason } from "./rules";
import { ordinal, reasonSaved, type PlaceIcon, type PlaceRowWords } from "./words";

// The clocks of the world-clock screen, and the two things done to them:
//
//   as clocks        each place a full-width clock (drawn on the server and handed in as
//                    `pane`), and under it on paper who is there, with Change. Change asks one
//                    question in a sheet, with three answers: "Someone's there", "A trip of
//                    mine", "Just keep it".
//   being put        "Change the order", a quiet button at the foot (finding D24: the screen
//   in order         opens on her places, not on taking one away), turns the clocks into rows
//                    with up, down and Remove. Three real buttons a row; nothing is dragged.
//                    Each move is saved as it is made and said in words under the list.
//
// A client component because it holds which of the two is showing and which sheet is open. The
// clocks themselves, their weather and every word of the rows come from the server.

export type BoardPlace = {
  id: string;
  /** What the clock is called: "London". */
  name: string;
  isHome: boolean;
  reason: ClockReason;
  /** Her own words for who is there, to start the field with. */
  note: string | null;
  /** Who is there, as the clock says it (her words, or what her plans say), or null. */
  line: string | null;
  /** The row under the clock. */
  row: PlaceRowWords;
  /** One sentence for the sheet: how things stand now. */
  now: string;
  /** "A trip of mine": its helper line, whether a trip of hers goes there, and that trip's name. */
  trip: { sub: string; canTie: boolean; title: string | null };
  /** The clock itself, drawn on the server (its weather streams in by itself). */
  pane: ReactNode;
  /**
   * In place of the row under the clock: a question the place itself has to ask first. The
   * home clock's "Is Chicago home?", while her home is only a guess (decision 12).
   */
  ask?: ReactNode;
};

const ICONS: Record<PlaceIcon, LucideIcon> = { home: House, people: UsersRound, trip: Luggage, keep: MapPin };

function fields(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

/** What to say when the answer never came back (no signal, a server that is down): nothing was stored. */
const NOT_SAVED = "We couldn’t save that just now. Nothing changed. Try again in a moment.";

/**
 * Runs an action and answers null when it could not be reached at all. Next's own signals (a
 * redirect to sign-in when the session has ended) travel as errors and are let through.
 */
async function reach<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

export function PlacesBoard({ places }: { places: readonly BoardPlace[] }) {
  const [ordering, setOrdering] = useState(false);
  const [sheet, setSheet] = useState<{ id: string; step: "ask" | "who" } | null>(null);
  /** What was just saved, and beside which place it is said. */
  const [saved, setSaved] = useState<{ id: string; words: string } | null>(null);
  const toggleRef = useRef<HTMLDivElement>(null);
  // The button that switches between the two stands at the foot of the clocks and at the head
  // of the rows: wherever it is after a press, the keyboard goes with it.
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    toggleRef.current?.querySelector("button")?.focus();
  }, [ordering]);
  const others = places.filter((place) => !place.isHome);
  const asked = sheet ? places.find((place) => place.id === sheet.id) : undefined;

  // One button, in one place, for both ways the screen can stand: it keeps the keyboard's focus
  // when it is pressed. As clocks it is the last thing on the list, quiet; while the places are
  // being put in order it is the way back, filled, directly above the rows it brought.
  const toggle =
    ordering || others.length > 0 ? (
      <div ref={toggleRef} className="mt-5 flex">
        {ordering ? (
          <Button
            key="toggle"
            kind="primary"
            size="main"
            icon={Check}
            onClick={() => {
              pressed.current = true;
              setOrdering(false);
            }}
          >
            Back to the clocks
          </Button>
        ) : (
          <Button
            key="toggle"
            block
            icon={others.length > 1 ? ArrowUpDown : undefined}
            onClick={() => {
              pressed.current = true;
              setSaved(null);
              setOrdering(true);
            }}
          >
            {/* with one place there is no order to change: the button says the one thing it can do */}
            {others.length > 1 ? "Change the order" : "Remove a place"}
          </Button>
        )}
      </div>
    ) : null;

  return (
    <>
      {ordering ? toggle : null}

      {ordering ? (
        <PlacesInOrder places={places} focusWayOut={() => toggleRef.current?.querySelector("button")?.focus()} />
      ) : (
        <ol aria-label="Your places" className="mt-5 flex flex-col gap-5">
          {places.map((place) => (
            <li key={place.id} aria-label={place.name}>
              {place.pane}
              {place.ask ? (
                <div className="mt-2.5">{place.ask}</div>
              ) : (
                <LookList className="mt-2.5">
                  <LookRow
                    icon={ICONS[place.row.icon]}
                    label={place.row.label}
                    value={<span className="[overflow-wrap:anywhere]">{place.row.value}</span>}
                    sub={place.row.sub ?? undefined}
                    change={
                      place.isHome
                        ? { href: "/you/home", "aria-label": "Change your home city" }
                        : {
                            // Every row has a Change: each says which place it is for (finding T40).
                            "aria-label": `Change who’s there in ${place.name}`,
                            onClick: () => {
                              setSaved(null);
                              setSheet({ id: place.id, step: "ask" });
                            },
                          }
                    }
                  />
                </LookList>
              )}
              <SavedNote>{saved?.id === place.id ? saved.words : null}</SavedNote>
            </li>
          ))}
        </ol>
      )}

      {ordering ? null : toggle}

      <Sheet
        open={Boolean(asked)}
        onClose={() => setSheet(null)}
        focus="first"
        kicker="World clock"
        title={sheet?.step === "who" ? `Who’s in ${asked?.name ?? "this place"}?` : `Why is ${asked?.name ?? "this place"} on your clocks?`}
        sub={sheet?.step === "who" ? "A name or two, as you’d say it. It shows on the clock." : asked ? `${asked.now} Change it any time.` : undefined}
      >
        {asked && sheet ? (
          sheet.step === "who" ? (
            <WhoForm
              key={asked.id}
              place={asked}
              onBack={() => setSheet({ id: asked.id, step: "ask" })}
              onSaved={(who) => {
                setSheet(null);
                setSaved({ id: asked.id, words: reasonSaved(asked.name, "people", who) });
              }}
            />
          ) : (
            <ReasonAnswers
              key={asked.id}
              place={asked}
              onWho={() => setSheet({ id: asked.id, step: "who" })}
              onSaved={(reason) => {
                setSheet(null);
                setSaved({ id: asked.id, words: reasonSaved(asked.name, reason, reason === "trip" ? asked.trip.title : null) });
              }}
              onClose={() => setSheet(null)}
            />
          )
        ) : null}
      </Sheet>
    </>
  );
}

/* ---------- the sheet: three answers ---------- */

function ReasonAnswers({ place, onWho, onSaved, onClose }: { place: BoardPlace; onWho: () => void; onSaved: (reason: "trip" | "keep") => void; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function choose(reason: "trip" | "keep") {
    if (pending) return;
    // Already so: nothing to save.
    if (place.reason === reason) return onClose();
    setError(null);
    startTransition(async () => {
      const result = await reach(() => setClockReason(null, fields({ clockId: place.id, reason })));
      if (result?.ok) onSaved(reason);
      else setError(result ? result.error : NOT_SAVED);
    });
  }

  return (
    <>
      {/* when she comes back from the name field, the first answer takes the focus again */}
      <Answer likely autoFocus icon={UserRound} title="Someone’s there" sub={place.note ? `Change “${place.note}”` : "Say who, and the clock shows their name"} onClick={onWho} />
      {place.trip.canTie ? (
        <Answer icon={Luggage} title="A trip of mine" sub={place.trip.sub} onClick={() => choose("trip")} aria-busy={pending || undefined} />
      ) : (
        <Answer icon={Luggage} title="A trip of mine" sub={place.trip.sub} href="/plans/new" />
      )}
      <Answer icon={Pin} title="Just keep it" sub="It stays until you remove it" onClick={() => choose("keep")} aria-busy={pending || undefined} />
      {error ? <Problem>{error}</Problem> : null}
    </>
  );
}

/* ---------- the sheet: who is there ---------- */

function WhoForm({ place, onBack, onSaved }: { place: BoardPlace; onBack: () => void; onSaved: (who: string) => void }) {
  const [state, formAction, pending] = useActionState<ClockResult | null, FormData>(async (prev, formData) => {
    const result = await setClockReason(prev, formData);
    if (result.ok) onSaved(String(formData.get("who") ?? "").trim());
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  const fieldError = failed?.fieldErrors?.who?.[0];
  return (
    <form action={formAction} noValidate>
      <input type="hidden" name="clockId" value={place.id} />
      <input type="hidden" name="reason" value="people" />
      <TextInput
        label="Who’s there"
        name="who"
        placeholder="Megan"
        defaultValue={failed?.values?.who ?? place.note ?? ""}
        maxLength={CLOCK_NOTE_MAX}
        autoComplete="off"
        enterKeyHint="done"
        autoFocus
        error={fieldError}
      />
      <div className="mt-5 flex flex-col gap-2.5">
        <Button type="submit" kind="primary" size="main" icon={Check} busy={pending} busyLabel="Saving…">
          Show them on the clock
        </Button>
        <Button size="main" onClick={onBack}>
          Go back
        </Button>
      </div>
      {failed && !fieldError ? <Problem>{failed.error}</Problem> : null}
    </form>
  );
}

/* ---------- being put in order ---------- */

function PlacesInOrder({ places, focusWayOut }: { places: readonly BoardPlace[]; /** Puts the focus on "Back to the clocks", when the last row has gone. */ focusWayOut: () => void }) {
  const home = places.find((place) => place.isHome);
  const serverOrder = places.filter((place) => !place.isHome).map((place) => place.id);
  // What she sees is her last press; what is stored catches up behind it.
  const [order, setOrder] = useOptimistic(serverOrder, (_current: string[], next: string[]) => next);
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const byId = new Map(places.map((place) => [place.id, place]));
  const rows = order.map((id) => byId.get(id)).filter((place): place is BoardPlace => place !== undefined);

  // Rows change places under the keyboard: after a move, the button that was pressed keeps the
  // focus; after a removal it goes to the row that took its place, or to the way out.
  const buttons = useRef(new Map<string, HTMLButtonElement | null>());
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const key = focusNext.current;
    if (!key) return;
    focusNext.current = null;
    if (key === "out") focusWayOut();
    else buttons.current.get(key)?.focus();
  });

  function move(place: BoardPlace, by: -1 | 1) {
    const from = order.indexOf(place.id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, place.id);
    focusNext.current = `${place.id}:${by < 0 ? "up" : "down"}`;
    setError(null);
    startTransition(async () => {
      setOrder(next);
      const result = await reach(() => reorderClocks(null, fields({ order: next.join(",") })));
      if (result?.ok) setSaid(`${place.name} moved ${by < 0 ? "up" : "down"}: it is ${ordinal(to + (home ? 2 : 1))} now. Saved.`);
      else {
        setSaid(null);
        setError(result ? result.error : NOT_SAVED);
      }
    });
  }

  function remove(place: BoardPlace) {
    const at = order.indexOf(place.id);
    const next = order.filter((id) => id !== place.id);
    const neighbour = next[at] ?? next[at - 1];
    focusNext.current = neighbour ? `${neighbour}:up` : "out";
    setError(null);
    startTransition(async () => {
      setOrder(next);
      const result = await reach(() => removeClock(null, fields({ clockId: place.id })));
      if (result?.ok) setSaid(`${place.name} is off your clocks.`);
      else {
        setSaid(null);
        setError(result ? result.error : NOT_SAVED);
      }
    });
  }

  return (
    <>
      <OrderList aria-label="Your places, in order" className="mt-5">
        {home ? <OrderRow name={home.name} sub="Home. Always first." fixed /> : null}
        {rows.map((place, index) => (
          <OrderRow
            key={place.id}
            name={place.name}
            sub={place.line ?? undefined}
            canUp={index > 0}
            canDown={index < rows.length - 1}
            up={{ onClick: () => move(place, -1) }}
            down={{ onClick: () => move(place, 1) }}
            remove={{ onClick: () => remove(place), "aria-busy": pending || undefined }}
            upRef={(node) => void buttons.current.set(`${place.id}:up`, node)}
            downRef={(node) => void buttons.current.set(`${place.id}:down`, node)}
          />
        ))}
      </OrderList>
      <SavedNote>{said}</SavedNote>
      {rows.length === 0 ? <p className="mt-2.5 px-1 text-15 text-ink-2">Only home is left. Add a place above whenever you like.</p> : null}
      {error ? <Problem>{error}</Problem> : null}
    </>
  );
}

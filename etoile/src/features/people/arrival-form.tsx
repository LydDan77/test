"use client";

import { Car, House, Plane, Route as RouteIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { RadioCards, Segmented } from "@/components/ui/choice-inputs";
import { DateInput, FieldStack, TextInput, TimeInput } from "@/components/ui/field";
import { AirportField } from "@/components/ui/place-field";
import type { PlaceRef } from "@/lib/domain";
import { saveArrival, type ArrivalResult } from "./actions";

// How a household arrives (or goes home), typed in by hand: "Driving, about 4 PM", or a flight
// number and a time. One choice first; the rest of the form follows from it, with the day
// already filled in. The time is the time at the plan's place: nobody is asked for a zone.

export type ArrivalDefaults = {
  mode: "flight" | "drive" | "other" | "local" | "";
  date: string;
  time: string;
  flight: string;
  from: string;
  rideNeed: "needs_ride" | "not_needed" | "unknown";
  airport: PlaceRef | null;
};

export function ArrivalForm({
  planId,
  partyId,
  direction,
  defaults,
  placeName,
  doneHref,
  days,
  examples,
}: {
  planId: string;
  partyId: string;
  direction: "arrival" | "departure";
  defaults: ArrivalDefaults;
  /** The plan's place, for "Orlando time". Null when the plan has no place yet. */
  placeName: string | null;
  /** Where to go once it is saved: the list, at "How everyone arrives". */
  doneHref: Route;
  /** The days the day field offers: a little either side of the trip. */
  days?: { min: string; max: string } | null;
  /** The example words in the empty boxes, from this trip: its own airport, this household's own town. Never another trip's. */
  examples?: { airport?: string; from?: string };
}) {
  const router = useRouter();
  const there = direction === "arrival";
  const [mode, setMode] = useState<string>(defaults.mode);
  // After a save that did not go through, React clears the form: a radio that this component
  // holds checked comes back unchecked in the page, and the next save went without it. So the
  // choice travels in a hidden field, and the cards are drawn afresh after each failed save.
  const [round, setRound] = useState(0);
  const [state, formAction, pending] = useActionState(async (_prev: ArrivalResult | null, formData: FormData) => {
    const result = await saveArrival(null, formData);
    if (result.ok) router.push(doneHref);
    else setRound((count) => count + 1);
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  const errorOf = (name: string) => failed?.fieldErrors?.[name]?.[0];
  // What she typed comes back after a failed save. A box that was not on the screen yet (she had
  // not chosen how they travel) was sent empty: it keeps what it is filled in with, the trip's
  // own day above all (finding F18).
  const typed = (name: keyof ArrivalDefaults & string, fallback: string) => failed?.values?.[name] || fallback;
  // The mistake under the choice is about the choice she made then: once she chooses again it goes.
  const modeError = failed && (failed.values?.mode ?? "") === mode ? errorOf("mode") : undefined;
  const travelling = mode !== "" && mode !== "local";
  const named = ["date", "time", "flight", "from", "airport", "rideNeed"].some((name) => errorOf(name)) || Boolean(modeError);
  // A mistake about a choice she has since changed is over: it is not said again as a summary.
  const stale = Boolean(failed && errorOf("mode") && !modeError);

  return (
    // noValidate: the day field offers only the days around the trip (min and max), and a day
    // typed outside them is answered in the app's own words, not the browser's.
    <form action={formAction} noValidate className="flex flex-col">
      <input type="hidden" name="planId" value={planId} readOnly />
      <input type="hidden" name="partyId" value={partyId} readOnly />
      <input type="hidden" name="direction" value={direction} readOnly />
      <input type="hidden" name="mode" value={mode} readOnly />
      <FieldStack>
        <RadioCards
          key={round}
          label={there ? "How are they getting there?" : "How are they getting home?"}
          name="modeChoice"
          value={mode}
          onChange={setMode}
          error={modeError}
          options={[
            { value: "flight", title: "Flying", sub: there ? "A flight number helps, if you know it" : "From the airport they flew into, usually", icon: Plane },
            { value: "drive", title: "Driving", sub: "In their own car", icon: Car },
            { value: "other", title: "Another way", sub: "A train, a bus, a lift from someone", icon: RouteIcon },
            { value: "local", title: there ? "Already there" : "Staying put", sub: "They live nearby", icon: House },
          ]}
        />
        {travelling ? (
          <>
            <DateInput label={there ? "Which day?" : "Which day do they leave?"} name="date" min={days?.min} max={days?.max} defaultValue={typed("date", defaults.date)} error={errorOf("date")} />
            <TimeInput
              label={there ? (mode === "flight" ? "What time do they land?" : "About what time?") : mode === "flight" ? "What time is the flight?" : "About what time?"}
              optional
              name="time"
              defaultValue={typed("time", defaults.time)}
              hint={placeName ? `${placeName} time. Leave it empty if you don’t know yet.` : "Leave it empty if you don’t know yet."}
              error={errorOf("time")}
            />
            {mode === "flight" ? (
              <TextInput label="Flight number" optional name="flight" maxLength={40} defaultValue={typed("flight", defaults.flight)} placeholder="AS 1054" autoComplete="off" autoCapitalize="characters" error={errorOf("flight")} />
            ) : (
              <TextInput label={there ? "Coming from" : "Going to"} optional name="from" maxLength={80} defaultValue={typed("from", defaults.from)} placeholder={examples?.from} autoComplete="off" error={errorOf("from")} />
            )}
            {mode !== "drive" ? (
              <Segmented
                label={there ? "Do they need a ride when they get in?" : "Do they need a ride to get going?"}
                name="rideNeed"
                defaultValue={typed("rideNeed", defaults.rideNeed)}
                error={errorOf("rideNeed")}
                options={[
                  { value: "needs_ride", label: "Yes" },
                  { value: "not_needed", label: "No" },
                  { value: "unknown", label: "Not sure" },
                ]}
              />
            ) : null}
            {mode === "flight" ? (
              // The two things a flight can do without, folded away: the board still lists it by time.
              <MoreFold more="Add the airport, or where from" fewer="Hide these">
                <FieldStack className="mt-5">
                  <AirportField label={there ? "Which airport do they land at?" : "Which airport do they leave from?"} optional name="airport" defaultValue={defaults.airport} placeholder={examples?.airport} error={errorOf("airport")} />
                  <TextInput label={there ? "Coming from" : "Going to"} optional name="from" maxLength={80} defaultValue={typed("from", defaults.from)} placeholder={examples?.from} autoComplete="off" error={errorOf("from")} />
                </FieldStack>
              </MoreFold>
            ) : null}
          </>
        ) : null}
      </FieldStack>
      {failed && !named && !stale ? <Problem className="mt-4">{failed.error}</Problem> : null}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Saving it…" className="mt-6">
        {there ? "Save how they arrive" : "Save how they get home"}
      </Button>
    </form>
  );
}

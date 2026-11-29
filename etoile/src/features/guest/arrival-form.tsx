"use client";

import { Car, ClipboardPaste, House, Plane, TrainFront } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { RadioCards, Segmented } from "@/components/ui/choice-inputs";
import { DateInput, FieldStack, TextArea, TextInput, TimeInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { readGuestConfirmation, saveGuestArrival, type GuestArrivalResult, type ReadConfirmationResult } from "./actions";

// "How are you getting there?": one question, then only the lines that way of travelling
// needs. A pasted confirmation fills the flight in for them to check. Nothing here needs a
// keyboard except the flight number.

export type ArrivalDefaults = { mode: string; date: string; time: string; flight: string; from: string; ride: "" | "yes" | "no" };

export function ArrivalForm({
  slug,
  token,
  back,
  direction,
  place,
  host,
  defaults,
  rideAsked,
  locked,
  minDate,
  maxDate,
}: {
  slug: string;
  token: string;
  back: Route;
  direction: "arrival" | "departure";
  /** The plan's place, for "Orlando time". */
  place: string | null;
  host: string | null;
  defaults: ArrivalDefaults;
  /** She asks whether people need a ride. */
  rideAsked: boolean;
  /** The travel comes from a flight the organizer saved: only the ride is asked. */
  locked: boolean;
  minDate?: string;
  maxDate?: string;
}) {
  const router = useRouter();
  // After a save that did not go through, React clears the form: a radio this component holds
  // checked comes back unchecked in the page. So the choice travels in a hidden field, and the
  // cards are drawn afresh after each failed save.
  const [round, setRound] = useState(0);
  const toast = useToast();
  const [state, formAction, pending] = useActionState<GuestArrivalResult | null, FormData>(async (prev, formData) => {
    const result = await saveGuestArrival(prev, formData);
    if (!result.ok) setRound((count) => count + 1);
    // Saved: said once as their page comes back, so it is heard as well as seen (finding A6).
    else toast(`Saved. ${host ? `${host} can see it now.` : "Your host can see it now."}`, { mark: "tick" });
    return result;
  }, null);
  const [read, readAction, reading] = useActionState<ReadConfirmationResult | null, FormData>(readGuestConfirmation, null);
  const failed = state && !state.ok ? state : null;
  const home = direction === "departure";

  const [mode, setMode] = useState(failed?.values?.mode ?? defaults.mode);
  const [flight, setFlight] = useState(defaults.flight);
  const [date, setDate] = useState(defaults.date);
  const [time, setTime] = useState(defaults.time);
  const [from, setFrom] = useState(defaults.from);
  const [airport, setAirport] = useState("");
  // A confirmation that was read fills the lines in, once, for the guest to check.
  const [filledFrom, setFilledFrom] = useState<ReadConfirmationResult | null>(null);
  if (read?.ok && read !== filledFrom) {
    setFilledFrom(read);
    setMode("flight");
    setFlight(read.flight);
    if (read.date) setDate(read.date);
    if (read.time) setTime(read.time);
    if (read.from) setFrom(read.from);
    setAirport(read.airport);
  }
  useEffect(() => {
    if (state?.ok) router.replace(back);
  }, [state, router, back]);

  const whose = `Tell ${host ?? "the host"}`;
  const rideQuestion = rideAsked ? (
    <Segmented
      label={home ? "Need a ride to the airport?" : mode === "flight" ? "Need a ride from the airport?" : "Need a ride when you get in?"}
      optional
      name="ride"
      defaultValue={defaults.ride || undefined}
      options={[
        { value: "yes", label: "Yes, please" },
        { value: "no", label: "No, we’re set" },
      ]}
    />
  ) : null;

  if (locked) {
    return (
      <form action={formAction} className="mt-6">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="direction" value={direction} />
        <input type="hidden" name="mode" value="flight" />
        <FieldStack>
          {rideQuestion}
          {failed ? <Problem>{failed.error}</Problem> : null}
          <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
            {whose}
          </Button>
        </FieldStack>
      </form>
    );
  }

  const moving = mode !== "local" && mode !== "";
  const flying = mode === "flight";
  const whereTime = place ? `${place} time` : "The time there";
  return (
    <div className="mt-6 flex flex-col gap-[22px]">
      <form action={formAction}>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="direction" value={direction} />
        <input type="hidden" name="airport" value={flying ? airport : ""} />
        <input type="hidden" name="mode" value={mode} />
        <FieldStack>
          <RadioCards
            key={round}
            label={home ? "How are you getting home?" : "How are you getting there?"}
            name="modeChoice"
            value={mode}
            onChange={setMode}
            required
            error={failed?.fieldErrors?.mode?.[0]}
            options={[
              { value: "flight", title: "Flying", icon: Plane },
              { value: "drive", title: "Driving", icon: Car },
              { value: "other", title: "Train or bus", icon: TrainFront },
              ...(home ? [] : [{ value: "local", title: "We live nearby", sub: "No travel to plan", icon: House }]),
            ]}
          />
          {flying ? (
            <TextInput label="Flight number" optional name="flight" value={flight} onChange={(event) => setFlight(event.target.value)} placeholder="AS 1054" autoCapitalize="characters" maxLength={40} error={failed?.fieldErrors?.flight?.[0]} />
          ) : null}
          {moving ? (
            <>
              <DateInput label={home ? "Which day do you leave?" : "Which day do you get in?"} optional name="date" value={date} onChange={(event) => setDate(event.target.value)} min={minDate} max={maxDate} error={failed?.fieldErrors?.date?.[0]} />
              <TimeInput
                label={home ? (flying ? "When does it take off?" : "About what time?") : flying ? "When does it land?" : "About what time?"}
                optional
                name="time"
                value={time}
                onChange={(event) => setTime(event.target.value)}
                hint={`${whereTime}. A rough time is fine.`}
                error={failed?.fieldErrors?.time?.[0]}
              />
              <TextInput label={home ? "Where to?" : "Where from?"} optional name="from" value={from} onChange={(event) => setFrom(event.target.value)} placeholder="Atlanta" maxLength={80} error={failed?.fieldErrors?.from?.[0]} />
              {rideQuestion}
            </>
          ) : null}
          {failed && !Object.keys(failed.fieldErrors ?? {}).length ? <Problem>{failed.error}</Problem> : null}
          <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
            {whose}
          </Button>
        </FieldStack>
      </form>

      {mode === "" || flying ? (
        <MoreFold more="Paste a confirmation instead" fewer="Never mind">
          <form action={readAction} className="mt-4">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="direction" value={direction} />
            <FieldStack>
              <TextArea
                label="Your confirmation email"
                name="text"
                rows={5}
                required
                placeholder="Paste the whole email here"
                hint="We only read the flight and its times, and fill them in above for you to check. The rest is not kept."
                error={read && !read.ok ? read.error : undefined}
              />
              {read?.ok ? (
                <p className="text-15 font-semibold text-ink-2" role="status">
                  Found {read.flight || "your flight"}. Check the lines above, then send them.
                </p>
              ) : null}
              <Button kind="outline" block icon={ClipboardPaste} type="submit" busy={reading} busyLabel="Reading…">
                Read my confirmation
              </Button>
            </FieldStack>
          </form>
        </MoreFold>
      ) : null}
    </div>
  );
}

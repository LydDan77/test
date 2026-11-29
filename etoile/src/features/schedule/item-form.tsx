"use client";

import { MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Checkbox, Segmented, Switch } from "@/components/ui/choice-inputs";
import { DateInput, FieldFrame, FieldStack, TextArea, TextInput, TimeInput } from "@/components/ui/field";
import { PlaceField } from "@/components/ui/place-field";
import { RowList } from "@/components/ui/rows";
import { useToast } from "@/components/ui/toast";
import type { PlaceRef } from "@/lib/domain";
import { addScheduleItem, updateScheduleItem, type ScheduleItemResult } from "./actions";
import type { ItemFormContext } from "./model";
import { scheduleRoutes } from "./routes";

// "What's happening on Thu Dec 24?": the one form of Schedule, for adding something and for
// changing it. What it is, the time if it has one, where if it matters, who it is for, and
// whether the plan's page shows it. Everything the app already knows is filled in: the day,
// whose clocks the time is read on, where everyone is staying, "everyone".
//
// A mistake puts nothing back to how it was: the sentence appears under its field and what was
// typed stays typed.

const WHEN = [
  { value: "time", label: "At a time" },
  { value: "all_day", label: "All day" },
  { value: "none", label: "Not sure yet" },
] as const;

const WHO = [
  { value: "everyone", label: "Everyone" },
  { value: "some", label: "Some of us" },
] as const;

export function ItemForm({ context }: { context: ItemFormContext }) {
  const router = useRouter();
  const routes = scheduleRoutes(context.planId);
  const start = context.values;
  const changing = context.itemId !== undefined;

  // What decides which fields show is held here; what is typed stays in the fields themselves
  // (so typing that lands before the page's scripts do is kept), and after a mistake each one
  // starts again from what was sent.
  const [when, setWhen] = useState<string>(start.when);
  // The place field keeps its own words; a new key hands it a place to start from (the stay).
  const [place, setPlace] = useState<{ value: PlaceRef | null; fill: number }>({ value: start.place, fill: 0 });
  const [who, setWho] = useState<string>(start.who);
  const [chosen, setChosen] = useState<string[]>(start.personIds);
  const [onPage, setOnPage] = useState(start.onPage);
  const [keyMoment, setKeyMoment] = useState(start.keyMoment);

  // The fields she has put right since the last try: their sentences go as soon as she touches them.
  const [mended, setMended] = useState<string[]>([]);
  const mend = (name: string) => setMended((names) => (names.includes(name) ? names : [...names, name]));

  const toast = useToast();
  const [state, formAction, pending] = useActionState<ScheduleItemResult | null, FormData>(async (prev, formData) => {
    const result = await (changing ? updateScheduleItem : addScheduleItem)(prev, formData);
    setMended([]);
    if (result.ok) {
      // Said once, so it is heard as well as seen (finding A6). Nothing was lit: a tick.
      toast(changing ? "Saved." : `Added to ${context.dayLabel}.`, { mark: "tick" });
      // Back to the schedule, at the day it is on, where the new row shows.
      router.push(routes.day(result.day));
    }
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  /** What a field starts from: what was sent last time, or the answer so far. */
  const typed = (name: "title" | "startTime" | "endTime" | "description" | "link" | "room" | "owner") => failed?.values?.[name] ?? start[name];
  const errorOf = (name: string) => (mended.includes(name) ? undefined : failed?.fieldErrors?.[name]?.[0]);
  const wrong = failed ? Object.keys(failed.fieldErrors ?? {}).filter((name) => (failed.fieldErrors?.[name]?.length ?? 0) > 0) : [];
  const named = wrong.length > 0;
  const stillWrong = wrong.some((name) => !mended.includes(name));

  const atStay = context.stay !== null && place.value?.name === context.stay.place.name;
  const toggle = (id: string) => (setChosen((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id])), mend("who"));

  return (
    <form action={formAction} className="flex flex-col" noValidate>
      <input type="hidden" name="planId" value={context.planId} readOnly />
      {changing ? <input type="hidden" name="itemId" value={context.itemId} readOnly /> : <input type="hidden" name="day" value={context.day} readOnly />}

      <FieldStack>
        <TextInput
          label={context.session ? "What’s the session?" : "What is it?"}
          name="title"
          defaultValue={typed("title")}
          onChange={() => mend("title")}
          placeholder={context.session ? "Welcome and breakfast" : "Christmas Eve dinner"}
          autoComplete="off"
          maxLength={120}
          error={errorOf("title")}
        />

        {changing ? <DateInput label="Which day?" name="day" defaultValue={failed?.values?.day ?? context.day} onChange={() => mend("day")} error={errorOf("day")} /> : null}

        <Segmented label="When?" name="when" options={WHEN} value={when} onChange={(value) => (setWhen(value), mend("when"), mend("startTime"), mend("endTime"))} error={errorOf("when")} />
        {/* Kept in the form while another answer is chosen, so a time already typed is still there
            on the way back. Side by side on a phone; one under the other when the text is large. */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-x-3 gap-y-[22px]" hidden={when !== "time"}>
          <TimeInput label="Starts" name="startTime" defaultValue={typed("startTime")} onChange={() => (mend("startTime"), mend("endTime"))} hint={context.zone} error={errorOf("startTime")} />
          <TimeInput label="Ends" optional name="endTime" defaultValue={typed("endTime")} onChange={() => mend("endTime")} error={errorOf("endTime")} />
        </div>

        <div>
          <PlaceField
            key={place.fill}
            label="Where?"
            optional
            name="place"
            defaultValue={place.value}
            onChange={(value) => (setPlace((current) => ({ value, fill: current.fill })), mend("place"))}
            placeholder={context.stay && !atStay ? "Somewhere else: type its name" : context.session ? "The hotel, a restaurant" : "The pier, a restaurant, a park"}
            error={errorOf("place")}
          />
          {context.stay && !atStay ? (
            <Button icon={MapPin} className="mt-2.5" onClick={() => setPlace((current) => ({ value: context.stay!.place, fill: current.fill + 1 }))}>
              It’s at {context.stay.name}
            </Button>
          ) : null}
        </div>

        {context.session ? (
          <>
            <TextInput label="Which room?" optional name="room" defaultValue={typed("room")} onChange={() => mend("room")} placeholder="Ballroom B" autoComplete="off" maxLength={80} error={errorOf("room")} />
            <TextInput label="Who’s leading it?" optional name="owner" defaultValue={typed("owner")} onChange={() => mend("owner")} placeholder="Priya Shah" autoComplete="off" maxLength={120} error={errorOf("owner")} />
          </>
        ) : null}

        {context.people.length > 1 ? (
          <div>
            <Segmented label="Who’s it for?" name="who" options={WHO} value={who} onChange={(value) => (setWho(value), mend("who"))} error={errorOf("who")} />
            {who === "some" ? (
              <FieldFrame as="legend" label="Tick everyone it’s for" className="mt-4">
                {() => (
                  <RowList>
                    {context.people.map((person) => (
                      <Checkbox key={person.id} name="personIds" value={person.id} label={person.name} checked={chosen.includes(person.id)} onChange={() => toggle(person.id)} />
                    ))}
                  </RowList>
                )}
              </FieldFrame>
            ) : null}
          </div>
        ) : (
          <input type="hidden" name="who" value="everyone" readOnly />
        )}

        <RowList>
          {context.page ? (
            <Switch name="onPage" label={`Show it on ${context.page}`} sub={`${context.readers} see what it is, when and where.`} checked={onPage} onChange={(event) => setOnPage(event.target.checked)} />
          ) : onPage ? (
            <input type="hidden" name="onPage" value="on" readOnly />
          ) : null}
          <Switch name="keyMoment" label="It’s a key moment" sub="It stays on your list until it has a time and a place." checked={keyMoment} onChange={(event) => setKeyMoment(event.target.checked)} />
        </RowList>

        <MoreFold more="Add a line about it, or a link" fewer="Hide these" open={Boolean(start.description || start.link || errorOf("description") || errorOf("link"))}>
          <FieldStack className="mt-[22px]">
            <TextArea
              label="A line about it"
              optional
              name="description"
              rows={2}
              defaultValue={typed("description")}
              onChange={() => mend("description")}
              maxLength={500}
              placeholder="Dinner at the long table, then one present each."
              hint={context.page ? `It shows under the name on ${context.page}.` : undefined}
              error={errorOf("description")}
            />
            <TextInput label="A link" optional name="link" inputMode="url" defaultValue={typed("link")} onChange={() => mend("link")} placeholder="https://" autoComplete="off" autoCapitalize="none" error={errorOf("link")} />
          </FieldStack>
        </MoreFold>
      </FieldStack>

      {failed && !named ? <Problem className="mt-4">{failed.error}</Problem> : null}
      <Button type="submit" kind="primary" size="main" busy={pending} busyLabel="Saving…" className="mt-6">
        {changing ? "Save the changes" : `Add it to ${context.dayLabel}`}
      </Button>
      {stillWrong ? <Problem>One thing above needs a look before this can be saved.</Problem> : null}
    </form>
  );
}

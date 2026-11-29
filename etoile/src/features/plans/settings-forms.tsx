"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useState, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioCards } from "@/components/ui/choice-inputs";
import { DateInput, FieldStack, MoneyInput, TextInput } from "@/components/ui/field";
import { PlaceField } from "@/components/ui/place-field";
import type { PlaceRef } from "@/lib/domain";
import { diffDays, formatDate, nightsBetween } from "@/lib/time";
import { updatePlan, type PlanResult } from "./actions";
import { planDate } from "./new-plan";
import { KIND_CHOICES, kindChoice, type KindValue } from "./words";

// One thing about a plan, changed at a time (its settings screen): each form here is one
// question with one field and one main button that says what it saves. They all send to
// updatePlan, which changes only the fields it is sent, and go back to the settings when it
// has worked. A mistake is said under its field; what was typed stays.

type Common = {
  planId: string;
  /** The settings screen to return to: `/plans/<id>/settings`. */
  doneHref: string;
};

/** The one action all five forms share: save, then back to the settings with a word about what changed. */
function useSave(doneHref: string, what: string) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [state, formAction, pending] = useActionState<PlanResult | null, FormData>(async (prev, formData) => {
    const result = await updatePlan(prev, formData);
    if (result.ok) {
      setSaved(true);
      router.replace(`${doneHref}?saved=${what}` as Route);
    }
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  return { formAction, busy: pending || saved, failed, error: (field: string) => failed?.fieldErrors?.[field]?.[0] };
}

function Save({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <div className="mt-7 flex">
      <Button type="submit" kind="primary" size="main" busy={busy} busyLabel="Saving…">
        {children}
      </Button>
    </div>
  );
}

/** A failure that belongs to no field (the fields say their own). */
function Trouble({ failed, fields }: { failed: { error: string; fieldErrors?: Record<string, string[] | undefined> } | null; fields: readonly string[] }) {
  if (!failed) return null;
  if (fields.some((field) => failed.fieldErrors?.[field]?.length)) return null;
  return <Problem>{failed.error}</Problem>;
}

export function ChangeNameForm({ planId, doneHref, title }: Common & { title: string }) {
  const save = useSave(doneHref, "name");
  return (
    <form action={save.formAction} noValidate className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <TextInput label="Name" name="title" defaultValue={save.failed?.values?.title ?? title} maxLength={120} autoComplete="off" error={save.error("title")} />
      <Save busy={save.busy}>Save the name</Save>
      <Trouble failed={save.failed} fields={["title"]} />
    </form>
  );
}

export function ChangePlaceForm({ planId, doneHref, place }: Common & { place: PlaceRef | null }) {
  const save = useSave(doneHref, "place");
  const [missing, setMissing] = useState(false);
  return (
    <form
      action={save.formAction}
      noValidate
      className="mt-6"
      onSubmit={(event) => {
        // A plan always has somewhere: an empty field is a slip, not an answer.
        const data = new FormData(event.currentTarget);
        const empty = !String(data.get("place") ?? "") && !String(data.get("placeText") ?? "").trim();
        setMissing(empty);
        if (empty) event.preventDefault();
      }}
    >
      <input type="hidden" name="planId" value={planId} />
      <PlaceField
        label="Place"
        name="place"
        defaultValue={place}
        placeholder="Orlando"
        hint="A city is enough. A name works too, like Grandma’s lake house."
        error={missing ? "Say where it is. A city is enough." : save.error("place")}
      />
      <Save busy={save.busy}>Save the place</Save>
      <Trouble failed={save.failed} fields={["place"]} />
    </form>
  );
}

export function ChangeDatesForm({
  planId,
  doneHref,
  startDate,
  endDate,
  today,
  scheduled = 0,
}: Common & {
  startDate: string | null;
  endDate: string | null;
  /** Today at the plan's place. */
  today: string;
  /** How many things she has put on the schedule herself: they can move with the first day. */
  scheduled?: number;
}) {
  const save = useSave(doneHref, "dates");
  const [unsure, setUnsure] = useState(startDate === null);
  const [typedStart, setStart] = useState(startDate ?? "");
  const [typedEnd, setEnd] = useState(endDate ?? "");
  const [mistake, setMistake] = useState<{ startDate?: string; endDate?: string }>({});
  // A date field reports a year half typed ("0002-01-15"): only a real day is counted or written out.
  const start = planDate(typedStart) ?? "";
  const end = planDate(typedEnd) ?? "";
  const last = end || start;
  const nights = start && last && last >= start ? nightsBetween(start, last) : 0;
  // How far the first day is moving: her own schedule can move with it (finding F13).
  const shift = !unsure && startDate && start && start !== startDate ? diffDays(startDate, start) : 0;
  const days = Math.abs(shift);
  return (
    <form
      action={save.formAction}
      noValidate
      className="mt-6"
      onSubmit={(event) => {
        const found: { startDate?: string; endDate?: string } = {};
        if (!unsure && typedStart && !start) found.startDate = "Check the first day. The year looks unfinished.";
        else if (!unsure && typedEnd && !end) found.endDate = "Check the last day. The year looks unfinished.";
        else if (!unsure && !start) found.startDate = end ? "Choose the first day too." : "Choose the first day, or tick “Not sure yet”.";
        else if (!unsure && end && end < start) found.endDate = "The last day cannot be before the first.";
        setMistake(found);
        if (found.startDate || found.endDate) event.preventDefault();
      }}
    >
      <input type="hidden" name="planId" value={planId} />
      {/* A date field that is switched off sends nothing: these say "no dates" for it. */}
      {unsure ? (
        <>
          <input type="hidden" name="startDate" value="" />
          <input type="hidden" name="endDate" value="" />
        </>
      ) : null}
      <FieldStack>
        <DateInput label="First day" name="startDate" value={typedStart} onChange={(event) => setStart(event.target.value)} disabled={unsure} error={mistake.startDate ?? save.error("startDate")} />
        <DateInput
          label="Last day"
          name="endDate"
          value={typedEnd}
          min={start || undefined}
          onChange={(event) => setEnd(event.target.value)}
          disabled={unsure}
          hint={
            !unsure && start && last && last >= start
              ? `${nights === 0 ? "One day." : `${nights} ${nights === 1 ? "night" : "nights"}, ${formatDate(start, { weekday: true })} to ${formatDate(last, { weekday: true })}.`}${last < today ? " These days have already passed." : ""}`
              : "Leave it empty for a single day."
          }
          error={mistake.endDate ?? save.error("endDate")}
        />
        <Checkbox label="Not sure yet" sub="The plan keeps everything else and waits for its dates." checked={unsure} onChange={(event) => setUnsure(event.target.checked)} />
        {/* her own schedule moves with the first day unless she says otherwise; bookings never move */}
        {shift !== 0 && scheduled > 0 ? (
          <Checkbox
            name="moveSchedule"
            value="1"
            defaultChecked
            label={scheduled === 1 ? "Move the 1 thing on the schedule too" : `Move the ${scheduled} things on the schedule too`}
            sub={`Each keeps its time of day, ${days} ${days === 1 ? "day" : "days"} ${shift > 0 ? "later" : "earlier"}. Untick to leave them where they are.`}
          />
        ) : null}
      </FieldStack>
      <Save busy={save.busy}>Save the dates</Save>
      <Trouble failed={save.failed} fields={["startDate", "endDate"]} />
    </form>
  );
}

export function ChangeKindForm({ planId, doneHref, kind }: Common & { kind: KindValue }) {
  const save = useSave(doneHref, "kind");
  const [chosen, setChosen] = useState<string>(kind);
  const choice = kindChoice(chosen) ?? kindChoice(kind)!;
  return (
    <form action={save.formAction} noValidate className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="template" value={choice.template} />
      <input type="hidden" name="workMode" value={choice.workMode ?? ""} />
      <RadioCards label="Kind of plan" name="kind" value={chosen} onChange={setChosen} options={KIND_CHOICES.map((option) => ({ value: option.value, title: option.title, sub: option.sub }))} error={save.error("template") ?? save.error("workMode")} />
      <Save busy={save.busy}>Save the kind of plan</Save>
      <Trouble failed={save.failed} fields={["template", "workMode"]} />
    </form>
  );
}

export function ChangeBudgetForm({ planId, doneHref, budget, currency }: Common & { /** The budget as she would type it ("6,500"), or "" for none. */ budget: string; currency: string }) {
  const save = useSave(doneHref, "budget");
  return (
    <form action={save.formAction} noValidate className="mt-6">
      <input type="hidden" name="planId" value={planId} />
      <MoneyInput label="Budget" optional name="budget" currency={currency} placeholder="2,500" defaultValue={save.failed?.values?.budget ?? budget} hint="For the whole plan. Leave it empty for no budget." error={save.error("budget")} />
      <Save busy={save.busy}>Save the budget</Save>
      <Trouble failed={save.failed} fields={["budget"]} />
    </form>
  );
}

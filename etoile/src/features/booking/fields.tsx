"use client";

import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, RadioCards, Segmented } from "@/components/ui/choice-inputs";
import { DateInput, FieldFrame, FieldStack, MoneyInput, Select, TextArea, TextInput, TimeInput } from "@/components/ui/field";
import { NumberStepper } from "@/components/ui/number-stepper";
import { AirportField, PlaceField } from "@/components/ui/place-field";
import { RowList } from "@/components/ui/rows";
import { Tag } from "@/components/ui/tag";
import type { PlaceRef } from "@/lib/domain";
import type { FieldSpec, FormValues } from "./types";

// A form described as data, drawn with the system's inputs. A kind's spec (./kinds) says which
// fields a Change sheet or the save step asks for; this draws them, with what they start out
// holding, a sentence under any field that has a mistake, and "Check this" beside the ones a
// pasted confirmation left the app unsure of.
//
//   <Fields fields={form.fields} values={form.values} errors={state.fieldErrors} unsure={["pickupTime"]} />
//
// Every input is uncontrolled and named as its field is, so the form posts as a plain form.

type Errors = Record<string, string[] | undefined> | undefined;

function placeOf(text: string | undefined): PlaceRef | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as PlaceRef;
    return value && typeof value === "object" && typeof value.name === "string" && typeof value.tz === "string" ? value : null;
  } catch {
    return null;
  }
}

function One({ field, name, values, errors, unsure }: { field: Exclude<FieldSpec, { type: "repeat" }>; name: string; values: FormValues; errors: Errors; unsure: readonly string[] }) {
  const error = errors?.[name]?.[0];
  const value = values[name] ?? "";
  // "Check this": the app filled it in and is not sure of it. A word, never a colour.
  const label: ReactNode = unsure.includes(name) ? (
    <>
      {field.label} <Tag className="ml-1 align-middle">Check this</Tag>
    </>
  ) : (
    field.label
  );
  const common = { label, optional: field.optional, hint: field.hint, error };

  switch (field.type) {
    case "text":
      return <TextInput {...common} name={name} defaultValue={value} placeholder={field.placeholder} autoComplete="off" autoCapitalize={field.upper ? "characters" : undefined} spellCheck={false} />;
    case "textarea":
      return <TextArea {...common} name={name} defaultValue={value} placeholder={field.placeholder} />;
    case "date":
      return <DateInput {...common} name={name} defaultValue={value} />;
    case "time":
      return <TimeInput {...common} name={name} defaultValue={value} />;
    case "money":
      return <Money label={label} optional={field.optional} hint={field.hint} error={error} name={name} value={value} planCurrency={field.currency} carried={values[`${name}Currency`] ?? ""} />;
    case "stepper":
      return <NumberStepper {...common} name={name} min={field.min} max={field.max} unit={field.unit} defaultValue={Number(value) || field.min} />;
    case "select":
      return <Select {...common} name={name} defaultValue={value} options={field.options} placeholder={field.placeholder} />;
    case "choice":
      return <RadioCards {...common} name={name} defaultValue={value} options={field.options.map((option) => ({ value: option.value, title: option.title, sub: option.sub }))} />;
    case "segmented":
      return <Segmented {...common} name={name} defaultValue={value} options={field.options} />;
    case "airport":
      return <AirportField {...common} name={name} defaultValue={placeOf(value)} placeholder={field.placeholder} />;
    case "place":
      return <PlaceField {...common} name={name} defaultValue={placeOf(value)} placeholder={field.placeholder} />;
    case "check":
      return <Checkbox name={name} label={field.label} sub={field.sub} defaultChecked={value === "on"} />;
    case "people": {
      const ticked = new Set(value.split(",").filter(Boolean));
      return (
        <FieldFrame as="legend" label={label} hint={field.hint} error={error}>
          {() => (
            <RowList>
              {field.people.map((person) => (
                <Checkbox key={person.id} name={name} value={person.id} label={person.name} defaultChecked={ticked.has(person.id)} />
              ))}
            </RowList>
          )}
        </FieldFrame>
      );
    }
  }
}

const CURRENCY_WORDS: Readonly<Record<string, string>> = { USD: "US dollars", CAD: "Canadian dollars", EUR: "euros", GBP: "pounds", JPY: "yen", AUD: "Australian dollars", NZD: "New Zealand dollars", CHF: "Swiss francs", MXN: "Mexican pesos" };
const currencyWords = (code: string) => CURRENCY_WORDS[code] ?? code;

/**
 * An amount, in the currency it was paid in. That is the plan's own unless a pasted
 * confirmation (or the booking on record) says another: then the field shows that one's sign,
 * says so, and offers the two to choose between. The currency is sent as "<name>Currency".
 */
function Money({ label, optional, hint, error, name, value, planCurrency, carried }: { label: ReactNode; optional?: boolean; hint?: string; error?: string; name: string; value: string; planCurrency: string; carried: string }) {
  const other = /^[A-Z]{3}$/.test(carried) && carried !== planCurrency ? carried : null;
  const [currency, setCurrency] = useState(other ?? planCurrency);
  if (!other) return <MoneyInput label={label} optional={optional} hint={hint} error={error} name={name} defaultValue={value} currency={planCurrency} />;
  return (
    <>
      <MoneyInput
        label={label}
        optional={optional}
        hint={currency === other ? `In ${currencyWords(other)}, as it was paid. Money keeps it in ${currencyWords(other)}.` : hint}
        error={error}
        name={name}
        defaultValue={value}
        currency={currency}
      />
      <Segmented
        label="Paid in"
        name={`${name}Currency`}
        value={currency}
        onChange={setCurrency}
        options={[other, planCurrency].map((code) => ({ value: code, label: `${code} · ${currencyWords(code)}` }))}
      />
    </>
  );
}

/** A group that repeats: every flight of a booking. A flight can be added, and taken away again. */
function Repeat({ field, prefix, values, errors, unsure }: { field: Extract<FieldSpec, { type: "repeat" }>; prefix: string; values: FormValues; errors: Errors; unsure: readonly string[] }) {
  const base = `${prefix}${field.name}`;
  const started = Math.min(field.max, Math.max(field.min, Number(values[`${base}.count`]) || field.min));
  // Each item keeps the number it started with (where its first answers are read from) and is
  // named by where it stands now, so taking one away renumbers the rest without losing what was typed.
  const [items, setItems] = useState<number[]>(() => Array.from({ length: started }, (_, index) => index));
  const [next, setNext] = useState(started);

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name={`${base}.count`} value={items.length} />
      {items.map((origin, position) => {
        const here = `${base}.${position}.`;
        const from = `${base}.${origin}.`;
        // What this item starts out holding, and its mistakes, under the names it has now.
        const startValues: FormValues = {};
        for (const [key, value] of Object.entries(values)) if (key.startsWith(from)) startValues[here + key.slice(from.length)] = value;
        const marked = unsure.filter((key) => key.startsWith(from)).map((key) => here + key.slice(from.length));
        return (
          <Card key={origin} as="section" aria-label={`${field.itemLabel} ${position + 1}`}>
            <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
              <h3 className="text-17 leading-[1.3] font-bold">
                {field.itemLabel} {position + 1}
              </h3>
              {items.length > field.min ? (
                <Button kind="soft" icon={X} aria-label={`Remove ${field.itemLabel.toLowerCase()} ${position + 1}`} onClick={() => setItems((now) => now.filter((item) => item !== origin))}>
                  Remove
                </Button>
              ) : null}
            </div>
            <FieldList fields={field.fields} prefix={here} values={startValues} errors={origin === position ? errors : undefined} unsure={marked} />
          </Card>
        );
      })}
      {items.length < field.max ? (
        <Button
          kind="soft"
          icon={Plus}
          className="self-start"
          onClick={() => {
            setItems((now) => [...now, next]);
            setNext((now) => now + 1);
          }}
        >
          {field.addLabel}
        </Button>
      ) : null}
    </div>
  );
}

function FieldList({ fields, prefix, values, errors, unsure }: { fields: readonly FieldSpec[]; prefix: string; values: FormValues; errors: Errors; unsure: readonly string[] }) {
  // Fields marked `half` stand two to a row (a day and its time), and one to a row when the text is large.
  const rows: FieldSpec[][] = [];
  for (const field of fields) {
    const last = rows[rows.length - 1];
    const isHalf = field.type !== "repeat" && field.half === true;
    if (isHalf && last && last.length === 1 && last[0].type !== "repeat" && last[0].half === true) last.push(field);
    else rows.push([field]);
  }
  const draw = (field: FieldSpec) =>
    field.type === "repeat" ? (
      <Repeat key={field.name} field={field} prefix={prefix} values={values} errors={errors} unsure={unsure} />
    ) : (
      <One key={field.name} field={field} name={`${prefix}${field.name}`} values={values} errors={errors} unsure={unsure} />
    );
  return (
    <FieldStack>
      {rows.map((row) =>
        row.length === 1 ? (
          draw(row[0])
        ) : (
          <div key={row.map((field) => field.name).join("+")} className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] items-start gap-x-3 gap-y-[22px]">
            {row.map(draw)}
          </div>
        ),
      )}
    </FieldStack>
  );
}

/** The names a list of fields posts under, for telling apart the values no field shows. */
function namesOf(fields: readonly FieldSpec[], values: FormValues): { exact: Set<string>; groups: string[] } {
  const exact = new Set<string>();
  const groups: string[] = [];
  for (const field of fields) {
    if (field.type === "repeat") groups.push(`${field.name}.`);
    else {
      exact.add(field.name);
      if (field.type === "airport" || field.type === "place") exact.add(`${field.name}Text`);
    }
    // A price's currency is sent by the field itself when there are two to choose between.
    if (field.type === "money" && /^[A-Z]{3}$/.test(values[`${field.name}Currency`] ?? "") && values[`${field.name}Currency`] !== field.currency) exact.add(`${field.name}Currency`);
  }
  return { exact, groups };
}

export function Fields({
  fields,
  values,
  errors,
  unsure = [],
}: {
  fields: readonly FieldSpec[];
  /** What each field starts out holding. A value no field shows is carried along unseen. */
  values: FormValues;
  /** Mistakes by field name, as an action's `fieldErrors`. */
  errors?: Errors;
  /** The fields to mark "Check this". */
  unsure?: readonly string[];
}) {
  const { exact, groups } = namesOf(fields, values);
  const unseen = Object.entries(values).filter(([name]) => !exact.has(name) && !groups.some((group) => name.startsWith(group)));
  return (
    <>
      {unseen.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <FieldList fields={fields} prefix="" values={values} errors={errors} unsure={unsure} />
    </>
  );
}

// What every kind's spec needs: reading a form's values, and the fields every booking has
// (the confirmation code, the price). Server-side; no React.

import type { Person } from "@/db/schema";
import { CONFIRMATION_CURRENCIES, type Proposal, type ProposalField } from "@/lib/booking";
import { formatMoney, minorUnitDigits, parseMoneyInput, placeRefSchema, type BookingKind, type Money, type PlaceRef } from "@/lib/domain";
import { bookingCostSplit, bookingSharers } from "@/lib/money";
import { compareDates, formatDate, isLocalDate, utcToZoned, zonedToUtc, type InstantInput } from "@/lib/time";
import type { BookingView, FieldSpec, FormValues } from "../types";

export const upperFirst = (text: string) => (text ? text.charAt(0).toLocaleUpperCase("en-US") + text.slice(1) : text);

/** A proposal's lines by key. */
export function fieldsByKey(search: Proposal): Record<string, ProposalField | undefined> {
  return Object.fromEntries(search.fields.map((field) => [field.key, field]));
}

/**
 * "Lydia, Rob and Theo" for ids, first names, in the plan's own order. Ids the plan does not
 * know are skipped. Past six people it names the first five and counts the rest ("… and 25 more").
 */
export function firstNamesOf(view: Pick<BookingView, "data">, personIds: readonly string[]): string {
  const names = view.data.people.filter((person) => personIds.includes(person.id)).map((person) => person.name.trim().split(/\s+/)[0]);
  if (names.length <= 1) return names.join("");
  if (names.length > 6) return `${names.slice(0, 5).join(", ")} and ${names.length - 5} more`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Everyone who has not said no, as tick boxes. */
export function peopleChoices(view: Pick<BookingView, "data">): { id: string; name: string }[] {
  return view.data.people.filter((person) => person.rsvpStatus !== "no").map((person) => ({ id: person.id, name: person.name }));
}

/** Ids sent by a form ("a,b,c"), kept only when they are people of this plan. */
export function readPeople(text: string | undefined, people: readonly Pick<Person, "id">[]): string[] {
  const known = new Set(people.map((person) => person.id));
  return [...new Set((text ?? "").split(",").map((id) => id.trim()).filter((id) => known.has(id)))];
}

/** A place sent by a PlaceField or an AirportField (JSON), or null when nothing was chosen from the list. */
export function readPlace(text: string | undefined): PlaceRef | null {
  if (!text) return null;
  try {
    const parsed = placeRefSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const placeValue = (place: PlaceRef | null | undefined): string => (place ? JSON.stringify(place) : "");

/** The local date and time of an instant where it happens. */
export function localParts(at: InstantInput, tz: string): { date: string; time: string } {
  const zoned = utcToZoned(at, tz);
  return { date: zoned.date, time: zoned.time };
}

/** "Sat, Dec 19". */
export const dayText = (date: string) => formatDate(date, { weekday: true });

/**
 * A day and a time typed in a form, as an instant at a place. Both left empty is "not said"
 * (null, and no mistake unless `required`). One without the other, or something that is not a
 * date, is a sentence under its field.
 */
export function readWhen(
  values: FormValues,
  names: { date: string; time: string },
  tz: string,
  errors: Record<string, string>,
  words: { day: string; time: string; required?: boolean },
): Date | null {
  const date = (values[names.date] ?? "").trim();
  const time = (values[names.time] ?? "").trim();
  if (!date && !time) {
    if (words.required) errors[names.date] = words.day;
    return null;
  }
  if (!date || !isLocalDate(date)) {
    errors[names.date] = words.day;
    return null;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    errors[names.time] = words.time;
    return null;
  }
  try {
    return zonedToUtc(`${date}T${time}`, tz);
  } catch {
    errors[names.time] = words.time;
    return null;
  }
}

/** A local date typed in a form, or null with a sentence when it is not one. */
export function readDate(values: FormValues, name: string, errors: Record<string, string>, sentence: string, required = true): string | null {
  const date = (values[name] ?? "").trim();
  if (!date) {
    if (required) errors[name] = sentence;
    return null;
  }
  if (!isLocalDate(date)) {
    errors[name] = sentence;
    return null;
  }
  return date;
}

export { compareDates };

// --- the fields every booking has ---------------------------------------------------------------

/** The confirmation code and the way out when there is none. */
export function codeFields(label = "Confirmation number", placeholder = "K7QX2M"): FieldSpec[] {
  return [
    { type: "text", name: "code", label, placeholder, upper: true },
    { type: "check", name: "noCode", label: "No code", sub: "It didn’t come with one" },
  ];
}

/** The code a form sent, or null when she ticked that there is none. A sentence under the field when neither. */
export function readCode(values: FormValues, errors: Record<string, string>, what = "confirmation number"): string | null {
  const code = (values.code ?? "").trim().replace(/\s+/g, " ");
  if (code) {
    if (code.length > 40) errors.code = `That’s too long for a ${what}. It’s usually six letters and numbers, like K7QX2M.`;
    return code.slice(0, 40);
  }
  if (values.noCode !== "on") errors.code = `Enter the ${what}, or tick No code.`;
  return null;
}

export function priceField(currency: string, hint = "We’ll add it under Money."): FieldSpec {
  return { type: "money", name: "price", label: "What did it cost?", optional: true, currency, hint };
}

/**
 * Under "What did it cost?": where the cost goes and who shares it, in one line, said before
 * she saves (finding F11). The rule is Money's own (bookingCostSplit, the one the save uses):
 * the people it is for, by household or each alike as this kind of plan shares; nothing to
 * split when it is only for the payer's own household. It is read for the people the form
 * starts with, and the split can be changed under Money afterwards.
 */
export function costHint(view: Pick<BookingView, "data" | "now">, booking: { id?: string | null; kind: BookingKind; personIds: readonly string[] }): string {
  const plain = "We’ll add it under Money.";
  // A cost that names nobody is her own, except a stay's, which is shared by whoever sleeps there (as the save reads it).
  if (booking.personIds.length === 0 && booking.kind !== "lodging") return plain;
  const row = { id: booking.id ?? "new", kind: booking.kind, personIds: [...booking.personIds] };
  const payerId = likelyPayer(view, booking.personIds) || null;
  const split = bookingCostSplit(view.data, row, view.now, payerId);
  const sharers = bookingSharers(view.data, row, view.now);
  if (split.method !== "by_party" && split.method !== "equal") {
    // Nothing is split: either this kind of plan never does, or it is only the payer's own household.
    const payer = view.data.people.find((person) => person.id === payerId);
    const ownOnly = payer !== undefined && sharers.length > 0 && sharers.every((id) => view.data.people.find((person) => person.id === id)?.partyId === payer.partyId);
    return ownOnly && view.data.parties.length > 1 ? `${plain} It’s only for ${payer.role === "organizer" ? "your" : "their"} own household, so nobody owes anybody.` : plain;
  }
  if (split.method === "by_party") {
    const households = new Set(sharers.map((id) => view.data.people.find((person) => person.id === id)?.partyId)).size;
    return `We’ll add it under Money, shared by the ${households} households it’s for. You can change the split there.`;
  }
  return `We’ll add it under Money, shared equally by the ${sharers.length} people it’s for. You can change the split there.`;
}

/**
 * The currency a price field's amount is in: the one carried beside it ("priceCurrency": what
 * the pasted confirmation said, or what the booking already holds), else the plan's own. Only
 * a currency the reader knows, or the plan's, is believed: the browser sends this.
 */
export function priceCurrencyOf(values: FormValues, planCurrency: string): string {
  const sent = (values.priceCurrency ?? "").trim().toUpperCase();
  return sent && (sent === planCurrency || (CONFIRMATION_CURRENCIES as readonly string[]).includes(sent)) ? sent : planCurrency;
}

/**
 * The price a form sent, or null when it was left empty. A sentence under the field when it is
 * not one amount. It is read in the currency carried beside it (finding T2: a total in euros
 * was saved as the same number of dollars), which is the plan's own unless the form says.
 */
export function readPrice(values: FormValues, currency: string, errors: Record<string, string>): Money | null {
  const text = (values.price ?? "").trim();
  if (!text) return null;
  const money = parseMoneyInput(text, priceCurrencyOf(values, currency));
  if (!money || money.amount < 0) {
    errors.price = "Enter one amount, like 412.80.";
    return null;
  }
  return money;
}

/**
 * "Who paid?", beside the price, when more than one grown-up is on the plan (finding T5: a
 * friend's own flight was put down as paid by the organizer, so Money said the friend owed
 * her). Null for a plan with nobody else to have paid.
 */
export function paidByField(view: Pick<BookingView, "data">): FieldSpec | null {
  const adults = view.data.people.filter((person) => person.ageGroup === "adult" && person.rsvpStatus !== "no");
  if (adults.length < 2) return null;
  const options = [...adults.filter((person) => person.role === "organizer").map((person) => ({ value: person.id, label: "I did" })), ...adults.filter((person) => person.role !== "organizer").map((person) => ({ value: person.id, label: person.name }))];
  return { type: "select", name: "paidBy", label: "Who paid?", optional: true, options, hint: "So Money knows who owes what." };
}

/**
 * Who most likely paid for a booking that covers these people: the organizer when she is one
 * of them (or nobody is named); otherwise the first grown-up among them, since a flight for
 * Priya alone is Priya's own.
 */
export function likelyPayer(view: Pick<BookingView, "data">, personIds: readonly string[]): string {
  const organizer = view.data.people.find((person) => person.role === "organizer");
  const named = view.data.people.filter((person) => personIds.includes(person.id));
  if (named.length === 0 || (organizer && personIds.includes(organizer.id))) return organizer?.id ?? "";
  return (named.find((person) => person.ageGroup === "adult") ?? named[0]).id;
}

/** The payer a form sent, when it is a person of this plan; otherwise the likely one for the people it covers. */
export function readPaidBy(values: FormValues, view: Pick<BookingView, "data">, personIds: readonly string[]): string | null {
  const sent = (values.paidBy ?? "").trim();
  if (sent && view.data.people.some((person) => person.id === sent)) return sent;
  return likelyPayer(view, personIds) || null;
}

/** A price as a form's two values: the amount as she would type it, and the currency it is in. */
export function priceValues(money: Money | null | undefined): { price: string; priceCurrency: string } {
  return { price: moneyText(money), priceCurrency: money?.currency ?? "" };
}

/** The price on record for a booking, or null. */
export function bookedPrice(booking: { priceAmount: number | null; priceCurrency: string | null } | null | undefined): Money | null {
  return booking && booking.priceAmount != null && booking.priceCurrency ? { amount: booking.priceAmount, currency: booking.priceCurrency } : null;
}

/** Money as a person would type it back into the field: "412.80". */
export function moneyText(money: Money | null | undefined): string {
  if (!money) return "";
  const digits = minorUnitDigits(money.currency);
  return (money.amount / 10 ** digits).toFixed(digits);
}

export { formatMoney };

/** The first of the parser's warnings that are about dates read loosely: those fields get "Check this". */
export function datesNeedACheck(warnings: readonly string[]): boolean {
  return warnings.some((warning) => /doesn't say the year|month first|doesn't read like/i.test(warning));
}

// Small wording helpers the heads-up rules share: clock windows, temperatures, counts.
// Pure. House style (BUILD-SPEC section 3): plain words, sentence case, real numbers and real
// times, en dashes for ranges, no exclamation marks.

import type { UnitSystem } from "@/lib/domain";
import type { Wording } from "@/lib/people/text";
import { EN_DASH } from "@/lib/time";

export type { Wording } from "@/lib/people/text";

type ClockWindow = readonly [start: string, end: string];

function parts(hhmm: string): { hour: number; minute: number } {
  const [hour, minute] = hhmm.split(":").map(Number);
  return { hour: Number.isFinite(hour) ? hour : 0, minute: Number.isFinite(minute) ? minute : 0 };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * A local clock time written for a sentence: "10 AM", "7:30 PM", "noon", "midnight". For a
 * person who chose 24-hour time: "1000" or "10:00". Takes "HH:mm" as the holiday rules store it.
 */
export function hourText(hhmm: string, wording: Wording = {}): string {
  const { hour, minute } = parts(hhmm);
  if (wording.style === "24h") return wording.militaryStyle === "14:41" ? `${pad2(hour)}:${pad2(minute)}` : `${pad2(hour)}${pad2(minute)}`;
  if (minute === 0 && hour === 12) return "noon";
  if (minute === 0 && hour === 0) return "midnight";
  const period = hour < 12 ? "AM" : "PM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0 ? `${h12} ${period}` : `${h12}:${pad2(minute)} ${period}`;
}

/** "11 AM–8 PM", "2–6 PM", "noon–7 PM", "1100–2000": a stretch of the day, with an en dash. */
export function windowText(window: ClockWindow, wording: Wording = {}): string {
  const from = hourText(window[0], wording);
  const to = hourText(window[1], wording);
  if (wording.style !== "24h") {
    // "2 PM–6 PM" reads better as "2–6 PM".
    const a = /^(.+) (AM|PM)$/.exec(from);
    const b = /^(.+) (AM|PM)$/.exec(to);
    if (a && b && a[2] === b[2]) return `${a[1]}${EN_DASH}${to}`;
  }
  return `${from}${EN_DASH}${to}`;
}

/** Several windows: "7–9 AM and 4–6:30 PM". */
export function windowsText(windows: readonly ClockWindow[], wording: Wording = {}): string {
  return joinWords(windows.map((window) => windowText(window, wording)), "and");
}

/** A window widened to whole hours: 07:00 to 09:30 becomes 07:00 to 10:00. */
export function toWholeHours(window: ClockWindow): [string, string] {
  const start = parts(window[0]);
  const end = parts(window[1]);
  // "23:59" stands for the end of the day and stays as it is.
  const endHour = end.minute === 0 || (end.hour === 23 && end.minute === 59) ? end.hour : end.hour + 1;
  const endText = end.hour === 23 && end.minute === 59 ? "23:59" : `${pad2(Math.min(endHour, 23))}:00`;
  return [`${pad2(start.hour)}:00`, endText];
}

/** A window narrowed to whole hours, for a "better time": 09:30 onward becomes 10:00 onward. */
export function toWholeHoursInside(window: ClockWindow): [string, string] {
  const start = parts(window[0]);
  const end = parts(window[1]);
  const startHour = start.minute === 0 ? start.hour : Math.min(start.hour + 1, 23);
  const endText = end.hour === 23 && end.minute === 59 ? "23:59" : `${pad2(end.hour)}:00`;
  return [`${pad2(startHour)}:00`, endText];
}

/**
 * The better time of day from the rules' windows, for after "Leave" or "Best":
 * "before 10 AM", "after 8 PM", "before 10 AM or after 8 PM", "10 AM–2 PM".
 * Null when any time of day will do.
 */
export function betterTimeText(windows: readonly ClockWindow[], wording: Wording = {}, wholeHours = false): string | null {
  const texts: string[] = [];
  for (const raw of windows) {
    // Rounded the careful way: a better time never grows into the busy hours.
    const window = wholeHours ? toWholeHoursInside(raw) : raw;
    const [from, to] = window;
    const wholeDay = from === "00:00" && to === "23:59";
    if (wholeDay) return null;
    if (from === "05:00" || from === "00:00") texts.push(`before ${hourText(to, wording)}`);
    else if (to === "23:59") texts.push(`after ${hourText(from, wording)}`);
    else texts.push(windowText(window, wording));
  }
  return texts.length ? joinWords(texts, "or") : null;
}

/** "a", "a or b", "a, b or c". */
export function joinWords(items: readonly string[], word: "and" | "or"): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} ${word} ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;
}

/** "72°": a temperature rounded to a whole degree. The unit is the person's own, so it is not repeated. */
export function degrees(value: number): string {
  const rounded = Math.round(value);
  return `${Object.is(rounded, -0) ? 0 : rounded}°`;
}

/** "0.4 in", "6 in", "12 mm": an amount of rain or snow in the signal's own units. */
export function amountText(value: number, unit: string): string {
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${unit}`;
}

/** Imperial thresholds read in the units the person uses. */
export function inPersonUnits(units: UnitSystem, imperial: number, kind: "temperature" | "rain" | "snow" | "wind"): number {
  if (units === "imperial") return imperial;
  switch (kind) {
    case "temperature":
      return ((imperial - 32) * 5) / 9;
    case "rain":
      return imperial * 25.4;
    case "snow":
      return imperial * 2.54;
    case "wind":
      return imperial * 1.609344;
  }
}

/** Cuts a sentence that is too long at a word boundary and ends it with an ellipsis. */
export function clip(text: string, max: number): string {
  const tidy = text.replace(/\s+/g, " ").trim();
  if (tidy.length <= max) return tidy;
  const cut = tidy.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** Ends the text with a full stop unless it already ends a sentence. */
export function sentence(text: string): string {
  const tidy = text.trim();
  if (!tidy) return "";
  return /[.?…]$/.test(tidy) ? tidy : `${tidy}.`;
}

/** "1 person", "3 people". */
export function people(n: number): string {
  return `${n} ${n === 1 ? "person" : "people"}`;
}

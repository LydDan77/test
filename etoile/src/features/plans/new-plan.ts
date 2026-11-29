// Pure helpers for the new-plan flow: reading the box of names, suggesting a name for the plan.
// No database and no server-only imports, so the flow's client components can use them to show
// the same answers the server will give.

import type { PlaceRef, PlanTemplate, WorkMode } from "@/lib/domain";
import { isLocalDate, toLocalDate, weekday } from "@/lib/time/dates";

export const MAX_PEOPLE = 500;
export const MAX_NAMES = 200;
/** The most plans one account can hold at a time, the example not counted (finding S12). */
export const MAX_PLANS = 200;

export type NamedPerson = { name: string; email: string | null };

const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

/** "dana.hartley@example.com" to "Dana Hartley": a name to start from when only an email was given. */
function nameFromEmail(email: string): string {
  const words = email
    .split("@")[0]
    .replace(/\+.*$/, "")
    .split(/[._-]+/)
    .filter(Boolean);
  const name = words.map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
  return name || email;
}

/**
 * Reads the "names, one per line" box. Understood on each line:
 *   Dana Hartley
 *   Dana Hartley <dana@example.com>
 *   Dana Hartley, dana@example.com      (also with a space, a tab or a semicolon between)
 *   dana@example.com                    (the name is made from the address)
 * Blank lines are skipped, a name given twice is kept once (the first), and a line with
 * something that is not an address after the name keeps the whole line as the name.
 */
export function parseNameLines(text: string): NamedPerson[] {
  const people: NamedPerson[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, " ").trim().replace(/^[-*•]\s*/, "");
    if (!line) continue;

    let name = line;
    let email: string | null = null;

    const angled = /^(.*?)\s*<\s*([^<>\s]+)\s*>\s*$/.exec(line);
    if (angled && EMAIL.test(angled[2])) {
      name = angled[1];
      email = angled[2];
    } else if (EMAIL.test(line)) {
      name = "";
      email = line;
    } else {
      const trailing = /^(.*?)[\s,;]+([^\s,;]+)$/.exec(line);
      if (trailing && EMAIL.test(trailing[2])) {
        name = trailing[1];
        email = trailing[2];
      }
    }

    name = name.replace(/^["'“”]+|["'“”,;]+$/g, "").trim();
    if (email) email = email.toLowerCase();
    if (!name && email) name = nameFromEmail(email);
    if (!name) continue;
    name = name.slice(0, 120);

    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({ name, email });
    if (people.length >= MAX_NAMES) break;
  }
  return people;
}

/** The nth (1-based) given weekday of a month: the 4th Thursday of November. */
function nthWeekday(year: number, month: number, day: number, n: number): string {
  const first = weekday(toLocalDate(year, month, 1));
  return toLocalDate(year, month, 1 + ((day - first + 7) % 7) + (n - 1) * 7);
}

/** The earliest and latest years a plan can be dated in. Anything else is a year half typed, or a slip. */
export const FIRST_PLAN_YEAR = 2000;
export const LAST_PLAN_YEAR = 2199;

/**
 * What a date field holds, as a date a plan can have: the value itself when it is a real
 * calendar day in a sensible year, otherwise null.
 *
 * A date field reports every keystroke. Typing the year 2026 reports 0002, 0020 and 0202 on
 * the way (finding A1), and those must never reach anything that formats, counts or names a
 * date. Everything the new-plan flow shows about its dates goes through this first.
 */
export function planDate(value: string | null | undefined): string | null {
  if (!value || !isLocalDate(value)) return null;
  const year = Number(value.slice(0, 4));
  return year >= FIRST_PLAN_YEAR && year <= LAST_PLAN_YEAR ? value : null;
}

/** A holiday the dates include that people name a plan after, or null. Never throws, whatever it is handed. */
function occasion(start: string | null | undefined, last: string | null | undefined, countryCode: string | undefined): string | null {
  const startDate = planDate(start);
  if (!startDate) return null;
  const endDate = planDate(last);
  const end = endDate && endDate >= startDate ? endDate : startDate;
  const includes = (date: string) => date >= startDate && date <= end;
  const startYear = Number(startDate.slice(0, 4));
  const us = !countryCode || countryCode === "US";
  for (const year of [startYear, startYear + 1]) {
    if (includes(toLocalDate(year, 12, 25))) return "Christmas";
    if (us && includes(nthWeekday(year, 11, 4, 4))) return "Thanksgiving";
    if (includes(toLocalDate(year, 1, 1))) return "New Year's";
    if (us && includes(toLocalDate(year, 7, 4))) return "Fourth of July";
  }
  return null;
}

export type TitleInput = {
  template: PlanTemplate;
  workMode?: WorkMode | null;
  destination?: Pick<PlaceRef, "name" | "countryCode" | "kind" | "locality"> | null;
  startDate?: string | null;
  endDate?: string | null;
};

/**
 * The name the new-plan flow suggests: "Christmas in Orlando" when the dates include a holiday
 * people name plans after, otherwise the kind of plan and the place ("Trip to Lisbon",
 * "Work event in Austin"). The person can change it.
 */
export function suggestPlanTitle(input: TitleInput): string {
  const destination = input.destination;
  // An airport as the destination reads better as its city.
  const place = destination ? (destination.kind === "airport" && destination.locality ? destination.locality : destination.name) : null;

  if (input.template !== "work") {
    const holiday = occasion(input.startDate, input.endDate, destination?.countryCode);
    if (holiday) return place ? `${holiday} in ${place}` : holiday;
  }
  if (input.template === "family_event") return place ? `Family get-together in ${place}` : "Family get-together";
  if (input.template === "trip") return place ? `Trip to ${place}` : "Trip";
  if (input.workMode === "event") return place ? `Work event in ${place}` : "Work event";
  return place ? `Work trip to ${place}` : "Work trip";
}

// --- the steps of the new-plan flow ---------------------------------------------------------------

/**
 * The three numbered questions of the flow: where, when, who. A fourth screen follows them, with
 * all three ticked: the plan's name, suggested, and everything that was said, to look over.
 */
export const NEW_PLAN_STEPS = ["Where", "When", "Who"] as const;
/** The screen the flow is on: 1 to 3 are the questions, 4 is the name and the look-over. */
export type NewPlanStep = 1 | 2 | 3 | 4;

/** Which step a field of createPlan belongs to, so a mistake the server finds is shown where it was made. */
const STEP_OF_FIELD: Record<string, NewPlanStep> = {
  place: 1,
  placeText: 1,
  origin: 1,
  originText: 1,
  startDate: 2,
  endDate: 2,
  people: 3,
  names: 3,
  title: 4,
};

/** The earliest step that holds one of these mistakes; the last step when none of them is a field's. */
export function stepWithMistake(fieldErrors: Record<string, string[] | undefined> | undefined): NewPlanStep {
  let first: NewPlanStep = 4;
  for (const [field, messages] of Object.entries(fieldErrors ?? {})) {
    const step = STEP_OF_FIELD[field];
    if (step && messages && messages.length > 0 && step < first) first = step;
  }
  return first;
}

export type DateAnswers = { startDate: string; endDate: string; unsure: boolean };

/**
 * What is wrong with the "when" step, as sentences for its two fields; an empty object when it
 * is fine. The server checks the same things again (the order of the dates); the flow adds two
 * a person can only get wrong by accident: no date at all without saying "not sure yet", and
 * dates that have already passed (a mistyped year).
 */
export function dateMistakes(answers: DateAnswers, today: string): { startDate?: string; endDate?: string } {
  if (answers.unsure) return {};
  const { startDate, endDate } = answers;
  if (!startDate && !endDate) return { startDate: "Choose the first day, or tick “Not sure yet”." };
  if (!startDate) return { startDate: "Choose the first day too." };
  // A year half typed (0002, 0202), or a day that does not exist.
  if (!planDate(startDate)) return { startDate: "Check the first day. The year looks unfinished." };
  if (endDate && !planDate(endDate)) return { endDate: "Check the last day. The year looks unfinished." };
  if (endDate && endDate < startDate) return { endDate: "The last day cannot be before the first." };
  if ((endDate || startDate) < today) return { [endDate ? "endDate" : "startDate"]: "That day has already passed. Check the year." };
  return {};
}

const hours = (count: number) => `${count} ${count === 1 ? "hour" : "hours"}`;

/**
 * One line of proof under the dates: "Orlando is 1 hour ahead of Minneapolis." `minutes` is how
 * far the place's clocks are ahead of home's (offsetFromHome(place.tz, home.tz, at).minutes).
 *
 * `home` is null while her home is only a guess from her phone's clock (decision 12): the zone
 * is real, the city's name is not hers yet, so the line says "where you are now" instead.
 */
export function timeDifferenceSentence(place: string, home: string | null, minutes: number): string {
  if (minutes === 0) return home ? `${place} keeps the same time as ${home}.` : `${place} keeps the same time as where you are now.`;
  const abs = Math.abs(minutes);
  const whole = Math.floor(abs / 60);
  const rest = abs % 60;
  const amount = whole === 0 ? `${rest} minutes` : rest === 0 ? hours(whole) : `${hours(whole)} ${rest} minutes`;
  return `${place} is ${amount} ${minutes > 0 ? "ahead of" : "behind"} ${home ?? "where you are now"}.`;
}

// --- what the flow keeps for this tab -------------------------------------------------------------

/** The answers of a flow that is not finished yet, as they are kept in the browser for this tab. */
export type SavedAnswers = {
  /** When they were last saved (epoch milliseconds). */
  at: number;
  place: PlaceRef | null;
  placeText: string;
  /** Where she is starting from, when the flow asked (her home was not known yet). */
  origin: PlaceRef | null;
  unsure: boolean;
  startDate: string;
  endDate: string;
  people: number | null;
  names: string;
  /** The name she typed; null while the suggestion stands. */
  title: string | null;
};

/** Answers older than this are a flow she walked away from: the next one starts empty. */
export const SAVED_ANSWERS_MAX_AGE_MS = 12 * 3_600_000;

/** One set of answers per kind of plan: nothing typed for a trip carries into a work event. */
export function savedAnswersKey(template: PlanTemplate, workMode: WorkMode | null | undefined): string {
  return `etoile:new-plan:${template}:${workMode ?? ""}`;
}

function savedPlace(value: unknown): PlaceRef | null {
  if (!value || typeof value !== "object") return null;
  const place = value as Record<string, unknown>;
  // The shape a place field hands back. The server reads it again with the real schema.
  return typeof place.name === "string" && place.name !== "" && typeof place.tz === "string" && typeof place.kind === "string" ? (value as PlaceRef) : null;
}

/**
 * Reads what the flow kept (the text of its sessionStorage entry). Null for nothing, for
 * something unreadable, and for answers too old to be the flow she is in. Never throws:
 * whatever a browser's storage holds, the flow opens.
 */
export function readSavedAnswers(text: string | null | undefined, nowMs: number): SavedAnswers | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const saved = raw as Record<string, unknown>;
  const at = typeof saved.at === "number" ? saved.at : 0;
  if (!(nowMs - at >= 0 && nowMs - at <= SAVED_ANSWERS_MAX_AGE_MS)) return null;
  const text_ = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  const people = typeof saved.people === "number" && Number.isInteger(saved.people) && saved.people >= 1 && saved.people <= MAX_PEOPLE ? saved.people : null;
  return {
    at,
    place: savedPlace(saved.place),
    placeText: text_(saved.placeText, 200),
    origin: savedPlace(saved.origin),
    unsure: saved.unsure === true,
    // A date half typed when the page was reloaded is not kept: the field would show nothing for it.
    startDate: planDate(text_(saved.startDate, 10)) ?? "",
    endDate: planDate(text_(saved.endDate, 10)) ?? "",
    people,
    names: text_(saved.names, 20_000),
    title: typeof saved.title === "string" ? saved.title.slice(0, 120) : null,
  };
}

/** "Megan, Tom and Ben"; past four names, "Megan, Tom, Ben and 6 more". */
export function nameList(names: readonly string[], max = 4): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length <= max) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names.slice(0, max - 1).join(", ")} and ${names.length - (max - 1)} more`;
}

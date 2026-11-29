// What is kept of a plan that is over, and what the app offers in the week after it.
// Pure: a plan view in, plain words and stars out. No database, no clock of its own.
//
//   keptFrom(view)                   the plan as it stands in Your sky: its stars, its name, its line of facts
//   keepsakeFrom(view, home, now)    the same, with the sky it is drawn on: the picture that is sent
//   afterTrip(view, viewer)          the week after: welcome home, the money, the page, the keepsake
//   keptNote(view, now)              "Christmas is in your sky.", as a Heads up note
//   whoWasThere(view)                after a get-together: who never said for sure, to ask about once
//
// What is never kept: the made-up example (decision 1: a trip that did not happen is not in her
// sky), and a plan in which nothing was done. The star that is lit from the start (Who's coming
// "1 of 1" on a trip for one; her own star on a get-together nobody else said yes to) is not a
// reason to keep an otherwise empty plan (finding T11).
//
// What is kept (DESIGN.md section 1): a plan that had a guest list is kept as its people, one
// star for everyone who came, with their first names, and its line may count them ("Nine of
// us."). A trip of her own is kept as its things; its figure names nothing and its line never
// counts or names anybody. Nothing is ever kept hollow: a thing never finished, or a guest who
// could not come, is left out. Its slot stays, so the kept figure is the plan's own figure
// with those stars missing, never a new shape (one plan, one figure).
//
// Everything is read from the plan view (src/features/plans/view-types.ts), so Your sky, the
// keepsake, Heads up and the trip's own screen can never disagree about a count or a date.

import type { Route } from "next";
import type { PlanView } from "@/features/plans/view-types";
import { pageName, sayNameFirst } from "@/features/plans/words";
import { countWord, planPeopleStars, seedFromId, type ConstellationStar } from "@/lib/constellation";
import type { PlaceRef } from "@/lib/domain";
import type { BriefingItem } from "@/lib/intel/briefing-types";
import { firstNameOf, firstNames, listOf } from "@/lib/people/text";
import { firstNightAt, moonName, moonPhase, skyPlace, type MoonName, type SkyPlace } from "@/lib/sky";
import { compareDates, diffDays, formatDate, utcToZoned, type LocalDate } from "@/lib/time";

/** A finished plan is wrapped up for this many days after its last day (product spec 6.8). */
export const WRAP_UP_DAYS = 7;

/** The Your sky screen. */
export const YOUR_SKY = "/you/sky" as Route;

/** The parts of a plan view the week after reads besides the hub's own. Neither touches a network. */
export const AFTER_PARTS = ["money", "sharePage"] as const;
export type AfterView = PlanView<(typeof AFTER_PARTS)[number]>;

type HubView = Pick<PlanView, "plan" | "figure" | "data" | "today">;

/** The Who's coming star of a plan's things. On a plan for one it is lit from the start: nobody else to ask. */
const PEOPLE_STAR = "people";

// --- what is kept ---------------------------------------------------------------------------------

export type KeptPlan = {
  id: string;
  /** The trip, opened again. */
  href: Route;
  name: string;
  /** "July 2026" */
  when: string;
  /** "Six of us": only for a get-together. */
  who?: string;
  year?: number;
  /** "Orlando, Florida · Dec 19–27, 2026" */
  where: string;
  seed: number;
  /**
   * The plan's own slots, in order: what was lit is lit, and everything else is "gone" (a kept
   * figure does not draw those). Never filter this list: a star's place is its slot.
   */
  stars: ConstellationStar[];
  /** How many stars are lit: what the kept figure draws. */
  lit: number;
  /** True for a plan that is kept as its people. */
  gathering: boolean;
  /** How many came, for a get-together. Zero otherwise. */
  came: number;
  /** The plan's last day, and how many days ago that was at the plan's place. */
  endDate: LocalDate | null;
  daysSinceEnd: number | null;
};

const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** "Orlando, Florida · Dec 19–27, 2026": the place and the dates with their year, for a kept trip's second line. */
export function whereLine(plan: Pick<PlanView["plan"], "placeText" | "datesText" | "startDate" | "endDate">): string {
  const first = plan.startDate ?? plan.endDate;
  const year = first ? first.slice(0, 4) : "";
  // A range that crosses a year already carries both years ("Dec 30, 2026 – Jan 2, 2027").
  const dates = plan.datesText && year && !/\d{4}/.test(plan.datesText) ? `${plan.datesText}, ${year}` : plan.datesText;
  return [plan.placeText, dates].filter(Boolean).join(" · ");
}

/** A plan's stars as they are kept, whatever day it is: what is lit, each in its own slot. */
function keepOf(view: HubView): Omit<KeptPlan, "daysSinceEnd"> {
  const { plan, data } = view;
  const seed = seedFromId(plan.id);
  const gathering = plan.template === "family_event";
  const people = gathering ? planPeopleStars({ seed, people: data.people }) : null;
  const source: readonly ConstellationStar[] = people ? people.stars : view.figure.stars;
  const stars: ConstellationStar[] = source.map((star) =>
    star.state !== "lit"
      ? { id: star.id, mag: star.mag, state: "gone" as const }
      : // who came is named; a trip of her own keeps its stars and names nothing (a keepsake is not a list of errands)
        gathering
        ? { id: star.id, name: star.name, mag: star.mag, state: "lit" as const }
        : { id: star.id, mag: star.mag, state: "lit" as const },
  );
  const first = plan.startDate ?? plan.endDate;
  const came = people?.coming ?? 0;
  return {
    id: plan.id,
    href: plan.href as Route,
    name: plan.title,
    when: first ? MONTH.format(new Date(`${first}T00:00:00Z`)) : "",
    who: came > 1 ? `${countWord(came)} of us` : undefined,
    year: first ? Number(first.slice(0, 4)) : undefined,
    where: whereLine(plan),
    seed,
    stars,
    lit: stars.filter((star) => star.state === "lit").length,
    gathering,
    came,
    endDate: plan.endDate ?? plan.startDate,
  };
}

/**
 * True when something in the plan was really done: a thing settled, or somebody other than
 * her saying yes. The stars that are lit from the start do not count (finding T11): the Who's
 * coming star of a plan for one, and her own star on a get-together.
 */
export function somethingWasDone(view: HubView): boolean {
  const { plan, data, figure } = view;
  const alone = plan.people <= 1 && data.people.length <= 1;
  const thingDone = figure.stars.some((star) => star.state === "lit" && !(star.id === PEOPLE_STAR && (alone || plan.template === "family_event")));
  if (plan.template !== "family_event") return thingDone;
  const othersCame = data.people.some((person) => person.role !== "organizer" && person.rsvpStatus === "yes");
  return othersCame || thingDone;
}

/**
 * A finished plan as it stands in Your sky, or null when there is nothing to keep: the plan
 * is not over, it is the made-up example (decision 1), or nothing in it was ever done.
 */
export function keptFrom(view: HubView): KeptPlan | null {
  if (view.plan.status !== "past" || view.plan.isExample) return null;
  const kept = keepOf(view);
  if (kept.lit === 0 || !somethingWasDone(view)) return null;
  return { ...kept, daysSinceEnd: kept.endDate ? diffDays(kept.endDate, view.today) : null };
}

// --- who was there --------------------------------------------------------------------------------

/** A guest who never said for sure: no reply, or "maybe". */
export type UnsureGuest = { id: string; name: string; /** "Maybe", "No reply" */ said: string };

/**
 * After a get-together: the guests who never said yes or no. What is kept is who came, so
 * someone who answered "maybe" and then did come would be missing from the picture for good
 * (finding F45: "Grandma June's 80th" kept without Grandma June). She is asked once, "Who was
 * there?", and their answer is hers to give. Empty for a trip of her own, for a plan that is
 * not over, and when everyone answered.
 */
export function whoWasThere(view: HubView): UnsureGuest[] {
  const { plan, data } = view;
  if (plan.status !== "past" || plan.isExample || plan.template !== "family_event") return [];
  return data.people
    .filter((person) => person.role !== "organizer" && person.rsvpStatus !== "yes" && person.rsvpStatus !== "no")
    .map((person) => ({ id: person.id, name: person.name, said: person.rsvpStatus === "maybe" ? "Maybe" : "No reply" }));
}

/** Where "Who was there?" is asked: one step, over the trip. */
export function whoWasThereHref(planId: string): Route {
  return `/plans/${planId}/keepsake/who` as Route;
}

// --- the night it is drawn under --------------------------------------------------------------------

/** The main night of a plan: the first timed key moment in the evening, else its first night. */
export function mainNightOf(view: HubView): LocalDate | null {
  const evenings = view.data.items
    .filter((item) => item.isKeyMoment && item.status !== "cancelled" && item.startsAt && utcToZoned(item.startsAt, item.startTz).hour >= 16)
    .map((item) => item.localDate)
    .sort(compareDates);
  return evenings[0] ?? view.plan.startDate;
}

/** A few nights have a name of their own. */
const NAMED_NIGHTS: Record<string, string> = {
  "12-24": "Christmas Eve",
  "12-25": "Christmas night",
  "12-31": "New Year’s Eve",
  "07-04": "the Fourth of July",
  "10-31": "Halloween",
};

/** "on Christmas Eve", "on the first night", "on Thu, Dec 24". */
export function nightWords(date: LocalDate, startDate: LocalDate | null): string {
  const named = NAMED_NIGHTS[date.slice(5)];
  if (named) return `on ${named}`;
  if (startDate && date === startDate) return "on the first night";
  return `on ${formatDate(date, { weekday: true })}`;
}

/**
 * One true thing from that night's sky, for a keepsake's line: "A full moon on Christmas Eve."
 * `night` is the instant the keepsake's sky is drawn for, so the words and the picture agree.
 */
export function skyFact(night: Date, date: LocalDate, startDate: LocalDate | null): string {
  const name = moonName(moonPhase(night));
  const on = nightWords(date, startDate);
  if (name === "new moon") return `No moon ${on}: a sky full of stars.`;
  return `A ${name} ${on}.`;
}

// --- the keepsake ---------------------------------------------------------------------------------

/** Who the keepsake goes to, by the kind of plan. Only a get-together is offered it without asking. */
export type SendWords = {
  /** True when the one white button offers it. Otherwise it is there only if she asks (the share button in the corner). */
  offered: boolean;
  /** "Send it to the family", "Send it to the team", "Send this picture". */
  label: string;
  /** The one sentence under the button: "Everyone gets this picture, with all nine names on it." */
  note: string;
};

export function sendWords(plan: Pick<PlanView["plan"], "template" | "workMode">, came: number): SendWords {
  if (plan.template === "family_event") {
    const names = came <= 1 ? "with your name on it" : came === 2 ? "with both names on it" : came <= 12 ? `with all ${countWord(came).toLowerCase()} names on it` : `one star for each of the ${came} of you`;
    return { offered: true, label: "Send it to the family", note: came <= 12 ? `Everyone gets this picture, ${names}.` : `Everyone gets this picture: ${names}.` };
  }
  if (plan.template === "work") return { offered: false, label: "Send it to the team", note: "The picture of this trip, to send to the team." };
  return { offered: false, label: "Send this picture", note: "The picture of this trip, to send to anyone who came along." };
}

/** Everything the keepsake picture is drawn from, and the words that go with it. */
export type Keepsake = KeptPlan & {
  /** The plan's place as a sky is drawn for it (a get-together has its house and lights). */
  place: SkyPlace;
  /** The evening of the main event there (an ISO instant): the sky, and its real moon. */
  night: string;
  /** The line of facts: who ("Nine of us."), then one true thing from that sky. */
  facts: string[];
  /** That night's moon, when the plan has dates: the picture draws it, and the line of facts names it. */
  moon: MoonName | null;
  send: SendWords;
  /**
   * After a get-together: the guests who never said yes or no, and so are not in the picture.
   * While there are any, the screen offers "Say who was there" (finding F45). Empty otherwise.
   */
  unsure: UnsureGuest[];
  /** A line to send with the picture: "Hartley Family Christmas. Orlando, Florida · Dec 19–27, 2026. Nine of us." */
  line: string;
  /** A name for the saved file: "hartley-family-christmas.png". */
  fileName: string;
};

function fileNameOf(title: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "keepsake"}.png`;
}

/**
 * The picture of a plan as it stands today: what is lit so far, on the sky of its main night.
 * After the plan it is the keepsake; before, the picture so far. `home` stands in for a plan
 * that never chose a place.
 */
export function pictureOf(view: HubView, home: PlaceRef, now: Date): Keepsake {
  const kept = keepOf(view);
  const { plan } = view;
  const nightDate = mainNightOf(view);
  const place = skyPlace(plan.destination ?? home, { date: nightDate ?? plan.startDate ?? undefined, gathering: kept.gathering });
  const night = firstNightAt(place, nightDate, now);
  const facts = [...(kept.who ? [`${kept.who}.`] : []), ...(nightDate ? [skyFact(night, nightDate, plan.startDate)] : [])];
  return {
    ...kept,
    daysSinceEnd: plan.status === "past" && kept.endDate ? diffDays(kept.endDate, view.today) : null,
    place,
    night: night.toISOString(),
    facts,
    moon: nightDate ? moonName(moonPhase(night)) : null,
    send: sendWords(plan, kept.came),
    unsure: whoWasThere(view),
    line: [`${kept.name}.`, kept.where ? `${kept.where}.` : "", kept.who ? `${kept.who}.` : ""].filter(Boolean).join(" "),
    fileName: fileNameOf(kept.name),
  };
}

/** The keepsake of a finished plan, or null when nothing is kept (it is not over, or nothing in it was ever lit). */
export function keepsakeFrom(view: HubView, home: PlaceRef, now: Date): Keepsake | null {
  return keptFrom(view) ? pictureOf(view, home, now) : null;
}

// --- the week after -------------------------------------------------------------------------------

/** One thing left to wrap up, as a sentence and (when there is something to do) where to do it. */
export type WrapUpLine = {
  /** "2 payments would settle the money." */
  text: string;
  /** "Settle up" and the Money tool; left out when the line only says what will happen. */
  action?: { label: string; href: Route };
};

/** What the app says and offers in the week after a plan ends (product spec 6.8). */
export type AfterTrip = {
  planId: string;
  title: string;
  /** 1 on the day after the plan's last day, up to WRAP_UP_DAYS. */
  daysSinceEnd: number;
  /** "Welcome home, Lydia." */
  kicker: string;
  /** "Christmas is in your sky." Null when nothing of the plan was kept. */
  headline: string | null;
  /** The money, when anything is owed: a sentence and a link to Money. */
  money: WrapUpLine | null;
  /** The plan's page, while it is still up: when it comes down by itself, or that it is still up. */
  page: WrapUpLine | null;
};

/** The longest name that still reads as a title of its own: "Hartley Family Christmas is in your sky." */
const TITLE_MAX = 34;

/** "Christmas is in your sky.": the plan's own name while it reads well, otherwise what kind of plan it is. */
export function inYourSky(plan: Pick<PlanView["plan"], "title" | "template" | "workMode">): string {
  const title = plan.title.trim();
  return `${title.length > 0 && title.length <= TITLE_MAX ? title : sayNameFirst(plan)} is in your sky.`;
}

/**
 * The week after a plan: null before it is over and once the week has passed.
 *
 *   const after = afterTrip(planViewFrom(data, user, { now, include: AFTER_PARTS }), user);
 *   after?.money     // "2 payments would settle the money." with "Settle up"
 *   after?.page      // "The family's page comes down by itself on Jan 28."
 */
export function afterTrip(view: AfterView, viewer: { name: string }): AfterTrip | null {
  const { plan } = view;
  if (plan.status !== "past") return null;
  const last = plan.endDate ?? plan.startDate;
  if (!last) return null;
  const days = diffDays(last, view.today);
  if (days < 1 || days > WRAP_UP_DAYS) return null;

  const settle = view.money.settleUp;
  const owed = settle.payments.length;
  const money: WrapUpLine | null = settle.settled
    ? null
    : { text: owed === 1 ? "1 payment would settle the money." : `${owed} payments would settle the money.`, action: { label: "Settle up", href: `${plan.href}/money` as Route } };

  const site = view.sharePage;
  const name = pageName(plan);
  const page: WrapUpLine | null =
    site && site.isLive
      ? site.unpublishOn
        ? { text: `${name} comes down by itself on ${formatDate(site.unpublishOn)}.` }
        : { text: `${name} is still up.`, action: { label: "Take it down", href: `${plan.href}/page` as Route } }
      : null;

  const first = firstNameOf(viewer.name);
  return {
    planId: plan.id,
    title: plan.title,
    daysSinceEnd: days,
    kicker: first ? `Welcome home, ${first}.` : "Welcome home.",
    headline: keptFrom(view) ? inYourSky(plan) : null,
    money,
    page,
  };
}

// --- as a Heads up note ---------------------------------------------------------------------------

/** The rule id of the kept note: this app's own, after the Send ahead notes (D17 to D20). */
export const KEPT_RULE = "D21" as const;
/** The band the kept note is stored under when it is put away. It never gets worse. */
export const KEPT_BUCKET = "1:in your sky";

/** The key of a plan's kept note. It begins with the plan's id, as every item's key does. */
export function keptNoteKey(planId: string): string {
  return `${planId}:kept`;
}

/**
 * "Hartley Family Christmas is in your sky.", as a Heads up note for the week after a plan:
 * what happened to the trip, that its picture can be sent, and one button to Your sky. Null
 * outside that week and when nothing was kept.
 */
export function keptNote(view: HubView, now: Date): BriefingItem | null {
  const kept = keptFrom(view);
  const { plan } = view;
  const last = plan.endDate ?? plan.startDate;
  if (!kept || !last) return null;
  const days = diffDays(last, view.today);
  if (days < 1 || days > WRAP_UP_DAYS) return null;
  const send = sendWords(plan, kept.came);
  // Never "Every star is lit" (finding T11): once a trip is over, what was never done drops out
  // of its figure, so nothing here can know that every star was lit. How many were is always true.
  const stars = `${countWord(kept.lit)} ${kept.lit === 1 ? "star" : "stars"} lit.`;
  const unsure = whoWasThere(view);
  const detail = kept.gathering
    ? `${kept.came > 1 ? `${countWord(kept.came)} of you came.` : "It is kept there for good."} ${unsure.length > 0 ? `${listOf(firstNames(unsure))} never said for sure: say who was there, and the picture is right.` : "You can send the family its picture from there."}`
    : `${stars} Its constellation is kept there for good.`;
  return {
    key: keptNoteKey(plan.id),
    planId: plan.id,
    planTitle: plan.title,
    ruleId: KEPT_RULE,
    category: "deadline",
    severity: "info",
    section: "good_to_know",
    headline: inYourSky(plan),
    detail,
    why: `For ${plan.title}`,
    explain: `When a trip is over, its constellation is kept in Your sky for good. For a week afterwards Heads up says so${send.offered ? ", in case you would like to send the picture" : ""}.`,
    affects: { date: last },
    // Asked once, here: who was there comes before the picture is sent.
    action: kept.gathering && unsure.length > 0 ? { label: "Say who was there", href: whoWasThereHref(plan.id), external: false } : { label: "See it in your sky", href: YOUR_SKY, external: false },
    source: { name: "Your plan", url: null, asOf: now.toISOString(), stale: false, credit: null },
    confidence: "plan",
    score: 30,
    when: null,
    bucket: KEPT_BUCKET,
    state: "new",
    reopened: false,
    showOnHome: false,
  };
}

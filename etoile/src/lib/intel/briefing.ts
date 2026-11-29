// Heads up: the list. Pure.
//
// buildBriefing(inputs) takes plain data (each plan's PlanData, the signals already fetched for
// it, what the person did with earlier items, and `now`) and returns the short, calm, ranked
// list people see. It follows product spec section 10:
//
//   1. run the rules for each plan                                ./rules (10.5, windows of 10.3)
//   2. qualify: drop anything with no words or no source time
//   3. merge: one item per fact                                   (10.7)
//   4. score and sort                                             (10.6)
//   5. apply what the person did: done, dismissed, muted          (10.7)
//   6. group the way people see it, and cap by surface            (10.8)
//
// It never fetches anything and never reads a clock: ./gather does the fetching and calls this.
// With no signals at all, the plan's own dates and the holiday rules still produce a list.

import type { BriefingState } from "@/lib/domain";
import { toEpochMs } from "@/lib/time";
import {
  ALL_CLEAR_WORDS,
  HOME_LIMIT,
  NEEDS_YOU_FIRST,
  NEWS_LIMIT,
  PLAN_HUB_LIMIT,
  SECTION_TITLES,
  parseMuteKey,
  type AllClear,
  type Briefing,
  type BriefingCategory,
  type BriefingConfidence,
  type BriefingInputs,
  type BriefingItem,
  type BriefingRead,
  type BriefingSection,
  type BriefingSectionKey,
  type BriefingSeverity,
  type PlanBriefing,
  type PlanSignals,
} from "./briefing-types";
import type { ThingLeft } from "@/lib/readiness";
import { nextLook, planFacts, runRules, todayWeatherLine, type Directness, type NextLook, type PlanFacts, type RuleItem } from "./rules";
import { itemFromThing, severityForUrgency } from "./rules/deadlines";
import { clip } from "./rules/words";

// --- scoring (product spec 10.6) ------------------------------------------------------------------

const SEVERITY_POINTS: Record<BriefingSeverity, number> = { alert: 100, caution: 60, info: 20 };
const DIRECTNESS_FACTOR: Record<Directness, number> = { booking: 1.2, place: 1.0, region: 0.7 };
/** The factor a kind of source gets when the rule does not give a closer one. */
const CONFIDENCE_FACTOR: Record<BriefingConfidence, number> = { official: 1, plan: 1, forecast: 0.7, rule: 0.8, news: 0.5 };
const ACTION_BONUS = 15;
const HOUR_MS = 3_600_000;

/** How close the thing an item affects is: 1.5 within 6 hours, down to 0.6 beyond 30 days. A time that has passed counts as now. */
export function nearnessFactor(when: Date | string | null, now: Date): number {
  if (when === null) return 0.8;
  const hours = (toEpochMs(when) - now.getTime()) / HOUR_MS;
  if (hours <= 6) return 1.5;
  if (hours <= 24) return 1.3;
  if (hours <= 48) return 1.15;
  if (hours <= 7 * 24) return 1.0;
  return hours <= 30 * 24 ? 0.8 : 0.6;
}

/** score = severity × nearness × directness × confidence + action bonus. */
export function scoreOf(item: Pick<RuleItem, "severity" | "when" | "directness" | "confidence" | "confidenceFactor" | "action">, now: Date): number {
  const base = SEVERITY_POINTS[item.severity] * nearnessFactor(item.when, now) * DIRECTNESS_FACTOR[item.directness] * (item.confidenceFactor ?? CONFIDENCE_FACTOR[item.confidence]);
  return Math.round((base + (item.action ? ACTION_BONUS : 0)) * 100) / 100;
}

// --- value bands ----------------------------------------------------------------------------------

/** A band as it is stored: its rank, a colon, and what it is. "2:past the best day". */
export function bucketText(bucket: RuleItem["bucket"]): string {
  return `${Math.max(0, Math.round(bucket.rank))}:${bucket.label}`;
}

/** The rank inside a stored band. Zero when the text is not one of ours, so anything current counts as worse. */
export function bucketRank(bucket: string): number {
  const rank = Number.parseInt(bucket, 10);
  return Number.isFinite(rank) ? rank : 0;
}

// --- ordering -------------------------------------------------------------------------------------

const time = (item: BriefingItem) => (item.when ? toEpochMs(item.when) : Number.POSITIVE_INFINITY);

/** By score; ties go to the item whose time is sooner, then to a fixed order so the list never shuffles. */
function byScore(a: BriefingItem, b: BriefingItem): number {
  return b.score - a.score || time(a) - time(b) || a.key.localeCompare(b.key);
}

/** What is about today comes before anything else (finding D8): a delay at her airport outranks every chore. */
function todayFirst(a: BriefingItem, b: BriefingItem): number {
  return Number(!!b.today) - Number(!!a.today);
}

/** What is about today first; then "Important" items; then the rest by score (product spec 10.6, for Home and a plan's hub). */
function alertsFirst(a: BriefingItem, b: BriefingItem): number {
  return todayFirst(a, b) || Number(b.severity === "alert") - Number(a.severity === "alert") || byScore(a, b);
}

const SEVERITY_ORDER: Record<BriefingSeverity, number> = { alert: 0, caution: 1, info: 2 };

/** Inside a group: what is about today, then by level, then by score. */
function byLevelThenScore(a: BriefingItem, b: BriefingItem): number {
  return todayFirst(a, b) || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || byScore(a, b);
}

/** The kinds of note that can be "about today": what is happening, not what is left to arrange. */
const LIVE_CATEGORIES: ReadonlySet<BriefingCategory> = new Set(["airport", "weather", "roads", "holiday", "conflict"]);

/** True for a plan that is under way or starts within a day: the plans "today" is about. */
function isLive(facts: PlanFacts): boolean {
  return facts.phase === "during" || (facts.phase === "upcoming" && facts.daysToStart !== null && facts.daysToStart <= 1);
}

/** An official weather alert that asks for more than knowing about it: a watch, a warning. */
function isOfficialAlert(rule: Pick<RuleItem, "category" | "confidence" | "severity">): boolean {
  return rule.category === "weather" && rule.confidence === "official" && rule.severity !== "info";
}

/**
 * A rule's item is "about today" when its plan is live, it is about what is happening, and its
 * moment is within a day either side of now. An official weather alert needs no live plan
 * (finding P19): a wind watch in force today where she goes in two days is today's news about
 * her trip, and stands above the bookings still to make.
 */
function isAboutToday(rule: RuleItem, facts: PlanFacts, now: Date): boolean {
  if (rule.when === null) return false;
  const hours = (toEpochMs(rule.when) - now.getTime()) / HOUR_MS;
  const close = hours <= 24 && hours >= -12;
  if (isOfficialAlert(rule) && (facts.phase === "upcoming" || facts.phase === "during")) return close;
  if (!isLive(facts)) return false;
  const landed = rule.subject.startsWith("landed:");
  if (!LIVE_CATEGORIES.has(rule.category) && !landed) return false;
  return close;
}

/** True for the plan's own things to do: a thing left, a box to send, a search left open. */
function isChore(rule: RuleItem): boolean {
  return rule.subject.startsWith("left:") || (rule.category === "shipping" && rule.confidence === "plan" && !!rule.action);
}

/**
 * A headline as it is shown. A sentence is never cut in the middle (finding F52: "…at 4:00 PM
 * for…"): when the words run past `max`, whole sentences move down into the detail, and one
 * long sentence is kept whole, because a card wraps. Only something far too long to be a
 * sentence of ours (a provider's text) is clipped.
 */
export function splitHeadline(headline: string, detail: string | null | undefined, max = 110): { headline: string; detail: string | null } {
  const tidy = headline.replace(/\s+/g, " ").trim();
  const rest = detail?.trim() || null;
  if (tidy.length <= max) return { headline: tidy, detail: rest };
  // Sentence ends: a full stop, question mark or ellipsis followed by a space and a capital or a digit.
  const parts = tidy.split(/(?<=[.?…])\s+(?=[A-Z0-9"“])/);
  let kept = parts[0];
  let used = 1;
  while (used < parts.length && `${kept} ${parts[used]}`.length <= max) {
    kept = `${kept} ${parts[used]}`;
    used += 1;
  }
  const moved = parts.slice(used).join(" ");
  const first = kept.length > 220 ? clip(kept, 220) : kept;
  return { headline: first, detail: [moved, rest].filter(Boolean).join(" ") || null };
}

/**
 * The group an item is listed in. "Needs you" is not decided here: it holds each plan's one
 * next thing and nothing else (see nextThingOf), so everything a rule says is either news or
 * good to know, however serious. Inside "Good to know" the serious ones come first.
 */
function sectionOf(item: Pick<RuleItem, "category">): BriefingSectionKey {
  return item.category === "news" ? "in_the_news" : "good_to_know";
}

/**
 * The one thing of a plan that "needs you": its next thing, exactly as its hub and Home have
 * it (DESIGN.md section 1). A plan that is under way, coming up or not dated yet has at most
 * one; a finished or archived plan has none.
 */
function nextThingOf(facts: PlanFacts): ThingLeft | null {
  if (facts.phase !== "draft" && facts.phase !== "upcoming" && facts.phase !== "during") return null;
  return facts.readiness.nextAction;
}

/** True when a rule's item is about the plan's next thing: the same fact, already worded by a rule. */
function isAbout(thing: ThingLeft, subject: string): boolean {
  if (subject === `left:${thing.key}`) return true;
  return thing.kind === "send-ahead" && thing.target.bookingId !== undefined && subject === `ship:${thing.target.bookingId}`;
}

const CATEGORY_OF_THING: Partial<Record<ThingLeft["kind"], BriefingCategory>> = { people: "people", "send-ahead": "shipping" };

/** The plan's next thing as an item, for when no rule has spoken about it yet (it is not close to any date). */
function itemForNextThing(thing: ThingLeft, facts: PlanFacts): RuleItem {
  return itemFromThing(thing, facts, {
    ruleId: "D0",
    category: CATEGORY_OF_THING[thing.kind] ?? "deadline",
    severity: severityForUrgency(thing.urgency) ?? "info",
    explain: "This is the next thing to do in this plan: the one its own page puts first.",
  });
}

// --- one plan -------------------------------------------------------------------------------------

/** One item per fact: the more serious of two rules about the same subject, and nothing an official item replaces. */
function mergeFacts(raw: readonly RuleItem[]): RuleItem[] {
  const bySubject = new Map<string, RuleItem>();
  for (const item of raw) {
    const seen = bySubject.get(item.subject);
    if (!seen || SEVERITY_POINTS[item.severity] > SEVERITY_POINTS[seen.severity]) bySubject.set(item.subject, item);
  }
  const replaced = new Set<string>();
  for (const item of bySubject.values()) for (const subject of item.replaces ?? []) if (subject !== item.subject) replaced.add(subject);
  return [...bySubject.values()].filter((item) => !replaced.has(item.subject));
}

function toItem(rule: RuleItem, facts: PlanFacts, now: Date): BriefingItem | null {
  const { headline, detail } = splitHeadline(rule.headline ?? "", rule.detail);
  // Qualify: an item needs words and a source with a time (product spec 10.2, step 3).
  if (!headline || !rule.source?.asOf || !Number.isFinite(Date.parse(rule.source.asOf))) return null;
  return {
    key: `${facts.plan.id}:${rule.subject}`,
    planId: facts.plan.id,
    planTitle: facts.plan.title,
    ruleId: rule.ruleId,
    category: rule.category,
    severity: rule.severity,
    section: sectionOf(rule),
    headline,
    detail,
    why: rule.why ?? `For ${facts.plan.title}`,
    explain: rule.explain,
    affects: rule.affects ?? {},
    action: rule.action ?? null,
    source: rule.source,
    confidence: rule.confidence,
    score: scoreOf(rule, now),
    when: rule.when === null ? null : new Date(toEpochMs(rule.when)).toISOString(),
    bucket: bucketText(rule.bucket),
    state: "new",
    reopened: false,
    showOnHome: rule.showOnHome ?? true,
    example: facts.plan.isExample === true,
    today: isAboutToday(rule, facts, now),
    chore: isChore(rule),
  };
}

/** The sources a plan asked and got no answer from, in plain words. Typical weather is left out: it often has none, and nothing is wrong. */
function unavailableFor(signals: PlanSignals | undefined): string[] {
  if (!signals) return [];
  const down: string[] = [];
  const failed = (result: { ok: boolean; reason?: string } | null | undefined) => result !== null && result !== undefined && !result.ok && result.reason !== "invalid_input";
  if ((signals.forecasts ?? []).some((entry) => failed(entry.result))) down.push("The weather forecast");
  if ((signals.weatherAlerts ?? []).some((entry) => failed(entry.result))) down.push("Weather alerts");
  if (failed(signals.airportStatus)) down.push("Airport status");
  if ((signals.advisories ?? []).some((entry) => failed(entry.result))) down.push("Travel advisories");
  if ((signals.holidays ?? []).some((entry) => failed(entry.result))) down.push("Public holidays");
  if (failed(signals.news)) down.push("News");
  return down;
}

/** The all-clear line. `plans` says what there is to watch: nothing at all, only plans without dates, or plans with dates. */
function allClearFor(looks: readonly (NextLook | null)[], plans: "none" | "no_dates" | "dated"): AllClear {
  if (plans !== "dated") return { headline: ALL_CLEAR_WORDS.headline, detail: plans === "none" ? ALL_CLEAR_WORDS.noPlans : ALL_CLEAR_WORDS.noDates, next: null };
  const soonest = looks.filter((look): look is NextLook => look !== null).sort((a, b) => a.on.localeCompare(b.on))[0] ?? null;
  return { headline: ALL_CLEAR_WORDS.headline, detail: ALL_CLEAR_WORDS.nothing, next: soonest ? { text: soonest.text, on: soonest.on, planId: soonest.planId } : null };
}

// --- caps (product spec 10.8) ---------------------------------------------------------------------

/**
 * Home: the top few across the plans. At most one note, at most two of one kind, and at most
 * three from one plan when several plans have something to say.
 */
function pickForHome(ranked: readonly BriefingItem[], severalPlans: boolean): BriefingItem[] {
  const picked: BriefingItem[] = [];
  const perCategory = new Map<BriefingCategory, number>();
  const perPlan = new Map<string, number>();
  let notes = 0;
  for (const item of ranked) {
    if (picked.length >= HOME_LIMIT) break;
    if (!item.showOnHome) continue;
    if (item.severity === "info" && notes >= 1) continue;
    if ((perCategory.get(item.category) ?? 0) >= 2) continue;
    if (severalPlans && (perPlan.get(item.planId) ?? 0) >= 3) continue;
    picked.push(item);
    if (item.severity === "info") notes += 1;
    perCategory.set(item.category, (perCategory.get(item.category) ?? 0) + 1);
    perPlan.set(item.planId, (perPlan.get(item.planId) ?? 0) + 1);
  }
  return picked;
}

/** The kinds of note the world outside sends: the weather, an airport's status, a travel advisory. */
const OUTSIDE_CATEGORIES: ReadonlySet<BriefingCategory> = new Set(["weather", "airport", "advisory"]);

/**
 * True for a note whose facts came from outside the plan: an official alert, an airport's
 * status, a forecast. A date in the holiday calendar is not one, and nor is "check-in is open".
 */
function isFromOutside(item: Pick<BriefingItem, "confidence" | "category">): boolean {
  return OUTSIDE_CATEGORIES.has(item.category) && (item.confidence === "official" || item.confidence === "forecast");
}

/**
 * One of a short list's places goes to the highest-ranked note that came from outside (an
 * alert, an airport, a forecast) when there is one and none made the list by rank (finding
 * P19: a wind watch for the place she goes in two days was on neither Home nor the trip's own
 * rows, behind three bookings still to make). It takes the last place that is not a plan's
 * next thing; a list with room simply gains it.
 */
export function withOneFromOutside(picked: readonly BriefingItem[], ranked: readonly BriefingItem[], limit: number): BriefingItem[] {
  if (picked.some(isFromOutside)) return [...picked];
  const outside = ranked.find((item) => item.showOnHome && isFromOutside(item));
  if (!outside) return [...picked];
  if (picked.length < limit) return [...picked, outside].sort(alertsFirst);
  let give = -1;
  for (let index = picked.length - 1; index >= 0; index--) {
    if (picked[index].section !== "needs_you") {
      give = index;
      break;
    }
  }
  if (give < 0) return [...picked];
  const list = [...picked];
  list[give] = outside;
  return list.sort(alertsFirst);
}

/** What was read to make the list, and what was not: for the one honest line at the foot of Heads up (decision 15). */
function readFor(perPlan: readonly { facts: PlanFacts; signals: PlanSignals }[], found: number, now: Date): BriefingRead {
  // The made-up example is not hers: what is read for it is not "her" news.
  const own = perPlan.filter(({ facts }) => !facts.plan.isExample);
  const mine = own.length > 0 ? own : perPlan;
  const dated = mine
    .filter(({ facts }) => (facts.phase === "upcoming" || facts.phase === "during") && facts.plan.destination)
    .sort((a, b) => (a.facts.daysToStart ?? 0) - (b.facts.daysToStart ?? 0));
  const asked = dated.filter(({ signals }) => signals.news !== undefined && signals.news !== null);
  const answer = asked.map(({ signals }) => signals.news).find((news) => news?.ok);
  let headlines: BriefingRead["headlines"] = null;
  if (answer?.ok) {
    const publishers = answer.data.sources.filter((source) => source.ok).map((source) => source.name);
    const places = [...new Set(asked.map(({ facts }) => facts.plan.destination?.name).filter((name): name is string => Boolean(name)))];
    if (publishers.length > 0) headlines = { publishers, at: new Date(toEpochMs(answer.fetchedAt)).toISOString(), found, places };
  }

  const codes = new Set<string>();
  let checkedAt: string | null = null;
  let flightAhead = false;
  for (const { facts, signals } of mine) {
    if (facts.flights.some((leg) => leg.booked && toEpochMs(leg.arrives.at) > now.getTime())) flightAhead = true;
    const status = signals.airportStatus;
    if (status === undefined || status === null) continue;
    for (const leg of facts.flights) {
      const hours = (toEpochMs(leg.departs.at) - now.getTime()) / HOUR_MS;
      if (leg.booked && hours <= 24 && toEpochMs(leg.arrives.at) > now.getTime()) {
        codes.add(leg.originIata);
        codes.add(leg.destinationIata);
      }
    }
    if (status.ok) checkedAt = new Date(toEpochMs(status.fetchedAt)).toISOString();
  }
  const airports: BriefingRead["airports"] = codes.size > 0 ? { state: "now", codes: [...codes], at: checkedAt } : flightAhead ? { state: "later" } : { state: "no_flights" };
  return { headlines, watchingNews: asked.length > 0, airports };
}

// --- the whole thing ------------------------------------------------------------------------------

/**
 * Works out Heads up for a set of plans.
 *
 *   const briefing = buildBriefing({ now, plans: [{ data, signals }], states, viewer: user, airports: airportByIata });
 *   briefing.home                       // Home: the top few across the plans
 *   briefing.plans.find((p) => p.planId === plan.id)?.top    // a plan's hub: its top three
 *   briefing.sections                   // the Heads up page: "Needs you", "Good to know", "In the news"
 *   briefing.allClear                   // set when nothing needs the person; has the "next look" line
 *
 * "Needs you" holds one item per plan: the plan's next thing, the same one its hub and Home
 * name (pass the plans Home counts: see plansThatCanNeedYou in src/features/plans/status.ts).
 * So `counts.needsYou` is the number in Home's sentence and on the Heads up tab, and "All
 * clear" is never said while a plan still has a next thing. Everything else, however serious,
 * is under "Good to know", the serious ones first.
 *
 * Pure: the same inputs always give the same list. Pages do not call this directly: they call
 * loadHomeHeadsUp / loadPlanHeadsUp in @/features/heads-up/queries, which fetch the signals
 * and the stored marks first.
 *
 * What it guarantees:
 *  - Every item has a stable `key`: the same fact keeps its key between reads and never appears twice.
 *  - An item the person marked done or dismissed stays out of the list (it is in `putAway`)
 *    unless its value band has got worse since; then it is back, with `reopened: true`.
 *    The one exception is a plan's next thing: it stays under "Needs you" until it is done.
 *  - A muted kind is left out for that plan, except an "important" item from an official source.
 *  - Nothing is ever said about a signal that was not fetched or did not answer, and the
 *    sources that did not answer are named in `unavailable`.
 */
export function buildBriefing(inputs: BriefingInputs): Briefing {
  const { now } = inputs;
  const stored = new Map<string, { state: BriefingState; bucket: string }>();
  const mutes = new Set<string>();
  for (const row of inputs.states ?? []) {
    const mute = parseMuteKey(row.itemKey);
    if (mute) mutes.add(`${mute.planId}:${mute.category}`);
    else stored.set(row.itemKey, { state: row.state, bucket: row.bucket });
  }

  const open: BriefingItem[] = [];
  const putAway: BriefingItem[] = [];
  const unavailable = new Set<string>();
  const perPlan: { facts: PlanFacts; items: BriefingItem[]; signals: PlanSignals; look: NextLook | null; hasNext: boolean }[] = [];
  // The made-up example is a demonstration, never hers (decision 1). While it is her only
  // plan its notes may be listed, as good to know; once she has a plan of her own they are
  // left out of everything but the example's own hub.
  const hasOwnPlan = inputs.plans.some((input) => !input.data.plan.isExample && !input.data.plan.archivedAt);

  for (const input of inputs.plans) {
    let facts: PlanFacts;
    try {
      facts = planFacts(input.data, { now, viewer: inputs.viewer, airports: inputs.airports });
    } catch (error) {
      // One plan that cannot be read must not take the whole list down with it.
      console.error("[heads-up] could not read a plan:", error instanceof Error ? error.message : error);
      continue;
    }
    if (facts.phase === "archived") continue;
    const signals = input.signals ?? {};
    for (const name of unavailableFor(signals)) unavailable.add(name);

    const items: BriefingItem[] = [];
    const example = facts.plan.isExample === true;
    const next = nextThingOf(facts);
    // An example's next thing is listed like any other note of it: nothing of an example "needs you".
    const nextSection: BriefingSectionKey = example ? "good_to_know" : "needs_you";
    let nextItem: BriefingItem | null = null;
    for (const rule of mergeFacts(runRules(facts, signals))) {
      const item = toItem(rule, facts, now);
      if (!item) continue;
      // The plan's next thing is what "needs you". It stays in the list until the thing itself
      // is done: it cannot be muted or put away, or Home and the badge would count a thing
      // this list no longer shows.
      if (next && !nextItem && isAbout(next, rule.subject)) {
        nextItem = { ...item, section: nextSection };
        items.push(nextItem);
        continue;
      }
      // Mute: a whole kind for this plan, except what an official source calls serious.
      if (mutes.has(`${item.planId}:${item.category}`) && !(item.severity === "alert" && item.confidence === "official")) continue;
      const mark = stored.get(item.key);
      if (mark) {
        // Put away, and no worse than it was then: it stays away. Improvements are silent.
        if (bucketRank(item.bucket) <= bucketRank(mark.bucket)) {
          if (!(example && hasOwnPlan)) putAway.push({ ...item, state: mark.state });
          continue;
        }
        item.reopened = true;
      }
      items.push(item);
    }
    if (next && !nextItem) {
      const made = toItem(itemForNextThing(next, facts), facts, now);
      if (made) items.push({ ...made, section: nextSection });
    }
    let look: NextLook | null = null;
    try {
      look = nextLook(facts);
    } catch {
      look = null;
    }
    perPlan.push({ facts, items, signals, look, hasNext: next !== null });
    // Its own hub still gets them (see `plans` below); the lists across plans do not.
    if (!(example && hasOwnPlan)) open.push(...items);
  }

  // News is fenced: three headlines at most across everything.
  const news = open.filter((item) => item.section === "in_the_news").sort(byLevelThenScore);
  const droppedNews = new Set(news.slice(NEWS_LIMIT).map((item) => item.key));
  const visible = open.filter((item) => !droppedNews.has(item.key));

  const sections: BriefingSection[] = (["needs_you", "good_to_know", "in_the_news"] as const).map((key) => {
    const items = visible.filter((item) => item.section === key).sort(byLevelThenScore);
    return { key, title: SECTION_TITLES[key], items, showFirst: key === "needs_you" ? NEEDS_YOU_FIRST : items.length, startsFolded: key !== "needs_you" };
  });

  const ranked = [...visible].sort(alertsFirst);
  const plansWithItems = new Set(visible.map((item) => item.planId)).size;
  const home = withOneFromOutside(pickForHome(ranked, plansWithItems > 1), ranked, HOME_LIMIT);
  const needsYou = sections[0].items.length;
  // What there is of hers to watch: the example is not hers, so with only the example the
  // all-clear line says "Make a plan to switch it on".
  const own = perPlan.filter((entry) => !entry.facts.plan.isExample);
  const watching = own.length === 0 ? "none" : own.some((entry) => entry.facts.phase !== "draft") ? "dated" : "no_dates";
  const droppedKeys = droppedNews;

  const plans: PlanBriefing[] = perPlan.map(({ facts, items, signals, look, hasNext }) => {
    // A plan's own list is its own items, whether or not the lists across plans carry them.
    const mine = items.filter((item) => !droppedKeys.has(item.key)).sort(alertsFirst);
    let todayLine: PlanBriefing["todayLine"] = null;
    try {
      todayLine = todayWeatherLine(facts, signals);
    } catch {
      todayLine = null;
    }
    return {
      planId: facts.plan.id,
      planTitle: facts.plan.title,
      items: mine,
      top: withOneFromOutside(mine.filter((item) => item.showOnHome).slice(0, PLAN_HUB_LIMIT), mine, PLAN_HUB_LIMIT),
      todayLine,
      allClear: hasNext ? null : allClearFor([look], facts.phase === "draft" ? "no_dates" : "dated"),
    };
  });

  // Today mode: a plan of her own is under way or starts within a day. A made-up trip is never "today".
  const live = new Set(perPlan.filter(({ facts }) => !facts.plan.isExample && isLive(facts)).map(({ facts }) => facts.plan.id));
  const mostUrgent = ranked.find((item) => live.has(item.planId) && item.showOnHome) ?? null;

  const credits = new Map<string, { text: string; url: string }>();
  for (const item of visible) {
    if (item.source.credit && item.source.url) credits.set(item.source.credit, { text: item.source.credit, url: item.source.url });
  }
  for (const plan of plans) {
    const source = plan.todayLine?.source;
    if (source?.credit && source.url) credits.set(source.credit, { text: source.credit, url: source.url });
  }

  return {
    asOf: now.toISOString(),
    sections,
    home,
    plans,
    mostUrgent,
    putAway: putAway.sort(alertsFirst),
    counts: { open: visible.length, needsYou },
    allClear: needsYou === 0 ? allClearFor(own.map((entry) => entry.look), watching) : null,
    unavailable: [...unavailable],
    credits: [...credits.values()],
    read: readFor(perPlan, sections[2].items.length, now),
  };
}

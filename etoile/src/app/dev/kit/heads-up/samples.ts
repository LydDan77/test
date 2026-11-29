// Sample content for the Heads up and Your sky galleries (/dev/kit/heads-up/…): lists and
// skies in the states that are hard to reach by hand (thirty notes, a very long name, nothing
// at all, everything down). Not for use in the app.

import type { Route } from "next";
import type { HeadsUpPage } from "@/features/heads-up/queries";
import type { Keepsake, KeptPlan } from "@/features/sky/keep";
import type { YourSkyData } from "@/features/sky/queries";
import { slotMagnitude, type ConstellationStar } from "@/lib/constellation";
import { ALL_CLEAR_WORDS, SECTION_TITLES, type BriefingCategory, type BriefingItem, type BriefingSectionKey, type BriefingSeverity } from "@/lib/intel/briefing-types";
import { skyPlace } from "@/lib/sky";

/** The moment the drawn screens are pinned to: Thu Nov 26, 2026, 2:41 PM in Minneapolis. */
export const NOW = new Date("2026-11-26T20:41:00Z");
export const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.98, lon: -93.27, tz: "America/Chicago" };
export const VIEWER = { home: HOME, timeStyle: "12h_with_24h" as const, militaryStyle: "1441" as const, show24hEverywhere: false };
const ORLANDO = { kind: "city" as const, name: "Orlando", region: "Florida", countryCode: "US", lat: 28.54, lon: -81.38, tz: "America/New_York" };
const AUSTIN = { kind: "city" as const, name: "Austin", region: "Texas", countryCode: "US", lat: 30.27, lon: -97.74, tz: "America/Chicago" };

const XMAS = "plan00xmas01";
const KICKOFF = "plan00kick02";
const LONG = "plan00long03";
const TITLES: Record<string, string> = {
  [XMAS]: "Hartley Family Christmas",
  [KICKOFF]: "Q1 Sales Kickoff",
  [LONG]: "The whole extended Hartley and Wolfeschlegelsteinhausen family reunion, three generations, at the lake",
};

let serial = 0;
function note(
  section: BriefingSectionKey,
  headline: string,
  fields: Partial<BriefingItem> & { plan?: string; category?: BriefingCategory; severity?: BriefingSeverity; from?: string; minutesAgo?: number; button?: string; out?: boolean } = {},
): BriefingItem {
  const planId = fields.plan ?? XMAS;
  const { plan: _plan, from, minutesAgo, button, out, ...rest } = fields;
  void _plan;
  serial += 1;
  return {
    key: `${planId}:sample:${serial}`,
    planId,
    planTitle: TITLES[planId],
    ruleId: "D0",
    category: "deadline",
    severity: "info",
    section,
    headline,
    detail: null,
    why: `For ${TITLES[planId]}`,
    explain: "This is a sample note, made up for the gallery.",
    affects: {},
    action: button ? { label: button, href: out ? "https://example.com/" : "/dev/kit/heads-up", external: !!out } : null,
    source: { name: from ?? "Your plan", url: from && from !== "Your plan" ? "https://example.com/" : null, asOf: new Date(NOW.getTime() - (minutesAgo ?? 0) * 60_000).toISOString(), stale: false, credit: null },
    confidence: "plan",
    score: 50,
    when: null,
    bucket: "1:sample",
    state: "new",
    reopened: false,
    showOnHome: true,
    ...rest,
  };
}

function page(items: BriefingItem[], fields: Partial<HeadsUpPage> = {}): HeadsUpPage {
  const sections = (["needs_you", "good_to_know", "in_the_news"] as const).map((key) => {
    const mine = items.filter((item) => item.section === key);
    return { key, title: SECTION_TITLES[key], items: mine, showFirst: key === "needs_you" ? 7 : mine.length, startsFolded: key !== "needs_you" };
  });
  const needsYou = sections[0].items.length;
  return {
    asOf: NOW.toISOString(),
    sections,
    home: [],
    plans: [],
    mostUrgent: null,
    putAway: [],
    counts: { open: items.length, needsYou },
    allClear: needsYou === 0 ? { headline: ALL_CLEAR_WORDS.headline, detail: ALL_CLEAR_WORDS.nothing, next: null } : null,
    unavailable: [],
    credits: [],
    failed: false,
    muted: [],
    places: { [XMAS]: { destination: ORLANDO, startDate: "2026-12-19" }, [KICKOFF]: { destination: AUSTIN, startDate: "2027-01-12" }, [LONG]: { destination: null, startDate: null } },
    ...fields,
  };
}

/** As drawn in 4-heads-up.png: two things need her, four are good to know, two headlines. */
function drawn(): HeadsUpPage {
  return page([
    note("needs_you", "Book the minivan by Dec 5.", { detail: "Holiday rentals in Orlando sell out.", why: "For your Christmas trip", from: "today’s rental prices", button: "Find a minivan" }),
    note("needs_you", "3 people still need flights for the kickoff.", { plan: KICKOFF, category: "people", detail: "Priya, Marcus and Dana. Fares to Austin usually go up after Dec 15.", why: "For the Q1 Sales Kickoff, Jan 12–15", from: "this week’s fares to Austin", button: "Book their flights" }),
    note("good_to_know", "Ship the gift box by Dec 10 so it arrives Dec 21.", { category: "shipping", why: "For Send ahead, on your Christmas trip", from: "UPS holiday shipping times", button: "Send it ahead" }),
    note("good_to_know", "Wed Dec 23 is the worst day to drive.", { category: "roads", detail: "Leave before 10 AM or after 8 PM.", why: "You’ll be driving in Orlando that week", from: "AAA’s holiday forecast", when: "2026-12-23T17:00:00Z" }),
    note("good_to_know", "Orlando in late December is usually 73 and sunny.", { category: "weather", why: "For your trip, Dec 19–27", from: "National Weather Service", minutesAgo: 60 * 30, when: "2026-12-20T17:24:00Z" }),
    note("good_to_know", "Minneapolis airport: No delays right now.", { category: "airport", detail: "Light snow, 27°. Planes are leaving on time.", why: "Your home airport", from: "FAA", minutesAgo: 3 }),
    note("in_the_news", "Airlines add extra flights to Florida for the holidays", { category: "news", why: "Because you’re flying to Orlando", from: "Associated Press", minutesAgo: 120, button: "Read it at Associated Press", out: true }),
    note("in_the_news", "Airports expect their busiest weekend on Dec 18–20", { category: "news", why: "Because you fly on Dec 19", from: "USA Today", minutesAgo: 400, button: "Read it at USA Today", out: true }),
  ]);
}

/** Thirty notes, three levels, long names, a note that came back, sources that did not answer, credits, and a long list of things put away. */
function many(): HeadsUpPage {
  const items: BriefingItem[] = [];
  for (let i = 0; i < 9; i++) {
    items.push(note("needs_you", i === 0 ? "Book the minivan by Dec 5." : `Thing ${i + 1} of a plan needs you: reserve the airport ride for arrival ${i}.`, { plan: i % 3 === 2 ? LONG : i % 3 === 1 ? KICKOFF : XMAS, severity: i === 0 ? "caution" : i === 1 ? "alert" : "info", detail: i % 2 ? "Reserve by the day before." : null, button: i % 2 ? "Book a ride" : "Find a minivan" }));
  }
  items.push(note("good_to_know", "A winter storm warning covers Minneapolis from 6 PM today to noon tomorrow.", { category: "weather", severity: "alert", confidence: "official", detail: "8 to 12 inches of snow. Your flight leaves at 6:10 AM tomorrow.", why: "For DL 1482, leaving MSP at 6:10 AM", from: "National Weather Service", minutesAgo: 4, button: "See the warning", out: true }));
  items.push(note("good_to_know", "Orlando departures are running 45 to 60 minutes late.", { category: "airport", severity: "caution", reopened: true, why: "For your flight home on Dec 27", from: "FAA", minutesAgo: 2, button: "Track DL 2210", out: true }));
  items.push(note("good_to_know", "Priya, Marcus, Dana, Wolfeschlegelsteinhausen and four others have not replied, and replies were due yesterday.", { plan: LONG, category: "people", severity: "caution", detail: "Send one more nudge, or plan for the fourteen who have answered.", button: "Send a nudge" }));
  const kinds: BriefingCategory[] = ["weather", "roads", "holiday", "shipping", "deadline", "people", "conflict", "advisory", "airport"];
  for (let i = 0; i < 16; i++) {
    const category = kinds[i % kinds.length];
    items.push(note("good_to_know", `Note ${i + 1}: something about ${category} that is only good to know before you go.`, { category, plan: i % 4 === 3 ? KICKOFF : XMAS, detail: i % 3 === 0 ? "A second, quieter line with a little more to say about it." : null, from: i % 2 ? "Open-Meteo" : "Your plan", minutesAgo: 20 + i * 90, button: i % 5 === 0 ? "Open the schedule" : undefined, when: "2026-12-22T15:00:00Z" }));
  }
  for (let i = 0; i < 3; i++) items.push(note("in_the_news", ["Airlines add extra flights to Florida for the holidays", "Airports expect their busiest weekend on Dec 18–20", "A strike at two European airports is called off"][i], { category: "news", severity: i === 0 ? "caution" : "info", why: "Because you’re flying to Orlando", from: ["Associated Press", "USA Today", "BBC News"][i], minutesAgo: 90 + i * 600, button: "Read it", out: true }));
  const putAway = Array.from({ length: 6 }, (_, i) => ({ ...note("good_to_know", i === 0 ? "Your box is on its way and should arrive Mon, Dec 21." : `Something you put away earlier, number ${i + 1}, with a fairly long headline to wrap.`, { category: "shipping" }), state: i % 2 ? ("dismissed" as const) : ("done" as const) }));
  return page(items, {
    putAway,
    muted: [
      { planId: XMAS, planTitle: TITLES[XMAS], category: "news" },
      { planId: LONG, planTitle: TITLES[LONG], category: "weather" },
    ],
    unavailable: ["Airport status", "Travel advisories", "News"],
    credits: [
      { text: "Weather data by Open-Meteo.com", url: "https://open-meteo.com/" },
      { text: "Holidays by Nager.Date", url: "https://date.nager.at/" },
    ],
  });
}

export const HEADS_UP_STATES: Record<string, { label: string; headsUp: () => HeadsUpPage }> = {
  drawn: { label: "As drawn", headsUp: drawn },
  many: { label: "Thirty notes, long names, sources down", headsUp: many },
  one: { label: "One thing needs her and nothing else", headsUp: () => page([note("needs_you", "Find the minivan.", { detail: "Book by Dec 7. Holiday rentals sell out.", button: "Find a minivan" })]) },
  after: {
    label: "The week after a trip",
    headsUp: () =>
      page([
        note("good_to_know", "Hartley Family Christmas is in your sky.", { ruleId: "D21", detail: "Nine of you came, and every star is lit. You can send the family its picture from there.", button: "See it in your sky" }),
        note("good_to_know", "Hartley Family Christmas is over. 2 payments would settle the money, and the page is still up.", { ruleId: "D16", detail: "The page comes down by itself on Jan 26.", button: "Settle up" }),
      ]),
  },
  clear: { label: "All clear, with the next look", headsUp: () => page([], { allClear: { headline: ALL_CLEAR_WORDS.headline, detail: ALL_CLEAR_WORDS.nothing, next: { text: "Next look: the forecast for your dates, from Fri, Dec 4.", on: "2026-12-04", planId: XMAS } } }) },
  "no-plans": { label: "No plans at all", headsUp: () => page([], { allClear: { headline: ALL_CLEAR_WORDS.headline, detail: ALL_CLEAR_WORDS.noPlans, next: null }, places: {} }) },
  "no-dates": { label: "Plans, none with dates", headsUp: () => page([], { allClear: { headline: ALL_CLEAR_WORDS.headline, detail: ALL_CLEAR_WORDS.noDates, next: null } }) },
  "put-away": {
    label: "Nothing open, some put away",
    headsUp: () => page([], { putAway: [{ ...note("good_to_know", "Your box is on its way and should arrive Mon, Dec 21.", { category: "shipping" }), state: "done" as const }], muted: [{ planId: XMAS, planTitle: TITLES[XMAS], category: "weather" }] }),
  },
  failed: { label: "Heads up could not be worked out", headsUp: () => ({ ...page([]), allClear: null, unavailable: ["Heads up"], failed: true }) },
};

/* ---------- Your sky ---------- */

const lit = (seed: number, count: number, names?: readonly string[]): ConstellationStar[] => Array.from({ length: count }, (_, i) => ({ id: `s${i}`, state: "lit" as const, mag: slotMagnitude(seed, i), ...(names ? { name: names[i] } : {}) }));
const NAMES = ["Lydia", "Nora", "Elsie", "June", "Ruth", "Dale", "Megan", "Tom", "Ben", "Priya", "Marcus", "Dana", "Owen", "Aisha"];

function kept(index: number, name: string, when: string, year: number, people: number, things = 5): KeptPlan {
  const seed = 3 + index * 7;
  return { id: `kept${index}`, href: "/dev/kit/heads-up" as Route, name, when, who: people > 1 ? `${["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][people] ?? people} of us` : undefined, year, where: "", seed, stars: lit(seed, people > 1 ? people : things), lit: people > 1 ? people : things, gathering: people > 1, came: people > 1 ? people : 0, endDate: `${year}-01-01`, daysSinceEnd: 400 };
}

function keepsake(fields: Partial<Keepsake> & { people?: number }): Keepsake {
  const people = fields.people ?? 9;
  const seed = fields.seed ?? 26;
  const gathering = people > 1;
  const base = kept(0, "Hartley Family Christmas", "December 2026", 2026, people);
  return {
    ...base,
    id: XMAS,
    seed,
    stars: gathering ? lit(seed, people, NAMES) : lit(seed, 6),
    where: "Orlando, Florida · Dec 19–27, 2026",
    daysSinceEnd: 2,
    place: skyPlace(ORLANDO, { date: "2026-12-24", gathering }),
    night: "2026-12-24T23:14:00Z",
    facts: gathering ? [`${base.who}.`, "A full moon on Christmas Eve."] : ["A full moon on Christmas Eve."],
    moon: "full moon",
    send: gathering ? { offered: true, label: "Send it to the family", note: "Everyone gets this picture, with all nine names on it." } : { offered: false, label: "Send it to the team", note: "The picture of this trip, to send to the team." },
    line: "Hartley Family Christmas. Orlando, Florida · Dec 19–27, 2026. Nine of us.",
    fileName: "hartley-family-christmas.png",
    unsure: [],
    ...fields,
  };
}

const EARLIER: [string, string, number, number][] = [
  ["Duluth, July Fourth", "July 2026", 2026, 6],
  ["Mom’s 70th", "May 2026", 2026, 9],
  ["Spring break", "March 2026", 2026, 1],
  ["Chicago for work", "March 2026", 2026, 1],
  ["Nashville girls’ trip", "October 2025", 2025, 5],
  ["Cabin week", "August 2025", 2025, 4],
];

function sky(fields: Partial<YourSkyData>): YourSkyData {
  return { home: skyPlace(HOME), newest: null, earlier: [], total: 0, notShown: 0, after: null, coming: null, ...fields };
}

const after = (fields: Partial<NonNullable<YourSkyData["after"]>> = {}): NonNullable<YourSkyData["after"]> => ({
  planId: XMAS,
  title: "Hartley Family Christmas",
  daysSinceEnd: 2,
  kicker: "Welcome home, Lydia.",
  headline: "Christmas is in your sky.",
  money: { text: "2 payments would settle the money.", action: { label: "Settle up", href: "/dev/kit/heads-up" as Route } },
  page: { text: "The family’s page comes down by itself on Jan 26." },
  ...fields,
});

export const YOUR_SKY_STATES: Record<string, { label: string; sky: () => YourSkyData | null }> = {
  drawn: { label: "The morning after, as drawn", sky: () => sky({ newest: keepsake({}), after: after({ money: null, page: null }), earlier: EARLIER.map(([name, when, year, people], i) => kept(i + 1, name, when, year, people)), total: 7 }) },
  "week-after": { label: "The week after, with things left to wrap up", sky: () => sky({ newest: keepsake({}), after: after(), earlier: EARLIER.slice(0, 2).map(([name, when, year, people], i) => kept(i + 1, name, when, year, people)), total: 3 }) },
  work: {
    label: "A work trip, the week after: nothing is offered to send",
    sky: () =>
      sky({
        newest: keepsake({ people: 1, name: "Q1 Sales Kickoff", where: "Austin, Texas · Jan 12–15, 2027", facts: ["A crescent moon on the first night."], moon: "crescent moon", place: skyPlace(AUSTIN, { date: "2027-01-12" }) }),
        after: after({ title: "Q1 Sales Kickoff", headline: "Q1 Sales Kickoff is in your sky.", page: { text: "The team’s page is still up.", action: { label: "Take it down", href: "/dev/kit/heads-up" as Route } } }),
        total: 1,
      }),
  },
  one: { label: "One kept trip, long after", sky: () => sky({ newest: keepsake({ people: 1, facts: ["A half moon on the first night."], moon: "half moon" }), total: 1 }) },
  long: {
    label: "A very long name",
    sky: () =>
      sky({
        newest: keepsake({ name: TITLES[LONG], where: "Lake Minnetonka, Minnesota · Dec 30, 2026 – Jan 2, 2027", people: 14, facts: ["14 of us.", "No moon on New Year’s Eve: a sky full of stars."], moon: "new moon" }),
        after: after({ headline: "The get-together is in your sky." }),
        earlier: [kept(1, "The annual Wolfeschlegelsteinhausen-Bergerdorff cousins’ weekend in Door County", "September 2026", 2026, 8), kept(2, "Cabin week", "August 2025", 2025, 4)],
        total: 3,
      }),
  },
  many: {
    label: "Thirty-one kept trips: the year stands above each year's first row",
    sky: () =>
      sky({
        newest: keepsake({}),
        earlier: Array.from({ length: 30 }, (_, i) => {
          const [name, , , people] = EARLIER[i % EARLIER.length];
          const year = 2026 - Math.floor(i / 5);
          return kept(i + 1, i < 6 ? name : `${name} ${year}`, `${["December", "October", "July", "May", "March"][i % 5]} ${year}`, year, people);
        }),
        total: 31,
      }),
  },
  empty: { label: "Before the first trip is over", sky: () => sky({ coming: { id: XMAS, title: "Hartley Family Christmas", daysToGo: 23 } }) },
  "empty-none": { label: "No plans at all", sky: () => sky({}) },
  failed: { label: "Her sky could not be read", sky: () => null },
};

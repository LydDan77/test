import { describe, expect, it } from "vitest";
import type { BriefingItem, BriefingRead, BriefingSection, BriefingSource } from "@/lib/intel/briefing-types";
import { ageWords, canMute, canPutAway, FOLDED_SHOWS, foldWords, groupsOf, KIND_NOTES, kindNotesFirst, leadSentence, putAwayWord, readLines, shownBeforeFold, somethingIsFolded, sourceWords, toolOfNote, whyWords } from "./words";

const TZ = "America/Chicago";
const NOW = new Date("2026-11-26T20:41:00Z"); // Thu Nov 26, 2:41 PM in Minneapolis

const source = (fields: Partial<BriefingSource>): BriefingSource => ({ name: "FAA", url: null, asOf: NOW.toISOString(), stale: false, credit: null, ...fields });

describe("the one sentence under the title", () => {
  it("says how many things need her, then what the rest is", () => {
    expect(leadSentence({ needsYou: 2, notes: 6 })).toBe("Two things need you. The rest is just good to know.");
    expect(leadSentence({ needsYou: 1, notes: 5 })).toBe("Just one thing needs you. The rest is just good to know.");
    expect(leadSentence({ needsYou: 1 })).toBe("Just one thing needs you.");
    expect(leadSentence({ needsYou: 0, notes: 3 })).toBe("Nothing needs you right now. Here’s what is good to know.");
    expect(leadSentence({ needsYou: 0 })).toBe("Nothing needs you right now.");
    expect(leadSentence({ needsYou: 14 })).toBe("14 things need you.");
  });

  it("never waves away what she still has to do as 'just good to know' (finding P7)", () => {
    expect(leadSentence({ needsYou: 1, left: 3, notes: 4 })).toBe("Just one thing needs you first. 3 more are left to do, and the rest is just good to know.");
    expect(leadSentence({ needsYou: 2, left: 1, notes: 4 })).toBe("Two things need you first. 1 more is left to do, and the rest is just good to know.");
    expect(leadSentence({ needsYou: 1, left: 2 })).toBe("Just one thing needs you first. 2 more are left to do.");
  });

  it("on a travel day says that today comes first (finding D8)", () => {
    expect(leadSentence({ needsYou: 1, today: 3, left: 3, notes: 2 })).toBe("Today comes first. After that, just one thing needs you, and 3 more are left to do.");
    expect(leadSentence({ needsYou: 2, today: 1 })).toBe("Today comes first. After that, two things need you.");
    expect(leadSentence({ needsYou: 0, today: 2, notes: 5 })).toBe("Today comes first. Nothing else needs you right now.");
  });

  it("with only the made-up example, says whose notes these are (decision 1)", () => {
    expect(leadSentence({ needsYou: 0, notes: 6, exampleOnly: true })).toBe("Nothing of your own needs you yet. This is what Heads up says about the example trip.");
  });
});

describe("the groups on the screen (findings D8 and P7)", () => {
  type Flags = Partial<Pick<BriefingItem, "today" | "chore" | "example" | "severity">>;
  let serial = 0;
  const note = (flags: Flags = {}): BriefingItem => ({ key: `n${serial++}`, severity: "info", section: "good_to_know", ...flags }) as BriefingItem;
  const stored = (needs: BriefingItem[], good: BriefingItem[], news: BriefingItem[] = []): BriefingSection[] => [
    { key: "needs_you", title: "Needs you", items: needs, showFirst: 7, startsFolded: false },
    { key: "good_to_know", title: "Good to know", items: good, showFirst: good.length, startsFolded: true },
    { key: "in_the_news", title: "In the news", items: news, showFirst: news.length, startsFolded: true },
  ];
  const shape = (groups: ReturnType<typeof groupsOf>) => groups.map((group) => [group.key, group.title, group.items.length, group.shown]);

  it("on an ordinary day: what needs her, what else is left to do, then what is only good to know", () => {
    const next = note({ severity: "caution" });
    const chores = [note({ chore: true, severity: "alert" }), note({ chore: true, severity: "caution" })];
    const notes = [note(), note(), note()];
    const groups = groupsOf(stored([next], [...chores, ...notes], [note()]));
    expect(shape(groups)).toEqual([
      ["needs_you", "Needs you", 1, 1],
      ["left", "Also left to do", 2, 2],
      ["good_to_know", "Good to know", 3, 3],
      ["in_the_news", "In the news", 1, 1],
    ]);
    // every note is in exactly one group
    expect(groups.flatMap((group) => group.items.map((item) => item.key)).sort()).toEqual([next, ...chores, ...notes].map((item) => item.key).concat(groups[3].items[0].key).sort());
    expect(somethingIsFolded(groups)).toBe(false);
  });

  it("on a travel day: Today first, and what is left to arrange waits behind its pill", () => {
    const delay = note({ today: true, severity: "caution" });
    const leave = note({ today: true });
    const chores = [note({ chore: true, severity: "alert" }), note({ chore: true }), note({ chore: true }), note({ chore: true })];
    const groups = groupsOf(stored([note()], [delay, leave, ...chores, note(), note()]));
    expect(shape(groups)).toEqual([
      ["today", "Today", 2, 2],
      ["needs_you", "Needs you", 1, 1],
      ["left", "Also left to do", 4, 0],
      ["good_to_know", "Good to know", 2, 2],
    ]);
    expect(groups[0].items.map((item) => item.key)).toEqual([delay.key, leave.key]);
    expect(somethingIsFolded(groups)).toBe(true);
    expect(foldWords(groups[2])).toBe("See these 4");
    // a single chore is shown, not hidden behind a pill of its own
    expect(shape(groupsOf(stored([note()], [delay, chores[0]])))[2]).toEqual(["left", "Also left to do", 1, 1]);
  });

  it("folds a long group to its first few, never leaves one behind, and never folds what is more than good to know", () => {
    const many = (count: number, flags: Flags = {}) => Array.from({ length: count }, () => note(flags));
    expect(shape(groupsOf(stored([], many(9))))).toEqual([["good_to_know", "Good to know", 9, 4]]);
    expect(shape(groupsOf(stored([], many(5))))).toEqual([["good_to_know", "Good to know", 5, 5]]);
    expect(shape(groupsOf(stored([], [...many(6, { severity: "caution" }), ...many(3)])))).toEqual([["good_to_know", "Good to know", 9, 6]]);
    expect(shape(groupsOf(stored([note()], many(6, { chore: true }))))).toEqual([["needs_you", "Needs you", 1, 1], ["left", "Also left to do", 6, 3]]);
    expect(foldWords({ items: many(6), shown: 3 })).toBe("See 3 more");
    expect(shape(groupsOf(stored(many(10), [])))).toEqual([["needs_you", "Needs you", 10, 7]]);
  });

  it("the made-up example's things are never 'left to do': they stay good to know (decision 1)", () => {
    const groups = groupsOf(stored([], [note({ chore: true, example: true }), note({ example: true })]));
    expect(shape(groups)).toEqual([["good_to_know", "Good to know", 2, 2]]);
  });

  it("leaves out a group with nothing in it", () => {
    expect(groupsOf(stored([], []))).toEqual([]);
    expect(groupsOf([])).toEqual([]);
  });
});

describe("why she is seeing a note", () => {
  const item = (fields: Partial<BriefingItem>) => ({ why: "For Trip to Denver", planTitle: "Trip to Denver", ...fields }) as BriefingItem;

  it("is the note's own words when they say which trip, or there is only one", () => {
    expect(whyWords(item({}), false)).toBe("For Trip to Denver");
    expect(whyWords(item({}), true)).toBe("For Trip to Denver");
    expect(whyWords(item({ why: "For UA 1722, leaving ORD at 9:15 AM" }), false)).toBe("For UA 1722, leaving ORD at 9:15 AM");
  });

  it("names the trip when several are in the list and the words do not", () => {
    expect(whyWords(item({ why: "For UA 1722, leaving ORD at 9:15 AM" }), true)).toBe("For UA 1722, leaving ORD at 9:15 AM · Trip to Denver");
  });

  it("says a note belongs to the example, naming it (decision 1)", () => {
    const example = { planTitle: "Hartley Family Christmas", example: true };
    expect(whyWords(item({ ...example, why: "For Hartley Family Christmas" }), false)).toBe("For the example, Hartley Family Christmas");
    expect(whyWords(item({ ...example, why: "For Gift box to the lake house" }), false)).toBe("For Gift box to the lake house · the example, Hartley Family Christmas");
  });

  it("says when a note is back after she had put it away", () => {
    expect(whyWords(item({ reopened: true }), false)).toBe("For Trip to Denver · back again");
  });
});

describe("where a note came from, and when", () => {
  it("what comes from her own plan has no line of its own: the line above has said which plan (finding D15)", () => {
    expect(sourceWords({ source: source({ name: "Your plan" }), category: "deadline" }, NOW, TZ)).toBeNull();
  });

  it("a fact read today says checked, and leaves the time to the screen", () => {
    const asOf = "2026-11-26T14:05:00.000Z"; // 8:05 AM
    expect(sourceWords({ source: source({ asOf }), category: "airport" }, NOW, TZ)).toEqual({ text: "From the FAA, checked", at: asOf });
    expect(sourceWords({ source: source({ name: "Open-Meteo", asOf }), category: "weather" }, NOW, TZ)).toEqual({ text: "From Open-Meteo, checked", at: asOf });
  });

  it("the last good answer of a source that is down says as of", () => {
    const asOf = "2026-11-26T14:05:00.000Z";
    expect(sourceWords({ source: source({ asOf, stale: true }), category: "airport" }, NOW, TZ)).toEqual({ text: "From the FAA, as of", at: asOf });
  });

  it("a fact from another day says which day, never a bare time", () => {
    expect(sourceWords({ source: source({ name: "Open-Meteo", asOf: "2026-11-25T23:00:00.000Z" }), category: "weather" }, NOW, TZ)).toEqual({ text: "From Open-Meteo, checked yesterday", at: null });
    expect(sourceWords({ source: source({ name: "Nager.Date", asOf: "2026-10-01T00:00:00.000Z" }), category: "holiday" }, NOW, TZ)).toEqual({ text: "From Nager.Date, checked Sep 30", at: null });
    expect(sourceWords({ source: source({ name: "Nager.Date", asOf: "2025-10-02T12:00:00.000Z" }), category: "holiday" }, NOW, TZ)?.text).toBe("From Nager.Date, checked Oct 2, 2025");
  });

  it("a table inside the app says when it was last revised, on that day wherever it is read, and never 'checked' (finding P30)", () => {
    // The holiday rules are stamped at noon UTC on the day they were written: Nov 26 in Chicago, in Honolulu and in Tokyo.
    const patterns = { source: source({ name: "Holiday travel patterns", asOf: "2026-11-26T12:00:00.000Z", revised: true }), category: "roads" as const };
    for (const zone of [TZ, "Pacific/Honolulu", "Asia/Tokyo", "Europe/London"]) {
      expect(sourceWords(patterns, new Date("2027-07-04T15:00:00Z"), zone)).toEqual({ text: "From holiday travel in past years, last revised Nov 26, 2026", at: null });
    }
    expect(sourceWords(patterns, NOW, TZ)).toEqual({ text: "From holiday travel in past years, last revised Nov 26", at: null });
    const published = { source: source({ name: "TSA forecast for 2026", asOf: "2026-11-26T12:00:00.000Z", revised: true }), category: "airport" as const };
    expect(sourceWords(published, NOW, TZ)).toEqual({ text: "From the TSA forecast for 2026, as read Nov 26", at: null });
  });

  it("a headline gives its publisher and its age", () => {
    expect(sourceWords({ source: source({ name: "NPR", asOf: "2026-11-26T18:30:00.000Z" }), category: "news" }, NOW, TZ)).toEqual({ text: "NPR, 2 hours ago", at: null });
    // A standing official notice says the day it came out.
    expect(sourceWords({ source: source({ name: "CDC Travelers' Health", asOf: "2026-07-30T16:00:00.000Z" }), category: "news" }, NOW, TZ)).toEqual({ text: "CDC Travelers’ Health, Jul 30", at: null });
  });

  it("says how long ago the way a person would", () => {
    const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
    expect(ageWords(ago(0), NOW, TZ)).toBe("just now");
    expect(ageWords(ago(1), NOW, TZ)).toBe("1 minute ago");
    expect(ageWords(ago(45), NOW, TZ)).toBe("45 minutes ago");
    expect(ageWords(ago(61), NOW, TZ)).toBe("1 hour ago");
    expect(ageWords(ago(5 * 60 + 59), NOW, TZ)).toBe("5 hours ago");
    expect(ageWords(ago(7 * 60), NOW, TZ)).toBe("this morning"); // 7:41 AM
    expect(ageWords(ago(24 * 60), NOW, TZ)).toBe("yesterday");
    expect(ageWords(ago(3 * 24 * 60), NOW, TZ)).toBe("3 days ago");
    expect(ageWords(ago(20 * 24 * 60), NOW, TZ)).toBe("Nov 6");
  });
});

describe("what can be put away, and what can be stopped", () => {
  const item = (fields: Partial<BriefingItem>) => ({ section: "good_to_know", severity: "info", confidence: "plan", ...fields }) as BriefingItem;

  it("a plan's next thing stays until it is done", () => {
    expect(canPutAway(item({ section: "needs_you" }))).toBe(false);
    expect(canMute(item({ section: "needs_you" }))).toBe(false);
    expect(canPutAway(item({}))).toBe(true);
    expect(canPutAway(item({ section: "in_the_news" }))).toBe(true);
  });

  it("nothing stops what an official source calls important", () => {
    expect(canMute(item({ severity: "alert", confidence: "official" }))).toBe(false);
    expect(canPutAway(item({ severity: "alert", confidence: "official" }))).toBe(true);
    expect(canMute(item({ severity: "alert", confidence: "forecast" }))).toBe(true);
    expect(canMute(item({ severity: "caution", confidence: "official" }))).toBe(true);
  });

  it("has a word for every kind and for each way of putting away", () => {
    expect(Object.values(KIND_NOTES).every((words) => words.length > 0)).toBe(true);
    expect(kindNotesFirst("weather")).toBe("Weather notes");
    expect(kindNotesFirst("people")).toBe("Notes about who’s coming");
    expect(putAwayWord("done")).toBe("Put away");
    expect(putAwayWord("dismissed")).toBe("Not for me");
  });
});

describe("which tool a note is about", () => {
  const to = (href: string, external = false) => ({ planId: "abc123def456", action: { label: "Go", href, external } });

  it("reads the tool out of the button's address", () => {
    expect(toolOfNote(to("/plans/abc123def456/car"))).toBe("car");
    expect(toolOfNote(to("/plans/abc123def456/send-ahead?box=1"))).toBe("send-ahead");
    expect(toolOfNote(to("/plans/abc123def456/people/nudge"))).toBe("people");
  });

  it("is nothing for a button that goes anywhere else, and for no button", () => {
    expect(toolOfNote(to("/plans/abc123def456"))).toBeNull();
    expect(toolOfNote(to("/plans/abc123def456/keepsake"))).toBeNull();
    expect(toolOfNote(to("/plans/someoneelses/car"))).toBeNull();
    expect(toolOfNote(to("/you/sky"))).toBeNull();
    expect(toolOfNote(to("https://example.com/plans/abc123def456/car", true))).toBeNull();
    expect(toolOfNote({ planId: "abc123def456", action: null })).toBeNull();
  });
});

describe("folding", () => {
  const section = (levels: string, fields: Partial<BriefingSection>): Pick<BriefingSection, "items" | "showFirst" | "startsFolded"> => ({
    items: [...levels].map((level, index) => ({ key: `k${index}`, severity: level === "a" ? "alert" : level === "c" ? "caution" : "info" }) as BriefingItem),
    showFirst: levels.length,
    startsFolded: true,
    ...fields,
  });

  it("Needs you shows as many as the loader says", () => {
    expect(shownBeforeFold(section("iii", { startsFolded: false, showFirst: 7 }))).toBe(3);
    expect(shownBeforeFold(section("iiiiiiiiii", { startsFolded: false, showFirst: 7 }))).toBe(7);
  });

  it("a group that starts folded shows its first few", () => {
    expect(FOLDED_SHOWS).toBe(4);
    expect(shownBeforeFold(section("", {}))).toBe(0);
    expect(shownBeforeFold(section("iii", {}))).toBe(3);
    expect(shownBeforeFold(section("iiii", {}))).toBe(4);
    expect(shownBeforeFold(section("iiiiiiii", {}))).toBe(4);
    expect(shownBeforeFold(section("i".repeat(30), {}))).toBe(4);
  });

  it("never leaves exactly one behind the fold", () => {
    expect(shownBeforeFold(section("iiiii", {}))).toBe(5);
  });

  it("never folds away anything more than good to know", () => {
    expect(shownBeforeFold(section("accccciii", {}))).toBe(6);
    expect(shownBeforeFold(section("aciiiiii", {}))).toBe(4);
  });
});

describe("what was read, at the foot (decision 15, findings P6 and P9)", () => {
  const AT = "2026-11-27T02:02:00.000Z";
  const said = (read: BriefingRead) => readLines(read).map((line) => `${line.before}${line.at ? "<time>" : ""}${line.after}`);
  const limits = "It sees airports, not single flights, and nothing outside the US: your airline has the last word.";

  it("says that the headlines were read and named nothing of hers, by whom and when", () => {
    const lines = readLines({ headlines: { publishers: ["BBC News", "Skift", "CDC Travelers' Health"], at: AT, found: 0, places: ["Orlando"] }, watchingNews: true, airports: { state: "later" } });
    expect(lines[0]).toEqual({ before: "Nothing in today’s headlines names Orlando, your airports or your airlines (BBC News, Skift and the CDC, read ", at: AT, after: ")." });
    expect(lines[1].before).toBe(`From the day before you fly we check the FAA for delays at your US airports. ${limits}`);
    expect(lines[2].before).toBe("Holiday traffic is what is usual for the day, not live.");
    expect(lines).toHaveLength(3);
  });

  it("names two places, and says 'your places' for more", () => {
    const read = (places: string[]): BriefingRead => ({ headlines: { publishers: ["BBC News"], at: AT, found: 0, places }, watchingNews: true, airports: { state: "no_flights" } });
    expect(said(read(["Orlando", "Denver"]))[0]).toBe("Nothing in today’s headlines names Orlando or Denver, your airports or your airlines (BBC News, read <time>).");
    expect(said(read(["Orlando", "Denver", "London"]))[0]).toBe("Nothing in today’s headlines names your places, your airports or your airlines (BBC News, read <time>).");
  });

  it("with a headline in the list, says where headlines come from and that only hers are shown", () => {
    const [first] = said({ headlines: { publishers: ["BBC News", "Skift"], at: AT, found: 2, places: ["Orlando"] }, watchingNews: true, airports: { state: "later" } });
    expect(first).toBe("The headlines are from BBC News and Skift, read <time>. Only one that names a place, an airport or an airline of yours is shown.");
  });

  it("says what airport status is: now, from the day before she flies, or once a flight is saved", () => {
    const headlines = { publishers: ["BBC News"], at: AT, found: 0, places: ["Denver"] };
    expect(said({ headlines, watchingNews: true, airports: { state: "now", codes: ["ORD", "DEN"], at: AT } })[1]).toBe(`We check the FAA for delays at ORD and DEN until you land. ${limits}`);
    expect(said({ headlines, watchingNews: true, airports: { state: "no_flights" } })[1]).toBe(`Once a flight is saved, we check the FAA for delays at your US airports from the day before you fly. ${limits}`);
  });

  it("a trip more than a month off says when the headlines start; nothing to watch says nothing", () => {
    expect(said({ headlines: null, watchingNews: false, airports: { state: "later" } })).toEqual([
      "We start reading the headlines 30 days before a trip.",
      `From the day before you fly we check the FAA for delays at your US airports. ${limits}`,
      "Holiday traffic is what is usual for the day, not live.",
    ]);
    expect(readLines({ headlines: null, watchingNews: false, airports: { state: "no_flights" } })).toEqual([]);
    expect(readLines(undefined)).toEqual([]);
    expect(readLines(null)).toEqual([]);
  });

  it("says nothing about headlines that did not answer: the line at the top has said so", () => {
    expect(said({ headlines: null, watchingNews: true, airports: { state: "no_flights" } })[0]).toMatch(/^Once a flight is saved/);
  });
});

import { describe, expect, it } from "vitest";
import type { BriefingItem, BriefingSection, BriefingSource } from "@/lib/intel/briefing-types";
import { ageWords, canMute, canPutAway, FOLDED_SHOWS, KIND_NOTES, kindNotesFirst, leadSentence, putAwayWord, shownBeforeFold, sourceWords, toolOfNote } from "./words";

const TZ = "America/Chicago";
const NOW = new Date("2026-11-26T20:41:00Z"); // Thu Nov 26, 2:41 PM in Minneapolis

const source = (fields: Partial<BriefingSource>): BriefingSource => ({ name: "FAA", url: null, asOf: NOW.toISOString(), stale: false, credit: null, ...fields });

describe("the one sentence under the title", () => {
  it("says how many things need her, then what the rest is", () => {
    expect(leadSentence({ needsYou: 2, open: 8 })).toBe("Two things need you. The rest is just good to know.");
    expect(leadSentence({ needsYou: 1, open: 6 })).toBe("Just one thing needs you. The rest is just good to know.");
    expect(leadSentence({ needsYou: 1, open: 1 })).toBe("Just one thing needs you.");
    expect(leadSentence({ needsYou: 0, open: 3 })).toBe("Nothing needs you right now. Here’s what is good to know.");
    expect(leadSentence({ needsYou: 0, open: 0 })).toBe("Nothing needs you right now.");
    expect(leadSentence({ needsYou: 14, open: 14 })).toBe("14 things need you.");
  });
});

describe("where a note came from, and when", () => {
  it("the plan's own facts need no time", () => {
    expect(sourceWords({ source: source({ name: "Your plan" }), category: "deadline" }, NOW, TZ)).toEqual({ text: "From your plan", at: null });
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
    expect(sourceWords({ source: source({ name: "Holiday travel patterns", asOf: "2026-10-01T00:00:00.000Z" }), category: "roads" }, NOW, TZ)).toEqual({ text: "From Holiday travel patterns, checked Sep 30", at: null });
    expect(sourceWords({ source: source({ name: "Holiday travel patterns", asOf: "2025-10-02T12:00:00.000Z" }), category: "roads" }, NOW, TZ).text).toBe("From Holiday travel patterns, checked Oct 2, 2025");
  });

  it("a headline gives its publisher and its age", () => {
    expect(sourceWords({ source: source({ name: "NPR", asOf: "2026-11-26T18:30:00.000Z" }), category: "news" }, NOW, TZ)).toEqual({ text: "NPR, 2 hours ago", at: null });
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
    expect(putAwayWord("done")).toBe("Done");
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

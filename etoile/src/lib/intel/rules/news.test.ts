import { describe, expect, it } from "vitest";
import type { PlaceRef } from "@/lib/domain";
import { makeBooking, makePlan, makePlanData, seg } from "@/lib/people/testing";
import type { PlanData } from "@/lib/plan-data";
import type { NewsItem, NewsSignal, SourceResult } from "../signals";
import { planFacts } from "./context";
import { newsMaxAgeHours, newsRule, sameStory } from "./news";
import { answered, testAirports, unanswered } from "./testing";

const LISBON: PlaceRef = { kind: "city", name: "Lisbon", countryCode: "PT", lat: 38.72, lon: -9.14, tz: "Europe/Lisbon" };
const SEATTLE: PlaceRef = { kind: "home", name: "Seattle", countryCode: "US", lat: 47.606, lon: -122.332, tz: "America/Los_Angeles" };

function trip(): PlanData {
  const plan = makePlan({ title: "Lisbon in spring", destination: LISBON, origin: SEATTLE, tz: "Europe/Lisbon", startDate: "2027-03-10", endDate: "2027-03-17", createdAt: new Date("2027-01-05T12:00:00Z") });
  const flights = makeBooking(plan.id, "flight", { segments: [seg("BA 48", "SEA", "2027-03-09T18:00", "LHR", "2027-03-10T11:30", { airlineName: "British Airways" })] });
  return makePlanData({ plan, bookings: [flights] });
}

const story = (headline: string, hoursAgo: number, now: string, over: Partial<NewsItem> = {}): NewsItem => ({
  headline,
  publisher: "BBC News",
  link: `https://www.bbc.co.uk/news/${encodeURIComponent(headline.slice(0, 20))}`,
  publishedAt: new Date(new Date(now).getTime() - hoursAgo * 3_600_000).toISOString(),
  sourceId: "bbc-news",
  kind: "general",
  ...over,
});
const feed = (items: NewsItem[], now: string): SourceResult<NewsSignal> => answered({ items, sources: [] }, new Date(now));
const run = (now: string, items: NewsItem[], data = trip()) => newsRule(planFacts(data, { now: new Date(now), airports: testAirports }), feed(items, now));

describe("how fresh a story must be", () => {
  it("depends on how close the plan is", () => {
    expect(newsMaxAgeHours("upcoming", 45)).toBeNull();
    expect(newsMaxAgeHours("upcoming", 30)).toBe(72);
    expect(newsMaxAgeHours("upcoming", 8)).toBe(72);
    expect(newsMaxAgeHours("upcoming", 7)).toBe(48);
    expect(newsMaxAgeHours("upcoming", 2)).toBe(24);
    expect(newsMaxAgeHours("upcoming", 0)).toBe(12);
    expect(newsMaxAgeHours("during", -2)).toBe(12);
    expect(newsMaxAgeHours("after", -9)).toBeNull();
    expect(newsMaxAgeHours("draft", null)).toBeNull();
  });
});

describe("news that touches the plan", () => {
  const WEEK_OUT = "2027-03-05T12:00:00Z";

  it("shows a headline that names the place and a disruption, with its publisher, its age and its link", () => {
    const [item] = run(WEEK_OUT, [story("Strike grounds flights at Lisbon airport", 3, WEEK_OUT)]);
    expect(item).toMatchObject({
      ruleId: "N2",
      category: "news",
      severity: "info",
      headline: "Strike grounds flights at Lisbon airport",
      detail: "BBC News, 3 hours ago.",
      why: "Because it mentions Lisbon",
      confidence: "news",
      confidenceFactor: 0.5,
      showOnHome: false,
      action: { label: "Read it on BBC News", external: true },
      source: { name: "BBC News" },
    });
    expect(item.action?.href).toMatch(/^https:\/\/www\.bbc\.co\.uk\//);
    expect(item.subject).toMatch(/^news:[0-9a-z]+$/);
  });

  it("ignores a story that only mentions the place, or only a disruption somewhere else", () => {
    const items = run(WEEK_OUT, [story("The ten best pastry shops in Lisbon", 2, WEEK_OUT), story("Rail strike hits commuters in Glasgow", 2, WEEK_OUT), story("Lisbon hosts a record web summit", 5, WEEK_OUT)]);
    expect(items).toEqual([]);
  });

  it("matches an airport and an airline on the plan, too", () => {
    const items = run(WEEK_OUT, [story("Heathrow closed after power outage", 4, WEEK_OUT), story("British Airways cancels 200 flights amid IT outage", 6, WEEK_OUT)]);
    expect(items.map((item) => item.why)).toEqual(["Because it mentions Heathrow", "Because it mentions British Airways"]);
    // The city an airport serves is not the airport: a story about Seattle is not about SEA.
    expect(run(WEEK_OUT, [story("Seattle schools closed after windstorm", 2, WEEK_OUT)])).toEqual([]);
  });

  it("counts the same story from two publishers as one item with two sources, which is worth a look", () => {
    const items = run(WEEK_OUT, [
      story("Strike grounds flights at Lisbon airport", 3, WEEK_OUT),
      story("Lisbon airport strike grounds hundreds of flights", 2, WEEK_OUT, { publisher: "Skift", sourceId: "skift", kind: "travel", link: "https://skift.com/lisbon-strike" }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ severity: "caution", confidenceFactor: 0.8, showOnHome: true, bucket: { rank: 2 } });
    expect(items[0].detail).toMatch(/Also reported by (BBC News|Skift)\.$/);
  });

  it("an official notice only needs to name the country; it is worth a look when it is new since the plan was made", () => {
    const notice = (hoursAgo: number, now: string) => story("Dengue in Portugal", hoursAgo, now, { publisher: "CDC Travelers' Health", sourceId: "cdc-travel-notices", kind: "official", link: "https://wwwnc.cdc.gov/travel/notices/level1/dengue-portugal" });
    const [item] = run(WEEK_OUT, [notice(20, WEEK_OUT)]);
    expect(item).toMatchObject({ ruleId: "N1", severity: "caution", why: "Because it mentions Portugal", showOnHome: true });
    expect(item.explain).toBe("An official travel notice names a country on your plan. It is shown for as long as the notice stands.");
  });

  it("keeps an official notice for as long as it stands in the feed, however old; a headline that old is long gone (finding P6)", () => {
    const notice = (hoursAgo: number, now: string) => story("Level 2 - Chikungunya in Portugal", hoursAgo, now, { publisher: "CDC Travelers' Health", sourceId: "cdc-travel-notices", kind: "official", link: "https://wwwnc.cdc.gov/travel/notices/level2/chikungunya-portugal" });
    const FOUR_MONTHS = 122 * 24;
    // A week out the window for headlines is 48 hours: the notice from last autumn is still shown.
    const [item] = run(WEEK_OUT, [notice(FOUR_MONTHS, WEEK_OUT), story("Strike grounds flights at Lisbon airport", FOUR_MONTHS, WEEK_OUT)]);
    expect(item).toMatchObject({ ruleId: "N1", severity: "info", headline: "Level 2 - Chikungunya in Portugal", detail: "CDC Travelers' Health. The notice still stands." });
    expect(run(WEEK_OUT, [notice(FOUR_MONTHS, WEEK_OUT), story("Strike grounds flights at Lisbon airport", FOUR_MONTHS, WEEK_OUT)])).toHaveLength(1);
    // During the trip the window is 12 hours, and it is still there.
    const DURING = "2027-03-12T12:00:00Z";
    expect(run(DURING, [notice(FOUR_MONTHS, DURING)]).map((entry) => entry.ruleId)).toEqual(["N1"]);
    // Three weeks out, where one publisher's headline is not enough, an official notice is.
    const FAR = "2027-02-20T12:00:00Z";
    expect(run(FAR, [notice(FOUR_MONTHS, FAR)])).toHaveLength(1);
    // A notice with no date at all is still a notice.
    expect(run(WEEK_OUT, [{ ...notice(1, WEEK_OUT), publishedAt: null }])).toHaveLength(1);
  });

  it("shows what a traveller would call news about her trip: delays, storms, people stranded, failures (finding P6)", () => {
    for (const headline of [
      "Snowstorm delays hundreds of flights at Heathrow",
      "Flights delayed at Lisbon airport after power failure",
      "Thousands stranded as IT failure hits British Airways flights",
      "Storm warning for Lisbon as Atlantic system nears",
      "Heavy snow disrupts trains and flights across Lisbon region",
    ]) {
      expect(run(WEEK_OUT, [story(headline, 3, WEEK_OUT)]).map((item) => item.headline), headline).toEqual([headline]);
    }
    // Still not a news feed: the place with no trouble, or trouble with no place of hers.
    expect(run(WEEK_OUT, [story("Lisbon named Europe's best city break", 3, WEEK_OUT), story("Snowstorm delays flights at Chicago O'Hare", 3, WEEK_OUT)])).toEqual([]);
  });

  it("further out, keeps only what two publishers report or an official notice", () => {
    const FAR = "2027-02-20T12:00:00Z"; // 18 days out
    expect(run(FAR, [story("Strike grounds flights at Lisbon airport", 3, FAR)])).toEqual([]);
    const two = [story("Strike grounds flights at Lisbon airport", 3, FAR), story("Lisbon airport strike grounds hundreds of flights", 2, FAR, { publisher: "Skift", link: "https://skift.com/x" })];
    expect(run(FAR, two)).toHaveLength(1);
    // More than 30 days out there is no news at all.
    expect(run("2027-01-20T12:00:00Z", [story("Strike grounds flights at Lisbon airport", 3, "2027-01-20T12:00:00Z")])).toEqual([]);
  });

  it("drops stories older than the window, which narrows as the plan nears", () => {
    expect(run(WEEK_OUT, [story("Strike grounds flights at Lisbon airport", 60, WEEK_OUT)])).toEqual([]);
    const DURING = "2027-03-12T12:00:00Z";
    expect(run(DURING, [story("Strike grounds flights at Lisbon airport", 20, DURING)])).toEqual([]);
    expect(run(DURING, [story("Strike grounds flights at Lisbon airport", 5, DURING)])).toHaveLength(1);
    // A story with no date cannot be shown to be fresh.
    expect(run(WEEK_OUT, [story("Strike grounds flights at Lisbon airport", 1, WEEK_OUT, { publishedAt: null })])).toEqual([]);
  });

  it("is never more than three, and never 'important'", () => {
    const many = ["Strike grounds flights at Lisbon airport", "Wildfire closes roads north of Lisbon", "Flooding shuts Lisbon metro lines", "Earthquake drill evacuates Lisbon schools", "Lisbon port closed by storm surge"].map((headline, i) => story(headline, i + 1, WEEK_OUT));
    const items = run(WEEK_OUT, many);
    expect(items).toHaveLength(3);
    expect(items.every((item) => item.severity !== "alert")).toBe(true);
  });

  it("says nothing when the feeds could not be read, were not asked, or the plan has no place", () => {
    const facts = planFacts(trip(), { now: new Date(WEEK_OUT), airports: testAirports });
    expect(newsRule(facts, unanswered())).toEqual([]);
    expect(newsRule(facts, undefined)).toEqual([]);
    expect(newsRule(facts, null)).toEqual([]);
    const nowhere = makePlanData({ plan: makePlan({ destination: null, startDate: "2027-03-10", endDate: "2027-03-17" }) });
    expect(newsRule(planFacts(nowhere, { now: new Date(WEEK_OUT) }), feed([story("Strike grounds flights at Lisbon airport", 3, WEEK_OUT)], WEEK_OUT))).toEqual([]);
  });

  it("clips a long headline and keeps the story's key stable between reads", () => {
    const long = story("Strike by ground crews and baggage handlers closes Lisbon airport for a third day as talks with unions stall again over pay and conditions", 2, WEEK_OUT);
    const first = run(WEEK_OUT, [long]);
    const second = run("2027-03-05T14:00:00Z", [long]);
    expect(first[0].headline.length).toBeLessThanOrEqual(110);
    expect(first[0].subject).toBe(second[0].subject);
  });
});

describe("telling one story from another", () => {
  it("goes by the telling words the headlines share", () => {
    expect(sameStory("Strike grounds flights at Lisbon airport", "Lisbon airport strike grounds hundreds of flights")).toBe(true);
    expect(sameStory("Strike grounds flights at Lisbon airport", "Wildfire closes roads north of Lisbon")).toBe(false);
    expect(sameStory("Lisbon", "Lisbon")).toBe(false);
  });
});

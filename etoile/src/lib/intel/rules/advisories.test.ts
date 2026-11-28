import { describe, expect, it } from "vitest";
import { makePlan } from "@/lib/people/testing";
import { ADVISORY_LEVEL_TEXT, type AdvisoryLevel, type SourceResult, type TravelAdvisorySignal } from "../signals";
import { advisoriesRule } from "./advisories";
import { answered, unanswered } from "./testing";

const plan = makePlan({ title: "Honduras with the cousins", startDate: "2027-03-10", endDate: "2027-03-17", tz: "America/Tegucigalpa" });
const NOW = new Date("2027-01-10T15:00:00Z");

function advisory(level: AdvisoryLevel, over: { publishedOn?: string | null; area?: string; summary?: string | null; fetchedAt?: string; stale?: boolean } = {}): { countryCode: string; result: SourceResult<TravelAdvisorySignal> } {
  const area = over.area ?? "Honduras";
  return {
    countryCode: "HN",
    result: answered(
      {
        status: "published",
        countryCode: "HN",
        advisory: { area, level, levelText: ADVISORY_LEVEL_TEXT[level], summary: over.summary === undefined ? `Reconsider travel to ${area} due to crime.` : over.summary, publishedOn: over.publishedOn === undefined ? "2025-12-10" : over.publishedOn, url: "https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories/honduras-travel-advisory.html" },
        otherAreas: [],
      },
      new Date(over.fetchedAt ?? "2027-01-10T12:00:00Z"),
      over.stale ?? false,
    ),
  };
}
const run = (entries: Parameters<typeof advisoriesRule>[1], phase: "upcoming" | "during" | "after" | "archived" = "upcoming", now = NOW) => advisoriesRule({ plan, now, phase }, entries);

describe("travel advisories", () => {
  it("is quiet at Level 1, a note at 2, worth a look at 3, important at 4", () => {
    expect(run([advisory(1)])).toEqual([]);
    expect(run([advisory(2)])[0]).toMatchObject({ ruleId: "G1", severity: "info", bucket: { rank: 2 } });
    expect(run([advisory(3)])[0]).toMatchObject({ ruleId: "G2", severity: "caution", bucket: { rank: 3 } });
    expect(run([advisory(4)])[0]).toMatchObject({ ruleId: "G3", severity: "alert", bucket: { rank: 4 } });
  });

  it("gives the level in the Department's own words, its summary and its page", () => {
    const [item] = run([advisory(3)]);
    expect(item).toMatchObject({
      subject: "advisory:HN",
      category: "advisory",
      headline: "Honduras is at Level 3: Reconsider travel (State Department).",
      detail: "Reconsider travel to Honduras due to crime. Some regions can carry stricter advice than the country as a whole.",
      confidence: "official",
      directness: "region",
      action: { label: "Read the advisory", external: true },
      source: { name: "US Department of State", stale: false },
    });
    expect(item.action?.href).toMatch(/^https:\/\/travel\.state\.gov\//);
    expect(item.source.url).toBe(item.action?.href);
  });

  it("speaks at any distance, months before the plan", () => {
    expect(run([advisory(4)], "upcoming", new Date("2026-06-01T15:00:00Z"))).toHaveLength(1);
  });

  it("says when the advisory was reissued after the plan was made, and claims no more than that", () => {
    // The fixture plan was made on 2026-01-01.
    const [item] = run([advisory(2, { publishedOn: "2026-11-30" })]);
    expect(item.detail).toContain("Reissued Nov 30, 2026, after you made this plan.");
    expect(item.severity).toBe("info");
    expect(run([advisory(2, { publishedOn: "2025-06-01" })])[0].detail).not.toContain("Reissued");
  });

  it("says nothing where the Department publishes no advisory, or could not be read", () => {
    const none: SourceResult<TravelAdvisorySignal> = answered({ status: "none", countryCode: "US", url: "https://travel.state.gov/" }, NOW);
    expect(run([{ countryCode: "US", result: none }])).toEqual([]);
    expect(run([{ countryCode: "HN", result: unanswered() }])).toEqual([]);
    expect(run(undefined)).toEqual([]);
  });

  it("gives one item per country, and none once the plan is over", () => {
    expect(run([advisory(3), advisory(3)])).toHaveLength(1);
    expect(run([advisory(4)], "after")).toEqual([]);
    expect(run([advisory(4)], "archived")).toEqual([]);
    expect(run([advisory(4)], "during")).toHaveLength(1);
  });

  it("is one level less sure when the feed has not been readable for most of a day", () => {
    const [item] = run([advisory(4, { fetchedAt: "2027-01-09T12:00:00Z", stale: true })]);
    expect(item).toMatchObject({ severity: "caution", source: { stale: true }, bucket: { rank: 4 } });
  });

  it("keeps a long name inside a headline", () => {
    const [item] = run([advisory(2, { area: "The Democratic Republic of the Congo and Surrounding Border Regions of Several Neighboring Countries" })]);
    expect(item.headline.length).toBeLessThanOrEqual(110);
  });
});

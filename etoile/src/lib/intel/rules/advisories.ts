// Travel advisories (product spec 10.5: G1 to G4). The US State Department's level for each
// country on the plan other than the United States.
//
//   Level 1, or no advisory published    nothing
//   Level 2                              a note
//   Level 3                              "worth a look", until acknowledged
//   Level 4                              "important", until acknowledged
//
// These speak at any distance. Putting one away is the acknowledgement; it comes back only if
// the level rises. Every item links to the Department's own page, because one level for a whole
// country can hide stricter advice for a region.
//
// What this cannot do: say that a level rose or fell "since you made the plan". The level at the
// time the plan was made is not stored anywhere. When the advisory was reissued after the plan
// was made, the item says so with the date and nothing more.

import { compareDates, formatDate, localDateOf, zonedToUtc } from "@/lib/time";
import type { BriefingSeverity, PlanSignals } from "../briefing-types";
import type { AdvisoryLevel } from "../signals";
import { DATA_SOURCES } from "../sources";
import { oneLevelDown, outsideAction, type PlanFacts, type RuleItem } from "./types";
import { clip } from "./words";

const HOUR_MS = 3_600_000;
/** The feed is read every six hours; three missed reads make the copy one level less sure. */
const ADVISORY_STALE_MS = 18 * HOUR_MS;

export type AdvisoriesInput = Pick<PlanFacts, "plan" | "now" | "phase">;

const LEVEL_SEVERITY: Record<AdvisoryLevel, BriefingSeverity | null> = { 1: null, 2: "info", 3: "caution", 4: "alert" };
const LEVEL_RULE: Record<AdvisoryLevel, RuleItem["ruleId"]> = { 1: "G1", 2: "G1", 3: "G2", 4: "G3" };

/**
 * Travel advisory items for the countries on a plan.
 *
 *   advisoriesRule(facts, signals.advisories)
 *   // [{ ruleId: "G2", headline: "Honduras is at Level 3: Reconsider travel (State Department).", … }]
 */
export function advisoriesRule(facts: AdvisoriesInput, advisories: PlanSignals["advisories"]): RuleItem[] {
  const { plan, now } = facts;
  if (facts.phase === "after" || facts.phase === "archived") return [];
  const items: RuleItem[] = [];
  const seen = new Set<string>();
  for (const entry of advisories ?? []) {
    const result = entry.result;
    if (!result.ok || result.data.status !== "published" || seen.has(result.data.countryCode)) continue;
    seen.add(result.data.countryCode);
    const { advisory } = result.data;
    const base = LEVEL_SEVERITY[advisory.level];
    if (!base) continue;
    const tooOld = result.stale && now.getTime() - result.fetchedAt.getTime() > ADVISORY_STALE_MS;
    const reissued =
      advisory.publishedOn && compareDates(advisory.publishedOn, localDateOf(plan.createdAt, "UTC")) > 0 ? `Reissued ${formatDate(advisory.publishedOn, { year: true })}, after you made this plan.` : null;
    items.push({
      ruleId: LEVEL_RULE[advisory.level],
      subject: `advisory:${result.data.countryCode}`,
      category: "advisory",
      severity: tooOld ? oneLevelDown(base) : base,
      bucket: { rank: advisory.level, label: `level ${advisory.level}` },
      headline: clip(`${advisory.area} is at Level ${advisory.level}: ${advisory.levelText} (${DATA_SOURCES.advisories.name}).`, 110),
      detail: [advisory.summary ? clip(advisory.summary, 200) : null, reissued, "Some regions can carry stricter advice than the country as a whole."].filter(Boolean).join(" "),
      explain: `The ${DATA_SOURCES.advisories.fullName} publishes a travel advisory level for each country, from 1 to 4. This is the one for a country on your plan.`,
      affects: { place: advisory.area },
      when: plan.startDate ? zonedToUtc(`${plan.startDate}T12:00`, plan.tz) : null,
      directness: "region",
      confidence: "official",
      action: outsideAction("Read the advisory", advisory.url),
      source: { name: DATA_SOURCES.advisories.fullName, url: advisory.url, asOf: result.fetchedAt.toISOString(), stale: result.stale, credit: null },
    });
  }
  return items;
}

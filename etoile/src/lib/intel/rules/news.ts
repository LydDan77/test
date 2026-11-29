// News that touches the plan (product spec 10.5: N1 and N2). Deliberately weak and fenced in.
//
//   N1  an official notice (a government travel-health notice, say) that names the destination's
//       country: a note; "worth a look" when it came out after the plan was made. It is shown
//       for as long as the notice stands in the feed, however old: a health notice from July
//       still holds in December (finding P6)
//   N2  a headline from an allowed publisher that names the destination, one of the plan's
//       airports or an airline with a recorded flight, AND carries a disruption word (strike,
//       closure, outage, evacuation, wildfire, hurricane, storm, snow, flood, earthquake,
//       grounded, delays, stranded, cancellations …): a note; "worth a look" when two or more
//       publishers report it
//
// A story that only mentions the place (a review, an opening, a feature) is ignored: that is the
// difference between knowing what is current and being a news feed.
//
// How fresh a headline must be depends on how close the plan is (product spec 10.3). An
// official notice has no age: it is read whenever the headlines are.
//   more than 30 days out   no news at all
//   30 to 8 days            under 3 days old, and only what two publishers report or an official notice
//   7 to 3 days             under 48 hours
//   2 days to 1             under 24 hours
//   the day, and during     under 12 hours
//
// Never "important", never more than three, and below "worth a look" never on Home. Only the
// headline, the publisher and the link are used; the link always goes to the publisher.

import { airlineName } from "@/lib/airlines";
import { toEpochMs, zonedToUtc } from "@/lib/time";
import { NEWS_LIMIT, type PlanSignals } from "../briefing-types";
import { pickRelevantNews, type RelevantNewsItem } from "../providers/news-relevance";
import { outsideAction, type PlanFacts, type RuleItem } from "./types";
import { clip, joinWords } from "./words";

const HOUR_MS = 3_600_000;

/**
 * The disruption words of rule N2, as word stems ("cancel" also finds "cancellations", "delay"
 * finds "delayed", "strand" finds "stranded"). What a traveller would call news about a trip:
 * things stopping, and the weather and failures that stop them (finding P6: "Snowstorm delays
 * hundreds of flights at Chicago O'Hare" was dropped for want of a word).
 */
export const DISRUPTION_WORDS: readonly string[] = [
  "strike", "walkout", "closure", "closed", "shut", "outage", "evacuat", "wildfire", "hurricane", "typhoon", "cyclone",
  "flood", "earthquake", "eruption", "volcan", "tsunami", "grounded", "cancel",
  "delay", "strand", "disrupt", "suspend", "divert", "failure",
  "storm", "snow", "blizzard", "tornado", "thunderstorm", "heatwave",
];

export type NewsInput = Pick<PlanFacts, "plan" | "now" | "phase" | "daysToStart" | "flights" | "airports">;

/** How old a story may be, in hours, for a plan this many days away. Null: too far out for news. */
export function newsMaxAgeHours(phase: PlanFacts["phase"], daysToStart: number | null): number | null {
  if (phase === "during") return 12;
  if (phase !== "upcoming" || daysToStart === null || daysToStart > 30) return null;
  if (daysToStart >= 8) return 72;
  if (daysToStart >= 3) return 48;
  return daysToStart >= 1 ? 24 : 12;
}

const STOP_WORDS = new Set(["about", "after", "amid", "from", "have", "into", "more", "over", "says", "that", "their", "this", "will", "with", "what", "when", "were", "been"]);

function storyWords(headline: string): Set<string> {
  return new Set(
    headline
      .normalize("NFKD")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 4 && !STOP_WORDS.has(word)),
  );
}

/** True when two headlines are the same story: most of the shorter one's telling words are in the other. */
export function sameStory(a: string, b: string): boolean {
  const first = storyWords(a);
  const second = storyWords(b);
  const smaller = Math.min(first.size, second.size);
  if (smaller < 3) return false;
  let shared = 0;
  for (const word of first) if (second.has(word)) shared += 1;
  return shared / smaller >= 0.6;
}

function ageWords(publishedAt: string | null, now: Date): string | null {
  if (!publishedAt) return null;
  const hours = Math.max(0, (now.getTime() - toEpochMs(publishedAt)) / HOUR_MS);
  if (hours < 1) return "in the last hour";
  if (hours < 24) return `${Math.round(hours)} ${Math.round(hours) === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

/**
 * What a headline might call an airport: its full name, and the short form people use
 * ("Heathrow", "O'Hare"). A short form that is just the city's name is left out: a story about
 * the city is not a story about the airport.
 */
function airportWords(airport: { name: string; city: string } | null | undefined): string[] {
  if (!airport?.name) return [];
  const words = [airport.name];
  const short = airport.name.replace(/\s+Airport$/i, "").replace(/\s+International$/i, "").trim();
  if (short && short !== airport.name && short.toLowerCase() !== airport.city.toLowerCase()) words.push(short);
  return words;
}

/** A short stable name for a story: the letters and digits of its address, tail first. */
function storyId(link: string): string {
  let hash = 5381;
  for (let i = 0; i < link.length; i++) hash = ((hash << 5) + hash + link.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/**
 * The few headlines that touch a plan.
 *
 *   newsRule(facts, signals.news)
 *   // [{ ruleId: "N2", headline: "Strike grounds flights at Lisbon airport", detail: "BBC News, 3 hours ago.",
 *   //    why: "Because it mentions Lisbon", action: { label: "Read it on BBC News", external: true, … }, … }]
 */
export function newsRule(facts: NewsInput, news: PlanSignals["news"]): RuleItem[] {
  const { plan, now } = facts;
  const maxAge = newsMaxAgeHours(facts.phase, facts.daysToStart);
  if (!news?.ok || maxAge === null || !plan.destination) return [];

  const airports = [...new Set(facts.flights.flatMap((leg) => [leg.originIata, leg.destinationIata]))];
  const airportNames = airports.flatMap((code) => airportWords(facts.airports(code)));
  const airlines = [...new Set(facts.flights.map((leg) => leg.airlineName ?? airlineName(leg.airlineIata)).filter((name): name is string => Boolean(name)))];
  const countries = [plan.destination.countryCode, ...plan.stops.map((stop) => stop.place.countryCode)].filter((code): code is string => Boolean(code) && code !== plan.origin.countryCode);
  const places = [plan.destination.name, plan.destination.locality, ...plan.stops.map((stop) => stop.place.name)].filter((name): name is string => Boolean(name));

  const query = {
    places: [...new Set(places)],
    airports: [...airports, ...airportNames],
    airlines,
    countryCodes: [...new Set(countries)],
    topics: DISRUPTION_WORDS,
    limit: 12,
  };
  // An official notice stands for as long as it is in the feed (a health notice is not
  // yesterday's news); a headline goes stale by how close the plan is.
  const picked = [
    ...pickRelevantNews(news.data.items.filter((item) => item.kind === "official"), query),
    ...pickRelevantNews(news.data.items.filter((item) => item.kind !== "official"), { ...query, maxAgeHours: maxAge, now }),
  ];

  // One item per story: the same story from two publishers counts as two sources.
  const stories: { lead: RelevantNewsItem; publishers: string[] }[] = [];
  for (const item of picked) {
    const twin = stories.find((story) => sameStory(story.lead.headline, item.headline));
    if (twin) {
      if (!twin.publishers.includes(item.publisher)) twin.publishers.push(item.publisher);
    } else stories.push({ lead: item, publishers: [item.publisher] });
  }

  const farOut = facts.phase === "upcoming" && (facts.daysToStart ?? 0) >= 8;
  // What a story touches is the plan, so its place in the ranking goes by how close the plan is.
  const planStarts = plan.startDate && facts.phase === "upcoming" ? zonedToUtc(`${plan.startDate}T12:00`, plan.tz) : now;
  const items: { item: RuleItem; published: number }[] = [];
  for (const story of stories) {
    const { lead } = story;
    const official = lead.kind === "official";
    const several = story.publishers.length >= 2;
    // Further out, only what is clearly a major disruption: an official notice, or two publishers.
    if (farOut && !official && !several) continue;
    const isNew = lead.publishedAt !== null && toEpochMs(lead.publishedAt) > plan.createdAt.getTime();
    const severity = official ? (isNew ? "caution" : "info") : several ? "caution" : "info";
    const age = ageWords(lead.publishedAt, now);
    const standing = official && (lead.publishedAt === null || now.getTime() - toEpochMs(lead.publishedAt) > 72 * HOUR_MS);
    const others = story.publishers.slice(1);
    const item: RuleItem = {
      ruleId: official ? "N1" : "N2",
      subject: `news:${storyId(lead.link)}`,
      category: "news",
      severity,
      bucket: { rank: severity === "caution" ? 2 : 1, label: several ? "two or more sources" : "one source" },
      headline: clip(lead.headline, 110),
      // An old notice is not old news: it says that it still stands, not how many days ago it came out.
      detail: standing
        ? `${lead.publisher}. The notice still stands.`
        : `${[lead.publisher, age].filter(Boolean).join(", ")}.${others.length ? ` Also reported by ${joinWords(others, "and")}.` : ""}`,
      why: lead.matchedPlaces.length ? `Because it mentions ${joinWords(lead.matchedPlaces.slice(0, 2), "and")}` : `For ${plan.title}`,
      explain: official
        ? "An official travel notice names a country on your plan. It is shown for as long as the notice stands."
        : "A headline names a place, an airport or an airline on your plan together with a word for a disruption. Only the headline is shown; the story is the publisher's.",
      affects: { place: lead.matchedPlaces[0] ?? plan.destination.name },
      when: planStarts,
      directness: lead.matchedPlaces.some((place) => airports.includes(place) || airlines.includes(place)) ? "booking" : "region",
      confidence: "news",
      confidenceFactor: several || official ? 0.8 : 0.5,
      action: outsideAction(`Read it on ${lead.publisher}`, lead.link),
      source: { name: lead.publisher, url: lead.link, asOf: lead.publishedAt ?? news.fetchedAt.toISOString(), stale: news.stale, credit: null },
      showOnHome: severity === "caution",
    };
    items.push({ item, published: lead.publishedAt ? toEpochMs(lead.publishedAt) : 0 });
  }
  // The most worth reading first, then the newest, and never more than three.
  return items
    .sort((a, b) => b.item.bucket.rank - a.item.bucket.rank || b.published - a.published)
    .slice(0, NEWS_LIMIT)
    .map((entry) => entry.item);
}

// Where live data comes from: the news feeds the app may read, and how to credit every source.
// Pure data: safe to import anywhere, including a settings screen.

import type { NewsSourceKind, WeatherSourceId } from "./signals";

export type NewsSource = {
  /** Stable id: stored with a person's choices, used in cache keys. Never rename one. */
  id: string;
  /** The publisher as people see it beside a headline: "BBC News". */
  name: string;
  /** The RSS or Atom feed the server reads. */
  feedUrl: string;
  kind: NewsSourceKind;
  /** Whether the source is read unless someone turns it off. */
  onByDefault: boolean;
  /** The publisher's own site, for a "from …" link. */
  homepage: string;
  /** How often the feed is read again, in minutes. */
  refreshMinutes: number;
  /** What the publisher says about reuse, for whoever decides which sources are on. Not shown to people. */
  termsNote: string;
};

/**
 * The news sources. Only headline, publisher, link and time are ever taken from a feed, and the
 * link always goes to the publisher.
 *
 * The Guardian and Google News are deliberately absent and must not be added: both limit their
 * feeds to personal feed readers, and Google blocks servers outright.
 */
export const NEWS_SOURCES: readonly NewsSource[] = [
  {
    id: "npr-top",
    name: "NPR",
    feedUrl: "https://feeds.npr.org/1001/rss.xml",
    kind: "general",
    // Off until someone has read NPR's terms: the feed's own copyright line reads
    // "Copyright 2024 NPR - For Personal Use Only" (seen in the capture of 2026-11-27).
    onByDefault: false,
    homepage: "https://www.npr.org/",
    refreshMinutes: 30,
    termsNote: "The feed's copyright line says \"For Personal Use Only\". Confirm NPR's terms allow a hosted app to show its headlines before turning this on.",
  },
  {
    id: "bbc-news",
    name: "BBC News",
    feedUrl: "https://feeds.bbci.co.uk/news/rss.xml",
    kind: "general",
    onByDefault: true,
    homepage: "https://www.bbc.co.uk/news",
    refreshMinutes: 30,
    termsNote: "The feed points to https://www.bbc.co.uk/usingthebbc/terms-of-use/#15metadataandrssfeeds for the conditions of reuse. Headline and link only, credited to BBC News.",
  },
  {
    id: "skift",
    name: "Skift",
    feedUrl: "https://skift.com/feed/",
    kind: "travel",
    onByDefault: true,
    homepage: "https://skift.com/",
    refreshMinutes: 60,
    termsNote: "Standard WordPress feed with no reuse notice in it. Headline and link only, credited to Skift.",
  },
  {
    id: "cdc-travel-notices",
    name: "CDC Travelers' Health",
    feedUrl: "https://wwwnc.cdc.gov/travel/rss/notices.xml",
    kind: "official",
    onByDefault: true,
    homepage: "https://wwwnc.cdc.gov/travel/notices",
    refreshMinutes: 180,
    termsNote: "US government work. Credit the CDC.",
  },
];

/** The sources that are read when a person has not chosen otherwise. */
export function defaultNewsSources(): NewsSource[] {
  return NEWS_SOURCES.filter((source) => source.onByDefault);
}

/** The source with this id, or undefined. */
export function newsSourceById(id: string): NewsSource | undefined {
  return NEWS_SOURCES.find((source) => source.id === id);
}

// --- a person's own choice of sources -------------------------------------------------------------
// A person may turn off any source that is on by default, and on again (You, "Heads up reads").
// A source that is off by default is off for everyone until its terms are settled (see
// `termsNote`), so it is not offered. The choice is stored with the person's other Heads up
// marks, in briefing_states, under a key no item and no mute can have: state "dismissed" means
// "do not read this source". (There is no column for it; the settings feature writes the rows.)

const NEWS_CHOICE_PREFIX = "news-source:";

/** The sources a person can turn off and on: the ones that are on by default. */
export function offeredNewsSources(): NewsSource[] {
  return defaultNewsSources();
}

/** The key a person's choice about one source is stored under in briefing_states. */
export function newsSourceChoiceKey(id: string): string {
  return `${NEWS_CHOICE_PREFIX}${id}`;
}

/**
 * The ids of the sources to read for a person, from their stored marks (rows of
 * briefing_states): every offered source they have not turned off. With no marks at all it is
 * the defaults. Pass it to getNews({ sourceIds }).
 */
export function chosenNewsSourceIds(states: readonly { itemKey: string; state: string }[] | null | undefined): string[] {
  const off = new Set((states ?? []).filter((row) => row.state === "dismissed" && row.itemKey.startsWith(NEWS_CHOICE_PREFIX)).map((row) => row.itemKey.slice(NEWS_CHOICE_PREFIX.length)));
  return offeredNewsSources()
    .filter((source) => !off.has(source.id))
    .map((source) => source.id);
}

export type DataSourceCredit = {
  /** Short name to put in parentheses after a fact: "(FAA)". */
  name: string;
  /** The source's full name. */
  fullName: string;
  /** Where a person can see the source for themselves. */
  url: string;
  /**
   * A line that must appear, as a link to `url`, wherever this source's data is shown.
   * Null when the source asks for no particular wording (a credit by name is still polite).
   */
  requiredCredit: string | null;
  /** What the source covers, in a few plain words. */
  covers: string;
};

/** How to credit each live-data source. Keyed by the provider it belongs to. */
export const DATA_SOURCES = {
  forecast: {
    name: "Open-Meteo",
    fullName: "Open-Meteo",
    url: "https://open-meteo.com/",
    // CC BY 4.0: "You must include a link next to any location Open-Meteo data are displayed."
    requiredCredit: "Weather data by Open-Meteo.com",
    covers: "Forecasts up to 16 days ahead, worldwide",
  },
  forecastBackup: {
    name: "MET Norway",
    fullName: "The Norwegian Meteorological Institute",
    url: "https://api.met.no/",
    // Norwegian Licence for Open Government Data 2.0 and CC BY 4.0: "Credit should be given to
    // The Norwegian Meteorological Institute, shortened MET Norway, as the source of data."
    // The app converts units and sums hours into days, hence "based on".
    requiredCredit: "Based on data from MET Norway",
    covers: "Forecasts about nine days ahead, worldwide. Used when the main forecast is not answering",
  },
  typicalWeather: {
    name: "Open-Meteo",
    fullName: "Open-Meteo historical weather",
    url: "https://open-meteo.com/",
    requiredCredit: "Weather data by Open-Meteo.com",
    covers: "Typical weather for a date, from recent past years, worldwide",
  },
  airportStatus: {
    name: "FAA",
    fullName: "Federal Aviation Administration",
    url: "https://nasstatus.faa.gov/",
    requiredCredit: null,
    covers: "Delays, ground stops and closures at US airports. Not individual flights",
  },
  weatherAlerts: {
    name: "NWS",
    fullName: "National Weather Service",
    url: "https://www.weather.gov/",
    requiredCredit: null,
    covers: "Official weather warnings, watches and advisories in the United States",
  },
  holidays: {
    name: "Nager.Date",
    fullName: "Nager.Date public holidays",
    url: "https://nagerholidays.com/",
    requiredCredit: null,
    covers: "Public holidays in about 200 countries",
  },
  advisories: {
    name: "State Department",
    fullName: "US Department of State",
    url: "https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html",
    requiredCredit: null,
    covers: "Travel advisories for countries other than the United States",
  },
} as const satisfies Record<string, DataSourceCredit>;

export type DataSourceId = keyof typeof DATA_SOURCES;

/**
 * How to credit the service that answered a forecast or a reading of the sky.
 *
 *   const credit = weatherSourceCredit(forecast.data.source);
 *   <a href={credit.url}>{credit.requiredCredit}</a>   // beside the numbers, every time
 *
 * The weather has two sources and either can answer, so read the credit from the signal
 * rather than writing one of them in.
 */
export function weatherSourceCredit(source: WeatherSourceId): DataSourceCredit & { requiredCredit: string } {
  return source === "met-norway" ? DATA_SOURCES.forecastBackup : DATA_SOURCES.forecast;
}

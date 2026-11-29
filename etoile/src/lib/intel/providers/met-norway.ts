import "server-only";

import { z } from "zod";
import { cached, isStampedAhead, peekCached } from "@/lib/cache";
import { DEFAULT_USER_AGENT, HTTP_DEFAULTS, HttpError, userAgent } from "../http";
import { pauseSource, sourcePause } from "./pause";
import { HOUR_MS, MINUTE_MS, type UsablePoint } from "./shared";

// The backup weather forecast: MET Norway's Locationforecast 2.0, compact form
// (https://api.met.no/weatherapi/locationforecast/2.0/documentation). Worldwide, free, no key.
// Credit it wherever its numbers are shown: DATA_SOURCES.forecastBackup.
//
// It is asked only when the main source (Open-Meteo) is over its allowance or not answering:
// see ./forecast.ts for the order of play. This file fetches and keeps the service's document
// for a place; ./met-norway-signals.ts turns it into the app's own shapes.
//
// What its terms ask (https://api.met.no/doc/TermsOfService, read 2026-11-28), and where each
// is met:
//  - Say who is asking. Every request carries userAgent(): set LIVE_DATA_USER_AGENT to the
//    app's name and a site or address where its operator can be reached. A missing or generic
//    one is answered with 403, and a made-up one gets the address blocked.
//  - At most four decimals in coordinates. usablePoint() rounds to two.
//  - "Never repeat requests until the time indicated in the Expires response header." The
//    document is kept with that time and nothing is sent before it (keepUntil()).
//  - Then ask with If-Modified-Since, giving back the Last-Modified received; 304 means "what
//    you have is still right" and comes with no body.
//  - 429 means slow down at once: the whole source is paused (./pause.ts).
//  - 203 means this version of the service is being retired: it is logged.
//  - https only, gzip accepted (fetch does both), no HEAD before GET, no polling: a request is
//    only ever made because a person's page needs the answer.
//
// The request is made here rather than through fetchJson() because those rules live in the
// answer's status and headers, which fetchJson() does not hand back. conditionalGet() keeps
// the same promises: a time limit, the User-Agent, a check that the body is the JSON asked for,
// and HttpError for everything that can go wrong. It never tries twice.

export const MET_NORWAY_COMPACT = "https://api.met.no/weatherapi/locationforecast/2.0/compact";

/** One request may take this long at most: with two sources in a row, neither gets the full 8 s. */
export const WEATHER_REQUEST_TIMEOUT_MS = 5_000;

/** When an answer carries no usable Expires header. The service's own are about half an hour. */
const DEFAULT_KEEP_MS = 30 * MINUTE_MS;
/** However soon Expires is, the same place is not asked about again within this. */
const MIN_KEEP_MS = 10 * MINUTE_MS;
/** A guard against an Expires far in the future keeping an old forecast for good. */
const MAX_KEEP_MS = 24 * HOUR_MS;
const MAX_BYTES = 2_000_000;

/** One step of the service's time series, cut down to what the app reads. Metric, as sent. */
export type MetNorwayStep = {
  /** The instant these figures are for. */
  time: string;
  /** Air temperature, °C. */
  temperature: number | null;
  /** Share of the sky covered by cloud, 0 to 100. */
  cloudCover: number | null;
  /** Wind speed (a ten-minute average, not a gust), m/s. */
  windSpeed: number | null;
  /** The hour that starts at `time`: its symbol and its rain or melted snow in mm. Only in the first two and a half days. */
  next1: { symbol: string | null; precipitation: number | null } | null;
  /** The six hours that start at `time`. */
  next6: { symbol: string | null; precipitation: number | null } | null;
  /** The twelve hours that start at `time`: a symbol only. */
  next12: { symbol: string | null } | null;
};

/** The service's forecast for one place, as kept in the shared cache. */
export type MetNorwayDocument = {
  /** When the document was downloaded (an instant). */
  fetchedAt: string;
  /** The service must not be asked about this place again before this instant. */
  expiresAt: string;
  /** The answer's Last-Modified header, word for word, to send back as If-Modified-Since. */
  lastModified: string | null;
  /** When the service last recomputed this forecast (an instant), when it says. */
  updatedAt: string | null;
  /** Oldest first: hourly for about two and a half days, then every six hours to about day nine. */
  steps: MetNorwayStep[];
};

const periodSchema = z
  .object({
    summary: z.object({ symbol_code: z.string().nullish() }).nullish(),
    details: z.object({ precipitation_amount: z.number().nullish() }).nullish(),
  })
  .nullish();

const compactSchema = z.object({
  properties: z.object({
    meta: z.object({ updated_at: z.string().nullish(), units: z.record(z.string(), z.string()).nullish() }).nullish(),
    timeseries: z.array(
      z.object({
        time: z.string(),
        data: z.object({
          instant: z.object({
            details: z.object({
              air_temperature: z.number().nullish(),
              cloud_area_fraction: z.number().nullish(),
              wind_speed: z.number().nullish(),
            }),
          }),
          next_1_hours: periodSchema,
          next_6_hours: periodSchema,
          next_12_hours: periodSchema,
        }),
      }),
    ),
  }),
});

/** The units the app's arithmetic assumes. The service says it will announce any change; this notices one anyway. */
const EXPECTED_UNITS: Record<string, string> = { air_temperature: "celsius", precipitation_amount: "mm", wind_speed: "m/s", cloud_area_fraction: "%" };

/** The request address for a place. Two decimals: the same rounding as the cache key. */
export function metNorwayUrl(point: Pick<UsablePoint, "lat" | "lon">): string {
  return `${MET_NORWAY_COMPACT}?lat=${point.lat.toFixed(2)}&lon=${point.lon.toFixed(2)}`;
}

/**
 * When a place may next be asked about: the answer's Expires time, never sooner than ten
 * minutes from now and never later than a day. Half an hour when there is no usable header.
 */
export function keepUntil(expiresHeader: string | null, now: Date): Date {
  const parsed = expiresHeader ? Date.parse(expiresHeader) : Number.NaN;
  const wanted = Number.isFinite(parsed) ? parsed : now.getTime() + DEFAULT_KEEP_MS;
  return new Date(Math.min(Math.max(wanted, now.getTime() + MIN_KEEP_MS), now.getTime() + MAX_KEEP_MS));
}

/** The service's JSON as the document the app keeps. Throws HttpError("shape") for anything it cannot use. */
export function readCompact(body: unknown, headers: { expires: string | null; lastModified: string | null }, now: Date): MetNorwayDocument {
  const checked = compactSchema.safeParse(body);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    const path = issue?.path.length ? issue.path.join(".") : "(top level)";
    throw new HttpError("shape", `api.met.no: unexpected shape at ${path}: ${issue?.message ?? "invalid"}`);
  }
  const { meta, timeseries } = checked.data.properties;
  for (const [name, unit] of Object.entries(EXPECTED_UNITS)) {
    const said = meta?.units?.[name];
    if (said !== undefined && said !== unit) throw new HttpError("shape", `MET Norway answered ${name} in ${said}, not ${unit}`);
  }

  const period = (raw: z.infer<typeof periodSchema>) =>
    raw ? { symbol: raw.summary?.symbol_code ?? null, precipitation: raw.details?.precipitation_amount ?? null } : null;
  const steps: MetNorwayStep[] = [];
  for (const entry of timeseries) {
    const at = Date.parse(entry.time);
    // Every time is UTC with a "Z"; one that is not would be read in the server's own zone.
    if (!Number.isFinite(at) || !/Z$/.test(entry.time)) throw new HttpError("shape", "MET Norway returned a time that cannot be read");
    const { details } = entry.data.instant;
    const next12 = period(entry.data.next_12_hours);
    steps.push({
      time: new Date(at).toISOString(),
      temperature: details.air_temperature ?? null,
      cloudCover: details.cloud_area_fraction ?? null,
      windSpeed: details.wind_speed ?? null,
      next1: period(entry.data.next_1_hours),
      next6: period(entry.data.next_6_hours),
      next12: next12 ? { symbol: next12.symbol } : null,
    });
  }
  steps.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (!steps.some((step) => step.temperature !== null)) throw new HttpError("shape", "MET Norway returned a forecast with no temperatures");

  const updated = meta?.updated_at ? Date.parse(meta.updated_at) : Number.NaN;
  return {
    fetchedAt: now.toISOString(),
    expiresAt: keepUntil(headers.expires, now).toISOString(),
    lastModified: headers.lastModified,
    updatedAt: Number.isFinite(updated) ? new Date(updated).toISOString() : null,
    steps,
  };
}

type Answer =
  | { changed: true; status: number; body: unknown; expires: string | null; lastModified: string | null }
  /** 304: the document sent before is still the service's latest. */
  | { changed: false; expires: string | null };

function isTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "TimeoutError" || error.name === "AbortError") return true;
  const cause = (error as { cause?: unknown }).cause;
  return cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError");
}

function describeCause(error: unknown): string {
  if (!(error instanceof Error)) return "request failed";
  const cause = (error as { cause?: unknown }).cause;
  const code = cause && typeof cause === "object" && "code" in cause ? String((cause as { code: unknown }).code) : "";
  return code || error.message || error.name;
}

function retryAfterMs(headers: Headers): number | null {
  const value = headers.get("retry-after")?.trim();
  if (!value) return null;
  const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.min(Math.max(0, Math.round(ms)), 24 * HOUR_MS) : null;
}

/**
 * One GET of a JSON document, with If-Modified-Since when `ifModifiedSince` is given, handing
 * back the caching headers with the body. Throws HttpError and nothing else; never tries twice.
 */
async function conditionalGet(url: string, ifModifiedSince: string | null): Promise<Answer> {
  const where = "api.met.no/weatherapi/locationforecast/2.0/compact";
  const timeoutMs = Math.min(HTTP_DEFAULTS.timeoutMs, WEATHER_REQUEST_TIMEOUT_MS);
  let response: Response;
  let body: string;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...(ifModifiedSince ? { "If-Modified-Since": ifModifiedSince } : {}),
        "User-Agent": userAgent(),
      },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "follow",
      // The document is kept in signal_cache, shared by every server instance.
      cache: "no-store",
    });
    body = response.status === 204 || response.status === 304 ? "" : await response.text();
  } catch (error) {
    if (isTimeout(error)) throw new HttpError("timeout", `${where}: no answer within ${timeoutMs} ms`);
    throw new HttpError("network", `${where}: ${describeCause(error)}`);
  }

  const expires = response.headers.get("expires");
  if (response.status === 304) return { changed: false, expires };
  if (body.length > MAX_BYTES) throw new HttpError("too_large", `${where}: the answer is larger than ${MAX_BYTES} bytes`, { status: response.status });
  if (response.status === 429) {
    throw new HttpError("rate_limited", `${where}: HTTP 429, asked to slow down`, { status: 429, retryAfterMs: retryAfterMs(response.headers), body: body.slice(0, 500) });
  }
  if (response.status < 200 || response.status > 299) {
    throw new HttpError("status", `${where}: HTTP ${response.status}`, { status: response.status, body: body.slice(0, 500) });
  }

  const text = body.trim();
  // 204 is the service's "nothing for this place".
  if (text === "") throw new HttpError("malformed", `${where}: the answer is empty (HTTP ${response.status})`, { status: response.status });
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("json") && (text[0] !== "{" || contentType.includes("html") || contentType.includes("xml"))) {
    throw new HttpError("content_type", `${where}: expected JSON, got ${contentType || "no content type"}`, { status: response.status });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError("malformed", `${where}: the answer is not valid JSON`, { status: response.status });
  }
  return { changed: true, status: response.status, body: parsed, expires, lastModified: response.headers.get("last-modified") };
}

/** How long to leave the whole source alone after a failure, or null for a failure about one place only. */
function pauseAfter(error: HttpError): { kind: "rate_limited" | "failing"; ms: number } | null {
  if (error.kind === "rate_limited") {
    // The service throttles clients that break its terms: stand well back.
    return { kind: "rate_limited", ms: Math.min(Math.max(error.retryAfterMs ?? HOUR_MS, 15 * MINUTE_MS), 6 * HOUR_MS) };
  }
  // Refused outright: almost always the User-Agent. Asking again soon only makes a block likelier.
  if (error.kind === "status" && (error.status === 401 || error.status === 403)) return { kind: "failing", ms: HOUR_MS };
  if (error.kind === "status") return error.status !== null && error.status >= 500 ? { kind: "failing", ms: 5 * MINUTE_MS } : null;
  if (error.kind === "timeout" || error.kind === "network" || error.kind === "content_type") return { kind: "failing", ms: 5 * MINUTE_MS };
  return null;
}

const documentKey = (point: Pick<UsablePoint, "text">) => `v1:met-norway:compact:${point.text}`;

// Callers that arrive together for one place share one request.
const inFlight = new Map<string, Promise<MetNorwayDocument>>();

let warnedOfRetirement = false;
let warnedOfNamelessUse = false;

/** Says once, on a hosted server, that the service is being asked without the app naming itself. */
function warnOnceIfNameless(): void {
  if (warnedOfNamelessUse || process.env.NODE_ENV !== "production" || userAgent() !== DEFAULT_USER_AGENT) return;
  warnedOfNamelessUse = true;
  console.warn(
    "[intel] LIVE_DATA_USER_AGENT is not set. MET Norway, the backup weather forecast, asks every client to name itself and give a contact, and may refuse or block one that does not. See .env.example.",
  );
}

async function refresh(point: UsablePoint, key: string, held: MetNorwayDocument | null, now: Date): Promise<MetNorwayDocument> {
  warnOnceIfNameless();
  let answer: Answer;
  try {
    answer = await conditionalGet(metNorwayUrl(point), held?.lastModified ?? null);
  } catch (error) {
    if (error instanceof HttpError) {
      const pause = pauseAfter(error);
      if (pause) await pauseSource("met-norway", pause.kind, pause.ms, error.message, now);
      if (error.status === 403) {
        console.error("[intel] MET Norway refused the request (HTTP 403). It needs a User-Agent that names the app and a contact: set LIVE_DATA_USER_AGENT.");
      }
    }
    throw error;
  }

  let document: MetNorwayDocument;
  if (!answer.changed) {
    if (!held) throw new HttpError("shape", "MET Norway answered 304 to a request that carried no If-Modified-Since");
    // The same forecast, good for a while longer. (A copy stamped by a clock that was ahead
    // takes this moment as its own, or it would be asked about again on every call.)
    document = { ...held, ...(heldAhead(held, now) ? { fetchedAt: now.toISOString() } : {}), expiresAt: keepUntil(answer.expires, now).toISOString() };
  } else {
    if (answer.status === 203 && !warnedOfRetirement) {
      warnedOfRetirement = true;
      console.warn("[intel] MET Norway answered 203: this version of Locationforecast is being retired. See https://api.met.no/weatherapi/locationforecast/2.0/changelog");
    }
    document = readCompact(answer.body, answer, now);
  }

  // Kept until the moment the service allows the next request. The stored row is always past
  // its time here (that is why a request was made), so this replaces it.
  const lifetime = Math.max(Date.parse(document.expiresAt) - now.getTime(), MIN_KEEP_MS);
  const stored = await cached<MetNorwayDocument>(key, lifetime, async () => document, { now });
  return stored.ok ? stored.data : document;
}

/**
 * True for a copy that says it was fetched at a time still to come: it was stored while a
 * development server was looking at another day, and its "current until" is that day's
 * (finding P20). It is asked about again instead of being handed out until then.
 */
function heldAhead(held: MetNorwayDocument, now: Date): boolean {
  const fetched = Date.parse(held.fetchedAt);
  return Number.isFinite(fetched) && isStampedAhead(new Date(fetched), now);
}

/**
 * MET Norway's forecast for a place: the copy in hand while the service says it is current,
 * otherwise a fresh one (asked for with If-Modified-Since). Use it through getForecast() and
 * getCurrentConditions(); it is exported for them and for tests.
 *
 * Throws HttpError when there is no current document to give: the service is paused after a
 * 429 or a failure (nothing is sent then), did not answer, or sent something unusable. A
 * document past its time is never returned: an old forecast must not pass for a new one.
 */
export async function getMetNorwayDocument(point: UsablePoint, now: Date): Promise<MetNorwayDocument> {
  const key = documentKey(point);
  let held: MetNorwayDocument | null = null;
  try {
    held = (await peekCached<MetNorwayDocument>(key))?.data ?? null;
  } catch {
    // No cache table: ask the service, and keep nothing.
  }
  if (held && Date.parse(held.expiresAt) > now.getTime() && !heldAhead(held, now)) return held;

  const pause = await sourcePause("met-norway", now);
  if (pause?.kind === "rate_limited") throw new HttpError("rate_limited", "MET Norway: waiting after a rate limit, nothing was sent", { status: 429 });
  if (pause) throw new HttpError("network", "MET Norway: left alone after a failure, nothing was sent");

  const waiting = inFlight.get(key);
  if (waiting) return waiting;
  const run = refresh(point, key, held, now).finally(() => {
    if (inFlight.get(key) === run) inFlight.delete(key);
  });
  inFlight.set(key, run);
  return run;
}

/** True while MET Norway has asked for fewer requests and that pause has not run out. */
export async function isMetNorwayRateLimited(now: Date): Promise<boolean> {
  return (await sourcePause("met-norway", now))?.kind === "rate_limited";
}

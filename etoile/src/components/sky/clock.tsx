"use client";

import { Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSun, Cloudy, House, Moon, Plus, Snowflake, Sun, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSyncExternalStore, useState, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import type { CurrentConditionsSignal, SourceResult } from "@/lib/intel/signals";
import { clockSentence, clockSkyAt, clockSkyOptions, clockWeather, differenceFromHome, horizonUnderWords, placeOptions, SKY_MEASURES, SKY_PRESETS, weatherOf, type ClockWeather, type SkyDrawOptions, type SkyPlace, type WeatherIcon } from "@/lib/sky";
import { dayRelation, formatClock, toEpochMs, type ClockOptions, type InstantInput } from "@/lib/time";
import { LockupFace, type LockupSize } from "./lockup";
import { Sky } from "./sky";
import "./sky.css";

// The world clock (DESIGN.md section 9): her signature request, and the most alive thing on Home.
//
//   <WorldClock>
//     <ClockPane place={skyPlace(home.place)} home homeTz={home.tz} who="You and the girls" reading={reading} now={now} href="/you/clocks" />
//     <ClockPane place={skyPlace(orlando)} homeTz={home.tz} who="All nine of you, Dec 19" reading={…} now={now} href="/you/clocks" />
//   </WorldClock>
//
// A clock is the place, who is there, the 12-hour time with the 24-hour time beneath it in the
// mono face, the relation to home, and the weather in words, over that place's sky this minute.
//
// These are client components because they tick. To tick without a jump and without a
// hydration warning: the server draws the moment it was given (`now`, from `await
// requestNow()` in the page), the browser's first render draws exactly the same, and only then
// does the clock follow the browser's own time. The time turns over on the minute; the sky is
// repainted when it does. There is one timer for every clock on the page, and it fires once a
// minute: the colon's blink, the digits dropping in, the snow and the twinkle are CSS.
//
// The sky never guesses: clockSkyAt() (src/lib/sky, on top of the Heads up engine's clockSky)
// decides whether the last reading is live, last known ("as of 1:50 PM", past half an hour) or
// too old to show (past three hours), in which case the sky is drawn from the sun alone and the
// weather line is left out.

/* ---------- one clock for the whole page ---------- */

const MINUTE = 60_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function wake() {
  for (const listener of listeners) listener();
}
function schedule() {
  clearTimeout(timer);
  // a hair after the minute turns, so the reading has changed when we look
  timer = setTimeout(
    () => {
      wake();
      schedule();
    },
    MINUTE - (Date.now() % MINUTE) + 25,
  );
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    schedule();
    // a tab that was asleep comes back on the right minute
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    }
  };
}
const never = () => () => {};
const thisMinute = () => Math.floor(Date.now() / MINUTE) * MINUTE;

/**
 * The current minute, as epoch milliseconds: the same value for a whole minute, then the next.
 * On the server, and while the server's HTML is being taken over, it is `serverNow` (or null
 * when the page did not say what time it is: show a placeholder). With `frozen` it never moves.
 */
export function useMinute(serverNow: InstantInput | null | undefined, frozen = false): number | null {
  const fixed = serverNow == null ? null : Math.floor(toEpochMs(serverNow) / MINUTE) * MINUTE;
  return useSyncExternalStore(
    frozen ? never : subscribe,
    frozen ? () => fixed : thisMinute,
    () => fixed,
  );
}

/* ---------- words ---------- */

const ICONS: Record<WeatherIcon, LucideIcon> = {
  sun: Sun,
  moon: Moon,
  "cloud-sun": CloudSun,
  "cloud-moon": CloudMoon,
  cloudy: Cloudy,
  "cloud-fog": CloudFog,
  "cloud-rain": CloudRain,
  "cloud-lightning": CloudLightning,
  snowflake: Snowflake,
};

/** The icon that goes with a line of weather words. */
export function WeatherGlyph({ icon }: { icon: WeatherIcon | null }) {
  const Icon = icon ? ICONS[icon] : Cloud;
  return <Icon strokeWidth={2} aria-hidden="true" />;
}

/* ---------- the lockup: a time that ticks ---------- */

type Reading = {
  /** "2:41", or "14:41" for a person who chose 24-hour time. */
  time: string;
  period: "AM" | "PM" | null;
  /** The line beneath: "1441" (or "14:41", or "1441 CST"). Null when the person's style has none. */
  military: string | null;
  /** For a screen reader: "2:41 PM", and the 24-hour digits to say after it (null when there is no second line). */
  said: string;
  saidDigits: string | null;
};

function readClock(at: number, tz: string, clock: ClockOptions, zone: boolean): Reading {
  const options: ClockOptions = { ...clock, context: "clock" };
  const r = formatClock(at, tz, options);
  const digits = (options.militaryStyle ?? "1441") === "1441" ? r.h24.compact : r.h24.colon;
  const is24 = (options.style ?? "12h_with_24h") === "24h";
  const second = r.secondary === null ? null : zone ? r.military : digits;
  return { time: is24 ? r.h24.colon : r.h12.time, period: is24 ? null : r.h12.period, military: second, said: is24 ? r.h24.colon : r.h12.text, saidDigits: second ? digits : null };
}

/**
 * The ticking lockup: the one face every time uses (./lockup), kept in step with the minute.
 * Beside the 24-hour time, "Tomorrow" or "Yesterday" when the calendar day there differs from
 * home's.
 *
 * With no reading yet (the page did not say what time it is) it holds its place with dashes,
 * the same size, so nothing shifts when the time arrives.
 */
function Lockup({ reading, day, size }: { reading: Reading | null; day: string | null; size?: LockupSize }) {
  // The minute turning: the digits drop in and the 24-hour time follows. Counted from the first
  // time shown, so the time a page opens with does not drop in.
  const shown = reading ? reading.time + (reading.military ?? "") : "";
  const [seen, setSeen] = useState({ shown, turns: 0 });
  if (seen.shown !== shown) setSeen({ shown, turns: seen.shown === "" ? 0 : seen.turns + 1 });
  // the row is kept even when a person's style has no 24-hour line, so every clock is the same height
  return <LockupFace time={reading ? reading.time : null} period={reading?.period} military={reading?.military} day={day} size={size} turning={seen.turns > 0} keepRow />;
}

/* ---------- a clock ---------- */

export type ClockPaneProps = {
  /** The place, as a sky is drawn for it: skyPlace(clock.place). Its `tz` is the clock's zone. */
  place: SkyPlace;
  /** What to call it, when the person renamed the clock. Left out: the place's name. */
  name?: string;
  /** The home clock: marked with a small house instead of a difference from home. */
  home?: boolean;
  /** The person's home zone: the difference and the day are worked out against it. */
  homeTz: string;
  /** Who is there: "You and the girls", "All nine of you, Dec 19", "Megan". With nobody linked to the place, leave it out. */
  who?: string | null;
  /** What getCurrentConditions() answered for this place, or null when it was not asked. */
  reading?: SourceResult<CurrentConditionsSignal> | null;
  /** The moment the page was made (`await requestNow()`): what is shown until the page comes alive. */
  now?: InstantInput | null;
  /** The person's time settings: clockOptionsFor(user, "clock"). */
  clock?: ClockOptions;
  /** Add the zone's short name after the 24-hour time ("1441 CST"). */
  zone?: boolean;
  /** The whole clock is one link (to the world-clock screen). */
  href?: Route;
  /** Hold the clock at `now`: for a picture of a moment (the galleries, a test). */
  frozen?: boolean;
  /** For proof sheets only: draw the sky with these settings instead of the place's own this minute. */
  skyOverride?: Partial<Omit<SkyDrawOptions, "id" | "width" | "height">>;
  className?: string;
};

/** A pane is designed at 173 by 172; its words end 49px above its foot, where the weather line stands. */
const PANE = { width: 173, height: 172, words: 123 };

export function ClockPane({ place, name, home = false, homeTz, who, reading, now, clock = {}, zone = false, href, frozen = false, skyOverride, className }: ClockPaneProps) {
  const minute = useMinute(now, frozen);
  const city = name ?? place.name;
  const tz = place.tz;

  let time: Reading | null = null;
  let day: string | null = null;
  let difference: string | null = null;
  let weather: ClockWeather | null = null;
  let sky: ReactNode = null;
  if (minute !== null) {
    const at = new Date(minute);
    time = readClock(minute, tz, clock, zone);
    day = dayRelation(tz, homeTz, minute);
    difference = home ? null : differenceFromHome(tz, homeTz, minute);
    const state = clockSkyAt(reading, place, at);
    weather = clockWeather(state, tz, clock);
    sky = (
      <Sky
        width={PANE.width}
        height={PANE.height}
        measure={{ under: ".sk-pane-body", gap: SKY_MEASURES.clockGap }}
        options={{ ...clockSkyOptions(place, at.toISOString(), state), ...horizonUnderWords(PANE.words, PANE.height), ...skyOverride }}
      />
    );
  }

  // one sentence for a screen reader: the place, the time both ways, the day, who is there, the weather
  const spoken = clockSentence({ city, home, time: time?.said ?? null, military: time?.saidDigits, day, who, weather: weather?.spoken });

  const inside = (
    <>
      {sky}
      <span className="sk-pane-body">
        <span className="sk-pane-top">
          <span className="sk-pane-city">{city}</span>
          {home ? (
            <span className="sk-glass sk-home-tag" title="Home">
              <House strokeWidth={2.4} aria-hidden="true" />
            </span>
          ) : (
            <span className="sk-glass">{difference ?? " "}</span>
          )}
        </span>
        {who ? <span className="sk-pane-who">{who}</span> : null}
        <Lockup reading={time} day={day} />
      </span>
      {weather?.words ? (
        <span className="sk-pane-wx">
          <WeatherGlyph icon={weather.icon} />
          <span>
            {weather.words}
            {weather.asOf ? <>, <span className="sk-pane-asof">{weather.asOf}</span></> : null}
          </span>
        </span>
      ) : null}
    </>
  );

  if (href) {
    return (
      <Link className={cx("sk-pane", className)} href={href} aria-label={spoken}>
        {inside}
      </Link>
    );
  }
  return (
    <div className={cx("sk-pane", className)} role="img" aria-label={spoken}>
      {inside}
    </div>
  );
}

/* ---------- the row, or grid, of clocks ---------- */

/**
 * The clocks, laid out by their own width, never the screen's: one to a row when the row is
 * narrow (large text, a 320px phone), two to a row on a phone, four in a row when there is
 * room. Each clock then asks its own width which size of time fits. Home is always first; up
 * to four show on Home. `columns={1}` is the world-clock screen: every place a full-width clock.
 */
export function WorldClock({ children, columns, roomy = false, className }: { children: ReactNode; columns?: 1; roomy?: boolean; className?: string }) {
  return (
    <div className={cx("sk-clocks", className)}>
      <div className="sk-panes" data-columns={columns} data-roomy={roomy ? "" : undefined}>
        {children}
      </div>
    </div>
  );
}

/** The dashed pane beside the home clock on first run: "Add a place", "Where family or work is". */
export function AddPlacePane({ href, title = "Add a place", children = "Where family or work is", className }: { href: Route; title?: string; children?: ReactNode; className?: string }) {
  return (
    <Link className={cx("sk-pane-add", className)} href={href}>
      <Plus strokeWidth={2} aria-hidden="true" />
      <b>{title}</b>
      <span>{children}</span>
    </Link>
  );
}

/* ---------- "Right now in Orlando": the clock on a guest's page ---------- */

export type NowClockProps = {
  place: SkyPlace;
  /** The words before the time. Left out: "Right now in Orlando". */
  label?: string;
  reading?: SourceResult<CurrentConditionsSignal> | null;
  now?: InstantInput | null;
  /** A visitor has no settings: leave this out and the time is shown both ways. */
  clock?: ClockOptions;
  frozen?: boolean;
  skyOverride?: Partial<Omit<SkyDrawOptions, "id" | "width" | "height">>;
  className?: string;
};

/** Designed at 358 by 176; the time ends 110px down and the horizon sits 18px under it. */
const NOW = { width: 358, height: 176, words: 110 };

export function NowClock({ place, label, reading, now, clock = {}, frozen = false, skyOverride, className }: NowClockProps) {
  const minute = useMinute(now, frozen);
  const words = label ?? `Right now in ${place.name}`;
  let time: Reading | null = null;
  let weather: ClockWeather | null = null;
  let sky: ReactNode = null;
  if (minute !== null) {
    const at = new Date(minute);
    time = readClock(minute, place.tz, clock, false);
    const state = clockSkyAt(reading, place, at);
    weather = clockWeather(state, place.tz, clock);
    sky = (
      <Sky
        width={NOW.width}
        height={NOW.height}
        measure={{ under: ".sk-lockup", gap: SKY_MEASURES.nowGap }}
        options={{
          ...SKY_PRESETS.now,
          ...placeOptions(place),
          at: at.toISOString(),
          weather: state.basis === "estimated" ? "clear" : weatherOf(state.conditions),
          ...horizonUnderWords(NOW.words, NOW.height, { gap: SKY_MEASURES.nowGap }),
          ...skyOverride,
        }}
      />
    );
  }
  const spoken = clockSentence({ city: words, time: time?.said ?? null, military: time?.saidDigits, weather: weather?.spoken });
  return (
    <div className={cx("sk-now", className)} role="img" aria-label={spoken}>
      {sky}
      <div className="sk-now-top">
        <span className="sk-now-label">{words}</span>
        {weather?.words ? (
          <span className="sk-glass">
            <WeatherGlyph icon={weather.icon} />
            {weather.words}
            {weather.asOf ? `, ${weather.asOf}` : null}
          </span>
        ) : null}
      </div>
      <Lockup reading={time} day={null} size="l" />
    </div>
  );
}

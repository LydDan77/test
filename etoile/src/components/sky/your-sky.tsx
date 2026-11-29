import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "@/components/brand/mark";
import { Standalone } from "@/components/shell/chrome";
import { cx } from "@/components/ui/cx";
import { PRESETS, type ConstellationStar } from "@/lib/constellation";
import { SKY_MEASURES, SKY_PRESETS, horizonFromLand, placeOptions, type SkyPlace } from "@/lib/sky";
import { Constellation } from "./constellation";
import { ConstellationFigure } from "./constellation-figure";
import { Sky } from "./sky";
import { SkyStill } from "./sky-still";
import "./sky.css";

// Your sky: every finished trip, kept (DESIGN.md section 7, "Your sky").
//
//   <YourSky>       the screen: the newest kept figure, large, with its names; the one button; every earlier trip
//   <YourSkyEmpty>  before the first trip is over: what will be kept here, and when
//   <YourSkyStrip>  on Home and on Trips: the six most recent kept figures in one row, as one link
//
// It is the sky over home at deep night, with home's own horizon, as tall as it needs to be.
// It is always clear and has no moon. Gold and lines are allowed here, as on a plate.
//
// On a phone it is one column. On a computer (from 960 wide) the sky is painted across the
// whole window, horizon and all: the newest figure and its words keep a 560 column in the
// middle, and the earlier trips run three to a row (four from 1340), every other one a little
// lower, so they read as a sky and not a table.
//
// What is kept: a plan that had a guest list is kept as its people, one star for everyone who
// came (planPeopleStars); a trip of her own is kept as its things. Nothing is ever kept hollow:
// only lit stars are drawn. A get-together's caption may count its people ("Nine of us"); a
// trip of her own never counts or names anybody.

// On a computer the sky fills the window. Its land and stars are drawn in proportion to the
// box, so over a whole window they are asked to be smaller and fewer: the far shore stays a
// far shore, and the kept figures stay the brightest things in it.
const WINDOW_WIDE = { minWidth: 700, options: { unit: 0.24, field: 0.14 } } as const;

export type KeptTrip = {
  /** Stable for the plan. */
  id: string;
  /** Where pressing it goes: the trip, opened again. */
  href: Route;
  /** "Duluth, July Fourth": in the moment face, italic. */
  name: string;
  /** "July 2026" */
  when: string;
  /** "Six of us": only for a get-together. */
  who?: string;
  /** The year it belongs to: past twelve trips, the year stands above each year's first row. */
  year?: number;
  seed: number;
  stars: readonly ConstellationStar[];
};

export type YourSkyProps = {
  /** Home, as a sky is drawn for it: skyPlace(user.home). */
  home: SkyPlace;
  /** The round glass buttons of the bar: back, and share. */
  back?: ReactNode;
  share?: ReactNode;
  /** On the morning after a trip: "Welcome home, Lydia." */
  kicker?: string;
  /** "Christmas is in your sky." on that morning; otherwise "Your sky". */
  title?: string;
  /** The newest kept trip, drawn large with its names. */
  newest?: {
    /** "Hartley Family Christmas" */
    name: string;
    /** "Orlando, Florida · Dec 19–27, 2026" */
    where: string;
    /** One line: who ("Nine of us."), and one true thing from that sky. Use <MoonDot /> between them. */
    facts?: ReactNode;
    seed: number;
    stars: readonly ConstellationStar[];
    /** What the figure is, for a screen reader: "The constellation of Hartley Family Christmas, kept". */
    subject?: string;
  };
  /** The one button, and the one sentence under it: "Send it to the family". Offered for get-togethers. */
  send?: ReactNode;
  sendNote?: ReactNode;
  /** "That makes seven." */
  earlierTitle?: string;
  earlierLead?: ReactNode;
  /** Every earlier trip, newest first. */
  earlier?: readonly KeptTrip[];
  /** The closing sentence, standing on the ground at the very bottom. */
  closing?: string;
  className?: string;
};

/**
 * The Your sky screen. It is a whole screen: it renders its own <main>, asks the tabs to step
 * aside and paints the whole window night, so use it as the page itself and do not wrap it in
 * <Page> or <StandaloneScreen>.
 * The horizon starts under the last caption, wherever that is: the page ends with a 292px foot.
 */
export function YourSky({
  home,
  back,
  share,
  kicker,
  title = "Your sky",
  newest,
  send,
  sendNote,
  earlierTitle,
  earlierLead = "Every trip you finish is kept here for good. Tap one to open it again.",
  earlier = [],
  closing = "The sky over home. It grows with every trip.",
  className,
}: YourSkyProps) {
  const withYears = earlier.length + (newest ? 1 : 0) > 12 && earlier.some((trip) => trip.year != null);
  // In two columns, newest first, reading left to right; the right-hand column sits 40px lower.
  // With years shown, each year starts a new row.
  type Cell = { kind: "year"; year: number } | { kind: "trip"; trip: KeptTrip; low: boolean };
  const cells: Cell[] = [];
  let column = 0;
  let year: number | undefined;
  for (const trip of earlier) {
    if (withYears && trip.year != null && trip.year !== year) {
      year = trip.year;
      cells.push({ kind: "year", year });
      column = 0;
    }
    cells.push({ kind: "trip", trip, low: column % 2 === 1 });
    column++;
  }
  // The height the page will have, near enough for the picture drawn before it is measured.
  const rows = Math.ceil(earlier.length / 2);
  const guess = 64 + 100 + (newest ? 272 + 120 : 0) + (send ? 140 : 0) + (earlier.length ? 150 + rows * 196 + 40 : 0) + 292;

  return (
    <main className={cx("sk-yoursky", className)}>
      {/* a whole screen: the tabs step aside, and the page behind the column is night too */}
      <Standalone night />
      <Sky
        width={390}
        height={guess}
        measure={{ land: SKY_MEASURES.yourSkyLand }}
        options={{ ...placeOptions(home), ...SKY_PRESETS.yourSky, horizon: horizonFromLand(guess, SKY_MEASURES.yourSkyLand, SKY_PRESETS.yourSky.lift) }}
        wide={WINDOW_WIDE}
      />
      <header className="sk-yoursky-bar">
        {back ?? <span className="sk-round-gap" />}
        <span className="sk-yoursky-title">Your sky</span>
        {share ?? <span className="sk-round-gap" />}
      </header>

      <section className="sk-yoursky-hello">
        {kicker ? <p className="sk-yoursky-kicker">{kicker}</p> : null}
        <h1>{title}</h1>
      </section>

      {newest ? (
        <figure className="sk-keepsake">
          <Constellation className="sk-keepsake-stars" seed={newest.seed} stars={newest.stars} {...PRESETS.kept} subject={newest.subject ?? `The constellation of ${newest.name}, kept`} draw />
          <figcaption>
            <span className="sk-keepsake-name">{newest.name}</span>
            <span className="sk-keepsake-where">{newest.where}</span>
            {newest.facts ? <span className="sk-keepsake-facts">{newest.facts}</span> : null}
          </figcaption>
        </figure>
      ) : null}

      {send ? (
        <section className="sk-yoursky-send" aria-label="Send it">
          {send}
          {sendNote ? <p>{sendNote}</p> : null}
        </section>
      ) : null}

      {earlier.length > 0 ? (
        <section className="sk-earlier" aria-labelledby="sk-earlier-title">
          <h2 id="sk-earlier-title">
            {earlierTitle ?? "Earlier trips"}
          </h2>
          {earlierLead ? <p>{earlierLead}</p> : null}
          <div className="sk-pasts">
            {cells.map((cell) =>
              cell.kind === "year" ? (
                <p key={`year-${cell.year}`} className="sk-past-year">
                  {cell.year}
                </p>
              ) : (
                <Link key={cell.trip.id} className="sk-past" data-low={cell.low ? "" : undefined} href={cell.trip.href}>
                  <ConstellationFigure className="sk-past-stars" seed={cell.trip.seed} stars={cell.trip.stars} {...PRESETS.past} />
                  <span className="sk-past-name">{cell.trip.name}</span>
                  <span className="sk-past-when">
                    {cell.trip.when}
                    {cell.trip.who ? ` · ${cell.trip.who}` : ""}
                  </span>
                </Link>
              ),
            )}
          </div>
        </section>
      ) : null}

      <footer className="sk-yoursky-foot">
        <p>
          <Mark size="s" onNight />
          <span>{closing}</span>
        </p>
      </footer>
    </main>
  );
}

export type YourSkyEmptyProps = {
  home: SkyPlace;
  back?: ReactNode;
  /** "The sky over home." */
  kicker?: string;
  /** "Nothing here yet. It’s waiting.": each sentence stands on a line of its own. */
  title?: string;
  /** "When a trip is over, its constellation is kept here for good. Your first one is Christmas, 23 days away." */
  children?: ReactNode;
  /** One button to that trip: "Open the Christmas trip". */
  action?: ReactNode;
  className?: string;
};

/**
 * Your sky before the first trip is over: what will be kept here, when the first one arrives,
 * and one button to that trip. A whole screen, like <YourSky>.
 */
export function YourSkyEmpty({ home, back, kicker = "The sky over home.", title = "Nothing here yet. It’s waiting.", children, action, className }: YourSkyEmptyProps) {
  return (
    <main className={cx("sk-yoursky is-empty", className)}>
      <Standalone night />
      <Sky width={390} height={844} options={{ ...placeOptions(home), ...SKY_PRESETS.yourSkyEmpty }} wide={WINDOW_WIDE} />
      <header className="sk-yoursky-bar">
        {back ?? <span className="sk-round-gap" />}
        <span className="sk-yoursky-title">Your sky</span>
        <span className="sk-round-gap" />
      </header>
      <section className="sk-yoursky-hello">
        <p className="sk-yoursky-kicker">{kicker}</p>
        <h1>
          {/* a sentence to a line: left to itself the headline broke as "Nothing here / yet. It’s waiting." */}
          {title.split(/(?<=[.!?])\s+/).map((sentence, index) => (
            <span key={index} className="sk-line">
              {`${sentence} `}
            </span>
          ))}
        </h1>
        <p className="sk-yoursky-lead">{children ?? "When a trip is over, its constellation is kept here for good."}</p>
        {action}
      </section>
    </main>
  );
}

export type YourSkyStripProps = {
  /** The Your sky screen: the whole strip is one link. */
  href: Route;
  home: SkyPlace;
  /** The kept figures, newest first. The newest six are shown, however many there are. */
  trips: readonly Pick<KeptTrip, "id" | "seed" | "stars">[];
  /** One sentence that gives the total: <><b>Six trips so far.</b> Every trip you finish is kept here. Christmas will be the seventh.</> */
  children: ReactNode;
  /** On a wide screen the strip is a little taller and its figures larger. */
  roomy?: boolean;
  className?: string;
};

/**
 * The Your sky strip, on Home and on Trips: the six most recent kept figures in one row (every
 * other one a little lower), then one sentence. One link to Your sky. Drawn on the server.
 */
export function YourSkyStrip({ href, home, trips, children, roomy = false, className }: YourSkyStripProps) {
  return (
    <Link className={cx("sk-plate sk-strip", className)} data-roomy={roomy ? "" : undefined} href={href}>
      <SkyStill width={358} height={176} labelled={false} options={{ ...placeOptions(home), ...SKY_PRESETS.skyStrip }} />
      <span className="sk-strip-figs" aria-hidden="true">
        {trips.slice(0, 6).map((trip) => (
          <ConstellationFigure key={trip.id} seed={trip.seed} stars={trip.stars} {...PRESETS.strip} />
        ))}
      </span>
      <span className="sk-strip-words">{children}</span>
    </Link>
  );
}

import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Mark, MarkLit } from "@/components/brand/mark";
import { cx } from "@/components/ui/cx";
import { Time } from "@/components/ui/time";
import { BRAND } from "@/lib/brand";
import { PRESETS, afterCardLines, allLit, type ConstellationStar } from "@/lib/constellation";
import { PLATE_SUN_BELOW, SKY_MEASURES, SKY_PRESETS, coverSettings, horizonFromLand, placeOptions, type SkyPlace, type SkyWeather } from "@/lib/sky";
import type { ClockOptions, InstantInput } from "@/lib/time";
import { ChangingTag } from "./changing-tag";
import { Constellation } from "./constellation";
import { ConstellationFigure } from "./constellation-figure";
import { Sky } from "./sky";
import { SkyStill } from "./sky-still";
import "./sky.css";

// Plates: pieces of night that carry a constellation (DESIGN.md sections 1, 7 and 8).
//
//   <HomePlate>        Home's night card: the next trip, the tag on the star that needs her, and the one button
//   <TripCover>        a trip's cover: its name, the figure with the names of what is left, the countdown
//   <InvitationPlate>  the family's page: people as named stars, "You", the two reply buttons
//   <AfterCard>        in a flow: what doing this will change, as the trip's own small picture
//   <LeavePlate>       travel day: "Leave home by", on the trip's plate, with the figure all lit
//   <FirstRunPlate>    before any plan exists: the brand's own constellation
//   <FigurePlate>      a plan's figure with its names, only to look at (the landing page)
//   <PlanThumbnail>    a plan's small picture, 92px, or 112 by 152 for the family's page
//   <KeepsakeCard>     the picture "Send it to the family" sends
//   <PlacePicture>     the place by day (a stay)
//   <SmallSky>         44px, behind an icon: it leads a note about a place
//
// A plate's sky is always the same moment: the first night you will have there, just after
// sunset, always clear, with no moon (the keepsake shows the real moon of the big night).
// Work the moment out once, on the server:
//
//   const place = skyPlace(plan.destination, { date: plan.startDate });
//   const night = firstNightAt(place, plan.startDate, now);
//   const { stars } = planThingStars({ seed, readiness, tools });
//
// Sky for looking, paper for doing: a plate never carries a list or a form. What may be
// pressed on one is the white main button, one glass button beside it, round glass buttons in
// a cover's corners, the gold tag, a named hollow star, and the picture as one link. Those
// buttons come from src/components/ui and are passed in; the stars and the tag are drawn here.

type PlateSky = {
  /** The place, as a sky is drawn for it: skyPlace(plan.destination, …). */
  place: SkyPlace;
  /** The moment the sky is drawn for: firstNightAt(place, plan.startDate, now). */
  night: InstantInput;
};
type PlateFigure = {
  /** The plan's own number: seedFromId(plan.id). */
  seed: number;
  /** In slot order: from planThingStars() or planPeopleStars(). */
  stars: readonly ConstellationStar[];
};

const iso = (at: InstantInput) => new Date(at instanceof Date ? at.getTime() : at).toISOString();
const everyStarLit = (stars: readonly ConstellationStar[]) => stars.length > 0 && stars.every((star) => star.state === "lit" || star.state === "gone");

/* ================================================================== Home */

export type HomePlateProps = PlateSky &
  PlateFigure & {
    /** The trip's own screen: the name block and the figure each link to it. */
    href: Route;
    /** "Hartley Family Christmas", in the moment face. It wraps. */
    name: string;
    /** "Orlando, Florida · Dec 19–27" */
    where: string;
    /** "9 people · 23 days to go" */
    meta?: string;
    /** "3 things left": a glass tag. When it changes while the page is open, the new words rise into place. */
    left?: string;
    /** The quiet line under the figure: "Each thing you book lights a star.", later "Seven stars lit. Three to go." See starCaption(). */
    caption?: string;
    /** What the figure is, for a screen reader: "Your Christmas trip as a constellation". */
    subject?: string;
    /** The one white main button: <Button kind="light" size="main" href={…} icon={Car} iconEnd={ArrowRight}>Find a minivan</Button>. */
    action?: ReactNode;
    /** Home on a wide screen (from 960): a larger name, the figure takes the room and names what is left. */
    roomy?: boolean;
    /** The plan's things are still on their way: every star is a faint point (pendingStars(seed, n)). */
    pending?: boolean;
    /** The id of a star lit just before this screen opened: it blooms when the plate is seen (see <Constellation fresh>). */
    fresh?: string | null;
    /** The id of the name, for the section that holds the plate. */
    headingId?: string;
    className?: string;
  };

/**
 * Home's plate: the next trip. Its name, place and dates; "3 things left"; the figure, with the
 * gold tag on the one star that needs her; and the one white button.
 */
export function HomePlate({ place, night, seed, stars, href, name, where, meta, left, caption, subject, action, roomy = false, pending = false, fresh, headingId, className }: HomePlateProps) {
  return (
    <section className={cx("sk-plate sk-hero", className)} data-roomy={roomy ? "" : undefined} aria-labelledby={headingId}>
      <Sky width={358} height={343} options={{ ...placeOptions(place), ...SKY_PRESETS.plate, at: iso(night) }} />
      <Link className="sk-plate-top" href={href}>
        <span id={headingId} className="sk-plate-name" role="heading" aria-level={2}>
          {name}
        </span>
        <span className="sk-plate-row">
          <span className="sk-plate-words">
            <span className="sk-plate-where">{where}</span>
            {meta ? <span className="sk-plate-meta">{meta}</span> : null}
          </span>
          {left ? <ChangingTag>{left}</ChangingTag> : null}
        </span>
      </Link>
      <Constellation
        className="sk-hero-stars"
        seed={seed}
        stars={stars}
        {...PRESETS.home}
        caption={caption}
        subject={subject ?? `${name} as a constellation`}
        href={href}
        hrefLabel={`Open ${name}`}
        pending={pending}
        fresh={fresh}
        draw
      />
      {action ? <div className="sk-hero-action">{action}</div> : null}
    </section>
  );
}

/* ================================================================== a trip's cover */

export type TripCoverProps = PlateSky &
  PlateFigure & {
    /** The trip's name, in the moment face at 32px. It wraps; the picture takes whatever room it leaves. */
    name: string;
    /** "Orlando, Florida · Dec 19–27" (a work trip may add "· 14 attendees"). */
    where: string;
    /** The countdown that stands on the land: { figure: "23", words: "days to go" }. */
    count?: { figure: string | number; words: string };
    /** The round glass buttons in the top corners: back, and share. <RoundButton> from src/components/ui. */
    back?: ReactNode;
    share?: ReactNode;
    /** What the figure is, for a screen reader: "The trip as a constellation". */
    subject?: string;
    /** Beside the rail on a wide screen the cover has rounded top corners. */
    rounded?: boolean;
    /**
     * The id of a star lit just before this screen opened (she has come back from booking the
     * car: "car"). The figure stands complete and that star blooms when the cover is seen.
     *
     *   <TripCover … stars={view.figure.stars} fresh={lit} />     // lit: from the address, ?lit=car
     */
    fresh?: string | null;
    className?: string;
  };

/**
 * A trip's cover: back and share, the name, place and dates, the figure, the countdown. A flow
 * from top to bottom; nothing is placed by a fixed offset. The horizon sits 8px above the
 * countdown however tall the cover grows (26px where a skyline needs the room).
 *
 * On the figure, the hollow stars carry their names and can be pressed, as can the gold tag.
 * When every star is lit there is nothing to name and nothing to press.
 */
export function TripCover({ place, night, seed, stars, name, where, count, back, share, subject = "The trip as a constellation", rounded = false, fresh, className }: TripCoverProps) {
  const { landPad, ...sky } = coverSettings(place.kind);
  const done = everyStarLit(stars);
  return (
    <header className={cx("sk-cover", className)} data-rounded={rounded ? "" : undefined}>
      <Sky
        width={390}
        height={468}
        measure={{ landFor: ".sk-cover-count", landPad }}
        // until the countdown has been measured: it is 74px tall at the usual text size
        options={{ ...placeOptions(place), ...sky, at: iso(night), horizon: horizonFromLand(468, 74 + landPad, sky.lift) }}
      />
      <div className="sk-cover-bar">
        {back ?? <span />}
        {share ?? <span />}
      </div>
      <h1 className="sk-cover-name">{name}</h1>
      <p className="sk-cover-where">{where}</p>
      <Constellation className="sk-cover-stars" seed={seed} stars={stars} {...(done ? PRESETS.coverDone : PRESETS.cover)} subject={subject} fresh={fresh} draw />
      <p className="sk-cover-count">
        {count ? (
          <>
            <b>{count.figure}</b> {count.words}
          </>
        ) : (
          // the land still needs something to stand under
          <b aria-hidden="true">
            {" "}
          </b>
        )}
      </p>
    </header>
  );
}

/* ================================================================== an invitation */

export type InvitationPlateProps = PlateSky &
  PlateFigure & {
    /** "Tom, you're invited": the brand mark stands before it. */
    greeting: string;
    /** The one small link a sky may carry in a corner: <CornerLink href={…}>Not Tom?</CornerLink>. */
    corner?: ReactNode;
    /** The title, in the moment face at 40px. */
    title: string;
    /** "Dec 19–27 · Orlando, Florida" */
    when: string;
    /** The two reply buttons: the white one and one glass one beside it (<ButtonPair> from src/components/ui). */
    reply?: ReactNode;
    /**
     * The note under the buttons, two lines before a reply and two lines after, so the picture
     * under it never moves: <><b>7 of 9 are coming so far.</b><br />Say yes and your star comes on.</>
     * It is announced when it changes.
     */
    note?: ReactNode;
    /** A true thing from that night's sky, standing on the ground: "There'll be a full moon on Christmas Eve." */
    moonLine?: ReactNode;
    /** The small icon before it (a moon). */
    moonIcon?: ReactNode;
    /** What the figure is, for a screen reader: "Who's coming, as a constellation". */
    subject?: string;
    className?: string;
  };

/**
 * The top of the family's page, as a guest sees it: the greeting, the title, the dates, the two
 * reply buttons, the note, and the plan's figure read by person, with the guest's own star
 * ringed and tagged "You" until they say yes. Then the house on its ground, with the moon line
 * under it. Nothing in a guest's picture can be pressed: only the reply buttons reply.
 *
 * The sky is the evening of the main event; give `place` a house and lights for a get-together:
 * skyPlace(destination, { gathering: true, house: 1.3, houseX: 0.42 }).
 */
export function InvitationPlate({ place, night, seed, stars, greeting, corner, title, when, reply, note, moonLine, moonIcon, subject = "Who's coming, as a constellation", className }: InvitationPlateProps) {
  // until the moon line has been measured: it is 65px tall at the usual text size
  const lift = 65 + SKY_MEASURES.invitationLiftPad;
  return (
    <header className={cx("sk-invite", className)}>
      <Sky
        width={390}
        height={664}
        measure={{ liftFor: ".sk-invite-moon", liftPad: SKY_MEASURES.invitationLiftPad, landAbove: SKY_MEASURES.invitationLandAbove }}
        options={{ ...placeOptions(place), ...SKY_PRESETS.invitation, at: iso(night), lift, horizon: horizonFromLand(664, lift + SKY_MEASURES.invitationLandAbove, lift) }}
      />
      <div className="sk-invite-top">
        <p className="sk-invite-kicker">
          <Mark size="s" onNight />
          {greeting}
        </p>
        {corner ? <span className="sk-invite-corner">{corner}</span> : null}
      </div>
      <h1 className="sk-invite-title">{title}</h1>
      <p className="sk-invite-when">{when}</p>
      {reply ? <div className="sk-invite-reply">{reply}</div> : null}
      <p className="sk-invite-note" aria-live="polite">
        {note}
      </p>
      {/* in a larger box (beside the words on a computer, finding D5) the figure is drawn larger, as on <FigurePlate> */}
      <Constellation className="sk-invite-stars" seed={seed} stars={stars} {...PRESETS.invitation} wide={FIGURE_WIDE} subject={subject} yours="Yours" draw />
      <p className="sk-invite-moon">
        {moonLine ? (
          <>
            {moonIcon}
            <span>{moonLine}</span>
          </>
        ) : (
          <span aria-hidden="true">{" "}</span>
        )}
      </p>
    </header>
  );
}

/** The one small underlined link a sky may carry in a corner: "Not Tom?" (DESIGN.md section 1, rule 4). */
export function CornerLink({ href, children, className }: { href: Route; children: ReactNode; className?: string }) {
  return (
    <Link className={cx("sk-corner-link", className)} href={href}>
      {children}
    </Link>
  );
}

/* ================================================================== a flow's after-card */

export type AfterCardProps = PlateSky &
  PlateFigure & {
    /** The trip: the whole card is one link to it. */
    href: Route;
    /**
     * The tool this step belongs to, as its tile names it: "Car", "Flights", "Who’s coming".
     * With it the card says its one fixed line, and nothing else is needed:
     *
     *   before the act   "This lights the car’s star."         ("…the star for Flights.")
     *   after it         "The car’s star is lit."              (with `fresh`)
     *
     * The words are afterCardLines() of src/lib/constellation, so every tool says it one way.
     */
    tool?: string;
    /** Instead of `tool`, when its name does not read well: whose star, as said before "star" ("your page’s"). */
    whose?: string;
    /**
     * The id of the star she has just lit (the thing she booked on the step before). The card
     * says "The car’s star is lit." and that star blooms as the screen arrives. The count is
     * said now, when it is known, as the card's second line: <AfterCard … fresh="car">8 things left.</AfterCard>
     */
    fresh?: string | null;
    /** The card's bold line, when it is not one of the two fixed ones. */
    title?: string;
    /** For a screen reader, when the card's own words are not enough. Left out, the link is named by its words. */
    label?: string;
    /**
     * The quieter second line. Before the act there is none: the card makes no promise about
     * how many things will be left (booking a flight can add a ride to arrange). After it:
     * "8 things left."
     */
    children?: ReactNode;
    className?: string;
  };

/**
 * The after-card's one fixed line: "This lights the car’s star." before the act and "The car’s
 * star is lit." after it. Give the tool's name (`tool`) or, for a name that does not read
 * well, whose star it is (`whose`: "your page’s").
 */
export function afterCardLine({ tool, whose }: { tool?: string; whose?: string }, lit: boolean): string | undefined {
  const before = whose?.trim() ? `This lights ${whose.trim()} star.` : tool?.trim() ? afterCardLines(tool, 0).title : undefined;
  if (!before) return undefined;
  const rest = before.replace(/^This lights /, "").replace(/\.$/, "");
  const line = lit ? `${rest.charAt(0).toUpperCase()}${rest.slice(1)} is lit.` : before;
  // the app writes its apostrophes curly
  return line.replace(/(\w)'(\w)/g, "$1’$2");
}

/**
 * What this step will change, as the trip's own small constellation: "This lights the car’s
 * star." It stands directly under the question of the one step where she is about to act (the
 * search, "Send the page", "Share"), and it is the only star on the screen. It does not stand
 * on a list she opens every day, and it never explains the rule in a paragraph.
 *
 *   <AfterCard place={place} night={night} seed={seed} stars={view.figure.stars} href={hub} tool="Car" />
 *
 * After the act the same card shows it done: the star blooms, and the count is said.
 *
 *   <AfterCard place={place} night={night} seed={seed} stars={view.figure.stars} href={hub} tool="Car" fresh="car">
 *     8 things left.
 *   </AfterCard>
 */
export function AfterCard({ place, night, seed, stars, href, tool, whose, fresh = null, label, title, children, className }: AfterCardProps) {
  const line = title ?? afterCardLine({ tool, whose }, Boolean(fresh));
  return (
    <Link className={cx("sk-plate sk-after", className)} href={href} aria-label={label}>
      <SkyStill width={358} height={104} labelled={false} options={{ ...placeOptions(place), ...SKY_PRESETS.after, at: iso(night) }} />
      <ConstellationFigure className="sk-after-stars" seed={seed} stars={stars} {...PRESETS.after} fresh={fresh} />
      <span className="sk-after-words">
        {line ? <b>{line}</b> : null} {children}
      </span>
    </Link>
  );
}

/* ================================================================== travel day */

export type LeavePlateProps = PlateSky &
  PlateFigure & {
    /** The words over the time. */
    label?: string;
    /** The plan's one time: when to leave home, and the zone of home. */
    at: InstantInput;
    tz: string;
    /** The signed-in person's time settings. */
    user?: { timeStyle: NonNullable<ClockOptions["style"]>; militaryStyle: NonNullable<ClockOptions["militaryStyle"]>; show24hEverywhere: boolean } | null;
    /** "1 hr 18 min from now": glass, because it cannot be pressed. */
    fromNow?: string;
    /** "Snow on the roads, so we added 15 minutes." */
    reason?: ReactNode;
    /** The one white main button: "Tell everyone: 9:30". */
    action?: ReactNode;
    headingId?: string;
    className?: string;
  };

/**
 * "Leave home by", on the trip's plate: the label, the plan's one time as a fixed lockup (it
 * does not tick, and its colon does not blink), the plan's figure with every star lit, how long
 * from now, the reason, and the white button. The figure drops under the time when the text is
 * large. This is the only time that ever stands on a plate.
 */
export function LeavePlate({ place, night, seed, stars, label = "Leave home by", at, tz, user, fromNow, reason, action, headingId, className }: LeavePlateProps) {
  return (
    <section className={cx("sk-plate sk-hero", className)} aria-labelledby={headingId}>
      <Sky width={358} height={272} options={{ ...placeOptions(place), ...SKY_PRESETS.plate, at: iso(night) }} />
      <div className="sk-leave-top">
        <div>
          <h2 id={headingId} className="sk-leave-label">
            {label}
          </h2>
          <Time at={at} tz={tz} user={user} variant="lockup" size="l" onSky />
        </div>
        <ConstellationFigure className="sk-leave-stars" seed={seed} stars={allLit(stars)} {...PRESETS.leave} label="Every star of this trip is lit." />
      </div>
      <p className="sk-leave-why">
        {fromNow ? <span className="sk-fromnow">{fromNow}</span> : null}
        {reason ? <span>{reason}</span> : null}
      </p>
      {action}
    </section>
  );
}

/* ================================================================== first run */

export type FirstRunPlateProps = {
  /**
   * Home, as a sky is drawn for it, and this evening there: skyPlace(user.home) and
   * firstNightAt(place, null, now). Left out (the landing page, where nobody is home yet), the
   * plate is the same upper sky just after sunset, over nowhere in particular.
   */
  place?: SkyPlace;
  night?: InstantInput;
  /** "Every plan starts as a few stars." */
  title?: string;
  /** "Each thing you book lights one." */
  children?: ReactNode;
  /** With room around it (beside the words on the landing page): taller, with a larger mark, from 960. */
  roomy?: boolean;
  /** What the section is, for a screen reader. */
  label?: string;
  className?: string;
};

/**
 * The first plate: the brand's own constellation, drawn large and lit (one north star and
 * three small ones, joined: the first constellation), and one line that says what a star is.
 * It is what a person sees before they have a constellation of their own: on Home on their
 * first day, and on the landing page. The two are the same picture on purpose.
 */
export function FirstRunPlate({ place, night, title = "Every plan starts as a few stars.", children = "Each thing you book lights one.", roomy = false, label = "Your first constellation", className }: FirstRunPlateProps) {
  // A plate's upper sky has no horizon, so the place only gives it its colour. With no place:
  // the sun 8.6 degrees down, as on every plate.
  const options = place && night != null ? { ...placeOptions(place), ...SKY_PRESETS.plate, at: iso(night) } : { ...SKY_PRESETS.plate, alt: -PLATE_SUN_BELOW, seed: 5, name: "the evening" };
  return (
    <section className={cx("sk-plate sk-hero sk-empty", className)} data-roomy={roomy ? "" : undefined} aria-label={label}>
      <Sky width={358} height={226} options={options} />
      {/* sized here with utilities: MarkLit sets its own size with utilities, which a rule in sky.css cannot outweigh */}
      <MarkLit className={cx("sk-mark-big", roomy && "rail:h-[264px] rail:w-[330px]")} />
      <p className="sk-empty-words">
        <b>{title}</b> {children}
      </p>
    </section>
  );
}

/* ================================================================== a figure to look at */

const FIGURE_WIDE = { minWidth: 440, options: { labelSize: 15, pad: [36, 92, 36, 92], size: 1.5, line: 1.25, maxLine: 132 } } as const;

export type FigurePlateProps = PlateFigure & {
  /** The place and the moment, as on any plate. Left out: the same upper sky just after sunset, over nowhere in particular. */
  place?: SkyPlace;
  night?: InstantInput;
  /** The plate's bold line: "Every yes lights a star." */
  title: string;
  /** One quieter line after it. */
  children?: ReactNode;
  /** What the figure is, for a screen reader: "A family get-together as a constellation". */
  subject: string;
  /** With room around it (beside the words on the landing page): taller, from 960. */
  roomy?: boolean;
  /** What the section is, for a screen reader. */
  label?: string;
  className?: string;
};

/**
 * A plate that only shows: a plan's figure with every name beside its star, gold lines between
 * the lit ones, and one line of words under it. Nothing on it can be pressed. It is how the
 * idea is shown to someone who has no plan yet (the landing page): a real figure with real
 * names, never a lone sparkle.
 *
 *   <FigurePlate seed={26} stars={sampleGuests} subject="A family get-together as a constellation" title="Every yes lights a star." />
 */
export function FigurePlate({ place, night, seed, stars, title, children, subject, roomy = false, label = "What a plan looks like", className }: FigurePlateProps) {
  const options = place && night != null ? { ...placeOptions(place), ...SKY_PRESETS.plate, at: iso(night) } : { ...SKY_PRESETS.plate, alt: -PLATE_SUN_BELOW, seed: 5, name: "the evening" };
  return (
    <section className={cx("sk-plate sk-hero sk-empty sk-figure", className)} data-roomy={roomy ? "" : undefined} aria-label={label}>
      <Sky width={358} height={290} options={options} />
      {/* in a larger box (beside the words, from 960) the figure is drawn larger, with longer lines */}
      <Constellation className="sk-figure-stars" seed={seed} stars={stars} {...PRESETS.invitation} wide={FIGURE_WIDE} subject={subject} draw />
      <p className="sk-empty-words">
        <b>{title}</b> {children}
      </p>
    </section>
  );
}

/* ================================================================== small pictures */

export type PlanThumbnailProps = PlateSky &
  PlateFigure & {
    /** `plan`: 92px, another plan's figure (its things). `page`: 112 by 152, the family's page (its people). */
    size?: "plan" | "page";
    /** On a wide screen the page thumbnail is a little larger. */
    roomy?: boolean;
    /** What it is, for a screen reader. Left out, the picture is decoration: the name beside it says what it is. */
    label?: string;
    /** The plan's things are still on their way: every star is a faint point (pendingStars(seed, n)). */
    pending?: boolean;
    className?: string;
  };

/** A plan's small picture: its figure on its own first night, with that place's horizon. No names. Drawn on the server. */
export function PlanThumbnail({ place, night, seed, stars, size = "plan", roomy = false, label, pending = false, className }: PlanThumbnailProps) {
  const page = size === "page";
  const box = page ? PRESETS.pageThumbnail : PRESETS.thumbnail;
  return (
    <span className={cx("sk-chip", page ? "sk-chip-page" : "sk-chip-xl", className)} data-roomy={roomy ? "" : undefined} role={label ? "img" : undefined} aria-label={label}>
      <SkyStill width={box.width} height={box.height} labelled={false} options={{ ...placeOptions(place), ...(page ? SKY_PRESETS.pageThumbnail : SKY_PRESETS.thumbnail), at: iso(night) }} />
      <ConstellationFigure seed={seed} stars={stars} {...box} pending={pending} />
    </span>
  );
}

export type PlacePictureProps = {
  place: SkyPlace;
  /** Solar noon on the first full day: placePictureAt(place, plan.startDate, now). */
  noon: InstantInput;
  className?: string;
};

/**
 * A place picture: the place by day. Always clear: no clouds, no sun, no moon, no words on it.
 * Give `place` a house if the stay is one: skyPlace(stay, { house: 1.7, houseX: 0.4 }).
 */
export function PlacePicture({ place, noon, className }: PlacePictureProps) {
  return (
    <div className={cx("sk-place-pic", className)}>
      <Sky width={358} height={140} options={{ ...placeOptions(place), ...SKY_PRESETS.placePicture, at: iso(noon) }} />
    </div>
  );
}

export type SmallSkyProps = {
  place: SkyPlace;
  /** The moment the note is about. */
  at: InstantInput;
  /** Only when the note is about right now: the weather, shown as the grey of the sky. Nothing falls. */
  weather?: SkyWeather;
  /** The white icon that stands on it (22px). */
  children?: ReactNode;
  className?: string;
};

/**
 * A small sky (44px): that place's sky at the moment a note is about, behind an icon. It leads
 * a note about a place. No horizon, no sun, no moon, no stars to speak of: the colour of the sky.
 */
export function SmallSky({ place, at, weather, children, className }: SmallSkyProps) {
  return (
    <span className={cx("sk-lead", className)}>
      <SkyStill width={44} height={44} labelled={false} options={{ ...placeOptions(place), ...SKY_PRESETS.small, at: iso(at), ...(weather ? { weather } : {}) }} />
      {children}
    </span>
  );
}

/* ================================================================== the keepsake */

export type KeepsakeCardProps = PlateSky &
  PlateFigure & {
    /** The trip's name, in the moment face, italic. */
    name: string;
    /** "Orlando, Florida · Dec 19–27, 2026" */
    where: string;
    /** One line of facts: who ("Nine of us."), and one true thing from that sky. Use <MoonDot /> between them. */
    facts?: ReactNode;
    /** What the figure is, for a screen reader: "The Hartley family as a constellation". */
    subject?: string;
    className?: string;
  };

/**
 * The picture "Send it to the family" sends: 432 by 540 (1080 by 1350 at 2.5x). The brand, the
 * kept figure with every name, the trip's name, place and dates, and one line of facts, on
 * that place's sky on the evening of the main event, under that night's real moon.
 *
 * Only lit stars are drawn: what is kept is who came. It is a fixed size, drawn on the server.
 */
export function KeepsakeCard({ place, night, seed, stars, name, where, facts, subject, className }: KeepsakeCardProps) {
  return (
    <article className={cx("sk-plate sk-keepsake-card", className)}>
      <SkyStill width={432} height={540} options={{ ...placeOptions(place), ...SKY_PRESETS.keepsake, at: iso(night) }} />
      <p className="sk-keep-brand">
        <Mark size="s" onNight />
        <BrandName />
      </p>
      <ConstellationFigure className="sk-keep-stars" seed={seed} stars={stars} {...PRESETS.keepsake} label={subject ?? `${name}, kept`} />
      <div className="sk-keep-words">
        <h1 className="sk-keepsake-name">{name}</h1>
        <p className="sk-keepsake-where">{where}</p>
        {facts ? <p className="sk-keepsake-facts">{facts}</p> : null}
      </div>
    </article>
  );
}

function BrandName() {
  return <span className="sk-keep-brand-name">{BRAND.name}</span>;
}

/** The small moon between a keepsake's two facts: "Nine of us. ● A full moon on Christmas Eve." */
export function MoonDot() {
  return (
    <svg className="sk-moon" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="#F4F1E4" />
      <circle cx="5.6" cy="6" r="1.5" fill="#D9D5C4" />
      <circle cx="10" cy="10.4" r="1.9" fill="#D9D5C4" />
    </svg>
  );
}

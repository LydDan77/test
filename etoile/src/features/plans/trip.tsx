import { ArrowLeft, ArrowRight, Bell, CalendarDays, Copy, ListChecks, Settings2, Share, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PaperOverCover } from "@/components/shell/page";
import { TabTitle } from "@/components/shell/tab-title";
import { PlanThumbnail, SmallSky, TripCover } from "@/components/sky";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { tintAt } from "@/components/ui/avatar";
import { Button, MoreButton, RoundButton } from "@/components/ui/button";
import { ItemCard, PageCard } from "@/components/ui/card";
import { NoteIcon, noteIcon, noteIsAboutAPlace } from "@/components/ui/note-icons";
import { NoteRow, PeopleGrid, PersonCell, RowList, StopRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Loading, Skeleton, SkeletonCard, SkeletonRows, SkeletonTiles } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { Tiles, ToolTile } from "@/components/ui/tile";
import { Time } from "@/components/ui/time";
import { toolMeta } from "@/components/ui/tools";
import { loadPlanHeadsUp, type PlanHeadsUp } from "@/features/heads-up/queries";
import type { SessionUser } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { countWord, planPeopleStars, seedFromId, type ConstellationStar } from "@/lib/constellation";
import { pageAddress } from "@/lib/guest";
import type { BriefingItem } from "@/lib/intel/briefing-types";
import type { ThingLeft } from "@/lib/readiness";
import { firstNightAt, skyPlace, type SkyPlace } from "@/lib/sky";
import type { TimelineDay, TimelineEntry } from "@/lib/itinerary";
import { addDays, formatDate } from "@/lib/time";
import { BringBackButton, BringBackExampleButton, CopyPlanButton, MarkDoneButton, RemoveExampleButton } from "./plan-buttons";
import type { PlanView } from "./view-types";
import { coverCount, coverWhere, curly, leftSentence, pageName, replyMark, shownFirst, tileMark, tileWords, todaySentence, travelMark, type PersonMark } from "./words";

// A trip (DESIGN.md sections 7 and 10; drawn in 2-trip.png and 8-work-trip.png, and all done in
// states.png): the cover, then on paper over it what is left, all ten tools, who's coming, this
// trip's Heads up notes and its page.
//
//   <Page bar={false} bleed className={TRIP_PAGE}>
//     <Trip user={user} view={view} lit={lit} origin={origin} />     view = loadPlanView(…, { include: TRIP_PARTS })
//   </Page>
//
// What the paper opens with follows where the trip is in time:
//   coming up      "3 things left", each a sentence with its own button; the first one glows
//   under way      Today first, then tomorrow; what is still open is folded away, and nothing glows
//   over           it is in her sky; anything to wrap up is a plain white card
//   put away       one button to bring it back; no list of things to do, nothing glows
//
// From 1340 wide the paper is two columns (decision 7): what is left and the ten tools on the
// left; who's coming, Heads up, the page and the trip's settings in a 496px column on the right.
//
// Everything shown comes from the one plan view, so this screen agrees with every other about
// each count and date. Heads up is the only part that waits on outside sources: it loads by
// itself, inside its own <Suspense>, and never holds the rest.

/** The parts of the plan view this screen reads besides the hub's own. None of them touches a network. */
export const TRIP_PARTS = ["schedule", "people", "sharePage"] as const;
export type TripView = PlanView<(typeof TRIP_PARTS)[number]>;

const YOUR_SKY = "/you/sky" as Route;

/**
 * What the trip's page adds to <Page bar={false} bleed>: from 1340 wide the screen takes the
 * same wide column Home has (at most 1128), so the paper has room for its two columns.
 */
export const TRIP_PAGE = "wide:px-[max(48px,calc((100vw_-_264px_-_1128px)_/_2))]";

type Viewer = SessionUser;

export function Trip({
  user,
  view,
  lit = null,
  origin = `https://${BRAND.domain}`,
}: {
  user: Viewer;
  view: TripView;
  /** A star lit just before she came back here (`?lit=car`): it blooms on the cover, and its tile's gold edge fades. */
  lit?: string | null;
  /**
   * Where the app is really being reached (`await requestOrigin()`): the page's address is
   * printed from it (decision 14). Left out (the gallery), it is the public address.
   */
  origin?: string;
}) {
  const { plan, now } = view;
  const over = plan.status === "past";
  const away = plan.status === "archived";
  const underWay = plan.status === "in_progress";
  // Nothing glows on a trip that is under way, over or put away: gold is for the next thing to book.
  const quiet = over || away || underWay;
  const seed = seedFromId(plan.id);
  const place = skyPlace(plan.destination ?? user.home, { date: plan.startDate ?? undefined });
  const night = firstNightAt(place, plan.startDate, now);
  const stars = over ? keptStars(view, seed) : away ? stillStars(view) : coverStars(view, { tag: !underWay });
  const kept = over && stars.some((star) => star.state === "lit");
  // The page's own small picture is the guests' view: for a get-together, with the house and its lights.
  const guestPlace = plan.template === "family_event" ? skyPlace(plan.destination ?? user.home, { date: plan.startDate ?? undefined, gathering: true }) : place;
  // The example, once its days have come, was put away by itself: what comes back is a fresh one.
  const exampleOver = away && plan.isExample && view.data.plan.archivedAt === null;

  return (
    <>
      {/* the browser's tab is named after the trip: two trips in two tabs are not both "Trip" */}
      <TabTitle parts={[plan.title]} />
      <TripCover
        place={place}
        night={night}
        seed={seed}
        stars={stars}
        name={plan.title}
        where={coverWhere(plan, view.words)}
        count={coverCount(plan)}
        subject={`${plan.title} as a constellation`}
        back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Trips" href="/plans" />}
        share={<RoundButton kind="glass" icon={Share} label="Share this trip" href={`${plan.href}/page` as Route} />}
        fresh={quiet ? null : lit}
        rounded
      />
      <PaperOverCover className="wide:grid wide:grid-cols-[minmax(0,1fr)_496px] wide:items-start wide:gap-x-10">
        <div className="min-w-0">
          {plan.isExample ? (
            <p className="flex items-center gap-2.5 pt-3.5 text-15 text-ink-2">
              <Tag>Example</Tag>
              <span>A made-up plan, so you can look around.</span>
            </p>
          ) : null}

          {away ? (
            <Section gap="first" aria-labelledby="h-away">
              <SectionHead id="h-away" title={exampleOver ? "This example has had its day." : "This trip is put away."} big />
              <SectionSub>{exampleOver ? "Its dates have come, so it was put away. Bring it back and it starts again with new dates." : "It is off Trips and Home. Nothing in it was lost."}</SectionSub>
              {exampleOver ? <BringBackExampleButton kind="primary" size="main" /> : <BringBackButton planId={plan.id} kind="primary" size="main" />}
            </Section>
          ) : over ? (
            <Over view={view} kept={kept} everyLit={kept && stars.every((star) => star.state === "lit")} />
          ) : underWay ? (
            <Today view={view} user={user} />
          ) : (
            <Left view={view} user={user} />
          )}

          <Section aria-labelledby="h-tools">
            <SectionHead id="h-tools" title="Everything for this trip" />
            <Tiles>
              {view.tools.map((tool) => {
                // Once a trip is under way, over or put away, a tile says where its tool stands and nothing asks.
                const shown = quiet ? { ...tool, isNext: false } : tool;
                return (
                  <ToolTile
                    key={tool.tool}
                    href={tool.href as Route}
                    icon={toolMeta(tool.tool).icon}
                    name={curly(tool.label)}
                    status={tileMark(shown)}
                    words={tileWords(shown)}
                    fresh={!quiet && lit === tool.tool}
                  />
                );
              })}
            </Tiles>
          </Section>
        </div>

        <div className="min-w-0">
          <WhosComing view={view} over={over} />

          {over || away ? null : (
            <Suspense fallback={<HeadsUpLoading />}>
              <TripHeadsUp user={user} view={view} place={place} />
            </Suspense>
          )}

          <SharePage view={view} place={guestPlace} night={night} seed={seed} origin={origin} />

          <Section aria-labelledby="h-about">
            <h2 id="h-about" className="sr-only">
              About this trip
            </h2>
            <div className="flex flex-col gap-3">
              {over ? (
                <ItemCard
                  icon={Copy}
                  title="Doing it again next year?"
                  sub={`A copy starts with the same ${view.words.people}, to-dos and page, and no dates yet.`}
                  action={<CopyPlanButton planId={plan.id} />}
                />
              ) : null}
              <Button kind="soft" block icon={Settings2} href={`${plan.href}/settings` as Route}>
                Trip settings
              </Button>
              {plan.isExample ? <RemoveExampleButton title={plan.title} block /> : null}
            </div>
            <FinePrint className="text-center">
              {plan.isExample ? "Removing the example takes it off Trips and Home. You can bring it back from Trips." : "Change the name, the place or the dates, make a copy, or put it away."}
            </FinePrint>
          </Section>
        </div>
      </PaperOverCover>
    </>
  );
}

/* ---------- the stars on the cover ---------- */

/** How many hollow stars carry their name on a cover, besides the one with the gold tag. */
const COVER_NAMES = 6;

/**
 * The plan's figure as its cover shows it. Every star is there; what changes is which hollow
 * ones are named. A new plan has a dozen things left, and a dozen names crowd the picture and
 * each other, so the cover names the tools that come first in the list below it and leaves
 * the rest, and every to-do (whose name is a whole sentence), to that list: the picture
 * celebrates, the list does the work (DESIGN.md section 14, rule 8).
 */
function coverStars(view: TripView, options: { /** False once the trip is under way: nothing is ringed, nothing wears the gold tag. */ tag: boolean }): ConstellationStar[] {
  const order = new Map(view.thingsLeft.items.map((thing, index) => [thing.key, index]));
  const place = (key: string | undefined) => (key === undefined ? Number.MAX_SAFE_INTEGER : (order.get(key) ?? Number.MAX_SAFE_INTEGER));
  const named = new Set(
    view.figure.stars
      .filter((star) => star.state === "hollow" && star.tool !== "task")
      .sort((a, b) => place(a.thing?.key) - place(b.thing?.key))
      .slice(0, COVER_NAMES)
      .map((star) => star.id),
  );
  return view.figure.stars.map((star): ConstellationStar => {
    // During the stay the ringed star is a hollow one like the others: its thing is in the list below.
    if (star.state === "next" && !options.tag) return star.name && star.tool !== "task" ? { ...star, state: "hollow", name: curly(star.name) } : { id: star.id, state: "hollow", mag: star.mag };
    // The names are the tools' own, with the apostrophe the rest of the screen uses.
    if (star.state === "next" || named.has(star.id)) return star.name ? { ...star, name: curly(star.name) } : star;
    if (star.state === "hollow") return { id: star.id, state: "hollow", mag: star.mag };
    return star;
  });
}

/** A put-away trip's figure: every star where it stands, and nothing that asks. No tag, no names, nothing to press. */
function stillStars(view: TripView): ConstellationStar[] {
  return view.figure.stars.map(({ id, state, mag }) => ({ id, state: state === "next" ? ("hollow" as const) : state, mag }));
}

/* ---------- the stars of a trip that is over ---------- */

/**
 * What is kept: a get-together as its people, one star for everyone who came; a trip of her own
 * as its things. Nothing is kept hollow: a thing never finished, or someone who could not come,
 * leaves only its faint point, so the figure keeps its shape (DESIGN.md section 1).
 */
function keptStars(view: TripView, seed: number): ConstellationStar[] {
  const stars: readonly ConstellationStar[] = view.plan.template === "family_event" ? planPeopleStars({ seed, people: view.data.people }).stars : view.figure.stars;
  return stars.map((star) => (star.state === "lit" ? { id: star.id, state: "lit" as const, mag: star.mag } : { id: star.id, state: "gone" as const, mag: star.mag }));
}

/* ---------- what is left ---------- */

const TASK_ICON: LucideIcon = ListChecks;

function ThingCard({ view, thing, next }: { view: TripView; thing: ThingLeft; next: boolean }) {
  const tool = thing.kind === "task" ? null : view.tools.find((candidate) => candidate.tool === thing.kind);
  const icon = thing.kind === "task" ? TASK_ICON : toolMeta(thing.kind).icon;
  const kicker = thing.kind === "task" ? "To do" : curly(tool?.label ?? toolMeta(thing.kind).name);
  const kind = next ? "primary" : "soft";
  const leftAfter = view.thingsLeft.count - 1;
  return (
    <ItemCard
      as="li"
      next={next}
      icon={icon}
      kicker={kicker}
      title={curly(thing.sentence)}
      sub={thing.detail ? curly(thing.detail) : undefined}
      action={
        thing.target.tool === "hub" && thing.target.taskId ? (
          <MarkDoneButton planId={view.plan.id} taskId={thing.target.taskId} kind={kind} said={leftAfter === 0 ? "Done. Everything is set." : `Done. ${leftAfter} ${leftAfter === 1 ? "thing" : "things"} left.`}>
            {thing.actionLabel}
          </MarkDoneButton>
        ) : (
          <Button kind={kind} href={thing.target.href as Route} iconEnd={next ? ArrowRight : undefined}>
            {curly(thing.actionLabel)}
          </Button>
        )
      }
    />
  );
}

/**
 * The things left, as cards. What she can do now comes first; what is only waiting (an order
 * window that has not opened, rides that wait for flights) follows under its own quiet line,
 * so "Do these" is never said above something that cannot be done yet (finding D12).
 */
function Things({ view, things, quiet = false }: { view: TripView; things: readonly ThingLeft[]; /** Nothing glows: the trip is under way or over, and gold is for the next thing to book. */ quiet?: boolean }) {
  const nextKey = quiet ? null : (view.thingsLeft.next?.key ?? null);
  const now = things.filter((thing) => !thing.waiting);
  const waiting = things.filter((thing) => thing.waiting);
  const first = shownFirst(now.length);
  // A short list is shown whole. A long one opens with its first three; the rest are one press away.
  const foldWaiting = now.length > first;
  const cards = (list: readonly ThingLeft[]) => list.map((thing) => <ThingCard key={thing.key} view={view} thing={thing} next={thing.key === nextKey} />);
  const later =
    waiting.length > 0 ? (
      <>
        {now.length > 0 ? <SectionSub className="mt-5">{waiting.length === 1 ? "Nothing to do for this one yet:" : "Nothing to do for these yet:"}</SectionSub> : null}
        <ul className="flex flex-col gap-2.5">{cards(waiting)}</ul>
      </>
    ) : null;
  const hidden = now.length - first + (foldWaiting ? waiting.length : 0);
  return (
    <>
      {now.length > 0 ? <ul className="flex flex-col gap-2.5">{cards(now.slice(0, first))}</ul> : null}
      {foldWaiting ? (
        <MoreFold className="mt-2.5" more={`See the other ${hidden}`} fewer="Show fewer">
          <ul className="mt-2.5 flex flex-col gap-2.5">{cards(now.slice(first))}</ul>
          {later}
        </MoreFold>
      ) : (
        later
      )}
    </>
  );
}

/** Before a trip: "3 things left" and each as a plain sentence with its own button; or "Every star is lit." */
function Left({ view, user }: { view: TripView; user: Viewer }) {
  const { plan, thingsLeft } = view;
  // A plan without dates cannot say when to book anything: the first thing to settle is when it is.
  const dates =
    plan.status === "draft" ? (
      <ItemCard
        className="mb-2.5"
        icon={CalendarDays}
        kicker="Dates"
        title="When is it?"
        sub="Add the dates and we’ll work out what to book by when."
        action={<Button href={`${plan.href}/settings?change=dates` as Route}>Add the dates</Button>}
      />
    ) : null;
  if (thingsLeft.count === 0) {
    const up = view.schedule.comingUp[0] ?? null;
    return (
      <Section gap="first" aria-labelledby="h-left">
        <SectionHead id="h-left" title="Every star is lit." big live />
        <SectionSub>{leftSentence(plan, thingsLeft)}</SectionSub>
        {dates}
        {up ? (
          <ItemCard
            align="center"
            icon={CalendarDays}
            kicker="Next up"
            title={curly(up.title)}
            sub={
              up.start ? (
                <>
                  {formatDate(up.localDate, { weekday: true })} at <Time at={up.start.at} tz={up.start.tz} user={user} />
                </>
              ) : (
                formatDate(up.localDate, { weekday: true })
              )
            }
          />
        ) : null}
      </Section>
    );
  }
  return (
    <Section gap="first" aria-labelledby="h-left">
      <SectionHead id="h-left" title={thingsLeft.headline} big live />
      <SectionSub>{leftSentence(plan, thingsLeft)}</SectionSub>
      {dates}
      <Things view={view} things={thingsLeft.items} />
    </Section>
  );
}

/* ---------- during the stay: today first ---------- */

/** One row of a day: its time both ways when it has one, what it is, and where. It opens the schedule. */
function DayEntry({ entry, user, href }: { entry: TimelineEntry; user: Viewer; href: Route }) {
  const { item } = entry;
  // A flight that lands on a later day has a second row there, at its landing time.
  const at = entry.part === "landing" ? item.end : item.start;
  const where = item.place?.name ?? null;
  const time =
    at && !item.allDay ? (
      <Time at={at.at} tz={at.tz} user={user} variant="lockup" size="s" />
    ) : (
      <Status kind="plain" size="s">
        {item.allDay ? "All day" : "Any time"}
      </Status>
    );
  return <StopRow href={href} time={time} title={curly(entry.title)} sub={[where, entry.endNote].filter(Boolean).join(" · ") || undefined} />;
}

function DayRows({ day, user, href }: { day: TimelineDay; user: Viewer; href: Route }) {
  return (
    <RowList>
      {day.entries.map((entry) => (
        <DayEntry key={entry.key} entry={entry} user={user} href={href} />
      ))}
    </RowList>
  );
}

/**
 * A trip that is under way opens with today (decision 4, finding D7): what is on today, then
 * tomorrow. What is still open is folded away under one quiet pill, as white cards; nothing
 * glows, and nothing says "Do these".
 */
function Today({ view, user }: { view: TripView; user: Viewer }) {
  const { plan, thingsLeft, today } = view;
  const schedule = `${plan.href}/schedule` as Route;
  const days = view.schedule.days;
  const todays = days.find((day) => day.date === today);
  const lastDay = plan.endDate ?? plan.startDate ?? today;
  const next = addDays(today, 1);
  const tomorrows = next <= lastDay ? days.find((day) => day.date === next) : undefined;
  const open = thingsLeft.items;
  return (
    <>
      <Section gap="first" aria-labelledby="h-left">
        <SectionHead id="h-left" title="Today" big note={formatDate(today, { weekday: true })} />
        <SectionSub>{todaySentence(coverCount(plan), todays?.entries.map((entry) => ({ title: entry.title, key: entry.item.isKeyMoment })) ?? [])}</SectionSub>
        {/* a free day is said once, by the sentence above: no empty card repeats it */}
        {todays && todays.entries.length > 0 ? <DayRows day={todays} user={user} href={schedule} /> : null}
        <MoreButton href={schedule} className={todays && todays.entries.length > 0 ? "mt-3" : undefined}>
          Open the {view.words.timeline.toLowerCase()}
        </MoreButton>
      </Section>

      {tomorrows && tomorrows.entries.length > 0 ? (
        <Section aria-labelledby="h-tomorrow">
          <SectionHead id="h-tomorrow" title="Tomorrow" note={formatDate(next, { weekday: true })} />
          <DayRows day={tomorrows} user={user} href={schedule} />
        </Section>
      ) : null}

      {open.length > 0 ? (
        <Section aria-label="Still open">
          <MoreFold more={`Still open (${open.length})`} fewer="Hide what is still open">
            <div className="mt-2.5">
              <Things view={view} things={open} quiet />
            </div>
          </MoreFold>
        </Section>
      ) : null}
    </>
  );
}

/* ---------- after the trip ---------- */

/** After a trip: it is in her sky, one button to see it there. Anything still to wrap up follows, quietly. */
function Over({ view, kept, everyLit }: { view: TripView; kept: boolean; /** True when the kept figure has no star that never came on. */ everyLit: boolean }) {
  const { plan, thingsLeft, data } = view;
  // A get-together is kept as its people: say how many came. "Every star is lit" is said only
  // when it is true: nothing was left unsettled, and nobody invited stayed away (finding D16).
  const came = data.people.filter((person) => person.rsvpStatus === "yes").length;
  const first = everyLit ? "Every star is lit." : plan.template === "family_event" && came > 1 ? `${countWord(came)} of you came.` : null;
  return (
    <>
      <Section gap="first" aria-labelledby="h-left">
        <SectionHead id="h-left" title={kept ? `${plan.title} is in your sky.` : `${plan.title} is over.`} big />
        {/* a long name wraps to a second line: the sentence under it keeps its distance */}
        <div className="pt-2">
          <SectionSub>
            {kept
              ? `${first ? `${first} ` : ""}Its constellation is kept there for good, with a keepsake to save or send.`
              : "Nothing was booked through it, so there is no constellation to keep."}
          </SectionSub>
        </div>
        {kept ? (
          <Button kind="primary" size="main" href={YOUR_SKY} iconEnd={ArrowRight}>
            See it in your sky
          </Button>
        ) : null}
      </Section>
      {thingsLeft.count > 0 ? (
        <Section aria-labelledby="h-wrap">
          <SectionHead id="h-wrap" title="Still to wrap up" note={`${thingsLeft.count} left`} />
          {/* nothing glows once a plan is over: white cards, soft buttons */}
          <Things view={view} things={thingsLeft.items} quiet />
        </Section>
      ) : null}
    </>
  );
}

/* ---------- who's coming ---------- */

const SHOWN_PEOPLE = 9;

function WhosComing({ view, over }: { view: TripView; over: boolean }) {
  const { plan, data, whosComing } = view;
  // A trip for one has nobody else to show; the tile still opens the tool.
  if (data.people.length <= 1 && view.template.tools.people === "hidden") return null;

  const work = plan.template === "work";
  const names = new Map(planPeopleStars({ seed: seedFromId(plan.id), people: data.people }).stars.map((star) => [star.id, star.name]));
  const travel = new Map(view.people.travel.rows.map((row) => [row.personId, row]));
  const marks = data.people.map((person) => {
    const row = travel.get(person.id);
    const mark: PersonMark =
      work && row
        ? travelMark({ reply: person.rsvpStatus, arrivalMissing: row.arrival.missing, byAir: row.arrival.row?.mode === "flight", arrivalLabel: row.arrival.label })
        : replyMark(person.rsvpStatus);
    return { person, mark };
  });
  // The organizer first, then everyone who is coming, then everyone else: the order the drawn screens use.
  const rank = (entry: (typeof marks)[number]) => (entry.person.role === "organizer" ? 0 : entry.mark.kind === "done" ? 1 : entry.mark.kind === "going" ? 2 : entry.mark.kind === "wait" ? 3 : 4);
  const ordered = marks.map((entry, index) => ({ entry, index })).sort((a, b) => rank(a.entry) - rank(b.entry) || a.index - b.index);
  const shown = ordered.slice(0, ordered.length <= SHOWN_PEOPLE + 3 ? ordered.length : SHOWN_PEOPLE);
  const settled = marks.filter((entry) => entry.mark.kind === "done").length;
  const peopleHref = `${plan.href}/people` as Route;

  return (
    <Section aria-labelledby="h-who">
      {/* counted against how many she said, not only against the names on the list so far ("1 of 2", never "1 of 1") */}
      <SectionHead id="h-who" title={over ? "Who came" : "Who’s coming"} note={`${work ? settled : whosComing.coming} of ${over ? data.people.length : Math.max(plan.people, data.people.length)}`} />
      <PeopleGrid aria-labelledby="h-who">
        {shown.map(({ entry: { person, mark } }, index) => (
          <PersonCell
            key={person.id}
            name={names.get(person.id) ?? person.name}
            you={person.role === "organizer"}
            tint={tintAt(index)}
            waiting={mark.kind === "wait" || mark.kind === "none"}
            status={
              <Status kind={mark.kind} size="s">
                {mark.words}
              </Status>
            }
          />
        ))}
      </PeopleGrid>
      {shown.length < ordered.length ? (
        <MoreButton href={peopleHref} className="mt-3">
          See all {ordered.length}
        </MoreButton>
      ) : data.people.length < Math.max(plan.people, 2) && !over ? (
        // she said more are coming than the list holds yet
        <MoreButton href={peopleHref} className="mt-3">
          Add who’s coming
        </MoreButton>
      ) : null}
    </Section>
  );
}

/* ---------- this trip's Heads up ---------- */

function HeadsUpLoading() {
  return (
    <Section aria-labelledby="h-heads-loading">
      <SectionHead id="h-heads-loading" title="Heads up" />
      <Loading label="Checking what is good to know">
        <SkeletonRows rows={2} />
      </Loading>
    </Section>
  );
}

const HUB_NOTES = 3;

/**
 * This trip's top notes. The one thing that needs her is not repeated here: it is already the
 * gold card at the top of this screen, and only one thing glows.
 */
async function TripHeadsUp({ user, view, place }: { user: Viewer; view: TripView; place: SkyPlace }) {
  let headsUp: PlanHeadsUp | null;
  try {
    headsUp = await loadPlanHeadsUp(user, view.data, { now: view.now });
  } catch (error) {
    // Next's own signals (not found, a redirect) are not failures of Heads up.
    unstable_rethrow(error);
    console.error("[trip] Heads up could not be worked out:", error instanceof Error ? error.message : error);
    headsUp = null;
  }
  // Nothing is said twice on one screen: a thing that is already a card at the top is not a note here.
  const said = new Set(view.thingsLeft.items.map((thing) => thing.sentence));
  const notes = (headsUp?.items ?? []).filter((item) => item.section !== "needs_you" && !said.has(item.headline)).slice(0, HUB_NOTES);
  const nothing = view.thingsLeft.next ? "Nothing else to know right now." : (headsUp?.allClear?.detail ?? "Nothing needs you right now.");
  return (
    <Section aria-labelledby="h-heads">
      <SectionHead id="h-heads" title="Heads up" link={{ href: "/heads-up", label: "See all", "aria-label": "See all of Heads up" }} />
      <RowList>
        {notes.map((item) => (
          <HeadsUpNote key={item.key} item={item} place={place} now={view.now} />
        ))}
        {notes.length === 0 ? (
          <NoteRow href="/heads-up" icon={Bell}>
            {headsUp ? (
              <>
                <strong>{view.thingsLeft.next ? "That’s all for now." : `${headsUp.allClear?.headline ?? "All clear"}.`}</strong> {nothing}
              </>
            ) : (
              <>
                <strong>Heads up is not available right now.</strong> Your plan is all here; we’ll try again shortly.
              </>
            )}
          </NoteRow>
        ) : null}
      </RowList>
      {headsUp && headsUp.unavailable.length > 0 ? <FinePrint>We couldn’t reach: {headsUp.unavailable.join(", ")}. The rest is up to date.</FinePrint> : null}
      {headsUp && notes.length > 0 && headsUp.credits.length > 0 ? (
        <FinePrint>
          {headsUp.credits.map((credit, index) => (
            <span key={credit.url}>
              {index > 0 ? " · " : null}
              {/* a credit is a link like any other: at least 44px to press */}
              <a href={credit.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-11 items-center">
                {credit.text}
              </a>
            </span>
          ))}
        </FinePrint>
      ) : null}
    </Section>
  );
}

function HeadsUpNote({ item, place, now }: { item: BriefingItem; place: SkyPlace; now: Date }) {
  const words = (
    <>
      <strong>{curly(item.headline)}</strong>
      {item.detail ? ` ${curly(item.detail)}` : null}
    </>
  );
  if (noteIsAboutAPlace(item.category))
    return (
      <NoteRow
        href="/heads-up"
        lead={
          <SmallSky place={place} at={item.when ?? now}>
            <NoteIcon category={item.category} />
          </SmallSky>
        }
      >
        {words}
      </NoteRow>
    );
  return (
    <NoteRow href="/heads-up" icon={noteIcon(item.category)}>
      {words}
    </NoteRow>
  );
}

/* ---------- the plan's page ---------- */

function SharePage({ view, place, night, seed, origin }: { view: TripView; place: SkyPlace; night: Date; seed: number; origin: string }) {
  const { plan, data } = view;
  const page = view.sharePage;
  if (!page) return null;
  // A trip for one whose page was never put up has nobody to share with yet.
  if (!page.isLive && plan.people <= 1 && plan.template !== "family_event") return null;
  // A small trip of her own has no page to publish (its tile says "Not needed"): no card asks her to set one up.
  if (!page.isLive && view.tools.find((tool) => tool.tool === "page")?.tone === "off") return null;
  const name = pageName(plan);
  const manage = `${plan.href}/page` as Route;
  const replied = page.counts.people - page.counts.noReply;
  return (
    <Section aria-labelledby="h-page">
      <SectionHead id="h-page" title={name} />
      <PageCard
        thumb={
          <Link href={(page.isLive ? page.path : manage) as Route} aria-label={`Open ${name.replace(/^The/, "the")}`} className="flex-none rounded-chip">
            <PlanThumbnail size="page" place={place} night={night} seed={seed} stars={planPeopleStars({ seed, people: data.people }).stars.map(({ id, state, mag }) => ({ id, state, mag }))} />
          </Link>
        }
        address={pageAddress(origin, page.slug).shown}
        status={
          page.isLive ? (
            page.repliesOpen && page.counts.people > 1 ? (
              <Status kind={page.counts.noReply === 0 ? "done" : "going"}>
                {replied} of {page.counts.people} have replied
              </Status>
            ) : (
              <Status kind="done">{plan.template === "work" ? "The page is live" : "Live"}</Status>
            )
          ) : (
            <Status kind="wait">{page.status === "draft" ? "Not shared yet" : page.statusLabel}</Status>
          )
        }
        action={
          <Button kind="soft" icon={Share} href={manage}>
            {page.isLive ? "Share" : "Set it up"}
          </Button>
        }
      />
    </Section>
  );
}

/* ---------- loading ---------- */

/** Paper first: the cover as a piece of night at its real size, then each card where it will be. */
export function TripLoading() {
  return (
    <Loading label="Loading the trip">
      <div aria-hidden="true" className="min-h-[468px] bg-plate rail:rounded-t-card" />
      <PaperOverCover>
        <div aria-hidden="true" className="pt-4">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="mt-3 h-5 w-64 max-w-full" />
        </div>
        <SkeletonCard lines={2} action className="mt-4" />
        <SkeletonCard lines={2} action className="mt-2.5" />
        <Skeleton className="mt-9 h-6 w-56" />
        <SkeletonTiles count={10} className="mt-3.5" />
      </PaperOverCover>
    </Loading>
  );
}

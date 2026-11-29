import { ArrowLeft, ArrowRight, ArrowUpRight, Bell, CalendarDays, Copy, ListChecks, Settings2, Share, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PaperOverCover } from "@/components/shell/page";
import { PlanThumbnail, SmallSky, TripCover } from "@/components/sky";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { tintAt } from "@/components/ui/avatar";
import { Button, MoreButton, RoundButton } from "@/components/ui/button";
import { ItemCard, PageCard } from "@/components/ui/card";
import { NoteIcon, noteIcon, noteIsAboutAPlace } from "@/components/ui/note-icons";
import { NoteRow, PeopleGrid, PersonCell, RowList } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Loading, Skeleton, SkeletonCard, SkeletonRows, SkeletonTiles } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { Tiles, ToolTile } from "@/components/ui/tile";
import { Time } from "@/components/ui/time";
import { toolMeta } from "@/components/ui/tools";
import { loadPlanHeadsUp, type PlanHeadsUp } from "@/features/heads-up/queries";
import type { SessionUser } from "@/lib/auth";
import { sitePublicAddress } from "@/lib/brand";
import { planPeopleStars, seedFromId, type ConstellationStar } from "@/lib/constellation";
import type { BriefingItem } from "@/lib/intel/briefing-types";
import type { ThingLeft } from "@/lib/readiness";
import { firstNightAt, skyPlace, type SkyPlace } from "@/lib/sky";
import { formatDate } from "@/lib/time";
import { BringBackButton, CopyPlanButton, MarkDoneButton, RemoveExampleButton } from "./plan-buttons";
import type { PlanView } from "./view-types";
import { coverCount, coverWhere, curly, leftSentence, pageName, replyMark, shownFirst, tileMark, tileWords, travelMark, type PersonMark } from "./words";

// A trip (DESIGN.md sections 7 and 10; drawn in 2-trip.png and 8-work-trip.png, and all done in
// states.png): the cover, then on paper over it what is left, all ten tools, who's coming, this
// trip's Heads up notes and its page.
//
//   <Page bar={false} bleed>
//     <Trip user={user} view={view} />        view = loadPlanView(…, { include: TRIP_PARTS })
//   </Page>
//
// Everything shown comes from the one plan view, so this screen agrees with every other about
// each count and date. Heads up is the only part that waits on outside sources: it loads by
// itself, inside its own <Suspense>, and never holds the rest.

/** The parts of the plan view this screen reads besides the hub's own. None of them touches a network. */
export const TRIP_PARTS = ["schedule", "people", "sharePage"] as const;
export type TripView = PlanView<(typeof TRIP_PARTS)[number]>;

const YOUR_SKY = "/you/sky" as Route;

type Viewer = SessionUser;

export function Trip({ user, view }: { user: Viewer; view: TripView }) {
  const { plan, now } = view;
  const over = plan.status === "past";
  const away = plan.status === "archived";
  const seed = seedFromId(plan.id);
  const place = skyPlace(plan.destination ?? user.home, { date: plan.startDate ?? undefined });
  const night = firstNightAt(place, plan.startDate, now);
  const stars = over ? keptStars(view, seed) : coverStars(view);
  const kept = over && stars.some((star) => star.state === "lit");
  // The page's own small picture is the guests' view: for a get-together, with the house and its lights.
  const guestPlace = plan.template === "family_event" ? skyPlace(plan.destination ?? user.home, { date: plan.startDate ?? undefined, gathering: true }) : place;

  return (
    <>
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
        rounded
      />
      <PaperOverCover>
        {plan.isExample ? (
          <p className="flex items-center gap-2.5 pt-3.5 text-15 text-ink-2">
            <Tag>Example</Tag>
            <span>A made-up plan, so you can look around.</span>
          </p>
        ) : null}

        {away ? (
          <Section gap="first" aria-labelledby="h-away">
            <SectionHead id="h-away" title="This trip is put away." big />
            <SectionSub>It is off Trips and Home. Nothing in it was lost.</SectionSub>
            <BringBackButton planId={plan.id} kind="primary" size="main" />
          </Section>
        ) : null}

        {over ? <Over view={view} kept={kept} /> : <Left view={view} user={user} quiet={away} />}

        <Section aria-labelledby="h-tools">
          <SectionHead id="h-tools" title="Everything for this trip" />
          <Tiles>
            {view.tools.map((tool) => (
              <ToolTile key={tool.tool} href={tool.href as Route} icon={toolMeta(tool.tool).icon} name={curly(tool.label)} status={tileMark(tool)} words={tileWords(tool)} />
            ))}
          </Tiles>
        </Section>

        <WhosComing view={view} over={over} />

        {over || away ? null : (
          <Suspense fallback={<HeadsUpLoading />}>
            <TripHeadsUp user={user} view={view} place={place} />
          </Suspense>
        )}

        <SharePage view={view} place={guestPlace} night={night} seed={seed} />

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
            {plan.isExample ? "Removing the example takes it off Trips and Home. You can bring it back." : "Change the name, the place or the dates, make a copy, or put it away."}
          </FinePrint>
        </Section>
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
function coverStars(view: TripView): ConstellationStar[] {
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
    // The names are the tools' own, with the apostrophe the rest of the screen uses.
    if (star.state === "next" || named.has(star.id)) return star.name ? { ...star, name: curly(star.name) } : star;
    if (star.state === "hollow") return { id: star.id, state: "hollow", mag: star.mag };
    return star;
  });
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

function Things({ view, things, quiet = false }: { view: TripView; things: readonly ThingLeft[]; /** Nothing glows: the screen's one filled button is elsewhere (a trip that is put away). */ quiet?: boolean }) {
  const nextKey = quiet ? null : (view.thingsLeft.next?.key ?? null);
  const first = shownFirst(things.length);
  const rest = things.slice(first);
  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {things.slice(0, first).map((thing) => (
          <ThingCard key={thing.key} view={view} thing={thing} next={thing.key === nextKey} />
        ))}
      </ul>
      {rest.length > 0 ? (
        <MoreFold className="mt-2.5" more={`See the other ${rest.length}`} fewer="Show fewer">
          <ul className="mt-2.5 flex flex-col gap-2.5">
            {rest.map((thing) => (
              <ThingCard key={thing.key} view={view} thing={thing} next={false} />
            ))}
          </ul>
        </MoreFold>
      ) : null}
    </>
  );
}

/** Before and during a trip: "3 things left" and each as a plain sentence with its own button; or "Every star is lit." */
function Left({ view, user, quiet }: { view: TripView; user: Viewer; quiet: boolean }) {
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
    <Section gap={quiet ? "normal" : "first"} aria-labelledby="h-left">
      <SectionHead id="h-left" title={thingsLeft.headline} big live />
      <SectionSub>{leftSentence(plan, thingsLeft)}</SectionSub>
      {dates}
      <Things view={view} things={thingsLeft.items} quiet={quiet} />
    </Section>
  );
}

/** After a trip: it is in her sky, with the way there and its keepsake. Anything still to wrap up follows. */
function Over({ view, kept }: { view: TripView; kept: boolean }) {
  const { plan, thingsLeft } = view;
  return (
    <>
      <Section gap="first" aria-labelledby="h-left">
        <SectionHead id="h-left" title={kept ? `${plan.title} is in your sky.` : `${plan.title} is over.`} big />
        {/* a long name wraps to a second line: the sentence under it keeps its distance */}
        <div className="pt-2">
          <SectionSub>{kept ? "Every star is lit. Its constellation is kept there for good." : "Nothing was booked through it, so there is no constellation to keep."}</SectionSub>
        </div>
        {kept ? (
          <div className="flex flex-col gap-2.5">
            <Button kind="primary" size="main" href={YOUR_SKY} iconEnd={ArrowRight}>
              See it in your sky
            </Button>
            <Button size="main" href={`${plan.href}/keepsake`} external iconEnd={ArrowUpRight}>
              Open the keepsake
            </Button>
          </div>
        ) : null}
      </Section>
      {thingsLeft.count > 0 ? (
        <Section aria-labelledby="h-wrap">
          <SectionHead id="h-wrap" title="Still to wrap up" note={`${thingsLeft.count} left`} />
          <Things view={view} things={thingsLeft.items} />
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
      <SectionHead id="h-who" title={over ? "Who came" : "Who’s coming"} note={`${work ? settled : whosComing.coming} of ${data.people.length}`} />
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
      ) : data.people.length <= 1 && !over ? (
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
  const notes = (headsUp?.items ?? []).filter((item) => item.section !== "needs_you").slice(0, HUB_NOTES);
  const nothing = view.thingsLeft.next ? "Nothing else to know right now." : (headsUp?.allClear?.detail ?? "Nothing needs you right now.");
  return (
    <Section aria-labelledby="h-heads">
      <SectionHead id="h-heads" title="Heads up" link={{ href: "/heads-up", label: "See all" }} />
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
              <a href={credit.url} target="_blank" rel="noopener noreferrer">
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

function SharePage({ view, place, night, seed }: { view: TripView; place: SkyPlace; night: Date; seed: number }) {
  const { plan, data } = view;
  const page = view.sharePage;
  if (!page) return null;
  // A trip for one whose page was never put up has nobody to share with yet.
  if (!page.isLive && plan.people <= 1 && plan.template !== "family_event") return null;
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
        address={sitePublicAddress(page.slug)}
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

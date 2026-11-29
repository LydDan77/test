import { ArrowRight, BriefcaseBusiness, CloudOff, House, Luggage, RotateCw, Telescope } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { FirstRunPlate, HomePlate, PlanThumbnail } from "@/components/sky";
import { Button, MoreButton } from "@/components/ui/button";
import { ItemCard, PageCard } from "@/components/ui/card";
import { ChoiceRow, PlanRow } from "@/components/ui/rows";
import { ScreenTitle, Section, SectionHead } from "@/components/ui/section";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";
import { ErrorState, Loading, Skeleton, SkeletonCard, SkeletonTiles } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { Tiles, ToolTile } from "@/components/ui/tile";
import { TOOLS } from "@/components/ui/tools";
import { curly, tileMark, tileWords } from "@/features/plans/words";
import { TravelDay } from "@/features/travel-day/travel-day";
import type { SessionUser } from "@/lib/auth";
import { pageAddress, requestOrigin } from "@/lib/guest";
import { seedFromId, slotMagnitude, starCaption, type ConstellationStar } from "@/lib/constellation";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { ExampleOffer } from "./example-offer";
import { ClockSection, HeadsUpSection, SkySection, peopleCount, placeFor, starsToDraw, starsToLookAt } from "./parts";
import { loadHomeBase, type HomeBase, type HomeNextPlan } from "./queries";

export { KeptWords } from "./parts";

// Home (DESIGN.md section 10; drawn in 1-home.png, home-1024.png, home-1280.png,
// home-desktop.png, home-dark.png and, before any plan exists, 9-first-run.png).
//
// It answers "what's next for me?": the greeting and one sentence; one plate with the next
// trip's constellation, the one tag and the one button; the world clock; that trip's six
// booking tools; three Heads up notes; the trip's page; what else is coming; Your sky.
//
// Everything here is a part of the design system, laid out exactly as the gallery's Home lays
// its samples out (src/app/dev/sky/home/page.tsx): this file only puts a person's own plans
// into those parts. The facts come from the Home view (./queries), the same wiring each plan's
// own screens use.
//
// What she sees, by what she has:
//   a plan coming up or under way     Home, as drawn (<Planned>)
//   … and today she travels            Travel day, in the same place (src/features/travel-day)
//   only the example plan              Home with the example on its plate, marked "Example": one
//                                      sentence, "Look around the example" on the plate and a
//                                      soft "Plan something new" under it. Nothing asks her to
//                                      book anything for a trip that is made up (decision 1)
//   plans, but all of them over        the quiet Home: nothing needs her, what to plan next, Your sky
//   no plans at all                    the first run (<FirstRun>, 9-first-run.png)
//
// Loading: the greeting, the plate, the clocks and the tiles come from the database alone
// (loadHomeBase) and arrive together. The weather behind the clocks, the Heads up notes and the
// Your sky strip each stream in by themselves (./parts), so none of them holds the rest.

export function Home({ user, now, lit = null }: { user: SessionUser; now: Date; /** A star lit just before she came back here (`/?lit=car`): it blooms on the plate. */ lit?: string | null }) {
  return (
    // From 1340 the last row of Home's two columns is the one that stretches: when the right
    // column runs longer than the bookings, the room goes under Your sky, not between the two.
    <Page roomy className="wide:grid-rows-[auto_auto_auto_auto_1fr]">
      <Suspense fallback={<HomeLoading />}>
        <HomeBody user={user} now={now} lit={lit} />
      </Suspense>
    </Page>
  );
}

/** Paper first: each part at its real size, no shimmer, no spinner. */
function HomeLoading() {
  return (
    <Loading label="Loading Home" className="wide:col-span-full">
      <div aria-hidden="true" className="pt-0.5">
        <Skeleton className="h-9 w-64 max-w-full rail:h-14 rail:w-[28rem]" />
        <Skeleton className="mt-3 h-5 w-72 max-w-full" />
        <Skeleton className="mt-3.5 h-[21.5rem] w-full rounded-card rail:mt-7 rail:h-[29.4rem]" />
      </div>
      <SkeletonTiles className="mt-7" />
      <SkeletonCard lines={2} className="mt-7" />
    </Loading>
  );
}

async function HomeBody({ user, now, lit }: { user: SessionUser; now: Date; lit: string | null }) {
  let view: HomeBase;
  try {
    view = await loadHomeBase(user, { now });
  } catch (error) {
    // Next's own signals (a redirect, a prerender that must wait) travel as errors: let them through.
    unstable_rethrow(error);
    console.error("[home] Home could not be loaded:", error instanceof Error ? error.message : error);
    return <HomeFailed />;
  }
  if (view.firstRun) return <FirstRun user={user} view={view} now={now} canShowExample={view.firstRun.canShowExample} />;
  // On the day she travels, Home becomes Travel day: same place, same tab.
  if (view.travelDay) return <TravelDay user={user} view={view} day={view.travelDay} now={now} />;
  if (!view.next) return <Quiet user={user} view={view} now={now} />;
  // The page's address is printed as the app is really being reached (decision 14).
  return <Planned user={user} view={view} next={view.next} now={now} lit={lit} origin={await requestOrigin()} />;
}

/** Her plans could not be read. Say so, say nothing is lost, and offer the way back. No star, no gold, nothing red. */
function HomeFailed() {
  return (
    <ErrorState
      className="mt-6 max-w-[430px] wide:col-span-full"
      headingLevel="h1"
      icon={CloudOff}
      title="We couldn’t open your plans just now."
      action={
        <Button kind="primary" size="main" href="/" icon={RotateCw}>
          Try again
        </Button>
      }
      second={
        <Button size="main" href="/plans">
          Go to Trips
        </Button>
      }
    >
      Nothing is lost: everything you planned is saved. It’s usually back within a minute.
    </ErrorState>
  );
}

/* ---------- words ---------- */

/** Home's sentence, with the part that names the thing in bold: "Two things need you. First, <strong>…</strong>" */
function Sentence({ text }: { text: string }) {
  for (const cut of ["First, ", "needs you: ", "needs you, "]) {
    const at = text.indexOf(cut);
    if (at >= 0)
      return (
        <>
          {text.slice(0, at + cut.length)}
          <strong>{text.slice(at + cut.length)}</strong>
        </>
      );
  }
  return <>{text}</>;
}

/* ---------- nothing coming up: the first run, and the quiet Home ---------- */

const CHOICES = [
  { template: "trip", icon: Luggage, title: "A trip", sub: "Flights, a place to stay, a car" },
  { template: "family_event", icon: House, title: "A family get-together", sub: "A page to share, who’s coming, what to bring" },
  { template: "work", icon: BriefcaseBusiness, title: "Work travel", sub: "Your own trip, or a whole team’s" },
] as const;

/** "What would you like to plan?": the three choices, each straight into a new plan of that kind. */
function Choices() {
  return (
    <div className="mt-3.5 flex flex-col gap-2.5 wide:col-start-1">
      {CHOICES.map((choice) => (
        <ChoiceRow key={choice.template} href={`/plans/new?template=${choice.template}` as Route} icon={choice.icon} title={choice.title} sub={choice.sub} />
      ))}
    </div>
  );
}

/** No plans at all (9-first-run.png): the greeting, the first plate, the three choices, her home clock. */
function FirstRun({ user, view, now, canShowExample }: { user: SessionUser; view: HomeBase; now: Date; canShowExample: boolean }) {
  const home = skyPlace(user.home);
  return (
    <>
      <ScreenTitle roomy title={`Welcome, ${view.greeting.firstName}.`}>
        Nothing planned yet. <strong>What would you like to plan?</strong>
      </ScreenTitle>
      <FirstRunPlate className="mt-3.5 rail:mt-7 wide:col-start-1" place={home} night={firstNightAt(home, null, now)} />
      <Choices />
      {/* the other way on, for someone who removed the example: have it back, and open it */}
      {canShowExample ? (
        <ItemCard
          className="mt-2.5 wide:col-start-1"
          icon={Telescope}
          title="Rather see one first?"
          sub="The example is a family Christmas trip with everything filled in. Nothing in it is real."
          action={<ExampleOffer />}
        />
      ) : null}
      {/* from 1340 the clock stands beside the plate (row 3: the top bar and the title take the first two) */}
      <ClockSection user={user} clocks={view.clocks} now={now} className="wide:col-start-2 wide:row-span-3 wide:row-start-3 wide:mt-7" />
    </>
  );
}

/** She has plans, and every one of them is over: nothing needs her, what to plan next, and what she has kept. */
function Quiet({ user, view, now }: { user: SessionUser; view: HomeBase; now: Date }) {
  const home = skyPlace(user.home);
  return (
    <>
      <ScreenTitle roomy title={`${view.greeting.words}.`}>
        {view.needsYou.sentence} <strong>What would you like to plan next?</strong>
      </ScreenTitle>
      <FirstRunPlate className="mt-3.5 rail:mt-7 wide:col-start-1" place={home} night={firstNightAt(home, null, now)} title="Nothing coming up." label="Nothing coming up">
        Every plan starts as a few stars.
      </FirstRunPlate>
      <Choices />
      <ClockSection user={user} clocks={view.clocks} now={now} className="wide:col-start-2 wide:row-span-2 wide:row-start-3 wide:mt-7" />
      <SkySection user={user} now={now} className="wide:col-start-1" />
    </>
  );
}

/* ---------- Home with a plan ---------- */

/** The six booking tools Home shows, in the order tools always appear. */
const BOOKING_TOOLS = ["flights", "stay", "car", "rides", "food", "send-ahead"] as const;
/** How many other plans Home lists before "See all trips". */
const ALSO_SHOWN = 3;

function Planned({ user, view, next, now, lit, origin }: { user: SessionUser; view: HomeBase; next: HomeNextPlan; now: Date; lit: string | null; origin: string }) {
  const { plan, thingsLeft } = next;
  const tripHref = plan.href as Route;
  const place = placeFor(plan.destination, user.home, plan.startDate);
  const night = firstNightAt(place, plan.startDate, now);
  const seed = seedFromId(plan.id);
  // A brand-new person: nothing of her own is coming up, so the example is on the plate. Say
  // what it is, and show the two ways on. Nothing on the plate asks her to book: the figure is
  // drawn with no tag, no names and no star to press (finding D1).
  const firstLook = view.example?.onlyPlan === true && plan.isExample;
  const stars = firstLook ? starsToLookAt(next.figure.stars) : starsToDraw(next.figure.stars);
  const thing = thingsLeft.next;
  const thingTool = thing ? TOOLS.find((tool) => tool.key === thing.kind) : undefined;
  const underWay = plan.status === "in_progress";
  const tiles = BOOKING_TOOLS.flatMap((key) => {
    const tool = next.tools.find((candidate) => candidate.tool === key);
    const meta = TOOLS.find((candidate) => candidate.key === key);
    return tool && meta ? [{ tool, meta }] : [];
  });
  const plans = [plan, ...view.alsoComingUp.map((row) => row.plan)];
  const page = view.sharePage;
  const others = view.alsoComingUp.slice(0, ALSO_SHOWN);
  const moreOthers = view.alsoComingUp.length - others.length + view.morePlans;
  // The plate's one button. While the example is all she has: a look around it. During the
  // stay: today. When the next thing is a to-do: the trip, where its own card has "Mark done"
  // (a plate's button never says only "Mark done": decision 2). Otherwise the next thing's own.
  const action = firstLook ? (
    <Button kind="light" size="main" roomy href={tripHref} iconEnd={ArrowRight}>
      Look around the example
    </Button>
  ) : underWay ? (
    <Button kind="light" size="main" roomy href={tripHref} iconEnd={ArrowRight}>
      Open today
    </Button>
  ) : thing && thing.kind !== "task" ? (
    <Button kind="light" size="main" roomy href={thing.target.href as Route} icon={thingTool?.icon} iconEnd={ArrowRight}>
      {thing.actionLabel}
    </Button>
  ) : (
    <Button kind="light" size="main" roomy href={tripHref} iconEnd={ArrowRight}>
      Open the trip
    </Button>
  );

  const plate = (
      <HomePlate
        className={firstLook ? "mt-3.5 rail:mt-7" : "mt-3.5 rail:mt-7 wide:col-start-1"}
        place={place}
        night={night}
        seed={seed}
        stars={stars}
        href={tripHref}
        name={plan.title}
        where={[plan.placeText, plan.datesText].filter(Boolean).join(" · ") || next.words.plan}
        meta={[plan.isExample ? "Example" : null, plan.people > 0 ? peopleCount(plan.people) : null, plan.countdown].filter(Boolean).join(" · ")}
        left={thingsLeft.headline}
        // The caption explains the idea for a person's first three trips, then counts.
        caption={starCaption(stars, { explain: view.keptCount < 3 })}
        subject={`${plan.title} as a constellation`}
        roomy
        headingId="h-hero"
        fresh={firstLook ? null : lit}
        action={action}
      />
  );

  return (
    <>
      <ScreenTitle roomy title={`${view.greeting.words}.`}>
        {firstLook ? (
          <>
            Here’s an example to look around. <strong>Nothing in it is real.</strong>
          </>
        ) : (
          <Sentence text={view.needsYou.sentence} />
        )}
      </ScreenTitle>

      {firstLook ? (
        // the other way on stands directly under the plate, before anything else
        <div className="wide:col-start-1">
          {plate}
          <MoreButton href="/plans/new" className="mt-3">
            Plan something new
          </MoreButton>
        </div>
      ) : (
        plate
      )}

      {/* the clocks stand in the right column's first cell, beside the plate */}
      <div className="wide:col-start-2">
        <ClockSection user={user} clocks={view.clocks} now={now} className="wide:mt-7" />
      </div>

      <Section gap="roomy" className="wide:col-start-1" aria-labelledby="h-next">
        {/* a short name is said ("Bookings for Christmas"); a long one would push the link off its line */}
        <SectionHead roomy id="h-next" title={`Bookings for ${plan.title.length <= 12 ? plan.title : "this trip"}`} link={{ href: tripHref, label: "Open trip", "aria-label": `Open trip: ${plan.title}` }} />
        <Tiles roomy>
          {tiles.map(({ tool, meta }) => (
            // the same mark and the same words as the tile on the trip's own screen (src/features/plans/words.ts)
            <ToolTile key={tool.tool} href={tool.href as Route} icon={meta.icon} name={curly(tool.label)} status={firstLook ? tileMark({ ...tool, isNext: false }) : tileMark(tool)} words={firstLook ? tileWords({ ...tool, isNext: false }) : tileWords(tool)} fresh={!firstLook && lit === tool.tool} />
          ))}
        </Tiles>
        <MoreButton href={tripHref} className="mt-3">
          See everything for this trip
        </MoreButton>
      </Section>

      {/* from 1340 these run down the right-hand column, beside the bookings and Your sky */}
      <div className="wide:col-start-2 wide:row-span-2">
        {/* a made-up trip's notes are not hers: no Heads up on Home until she has a plan of her own */}
        {firstLook ? null : <HeadsUpSection user={user} now={now} plans={plans} />}

        {page ? (
          <Section gap="roomy" aria-labelledby="h-site">
            <SectionHead roomy id="h-site" title={curly(page.name)} />
            <PageCard
              roomy
              thumb={
                <Link href={(page.isLive ? page.path : page.manageHref) as Route} aria-label={`Open ${curly(page.name).replace(/^The/, "the")}`} className="flex-none rounded-chip">
                  <PlanThumbnail size="page" roomy place={placeFor(plan.destination, user.home, plan.startDate, plan.template === "family_event")} night={night} seed={seed} stars={guestStars(seed, page.counts.people, page.counts.yes)} />
                </Link>
              }
              address={pageAddress(origin, page.slug).shown}
              status={
                page.isLive ? (
                  <Status kind={page.counts.noReply === 0 && page.counts.people > 0 ? "done" : "going"}>
                    {page.counts.people - page.counts.noReply} of {page.counts.people} have replied
                  </Status>
                ) : (
                  <Status kind="wait">{page.status === "draft" ? "Not shared yet" : page.statusLabel}</Status>
                )
              }
              action={
                page.isLive ? (
                  // the phone's share sheet, or the address copied where there is none
                  <ShareOrCopyButton icon="share" title={page.title} path={page.path}>
                    Share
                  </ShareOrCopyButton>
                ) : (
                  <Button href={page.manageHref as Route} iconEnd={ArrowRight}>
                    Get it ready
                  </Button>
                )
              }
            />
          </Section>
        ) : null}

        {others.length > 0 ? (
          <Section gap="roomy" aria-labelledby="h-also">
            <SectionHead roomy id="h-also" title="Also coming up" link={moreOthers > 0 ? { href: "/plans", label: "See all trips", "aria-label": "See all trips on Trips" } : undefined} />
            <div className="flex flex-col gap-3">
              {others.map((row) => {
                const rowPlace = placeFor(row.plan.destination, user.home, row.plan.startDate);
                // A made-up trip never "needs you": its row says how much is left, with no ringed star.
                const status =
                  row.next && !row.plan.isExample ? (
                    <Status kind="next">{row.next.sentence}</Status>
                  ) : row.plan.isExample ? (
                    <Status kind="plain">{row.thingsLeftHeadline}</Status>
                  ) : (
                    <Status kind={row.stateLine === "All set" ? "done" : "plain"}>{row.stateLine}</Status>
                  );
                return (
                  <PlanRow
                    key={row.plan.id}
                    href={row.plan.href as Route}
                    thumb={<PlanThumbnail place={rowPlace} night={firstNightAt(rowPlace, row.plan.startDate, now)} seed={seedFromId(row.plan.id)} stars={row.plan.isExample ? starsToLookAt(row.figure.stars) : starsToDraw(row.figure.stars)} />}
                    name={row.plan.title}
                    where={[row.plan.placeText, row.plan.datesText].filter(Boolean).join(" · ") || "No dates yet"}
                    status={
                      row.plan.isExample ? (
                        // the plan every new account starts with says what it is
                        <span className="flex flex-col items-start gap-1.5">
                          {status}
                          <Tag>Example</Tag>
                        </span>
                      ) : (
                        status
                      )
                    }
                  />
                );
              })}
            </div>
          </Section>
        ) : null}
      </div>

      {/* a made-up trip is never kept: it will not be "the first" in her sky */}
      <SkySection user={user} now={now} coming={plan.isExample ? undefined : plan.title} className="wide:col-start-1" />
    </>
  );
}

/**
 * The guests' view of a plan's figure, for the small picture on its page card: one star for
 * each person invited, as many lit as have said yes. (Home is told how many, not who: the
 * count is right and the silhouette is the plan's own; which of the stars are the lit ones is
 * the first so many. The page itself draws each person on their own star.)
 */
function guestStars(seed: number, invited: number, coming: number): ConstellationStar[] {
  return Array.from({ length: Math.max(1, invited) }, (_, slot) => ({ id: `guest-${slot}`, state: slot < coming ? ("lit" as const) : ("hollow" as const), mag: slotMagnitude(seed, slot) }));
}

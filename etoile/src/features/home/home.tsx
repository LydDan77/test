import { ArrowRight, Bell, BriefcaseBusiness, House, Luggage, Share } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { AddPlacePane, ClockPane, FirstRunPlate, HomePlate, PlanThumbnail, SmallSky, WorldClock, YourSkyStrip } from "@/components/sky";
import { Button, MoreButton } from "@/components/ui/button";
import { PageCard } from "@/components/ui/card";
import { NoteIcon, noteIcon, noteIsAboutAPlace } from "@/components/ui/note-icons";
import { ChoiceRow, NoteRow, PlanRow, RowList } from "@/components/ui/rows";
import { ScreenTitle, Section, SectionHead } from "@/components/ui/section";
import { Loading, Skeleton, SkeletonCard, SkeletonTiles } from "@/components/ui/states";
import { Status, type StatusKind } from "@/components/ui/status";
import { Tiles, ToolTile } from "@/components/ui/tile";
import { TOOLS } from "@/components/ui/tools";
import type { SessionUser } from "@/lib/auth";
import { sitePublicAddress } from "@/lib/brand";
import { countWord, seedFromId, slotMagnitude, starCaption, type ConstellationStar } from "@/lib/constellation";
import type { PlaceRef } from "@/lib/domain";
import type { BriefingItem } from "@/lib/intel/briefing-types";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { clockOptionsFor } from "@/lib/time";
import { loadKeptTrips } from "./kept";
import { loadHomeView, type HomeNextPlan, type HomeView } from "./queries";

// Home (DESIGN.md section 10; drawn in 1-home.png, home-1024.png, home-1280.png,
// home-desktop.png, home-dark.png and, before any plan exists, 9-first-run.png).
//
// It answers "what's next for me?": the greeting and one sentence; one plate with the next
// trip's constellation, the one tag and the one button; the world clock; that trip's six
// booking tools; three Heads up notes; the trip's page; what else is coming; Your sky.
//
// Everything here is a part of the design system, laid out exactly as the gallery's Home lays
// its samples out (src/app/dev/sky/home/page.tsx): this file only puts a person's own plans
// into those parts. The facts come from loadHomeView(), the same wiring each plan's own
// screens use.

const YOUR_SKY = "/you/sky" as Route;
/** Where clocks are changed. (The world-clock screen is not built yet: its places live under You.) */
const CLOCKS = "/you" as Route;

export function Home({ user, now }: { user: SessionUser; now: Date }) {
  return (
    <Page roomy>
      <Suspense fallback={<HomeLoading />}>
        <HomeBody user={user} now={now} />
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

async function HomeBody({ user, now }: { user: SessionUser; now: Date }) {
  const [view, kept] = await Promise.all([loadHomeView(user, { now }), loadKeptTrips(user, { now, limit: 6 })]);
  if (view.firstRun || !view.next) return <FirstRun user={user} view={view} now={now} />;
  return <Planned user={user} view={view} next={view.next} kept={kept} now={now} />;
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

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

/* ---------- the clocks ---------- */

function Clocks({ user, view, now, roomy }: { user: SessionUser; view: HomeView; now: Date; roomy?: boolean }) {
  const shown = view.clocks.slice(0, 4);
  const clock = clockOptionsFor(user, "clock");
  return (
    <WorldClock roomy={roomy}>
      {shown.map((item) => (
        <ClockPane
          key={item.id}
          place={skyPlace(item.place)}
          name={item.name}
          home={item.isHome}
          homeTz={user.home.tz}
          who={item.who?.line ?? (item.isHome && shown.length === 1 ? "You’re here" : null)}
          reading={item.reading}
          now={now}
          clock={clock}
          href={CLOCKS}
        />
      ))}
      {/* with only the home clock, the place beside it is the invitation to add another */}
      {shown.length === 1 ? <AddPlacePane href={CLOCKS} /> : null}
    </WorldClock>
  );
}

/* ---------- first run: nothing planned yet ---------- */

const CHOICES = [
  { template: "trip", icon: Luggage, title: "A trip", sub: "Flights, a place to stay, a car" },
  { template: "family_event", icon: House, title: "A family get-together", sub: "A page to share, who’s coming, what to bring" },
  { template: "work", icon: BriefcaseBusiness, title: "Work travel", sub: "Your own trip, or a whole team’s" },
] as const;

function FirstRun({ user, view, now }: { user: SessionUser; view: HomeView; now: Date }) {
  const home = skyPlace(user.home);
  return (
    <>
      <ScreenTitle roomy title={`Welcome, ${view.greeting.firstName}.`}>
        Nothing planned yet. <strong>What would you like to plan?</strong>
      </ScreenTitle>
      <FirstRunPlate className="mt-3.5 rail:mt-7 wide:col-start-1" place={home} night={firstNightAt(home, null, now)} />
      <div className="mt-3.5 flex flex-col gap-2.5 wide:col-start-1">
        {CHOICES.map((choice) => (
          <ChoiceRow key={choice.template} href={`/plans/new?template=${choice.template}` as Route} icon={choice.icon} title={choice.title} sub={choice.sub} />
        ))}
      </div>
      <Section gap="roomy" className="wide:col-start-2 wide:row-span-2 wide:row-start-3 wide:mt-7" aria-labelledby="h-clock">
        <SectionHead roomy id="h-clock" title="World clock" className="wide:mb-2 wide:min-h-[38px]" />
        <Clocks user={user} view={view} now={now} roomy />
      </Section>
    </>
  );
}

/* ---------- Home with a plan ---------- */

/** The six booking tools Home shows, in the order tools always appear. */
const BOOKING_TOOLS = ["flights", "stay", "car", "rides", "food", "send-ahead"] as const;

/** A tile's mark: the ringed star only for the plan's one next thing (DESIGN.md section 1). */
function tileStatus(tool: HomeNextPlan["tools"][number]): StatusKind {
  if (tool.isNext) return "next";
  switch (tool.tone) {
    case "done":
      return "done";
    case "underway":
    case "waiting":
      return "going";
    case "off":
      return "none";
    case "needs_you":
      return "wait";
  }
}

/** A plan's place as a sky is drawn for it. Before a place is chosen: home's own sky. */
function placeFor(destination: PlaceRef | null, home: PlaceRef, startDate: string | null, gathering = false) {
  return skyPlace(destination ?? home, { date: startDate ?? undefined, gathering });
}

function Planned({ user, view, next, kept, now }: { user: SessionUser; view: HomeView; next: HomeNextPlan; kept: Awaited<ReturnType<typeof loadKeptTrips>>; now: Date }) {
  const { plan, thingsLeft } = next;
  const tripHref = plan.href as Route;
  const place = placeFor(plan.destination, user.home, plan.startDate);
  const night = firstNightAt(place, plan.startDate, now);
  const seed = seedFromId(plan.id);
  const stars = next.figure.stars;
  const thing = thingsLeft.next;
  const thingTool = thing ? TOOLS.find((tool) => tool.key === thing.kind) : undefined;
  const tiles = BOOKING_TOOLS.flatMap((key) => {
    const tool = next.tools.find((candidate) => candidate.tool === key);
    const meta = TOOLS.find((candidate) => candidate.key === key);
    return tool && meta ? [{ tool, meta }] : [];
  });
  const notes = view.headsUp.items.filter((item) => item.showOnHome).slice(0, 3);
  const plans = [plan, ...view.alsoComingUp.map((row) => row.plan)];
  const page = view.sharePage;

  return (
    <>
      <ScreenTitle roomy title={`${view.greeting.words}.`}>
        <Sentence text={view.needsYou.sentence} />
      </ScreenTitle>

      <HomePlate
        className="mt-3.5 rail:mt-7 wide:col-start-1"
        place={place}
        night={night}
        seed={seed}
        stars={stars}
        href={tripHref}
        name={plan.title}
        where={[plan.placeText, plan.datesText].filter(Boolean).join(" · ") || next.words.plan}
        meta={[plan.people > 0 ? people(plan.people) : null, plan.countdown].filter(Boolean).join(" · ")}
        left={thingsLeft.headline}
        // The caption explains the idea. (Once a person has finished a few trips it should count instead: starCaption(stars).)
        caption={starCaption(stars, { explain: kept.total < 3 })}
        subject={`${plan.title} as a constellation`}
        roomy
        headingId="h-hero"
        action={
          thing ? (
            <Button kind="light" size="main" roomy href={thing.target.href as Route} icon={thingTool?.icon} iconEnd={ArrowRight}>
              {thing.actionLabel}
            </Button>
          ) : (
            <Button kind="light" size="main" roomy href={tripHref} iconEnd={ArrowRight}>
              Open the trip
            </Button>
          )
        }
      />

      <Section gap="roomy" className="wide:col-start-2 wide:mt-7" aria-labelledby="h-clock">
        <SectionHead roomy id="h-clock" title="World clock" link={{ href: CLOCKS, label: "Change places" }} className="wide:mb-2 wide:min-h-[38px]" />
        <Clocks user={user} view={view} now={now} roomy />
      </Section>

      <Section gap="roomy" className="wide:col-start-1" aria-labelledby="h-next">
        {/* a short name is said ("Bookings for Christmas"); a long one would push the link off its line */}
        <SectionHead roomy id="h-next" title={`Bookings for ${plan.title.length <= 12 ? plan.title : "this trip"}`} link={{ href: tripHref, label: "Open trip" }} />
        <Tiles roomy>
          {tiles.map(({ tool, meta }) => (
            <ToolTile key={tool.tool} href={tool.href as Route} icon={meta.icon} name={tool.label} status={tileStatus(tool)} words={tool.isNext ? "Needs you" : tool.note ? `${tool.state}, ${tool.note}` : tool.state} />
          ))}
        </Tiles>
        <MoreButton href={tripHref} className="mt-3">
          See everything for this trip
        </MoreButton>
      </Section>

      {/* from 1340 these run down the right-hand column, beside the bookings and Your sky */}
      <div className="wide:col-start-2 wide:row-span-2">
        <Section gap="roomy" aria-labelledby="h-heads">
          <SectionHead roomy id="h-heads" title="Heads up" link={{ href: "/heads-up", label: "See all" }} />
          <RowList>
            {notes.map((item) => (
              <Note key={item.key} item={item} place={placeOf(item, plans, user.home)} now={now} />
            ))}
            {notes.length === 0 ? (
              <NoteRow href="/heads-up" icon={Bell}>
                {view.headsUp.failed ? (
                  <>
                    <strong>Heads up is not available right now.</strong> Your plans are all here; we’ll try again shortly.
                  </>
                ) : (
                  <>
                    <strong>{view.headsUp.allClear?.headline ?? "All clear"}.</strong> {view.headsUp.allClear?.detail ?? "Nothing needs you right now."}
                  </>
                )}
              </NoteRow>
            ) : null}
          </RowList>
        </Section>

        {page ? (
          <Section gap="roomy" aria-labelledby="h-site">
            <SectionHead roomy id="h-site" title={page.name.replace("'", "’")} />
            <PageCard
              roomy
              thumb={
                <Link href={(page.isLive ? page.path : page.manageHref) as Route} aria-label={`Open ${page.name.replace("'", "’").replace(/^The/, "the")}`} className="flex-none rounded-chip">
                  <PlanThumbnail size="page" roomy place={placeFor(plan.destination, user.home, plan.startDate, plan.template === "family_event")} night={night} seed={seed} stars={guestStars(seed, page.counts.people, page.counts.yes)} />
                </Link>
              }
              address={sitePublicAddress(page.slug)}
              status={
                page.isLive ? (
                  <Status kind={page.counts.noReply === 0 && page.counts.people > 0 ? "done" : "going"}>
                    {page.counts.people - page.counts.noReply} of {page.counts.people} have replied
                  </Status>
                ) : (
                  <Status kind="wait">{page.statusLabel}</Status>
                )
              }
              action={
                <Button kind="soft" icon={Share} href={page.manageHref as Route}>
                  Share
                </Button>
              }
            />
          </Section>
        ) : null}

        {view.alsoComingUp.length > 0 ? (
          <Section gap="roomy" aria-labelledby="h-also">
            <SectionHead roomy id="h-also" title="Also coming up" link={view.morePlans > 0 ? { href: "/plans", label: "See all trips" } : undefined} />
            <div className="flex flex-col gap-3">
              {view.alsoComingUp.map((row) => {
                const rowPlace = placeFor(row.plan.destination, user.home, row.plan.startDate);
                return (
                  <PlanRow
                    key={row.plan.id}
                    href={row.plan.href as Route}
                    thumb={<PlanThumbnail place={rowPlace} night={firstNightAt(rowPlace, row.plan.startDate, now)} seed={seedFromId(row.plan.id)} stars={row.figure.stars} />}
                    name={row.plan.title}
                    where={[row.plan.placeText, row.plan.datesText].filter(Boolean).join(" · ") || null}
                    status={row.next ? <Status kind="next">{row.next.sentence}</Status> : <Status kind={row.stateLine === "All set" ? "done" : "plain"}>{row.stateLine}</Status>}
                  />
                );
              })}
            </div>
          </Section>
        ) : null}
      </div>

      <Section gap="roomy" className="wide:col-start-1" aria-labelledby="h-sky">
        <SectionHead roomy id="h-sky" title="Your sky" link={{ href: YOUR_SKY, label: "Open" }} />
        <YourSkyStrip href={YOUR_SKY} home={skyPlace(user.home)} trips={kept.trips} roomy>
          <KeptWords total={kept.total} coming={plan.title} />
        </YourSkyStrip>
      </Section>
    </>
  );
}

/** The one sentence on the Your sky strip: it gives the total. */
export function KeptWords({ total, coming }: { total: number; coming?: string }) {
  if (total === 0)
    return (
      <>
        <b>Nothing here yet.</b> When a trip is over, its constellation is kept here for good.{coming ? ` ${coming} will be the first.` : ""}
      </>
    );
  return (
    <>
      <b>
        {countWord(total)} {total === 1 ? "trip" : "trips"} so far.
      </b>{" "}
      Every trip you finish is kept here.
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

/** The place a note is about: its plan's. */
function placeOf(item: BriefingItem, plans: readonly { id: string; destination: PlaceRef | null; startDate: string | null }[], home: PlaceRef) {
  const plan = plans.find((candidate) => candidate.id === item.planId);
  return placeFor(plan?.destination ?? null, home, plan?.startDate ?? null);
}

/** One Heads up note. The thing that needs you leads with the gold circle; a note about a place, with that place's sky at the moment it is about. */
function Note({ item, place, now }: { item: BriefingItem; place: ReturnType<typeof skyPlace>; now: Date }) {
  const words = (
    <>
      <strong>{item.headline}</strong>
      {item.detail ? ` ${item.detail}` : null}
    </>
  );
  if (item.section === "needs_you")
    return (
      <NoteRow href="/heads-up" icon={noteIcon(item.category)} next>
        {words}
      </NoteRow>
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

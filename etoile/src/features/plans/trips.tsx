import { Archive, ArrowLeft, Luggage, Plus } from "lucide-react";
import type { Route } from "next";
import { Suspense } from "react";
import { PlanThumbnail, YourSkyStrip } from "@/components/sky";
import { FinePrint } from "@/components/ui/asides";
import { Button, MoreButton } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { PlanRow } from "@/components/ui/rows";
import { ScreenTitle, Section, SectionHead } from "@/components/ui/section";
import { EmptyState, Loading, Skeleton, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { KeptWords } from "@/features/home/home";
import { loadKeptTrips } from "@/features/home/kept";
import type { SessionUser } from "@/lib/auth";
import { pendingStars, planPeopleStars, seedFromId, type ConstellationStar } from "@/lib/constellation";
import { placeShortLabel } from "@/lib/places/labels";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { templateConfig } from "@/lib/templates";
import { formatDate, formatDateRange } from "@/lib/time";
import { BringBackButton, BringBackExampleButton } from "./plan-buttons";
import { findPlanData, listPlans, type PlanListItem } from "./queries";
import { planViewFrom } from "./view";
import { curly, rowWhere, tripsSentence } from "./words";

// Trips (DESIGN.md section 10; not drawn): "Trips" and one sentence ("Two coming up. Six in
// your sky."); under "Coming up", one row per plan, soonest first: the small picture of its
// figure, its name, place and dates, and its next thing with the ringed star, or "All set" with
// a tick; then the Your sky strip exactly as on Home. No filters, no tabs within the tab.
//
// A trip that is over is not in the list: it is kept in Your sky. Trips that were put away, and
// the finished ones, are behind one quiet pill at the foot of the screen (`/plans?show=away`),
// where each put-away trip can be brought back.
//
// The example plan is a demonstration, never hers (decision 1): it is not counted in the
// sentence, its row says how much is left but never "needs you", and it will not be "the first"
// in her sky. Once she has removed it, or its days have come and it has put itself away, a quiet
// "Bring back the example" stands at the foot of Trips whatever else she has planned.
//
// The list itself needs one query. Each row then reads its own plan inside its own <Suspense>:
// until it has, the row is already there with its name, its place and its figure as faint
// points, so thirty trips paint as quickly as two.

const YOUR_SKY = "/you/sky" as Route;
export const AWAY_HREF = "/plans?show=away" as Route;

type Viewer = SessionUser;

const isComing = (plan: PlanListItem) => plan.status === "in_progress" || plan.status === "upcoming" || plan.status === "draft";

/** Place and dates from the list alone, in the words the plan's own screens use. */
function whereOf(item: PlanListItem): string {
  return rowWhere({
    placeText: item.destination ? placeShortLabel(item.destination) : null,
    datesText: item.startDate ? formatDateRange(item.startDate, item.endDate ?? item.startDate) : null,
  });
}

export function TripsLoading() {
  return (
    <Loading label="Loading your trips">
      <SkeletonTitle />
      <Skeleton className="mt-9 h-6 w-32" />
      <SkeletonRows rows={2} className="mt-3.5" />
    </Loading>
  );
}

/* ---------- the list ---------- */

export async function Trips({ user, now }: { user: Viewer; now: Date }) {
  const list = await listPlans(user, { now });
  // Her own plans first: the example is listed, last, and never counted.
  const coming = [...list.filter((plan) => isComing(plan) && !plan.isExample), ...list.filter((plan) => isComing(plan) && plan.isExample)];
  const mine = coming.filter((plan) => !plan.isExample);
  const over = list.filter((plan) => plan.status === "past");
  // An example that put itself away is not one of "her" put-away trips: it comes back as a fresh one.
  const away = list.filter((plan) => plan.status === "archived" && !exampleRanOut(plan));
  const nothing = list.length === 0;
  const canRestoreExample = (user.exampleState === "removed" && !list.some((plan) => plan.isExample)) || list.some(exampleRanOut);

  return (
    <>
      <ScreenTitle title="Trips">{nothing ? undefined : mine.length === 0 && coming.length > 0 ? "Nothing of your own yet. The example is here to look around." : tripsSentence(mine.length, (await loadKeptTrips(user, { now })).total)}</ScreenTitle>

      {nothing ? (
        <Section>
          <EmptyState
            icon={Luggage}
            title="Nothing planned yet."
            action={
              <Button kind="primary" size="main" href="/plans/new" icon={Plus}>
                Plan something new
              </Button>
            }
            second={canRestoreExample ? <BringBackExampleButton /> : undefined}
          >
            A trip, a family get-together or work travel: it shows up here once you start one.
            {canRestoreExample ? " Or bring the example back and look around first." : ""}
          </EmptyState>
        </Section>
      ) : null}

      {!nothing && coming.length === 0 ? (
        <Section aria-label="Plan something">
          <div className="flex flex-col gap-2.5">
            <Button kind="primary" size="main" href="/plans/new" icon={Plus}>
              Plan something new
            </Button>
            {canRestoreExample ? <BringBackExampleButton /> : null}
          </div>
        </Section>
      ) : null}

      {coming.length > 0 ? (
        <Section aria-labelledby="h-coming">
          <SectionHead id="h-coming" title="Coming up" />
          <ul className="flex flex-col gap-3">
            {coming.map((item) => (
              <li key={item.id}>
                <Suspense fallback={<TripRowPending item={item} user={user} now={now} />}>
                  <TripRow item={item} user={user} now={now} />
                </Suspense>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {nothing ? null : (
        <Section aria-labelledby="h-sky">
          <SectionHead id="h-sky" title="Your sky" link={{ href: YOUR_SKY, label: "Open", "aria-label": "Open your sky" }} />
          <Suspense fallback={<Skeleton className="h-44 w-full rounded-card" />}>
            <SkyStrip user={user} now={now} coming={mine[0]?.title} />
          </Suspense>
        </Section>
      )}

      {over.length + away.length > 0 ? (
        <Section aria-label="Other trips">
          <MoreButton href={AWAY_HREF}>{away.length === 0 ? "Finished trips" : over.length === 0 ? `${away.length} put away` : "Finished and put away"}</MoreButton>
        </Section>
      ) : null}

      {/* The way back to the example, whatever else she has planned (findings F47 and T34): the
          sheet that removed it promised "You can bring it back later from Trips". */}
      {canRestoreExample && coming.length > 0 ? (
        <Section aria-label="The example">
          <BringBackExampleButton block />
          <FinePrint className="text-center">A made-up family trip with everything filled in, to look around. It comes back with new dates.</FinePrint>
        </Section>
      ) : null}
    </>
  );
}

/** The example plan, put away by itself because its days have come (never by her). */
function exampleRanOut(plan: PlanListItem): boolean {
  return plan.isExample && plan.status === "archived" && plan.archivedAt === null;
}

async function SkyStrip({ user, now, coming }: { user: Viewer; now: Date; coming?: string }) {
  const kept = await loadKeptTrips(user, { now, limit: 6 });
  return (
    <YourSkyStrip href={YOUR_SKY} home={skyPlace(user.home)} trips={kept.trips}>
      <KeptWords total={kept.total} coming={coming} />
    </YourSkyStrip>
  );
}

/* ---------- one row ---------- */

function placeFor(item: Pick<PlanListItem, "destination" | "startDate">, user: Viewer) {
  return skyPlace(item.destination ?? user.home, { date: item.startDate ?? undefined });
}

/** The row before its plan has been read: everything the list knows, and the figure as faint points. */
function TripRowPending({ item, user, now }: { item: PlanListItem; user: Viewer; now: Date }) {
  const place = placeFor(item, user);
  const seed = seedFromId(item.id);
  // How many stars a plan of its kind starts with: the figure only ever grows, so no point moves when the real ones arrive.
  const slots = templateConfig(item).kinds.on.length + 3;
  return (
    <PlanRow
      href={`/plans/${item.id}` as Route}
      thumb={<PlanThumbnail place={place} night={firstNightAt(place, item.startDate, now)} seed={seed} stars={pendingStars(seed, slots)} pending />}
      name={item.title}
      where={whereOf(item)}
      status={
        <span role="status" aria-busy="true" className="flex flex-col items-start gap-1.5">
          <span className="sr-only">Loading what is left…</span>
          <Skeleton className="h-5 w-36" />
          {item.isExample ? <Tag>Example</Tag> : null}
        </span>
      }
    />
  );
}

/** What is kept of a trip that is over: only what was lit, each star in its own place. */
function keptOnly(stars: readonly ConstellationStar[]): ConstellationStar[] {
  return stars.map((star) => ({ id: star.id, mag: star.mag, state: star.state === "lit" ? ("lit" as const) : ("gone" as const) }));
}

async function TripRow({ item, user, now }: { item: PlanListItem; user: Viewer; now: Date }) {
  const data = await findPlanData(user, item.id);
  // Deleted between the list and the row: there is nothing to show.
  if (!data) return null;
  const view = planViewFrom(data, user, { now });
  const { plan, thingsLeft } = view;
  const place = placeFor(plan, user);
  const seed = seedFromId(plan.id);
  const over = plan.status === "past";
  const figure = plan.isExample ? view.figure.stars.map(({ id, state, mag }) => ({ id, mag, state: state === "next" ? ("hollow" as const) : state })) : view.figure.stars;
  const stars = over ? keptOnly(plan.template === "family_event" ? planPeopleStars({ seed, people: data.people }).stars : view.figure.stars) : figure;
  const last = plan.endDate ?? plan.startDate;
  return (
    <PlanRow
      href={plan.href as Route}
      thumb={<PlanThumbnail place={place} night={firstNightAt(place, plan.startDate, now)} seed={seed} stars={stars} />}
      name={plan.title}
      where={rowWhere(plan)}
      status={
        <span className="flex flex-col items-start gap-1.5">
          {over ? (
            <Status kind="done">{last ? `Finished ${formatDate(last)}` : "Finished"}</Status>
          ) : plan.isExample ? (
            // a made-up trip never "needs you": it says how much is left, with no ringed star
            <Status kind={thingsLeft.count === 0 ? "done" : "plain"}>{thingsLeft.count === 0 ? "All set" : thingsLeft.headline}</Status>
          ) : thingsLeft.next ? (
            <Status kind="next">{curly(thingsLeft.next.sentence)}</Status>
          ) : thingsLeft.count === 0 ? (
            <Status kind="done">All set</Status>
          ) : (
            <Status kind="going">{thingsLeft.headline}</Status>
          )}
          {/* the plan every new account starts with says what it is */}
          {plan.isExample || plan.status === "in_progress" ? (
            <span className="flex flex-wrap gap-1.5">
              {plan.status === "in_progress" ? <Tag>Happening now</Tag> : null}
              {plan.isExample ? <Tag>Example</Tag> : null}
            </span>
          ) : null}
        </span>
      }
    />
  );
}

/* ---------- finished, and put away ---------- */

export async function TripsAway({ user, now }: { user: Viewer; now: Date }) {
  const list = await listPlans(user, { now });
  const over = list.filter((plan) => plan.status === "past");
  const away = list.filter((plan) => plan.status === "archived");
  const back = (
    <Button kind="soft" block icon={ArrowLeft} href="/plans">
      Back to Trips
    </Button>
  );

  if (over.length + away.length === 0) {
    return (
      <>
        <ScreenTitle title="Finished and put away" />
        <Section>
          <EmptyState icon={Archive} title="Nothing here yet." action={<Button kind="primary" size="main" icon={ArrowLeft} href="/plans">Back to Trips</Button>}>
            A trip you put away waits here until you bring it back. Trips that are over are listed here too.
          </EmptyState>
        </Section>
      </>
    );
  }

  return (
    <>
      <ScreenTitle title="Finished and put away">
        {away.length > 0 ? "Bring back anything you put away. Nothing in it was lost." : "Open one to look back, or to plan it again next year."}
      </ScreenTitle>

      {away.length > 0 ? (
        <Section aria-labelledby="h-away">
          <SectionHead id="h-away" title="Put away" note={String(away.length)} />
          <ul className="flex flex-col gap-2.5">
            {away.map((item) => (
              <ItemCard
                key={item.id}
                as="li"
                icon={Archive}
                title={item.title}
                sub={exampleRanOut(item) ? "The example. Its dates have come, so it comes back with new ones." : whereOf(item)}
                action={
                  <span className="flex flex-wrap items-start gap-2.5">
                    {exampleRanOut(item) ? <BringBackExampleButton size="mid" /> : <BringBackButton planId={item.id} />}
                    <Button href={`/plans/${item.id}` as Route} aria-label={`Open ${item.title}`}>
                      Open it
                    </Button>
                  </span>
                }
              />
            ))}
          </ul>
        </Section>
      ) : null}

      {over.length > 0 ? (
        <Section aria-labelledby="h-over">
          <SectionHead id="h-over" title="Finished" link={{ href: YOUR_SKY, label: "Your sky" }} />
          <ul className="flex flex-col gap-3">
            {over.map((item) => (
              <li key={item.id}>
                <Suspense fallback={<TripRowPending item={item} user={user} now={now} />}>
                  <TripRow item={item} user={user} now={now} />
                </Suspense>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section aria-label="Back">{back}</Section>
    </>
  );
}

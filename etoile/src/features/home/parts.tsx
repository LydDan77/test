import { Bell } from "lucide-react";
import type { Route } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { AddPlacePane, ClockPane, SmallSky, WorldClock, YourSkyStrip } from "@/components/sky";
import { FinePrint } from "@/components/ui/asides";
import { NoteIcon, noteIcon, noteIsAboutAPlace } from "@/components/ui/note-icons";
import { NoteRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { Loading, Skeleton, SkeletonRows } from "@/components/ui/states";
import { HomeQuestion } from "@/features/clock/home-question";
import { homeLine } from "@/features/clock/words";
import type { SessionUser } from "@/lib/auth";
import { countWord, type ConstellationStar } from "@/lib/constellation";
import { hasCoordinates, type PlaceRef } from "@/lib/domain";
import type { BriefingItem } from "@/lib/intel/briefing-types";
import type { CurrentConditionsSignal, SourceResult } from "@/lib/intel/signals";
import { skyPlace } from "@/lib/sky";
import { clockOptionsFor } from "@/lib/time";
import { loadKeptTrips } from "./kept";
import { loadClockReadings, loadHomeHeadsUpPart, type HomeClockNow } from "./queries";

// The parts Home and Travel day share (src/features/home/home.tsx and
// src/features/travel-day/travel-day.tsx): the world clock, the Heads up notes and the Your sky
// strip, each streaming in by itself.
//
// The rule they keep: anything that waits on an outside source (the weather behind the clocks,
// the Heads up sources) or on more of the database (the kept trips) has its own <Suspense>, so
// it never holds the greeting and the plate. A clock is drawn at once from the place and the
// time; its weather line arrives when the forecast does.

export const YOUR_SKY = "/you/sky" as Route;
/** The world-clock screen: every clock, and "Change places", lead here. */
export const CLOCKS = "/clocks" as Route;
export const HEADS_UP = "/heads-up" as Route;

/* ---------- small things both screens say the same way ---------- */

export const peopleCount = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

/**
 * A plan's stars as a picture needs them, and nothing more. The view's stars also carry each
 * thing's sentence, dates and button; the plate's figure is drawn in the browser, and what it
 * is handed is sent there, so it is handed only what it draws.
 */
export function starsToDraw(stars: readonly ConstellationStar[]): ConstellationStar[] {
  return stars.map(({ id, name, state, mag, href, you, show, at }) => ({ id, name, state, mag, href, you, show, at }));
}

/**
 * The same figure only to look at: every star in its place, lit or not, and nothing that asks
 * for anything. No names, no ringed star with its gold tag, nothing to press. For the made-up
 * example, whose things are never hers to do (decision 1).
 */
export function starsToLookAt(stars: readonly ConstellationStar[]): ConstellationStar[] {
  return stars.map(({ id, state, mag }) => ({ id, state: state === "next" ? ("hollow" as const) : state, mag }));
}

/** A plan's place as a sky is drawn for it. Before a place is chosen: home's own sky. */
export function placeFor(destination: PlaceRef | null, home: PlaceRef, startDate: string | null, gathering = false) {
  return skyPlace(destination ?? home, { date: startDate ?? undefined, gathering });
}

/* ---------- the world clock ---------- */

type Readings = readonly (SourceResult<CurrentConditionsSignal> | null)[] | null;

function Clocks({ user, clocks, now, readings }: { user: SessionUser; clocks: readonly HomeClockNow[]; now: Date; readings: Readings }) {
  const clock = clockOptionsFor(user, "clock");
  return (
    <WorldClock roomy>
      {clocks.map((item, index) => (
        <ClockPane
          key={item.id}
          place={skyPlace(item.place)}
          name={item.name}
          home={item.isHome}
          homeTz={user.home.tz}
          // her own clock always has its line: "You're here", or the question while home is only a guess (finding D9)
          who={item.who?.line ?? (item.isHome ? homeLine(user.home) : null)}
          reading={readings?.[index] ?? null}
          now={now}
          clock={clock}
          href={CLOCKS}
        />
      ))}
      {/* with only the home clock, the place beside it is the invitation to add another */}
      {clocks.length === 1 ? <AddPlacePane href={CLOCKS} /> : null}
    </WorldClock>
  );
}

async function ClocksWithWeather({ user, clocks, now }: { user: SessionUser; clocks: readonly HomeClockNow[]; now: Date }) {
  const readings = await loadClockReadings(user, clocks, { now });
  return <Clocks user={user} clocks={clocks} now={now} readings={readings} />;
}

/**
 * The world clock: up to four clocks, each that place's sky at this minute. They are on screen
 * at once, drawn from the sun alone; the weather (its words, and what falls) streams in after.
 */
export function ClockSection({ user, clocks, now, className }: { user: SessionUser; clocks: readonly HomeClockNow[]; now: Date; className?: string }) {
  const shown = clocks.slice(0, 4);
  const plain = <Clocks user={user} clocks={shown} now={now} readings={null} />;
  return (
    <Section gap="roomy" className={className} aria-labelledby="h-clock">
      <SectionHead roomy id="h-clock" title="World clock" link={shown.length > 1 ? { href: CLOCKS, label: "Change places" } : undefined} className="wide:mb-2 wide:min-h-[38px]" />
      {/* nothing to wait for when she turned the clocks' weather off */}
      {user.clockShowsWeather ? (
        <Suspense fallback={plain}>
          <ClocksWithWeather user={user} clocks={shown} now={now} />
        </Suspense>
      ) : (
        plain
      )}
      {/* Her home is asked, never assumed (decision 12): once, on paper under her clocks. */}
      {hasCoordinates(user.home) ? null : <HomeQuestion guess={user.home.name} className="mt-2.5" />}
    </Section>
  );
}

/* ---------- Heads up ---------- */

type NotePlan = { id: string; destination: PlaceRef | null; startDate: string | null; isExample?: boolean };

/** One Heads up note. The thing that needs you leads with the gold circle; a note about a place, with that place's sky at the moment it is about. */
function Note({ item, plans, home, now, glows, named }: { item: BriefingItem; plans: readonly NotePlan[]; home: PlaceRef; now: Date; glows: boolean; /** Say which trip the note is about: she has more than one. */ named: boolean }) {
  // A note with something to do inside the app goes straight there; the rest open Heads up.
  const href = (item.action && !item.action.external ? item.action.href : HEADS_UP) as Route;
  const words = (
    <>
      <strong>{item.headline}</strong>
      {item.detail ? ` ${item.detail}` : null}
      {/* with several trips under way, every row says whose it is (findings F2 and T14) */}
      {named && item.planTitle ? ` For ${item.planTitle}.` : null}
    </>
  );
  // One thing glows per paper screen: the first thing that needs her. A second one is a plain note.
  if (glows)
    return (
      <NoteRow href={href} icon={noteIcon(item.category)} next>
        {words}
      </NoteRow>
    );
  if (item.section !== "needs_you" && noteIsAboutAPlace(item.category)) {
    const plan = plans.find((candidate) => candidate.id === item.planId);
    return (
      <NoteRow
        href={href}
        lead={
          <SmallSky place={placeFor(plan?.destination ?? null, home, plan?.startDate ?? null)} at={item.when ?? now}>
            <NoteIcon category={item.category} />
          </SmallSky>
        }
      >
        {words}
      </NoteRow>
    );
  }
  return (
    <NoteRow href={href} icon={noteIcon(item.category)}>
      {words}
    </NoteRow>
  );
}

async function HeadsUpNotes({ user, now, plans, leaveOut }: { user: SessionUser; now: Date; plans: readonly NotePlan[]; leaveOut?: readonly string[] }) {
  const headsUp = await loadHomeHeadsUpPart(user, { now });
  const notes = headsUp.items.filter((item) => item.showOnHome && !leaveOut?.includes(item.ruleId)).slice(0, 3);
  const first = notes.find((item) => item.section === "needs_you");
  // One trip of her own: every note is plainly about it. More than one: each row names its trip.
  const named = plans.filter((plan) => !plan.isExample).length > 1 || new Set(notes.map((item) => item.planId)).size > 1;
  return (
    <>
      <RowList>
        {notes.map((item) => (
          <Note key={item.key} item={item} plans={plans} home={user.home} now={now} glows={item === first} named={named} />
        ))}
        {notes.length === 0 ? (
          <NoteRow href={HEADS_UP} icon={Bell}>
            {headsUp.failed ? (
              // Never "all clear" when nothing was looked at.
              <>
                <strong>Heads up is not available right now.</strong> Your plans are all here. We’ll look again in a few minutes.
              </>
            ) : (
              <>
                <strong>{headsUp.allClear?.headline ?? "Nothing new"}.</strong> {headsUp.allClear?.detail ?? "We’ll tell you when something is worth knowing."}
              </>
            )}
          </NoteRow>
        ) : null}
      </RowList>
      {/* a source that did not answer has no say: an empty list must not read as "no delays" */}
      {!headsUp.failed && headsUp.unavailable.length > 0 ? <FinePrint>We couldn’t reach {headsUp.unavailable.join(", ")} just now. The rest is up to date.</FinePrint> : null}
    </>
  );
}

/**
 * Three Heads up notes and "See all". The one part of Home that waits on the outside world: it
 * streams in by itself. `leaveOut` names rules the screen already says in its own way (travel
 * day's plate is the leave-by note, "A9").
 */
export function HeadsUpSection({ user, now, plans, leaveOut }: { user: SessionUser; now: Date; plans: readonly NotePlan[]; leaveOut?: readonly string[] }) {
  return (
    <Section gap="roomy" aria-labelledby="h-heads">
      <SectionHead roomy id="h-heads" title="Heads up" link={{ href: HEADS_UP, label: "See all", "aria-label": "See all of Heads up" }} />
      <Suspense
        fallback={
          <Loading label="Loading Heads up">
            <SkeletonRows rows={3} />
          </Loading>
        }
      >
        <HeadsUpNotes user={user} now={now} plans={plans} leaveOut={leaveOut} />
      </Suspense>
    </Section>
  );
}

/* ---------- Your sky ---------- */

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

async function KeptStrip({ user, now, coming }: { user: SessionUser; now: Date; coming?: string }) {
  let kept: Awaited<ReturnType<typeof loadKeptTrips>>;
  try {
    kept = await loadKeptTrips(user, { now, limit: 6 });
  } catch (error) {
    // Next's own signals travel as errors: let them through. Anything else costs this strip, not the screen.
    unstable_rethrow(error);
    console.error("[home] Your sky could not be loaded:", error instanceof Error ? error.message : error);
    return (
      <YourSkyStrip href={YOUR_SKY} home={skyPlace(user.home)} trips={[]} roomy>
        <b>We couldn’t show your sky just now.</b> Your kept trips are safe. Open it to try again.
      </YourSkyStrip>
    );
  }
  return (
    <YourSkyStrip href={YOUR_SKY} home={skyPlace(user.home)} trips={kept.trips} roomy>
      <KeptWords total={kept.total} coming={coming} />
    </YourSkyStrip>
  );
}

/** The Your sky strip: the six newest kept figures and one sentence. Each kept trip is read in full, so it streams in by itself. */
export function SkySection({ user, now, coming, className }: { user: SessionUser; now: Date; coming?: string; className?: string }) {
  return (
    <Section gap="roomy" className={className} aria-labelledby="h-sky">
      <SectionHead roomy id="h-sky" title="Your sky" link={{ href: YOUR_SKY, label: "Open", "aria-label": "Open your sky" }} />
      <Suspense
        fallback={
          <Loading label="Loading your sky">
            <Skeleton className="h-44 w-full rounded-card" />
          </Loading>
        }
      >
        <KeptStrip user={user} now={now} coming={coming} />
      </Suspense>
    </Section>
  );
}

import { CloudOff, Globe, RotateCw } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ClockPane, WorldClock } from "@/components/sky";
import { FinePrint } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { FlowScaffold } from "@/components/ui/flow";
import { ErrorState, Loading, Skeleton, SkeletonRows } from "@/components/ui/states";
import { loadHomeBase, type HomeClockNow } from "@/features/home/queries";
import { requireUser, type SessionUser } from "@/lib/auth";
import { hasCoordinates } from "@/lib/domain";
import type { CurrentConditionsSignal, SourceResult } from "@/lib/intel/signals";
import { weatherSourceCredit } from "@/lib/intel/sources";
import { requestNow } from "@/lib/request";
import { skyPlace } from "@/lib/sky";
import { clockOptionsFor, localDateOf } from "@/lib/time";
import { AddPlace } from "./add-place";
import { HomeQuestion } from "./home-question";
import { PlacesBoard, type BoardPlace } from "./places-board";
import { listClockTrips, listClocks, loadClockReading } from "./queries";
import { MAX_MANUAL_CLOCKS, planWantsClock, tripForClock, type ClockTrip } from "./rules";
import { homeLine, placeRowWords, reasonNow, tripAnswerWords, type PlaceFacts } from "./words";

// The world-clock screen (DESIGN.md section 9, "The world-clock screen"; described in words,
// not drawn): a screen of its own, reached from any clock on Home and from "Change places".
//
//   back · World clock · close
//   "Your places", and one sentence
//   "Add a place": a field that lists matching cities, within reach at the top (finding D24)
//   every place as a full-width clock, in her order, home first: that place's sky this minute
//     with its weather, the 12-hour time with the 24-hour time beneath, the difference from
//     home, "Tomorrow" or "Yesterday" where the day differs
//   under each, on paper: who is there, with Change (a sheet with three answers). Under the
//     home clock, while her home is only a guess: "Is Chicago home?" (decision 12)
//   at the foot, quiet: "Change the order": the clocks become rows with up, down and Remove
//
// Who is there comes from the Home view (loadHomeBase), so this screen and Home's four clocks
// always say the same thing. The weather is asked for every clock here (Home asks for four),
// each in its own <Suspense>: a clock is drawn at once from the place and the time, and its
// weather line and what falls arrive when the forecast does. A slow answer never holds a clock
// back; without one the clock keeps its plain sky and says nothing about weather.

type Reading = SourceResult<CurrentConditionsSignal> | null;
type Viewer = Pick<SessionUser, "id" | "home" | "units" | "clockShowsWeather" | "timeStyle" | "militaryStyle" | "show24hEverywhere">;
/** A clock as this screen needs it: the Home view's clock, or, if that view cannot be read, the clock alone. */
type ScreenClock = Pick<HomeClockNow, "id" | "place" | "name" | "note" | "reason" | "isHome" | "source" | "plan"> & { who: { line: string } | null };

export function ClocksScreen() {
  return (
    <FlowScaffold tool="World clock" mark={Globe} backHref="/" backLabel="Back to Home" closeHref="/" closeLabel="Close the world clock" title="Your places" lead="Home comes first. The first four show on Home.">
      <Suspense fallback={<ClocksLoading />}>
        <Places />
      </Suspense>
    </FlowScaffold>
  );
}

/** Paper first: a block where each clock will be, at its real size, and the row under it. */
function ClocksLoading() {
  return (
    <Loading label="Loading your places" className="mt-5">
      {/* the "Add a place" field: its label, then the field itself */}
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-2 h-14 w-full rounded-chip" />
      {[0, 1].map((index) => (
        <div key={index} aria-hidden="true" className="mt-5">
          <Skeleton className="h-[15rem] w-full rounded-card" />
          <SkeletonRows rows={1} className="mt-2.5" />
        </div>
      ))}
    </Loading>
  );
}

/** Her clocks could not be read at all. Say so, say nothing is lost, offer the way back. */
function ClocksFailed() {
  return (
    <ErrorState
      className="mt-7"
      icon={CloudOff}
      title="We couldn’t open your clocks just now."
      action={
        <Button kind="primary" size="main" href="/clocks" icon={RotateCw}>
          Try again
        </Button>
      }
      second={
        <Button size="main" href="/">
          Go to Home
        </Button>
      }
    >
      Nothing is lost: your places are saved. It’s usually back within a minute.
    </ErrorState>
  );
}

/** One full-width clock. `who` is the line on the sky; `reading` is its weather, when there is one. */
function Pane({ clock, user, now, who, reading }: { clock: ScreenClock; user: Viewer; now: Date; who: string | null; reading: Reading }) {
  return (
    <WorldClock columns={1}>
      <ClockPane place={skyPlace(clock.place)} name={clock.name} home={clock.isHome} homeTz={user.home.tz} who={who} reading={reading} now={now} clock={clockOptionsFor(user, "clock")} />
    </WorldClock>
  );
}

async function PaneWithWeather({ reading, ...rest }: { clock: ScreenClock; user: Viewer; now: Date; who: string | null; reading: Promise<Reading> }) {
  return <Pane {...rest} reading={await reading} />;
}

/**
 * Where the weather came from, as the sources ask: a line, linked, wherever their data is
 * shown. It waits for every reading, so it has a boundary of its own at the foot of the screen.
 */
async function WeatherCredit({ readings }: { readings: readonly Promise<Reading>[] }) {
  const answered = await Promise.all(readings);
  const credits = new Map<string, { text: string; url: string }>();
  for (const reading of answered) {
    if (!reading?.ok) continue;
    const credit = weatherSourceCredit(reading.data.source);
    credits.set(credit.name, { text: credit.requiredCredit, url: credit.url });
  }
  if (credits.size === 0) return null;
  return (
    <div className="mt-5 text-center">
      <FinePrint>
        {[...credits.values()].map((credit) => (
          // one to a line: each is a link of its own, 44 tall (finding A16)
          <a key={credit.url} href={credit.url} target="_blank" rel="noopener noreferrer" className="mx-auto flex min-h-11 w-fit items-center">
            {credit.text}
          </a>
        ))}
      </FinePrint>
    </div>
  );
}

async function Places() {
  const user = await requireUser("/clocks");
  const now = await requestNow();

  let clocks: ScreenClock[];
  let trips: ClockTrip[];
  try {
    trips = await listClockTrips(user);
    try {
      // The Home view: the same clocks with the same people, so both screens agree.
      clocks = (await loadHomeBase(user, { now })).clocks;
    } catch (error) {
      unstable_rethrow(error);
      // Her plans could not be read. The clocks themselves still can: show them without the people.
      console.error("[clocks] who is where could not be worked out:", error instanceof Error ? error.message : error);
      clocks = (await listClocks(user, { now })).map((clock) => ({ ...clock, who: null }));
    }
  } catch (error) {
    // Next's own signals (a redirect, a prerender that must wait) travel as errors: let them through.
    unstable_rethrow(error);
    console.error("[clocks] the clocks could not be loaded:", error instanceof Error ? error.message : error);
    return <ClocksFailed />;
  }

  const today = localDateOf(now, user.home.tz);
  // Asked once per clock, here, and handed to the clock and to the credit line: nothing is asked twice.
  const readings = user.clockShowsWeather ? clocks.map((clock) => loadClockReading(user, clock.place, { now })) : [];

  const places = clocks.map((clock, index): BoardPlace => {
    const trip = clock.isHome ? null : tripForClock({ source: clock.source, planId: clock.plan?.id ?? null, place: clock.place }, trips, today);
    const facts: PlaceFacts = {
      name: clock.name,
      reason: clock.reason,
      note: clock.note,
      who: clock.who?.line ?? null,
      trip: trip ? { title: trip.title, over: !planWantsClock(trip, today) } : null,
    };
    // The line on the sky, exactly as Home's clock has it. Her own clock always has one (finding
    // D9): "You're here", or, while home is only a guess from her phone's clock, the question.
    const who = clock.who?.line ?? (clock.isHome ? homeLine(user.home) : null);
    const plain = <Pane clock={clock} user={user} now={now} who={who} reading={null} />;
    return {
      id: clock.id,
      name: clock.name,
      isHome: clock.isHome,
      reason: clock.reason,
      note: clock.note,
      line: clock.note ?? clock.who?.line ?? null,
      row: placeRowWords(facts),
      now: reasonNow(facts),
      trip: { ...tripAnswerWords(facts), title: trip?.title ?? null },
      // Her home is asked, never assumed: the guess is confirmed, or changed, in one tap from here.
      ask: clock.isHome && !hasCoordinates(user.home) ? <HomeQuestion guess={user.home.name} /> : undefined,
      pane: user.clockShowsWeather ? (
        <Suspense fallback={plain}>
          <PaneWithWeather clock={clock} user={user} now={now} who={who} reading={readings[index]} />
        </Suspense>
      ) : (
        plain
      ),
    };
  });

  const byHand = clocks.filter((clock) => clock.source === "manual" && !clock.isHome).length;
  return (
    <>
      <AddPlace homeTz={user.home.tz} full={byHand >= MAX_MANUAL_CLOCKS} alone={clocks.length <= 1} />
      <PlacesBoard places={places} />
      {readings.length > 0 ? (
        <Suspense fallback={null}>
          <WeatherCredit readings={readings} />
        </Suspense>
      ) : null}
    </>
  );
}

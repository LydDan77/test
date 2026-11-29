import { ArrowRight, ArrowUpRight, Bell, CloudOff, RotateCw, Telescope } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { Mark } from "@/components/brand/mark";
import { SmallSky } from "@/components/sky";
import { Assure } from "@/components/ui/flow";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { NoteIcon, noteIcon, noteIsAboutAPlace } from "@/components/ui/note-icons";
import { BringRow, RowList } from "@/components/ui/rows";
import { ClosingLine, Lead, Section } from "@/components/ui/section";
import { EmptyState, ErrorState, Loading, Skeleton, SkeletonCard } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import { toolMeta } from "@/components/ui/tools";
import { curly } from "@/features/plans/words";
import { KEPT_RULE } from "@/features/sky/keep";
import { requireUser, type SessionUser } from "@/lib/auth";
import { ALL_CLEAR_WORDS, type BriefingItem } from "@/lib/intel/briefing-types";
import { listOf } from "@/lib/people/text";
import { requestNow } from "@/lib/request";
import { skyPlace } from "@/lib/sky";
import { localDateOf, zonedToUtc } from "@/lib/time";
import { HeadsUpBoard, NoteSection, type BoardNote } from "./board";
import { BringBack, PutAwayButton, ShowAgain } from "./note-controls";
import { loadHeadsUpPage, type HeadsUpPage } from "./queries";
import { canMute, canPutAway, foldWords, groupsOf, KIND_NOTES, kindNotesFirst, leadSentence, putAwayWord, readLines, somethingIsFolded, sourceWords, toolOfNote, whyWords, type HeadsUpGroup } from "./words";

// Heads up (DESIGN.md sections 7, 10 and 12; drawn in 4-heads-up.png). Plain paper:
// deliberately the plainest screen, for a list she reads when something might be wrong.
//
//   <Page>
//     <ScreenTitle title="Heads up" />
//     <Suspense fallback={<HeadsUpLoading />}><HeadsUpScreen /></Suspense>
//   </Page>
//
// Its groups, in this order (see groupsOf in ./words):
//
//   Today            on a travel day and during the trip: what is happening today comes first
//   Needs you        each plan's one next thing. The first is the one gold card on the screen
//   Also left to do  the other things left that have come close to their day
//   Good to know     notes that ask nothing of her
//   In the news      at most three headlines
//
// A card is its picture, its title, one line, two quiet lines (why she is seeing it; where it
// came from and when, unless that is her own plan) and at most one button. A card carries no
// label of its own: its group's heading has said what it is. Anything that is not a plan's
// next thing has one round tick in its corner, which puts it away.
//
// The screen closes with "That's everything." only when nothing is waiting behind a pill, and
// then with what was read to make the list and what Heads up cannot see (decision 15).
//
// The list waits on outside sources (the weather, the airports, the news), so the whole of it
// streams in behind its own skeleton; the title is on screen at once. A source that did not
// answer is named in one calm line. If all of it failed the screen says so and never "all clear".
//
// On a computer, from 1340 wide, the list is two columns: what is hers to do on the left
// (Today, Needs you, Also left to do), what is only to read on the right.

/** Who is looking: where "today" is read, and how they like a time written. */
type Viewer = Pick<SessionUser, "home" | "timeStyle" | "militaryStyle" | "show24hEverywhere">;

/** The list, loading: the sentence, a heading, and cards at their real size. No shimmer, no spinner. */
export function HeadsUpLoading() {
  return (
    <Loading label="Loading Heads up">
      <Skeleton className="mt-3 h-5 w-11/12" />
      <Skeleton className="mt-9 mb-3.5 h-6 w-32" />
      <SkeletonCard lines={3} action />
      <Skeleton className="mt-9 mb-3.5 h-6 w-36" />
      <SkeletonCard lines={3} />
      <SkeletonCard lines={2} className="mt-2.5" />
    </Loading>
  );
}

export async function HeadsUpScreen() {
  const user = await requireUser("/heads-up");
  const now = await requestNow();
  return <HeadsUpList headsUp={await loadHeadsUpPage(user, { now })} user={user} now={now} />;
}

/**
 * The list itself, from what loadHeadsUpPage() gave: everything under the title. It loads
 * nothing, so the gallery can show it in every state (/dev/kit/heads-up/states).
 */
export function HeadsUpList({ headsUp, user, now }: { headsUp: HeadsUpPage; user: Viewer; now: Date }) {
  if (headsUp.failed) {
    return (
      <Section>
        <ErrorState
          icon={CloudOff}
          title="Heads up is not available right now."
          action={
            <Button kind="primary" size="main" href="/heads-up" icon={RotateCw}>
              Try again
            </Button>
          }
          second={
            <Button size="main" href="/plans" iconEnd={ArrowRight}>
              Open your trips
            </Button>
          }
        >
          We couldn’t check on your plans just now. Nothing was lost, and everything in your trips is where you left it.
        </ErrorState>
      </Section>
    );
  }

  const groups = groupsOf(headsUp.sections);
  const count = (key: HeadsUpGroup["key"]) => groups.find((group) => group.key === key)?.items.length ?? 0;
  const all = groups.flatMap((group) => group.items);
  const open = all.length;
  // the one card that glows: the first thing that needs her
  const first = groups.find((group) => group.key === "needs_you")?.items[0]?.key ?? null;
  const clear = headsUp.allClear;
  const severalPlans = new Set(all.map((item) => item.planId)).size > 1;
  const section = (group: HeadsUpGroup) => (
    <NoteSection
      key={group.key}
      group={group.key}
      title={group.title}
      star={group.key === "needs_you"}
      shown={group.shown}
      more={foldWords(group)}
      notes={group.items.map((item, index): BoardNote => ({ key: item.key, node: <Note item={item} glow={item.key === first} group={group.key} index={index} severalPlans={severalPlans} user={user} now={now} places={headsUp.places} /> }))}
    />
  );
  // On a computer: hers to do on the left, only to read on the right. One column when either side is empty.
  const doing = groups.filter((group) => group.key === "today" || group.key === "needs_you" || group.key === "left");
  const reading = groups.filter((group) => group.key === "good_to_know" || group.key === "in_the_news");
  const twoColumns = doing.length > 0 && reading.length > 0;
  const foot = readLines(headsUp.read);

  return (
    <>
      <Lead className="mt-1.5">
        {leadSentence({ needsYou: count("needs_you"), today: count("today"), left: count("left"), notes: count("good_to_know") + count("in_the_news"), exampleOnly: open > 0 && all.every((item) => item.example) })}
      </Lead>
      {/* a source that did not answer has no say: an empty list must never read as "no delays" */}
      {headsUp.unavailable.length > 0 ? <Assure icon={CloudOff}>We couldn’t reach {listOf(headsUp.unavailable.map(lowerFirst))} just now. The rest is up to date.</Assure> : null}

      <HeadsUpBoard>
        {open === 0 && clear ? <AllClear clear={clear} /> : null}
        {twoColumns ? (
          <div className="wide:grid wide:grid-cols-2 wide:items-start wide:gap-x-10">
            <div className="min-w-0">{doing.map(section)}</div>
            <div className="min-w-0">{reading.map(section)}</div>
          </div>
        ) : (
          <div className="wide:mx-auto wide:max-w-[720px]">{groups.map(section)}</div>
        )}
      </HeadsUpBoard>

      <div className={cx(!twoColumns && "wide:mx-auto wide:max-w-[720px]")}>
        {/* "That's everything" is only true when nothing waits behind a pill (finding D8) */}
        {somethingIsFolded(groups) ? null : <ClosingLine mark={<Mark size="s" />}>That’s everything. We’ll tell you if anything changes.</ClosingLine>}
        {open > 0 && clear?.next ? <FinePrint className="text-center">{clear.next.text}</FinePrint> : null}
        {foot.length > 0 ? (
          <FinePrint className="mt-5 text-center text-pretty">
            {foot.map((line, index) => (
              <span key={index}>
                {index > 0 ? " " : null}
                {line.before}
                {line.at ? <Time at={line.at} tz={user.home.tz} user={user} /> : null}
                {line.after}
              </span>
            ))}
          </FinePrint>
        ) : null}

        <PutAway headsUp={headsUp} />

        {headsUp.credits.length > 0 ? (
          <FinePrint className="text-center">
            {headsUp.credits.map((credit) => (
              // one to a line: each is a link of its own, 44 tall
              <a key={credit.url} href={credit.url} target="_blank" rel="noopener noreferrer" className="mx-auto flex min-h-11 w-fit items-center">
                {credit.text}
              </a>
            ))}
          </FinePrint>
        ) : null}
      </div>
    </>
  );
}

const lowerFirst = (words: string) => (/^[A-Z][a-z]/.test(words) ? words[0].toLowerCase() + words.slice(1) : words);

/* ---------- nothing at all ---------- */

/** The one calm line for when nothing needs her and nothing is worth knowing: what is so, when we look next, and the one button that helps. */
function AllClear({ clear }: { clear: NonNullable<HeadsUpPage["allClear"]> }) {
  const noPlans = clear.detail === ALL_CLEAR_WORDS.noPlans;
  const noDates = clear.detail === ALL_CLEAR_WORDS.noDates;
  return (
    <Section>
      <EmptyState
        icon={Bell}
        title={`${clear.headline}.`}
        action={
          noPlans ? (
            <Button kind="primary" size="main" href="/plans/new" iconEnd={ArrowRight}>
              Plan something new
            </Button>
          ) : noDates ? (
            <Button kind="primary" size="main" href="/plans" iconEnd={ArrowRight}>
              Open your trips
            </Button>
          ) : undefined
        }
      >
        {/* the sentence under the title has already said that nothing needs her: say what comes next */}
        {noPlans || noDates ? clear.detail : (clear.next?.text ?? "When something needs you, or is just good to know before a trip, you’ll find it here.")}
      </EmptyState>
    </Section>
  );
}

/* ---------- one note ---------- */

function Note({
  item,
  glow,
  group,
  index,
  severalPlans,
  user,
  now,
  places,
}: {
  item: BriefingItem;
  glow: boolean;
  /** The group its card stands in, and its place there: where the Undo strip stands after it. */
  group: HeadsUpGroup["key"];
  index: number;
  /** True when the list holds notes of more than one plan: every card then names its trip. */
  severalPlans: boolean;
  user: Viewer;
  now: Date;
  places: HeadsUpPage["places"];
}) {
  const tz = user.home.tz;
  const source = sourceWords(item, now, tz);
  const action = item.action;
  const kind = glow ? "primary" : "soft";
  const tool = toolOfNote(item);
  // The library writes with a straight apostrophe; the screen curls it, as the trip's own rows do.
  const headline = curly(item.headline);

  let lead: ReactNode;
  if (item.ruleId === KEPT_RULE) {
    // a kept trip is in the sky over home: that sky, late tonight
    lead = (
      <SmallSky place={skyPlace(user.home)} at={zonedToUtc(`${localDateOf(now, tz)}T23:30`, tz)}>
        <Telescope strokeWidth={2} aria-hidden="true" />
      </SmallSky>
    );
  } else if (!glow && noteIsAboutAPlace(item.category)) {
    // a note about a place leads with that place's sky at the moment it is about
    const plan = places[item.planId];
    lead = (
      <SmallSky place={skyPlace(plan?.destination ?? user.home, { date: plan?.startDate ?? undefined })} at={item.when ?? now}>
        <NoteIcon category={item.category} />
      </SmallSky>
    );
  }

  return (
    <ItemCard
      as="article"
      next={glow}
      // a booking or a to-do shows its tool's own icon (a car, a plane); every other kind of note, its kind's
      icon={((item.category === "deadline" || item.chore) && tool ? toolMeta(tool).icon : null) ?? noteIcon(item.category)}
      lead={lead}
      title={headline}
      text={item.detail ? curly(item.detail) : undefined}
      why={curly(whyWords(item, severalPlans))}
      from={
        source ? (
          <>
            {source.text}
            {source.at ? (
              <>
                {" "}
                <Time at={source.at} tz={tz} user={user} />
              </>
            ) : null}
          </>
        ) : undefined
      }
      // A plan's next thing cannot be put away: it leaves when the thing itself is done.
      corner={
        canPutAway(item) ? (
          <PutAwayButton note={{ key: item.key, bucket: item.bucket, headline, planId: item.planId, planTitle: item.planTitle, category: item.category }} group={group} index={index} mute={canMute(item)} />
        ) : undefined
      }
      action={
        action ? (
          action.external ? (
            <Button kind={kind} href={action.href} external iconEnd={ArrowUpRight}>
              {curly(action.label)}
            </Button>
          ) : (
            <Button kind={kind} href={action.href as Route} iconEnd={ArrowRight}>
              {curly(action.label)}
            </Button>
          )
        ) : undefined
      }
    />
  );
}

/* ---------- at the foot: what was put away, and what was stopped ---------- */

function PutAway({ headsUp }: { headsUp: HeadsUpPage }) {
  const { putAway, muted } = headsUp;
  const count = putAway.length + muted.length;
  if (count === 0) return null;
  return (
    <Section aria-labelledby="h-put-away">
      <h2 id="h-put-away" className="sr-only">
        What you put away
      </h2>
      <MoreFold more={`What you put away (${count})`} fewer="Hide what you put away">
        <RowList as="ul" className="mt-2.5" aria-labelledby="h-put-away">
          {putAway.map((item) => (
            <BringRow
              key={item.key}
              title={curly(item.headline)}
              status={
                <Status kind={item.state === "done" ? "done" : "none"}>
                  {putAwayWord(item.state)} · {curly(item.why)}
                </Status>
              }
              action={<BringBack itemKey={item.key} headline={curly(item.headline)} />}
            />
          ))}
          {muted.map((mute) => (
            <BringRow
              key={`${mute.planId}:${mute.category}`}
              title={`${kindNotesFirst(mute.category)} are off`}
              status={<Status kind="none">For {mute.planTitle}</Status>}
              action={<ShowAgain planId={mute.planId} category={mute.category} what={`${KIND_NOTES[mute.category]} for ${mute.planTitle}`} />}
            />
          ))}
        </RowList>
      </MoreFold>
    </Section>
  );
}

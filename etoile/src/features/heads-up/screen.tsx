import { ArrowRight, ArrowUpRight, Bell, CloudOff, RotateCw, Telescope } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { Mark } from "@/components/brand/mark";
import { SmallSky } from "@/components/sky";
import { Assure } from "@/components/ui/flow";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { LevelMark } from "@/components/ui/heads-up-parts";
import { NoteIcon, noteIcon, noteIsAboutAPlace } from "@/components/ui/note-icons";
import { BringRow, RowList } from "@/components/ui/rows";
import { ClosingLine, Lead, Section } from "@/components/ui/section";
import { EmptyState, ErrorState, Loading, Skeleton, SkeletonCard } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import { toolMeta } from "@/components/ui/tools";
import { KEPT_RULE } from "@/features/sky/keep";
import { requireUser, type SessionUser } from "@/lib/auth";
import { ALL_CLEAR_WORDS, CATEGORY_WORDS, SEVERITY_WORDS, type BriefingItem, type BriefingSectionKey } from "@/lib/intel/briefing-types";
import { listOf } from "@/lib/people/text";
import { requestNow } from "@/lib/request";
import { skyPlace } from "@/lib/sky";
import { localDateOf, zonedToUtc } from "@/lib/time";
import { HeadsUpBoard, NoteSection, type BoardNote } from "./board";
import { BringBack, NoteControls, ShowAgain } from "./note-controls";
import { loadHeadsUpPage, type HeadsUpPage } from "./queries";
import { canMute, canPutAway, KIND_NOTES, kindNotesFirst, leadSentence, putAwayWord, shownBeforeFold, sourceWords, toolOfNote } from "./words";

// Heads up (DESIGN.md sections 7, 10 and 12; drawn in 4-heads-up.png): Needs you, Good to
// know, In the news. Plain paper: deliberately the plainest screen, for a list she reads when
// something might be wrong.
//
//   <Page>
//     <ScreenTitle title="Heads up" />
//     <Suspense fallback={<HeadsUpLoading />}><HeadsUpScreen /></Suspense>
//   </Page>
//
// One thing glows: the first thing that needs her is the gold card, with a filled button.
// Every card after it, a second thing that needs her included, is white with a soft button.
// Every note says why she is seeing it, where it came from and when that was checked, and
// carries one quiet line at its foot: "Why am I seeing this?" and, for anything that is not a
// plan's next thing, "Done".
//
// The list waits on outside sources (the weather, the airports, the news), so the whole of it
// streams in behind its own skeleton; the title is on screen at once. A source that did not
// answer is named in one calm line. If all of it failed the screen says so and never "all clear".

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

  const sections = headsUp.sections;
  const open = sections.reduce((count, section) => count + section.items.length, 0);
  // the one card that glows: the first thing that needs her
  const first = sections.find((section) => section.key === "needs_you")?.items[0]?.key ?? null;
  const clear = headsUp.allClear;

  return (
    <>
      <Lead className="mt-1.5">{leadSentence({ needsYou: headsUp.counts.needsYou, open })}</Lead>
      {/* a source that did not answer has no say: an empty list must never read as "no delays" */}
      {headsUp.unavailable.length > 0 ? <Assure icon={CloudOff}>We couldn’t reach {listOf(headsUp.unavailable.map(lowerFirst))} just now. The rest is up to date.</Assure> : null}

      <HeadsUpBoard>
        {open === 0 && clear ? <AllClear clear={clear} /> : null}
        {sections.map((section) => (
          <NoteSection
            key={section.key}
            sectionKey={section.key}
            title={section.title}
            star={section.key === "needs_you"}
            shown={shownBeforeFold(section)}
            notes={section.items.map((item, index): BoardNote => ({ key: item.key, node: <Note item={item} glow={item.key === first} section={section.key} index={index} user={user} now={now} places={headsUp.places} /> }))}
          />
        ))}
      </HeadsUpBoard>

      <PutAway headsUp={headsUp} />

      <ClosingLine mark={<Mark size="s" />}>That’s everything. We’ll tell you if anything changes.</ClosingLine>
      {open > 0 && clear?.next ? <FinePrint className="text-center">{clear.next.text}</FinePrint> : null}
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
  section,
  index,
  user,
  now,
  places,
}: {
  item: BriefingItem;
  glow: boolean;
  section: BriefingSectionKey;
  index: number;
  user: Viewer;
  now: Date;
  places: HeadsUpPage["places"];
}) {
  const tz = user.home.tz;
  const source = sourceWords(item, now, tz);
  const from = (
    <>
      {source.text}
      {source.at ? (
        <>
          {" "}
          <Time at={source.at} tz={tz} user={user} />
        </>
      ) : null}
    </>
  );
  const level = `${SEVERITY_WORDS[item.severity]}${item.reopened ? " · back again" : ""}`;
  const action = item.action;
  const kind = glow ? "primary" : "soft";
  const tool = toolOfNote(item);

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
      icon={(item.category === "deadline" && tool ? toolMeta(tool).icon : null) ?? noteIcon(item.category)}
      lead={lead}
      title={
        <>
          {/* the level is said with a word and a shape, and only when it is more than good to know */}
          {item.severity !== "info" || item.reopened ? (
            <LevelMark level={item.severity} onGlow={glow} className="mb-0.5">
              {level}
            </LevelMark>
          ) : null}
          {item.headline}
        </>
      }
      text={item.detail ?? undefined}
      why={item.why}
      from={from}
      action={
        <NoteControls
          note={{ key: item.key, bucket: item.bucket, headline: item.headline, planId: item.planId, planTitle: item.planTitle, category: item.category }}
          section={section}
          index={index}
          glow={glow}
          putAway={canPutAway(item)}
          mute={canMute(item)}
          kicker={
            <LevelMark level={item.severity} className="text-15">
              {SEVERITY_WORDS[item.severity]} · {CATEGORY_WORDS[item.category].replace(/'/g, "’")}
            </LevelMark>
          }
          why={
            <>
              {item.explain} {from}.
            </>
          }
          source={item.source.url && item.category !== "news" ? { name: item.source.name, url: item.source.url } : null}
        >
          {action ? (
            action.external ? (
              <Button kind={kind} href={action.href} external iconEnd={ArrowUpRight}>
                {action.label}
              </Button>
            ) : (
              <Button kind={kind} href={action.href as Route} iconEnd={ArrowRight}>
                {action.label}
              </Button>
            )
          ) : null}
        </NoteControls>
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
              title={item.headline}
              status={
                <Status kind={item.state === "done" ? "done" : "none"}>
                  {putAwayWord(item.state)} · {item.why}
                </Status>
              }
              action={<BringBack itemKey={item.key} headline={item.headline} />}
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

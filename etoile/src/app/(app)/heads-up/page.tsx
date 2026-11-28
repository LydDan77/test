import { ArrowRight, ArrowUpRight, Bell } from "lucide-react";
import type { Metadata, Route } from "next";
import { Suspense } from "react";
import { Mark } from "@/components/brand/mark";
import { Page } from "@/components/shell/page";
import { SmallSky } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { NoteIcon, noteIcon, noteIsAboutAPlace } from "@/components/ui/note-icons";
import { ClosingLine, Lead, ScreenTitle, Section, SectionHead } from "@/components/ui/section";
import { EmptyState, Loading, SkeletonCard } from "@/components/ui/states";
import { Time } from "@/components/ui/time";
import { loadHeadsUp } from "@/features/heads-up/queries";
import { listPlans } from "@/features/plans/queries";
import { requireUser, type SessionUser } from "@/lib/auth";
import { countWord } from "@/lib/constellation";
import type { BriefingItem, BriefingSection } from "@/lib/intel/briefing-types";
import { requestNow } from "@/lib/request";
import { skyPlace, type SkyPlace } from "@/lib/sky";

export const metadata: Metadata = { title: "Heads up" };

// Heads up (DESIGN.md sections 7 and 10; drawn in 4-heads-up.png): Needs you, Good to know,
// In the news. Plain paper: deliberately the plainest screen, for a list she reads when
// something might be wrong.
//
// One thing glows: the first thing that needs her is the gold card, with its own icon, a
// plain sentence, why, where it came from and a filled button. Every card after it, a second
// thing that needs her included, is white with a soft button. Every item says why she is
// seeing it and where it came from.

export default function HeadsUpPage() {
  return (
    <Page>
      <ScreenTitle title="Heads up" />
      <Suspense
        fallback={
          <Loading label="Loading your heads up" className="mt-7">
            <SkeletonCard lines={3} />
            <SkeletonCard lines={2} className="mt-2.5" />
          </Loading>
        }
      >
        <HeadsUp />
      </Suspense>
    </Page>
  );
}

async function HeadsUp() {
  const user = await requireUser("/heads-up");
  const now = await requestNow();
  const [briefing, plans] = await Promise.all([loadHeadsUp(user, { now }).catch(() => null), listPlans(user, { now })]);

  if (!briefing) {
    return (
      <>
        <Lead className="mt-1.5">Heads up is not available right now.</Lead>
        <Section>
          <EmptyState icon={Bell} title="We couldn’t check just now.">
            Your plans are all still here. We’ll try again the next time you look.
          </EmptyState>
        </Section>
      </>
    );
  }

  const placeOf = (item: BriefingItem): SkyPlace => {
    const plan = plans.find((candidate) => candidate.id === item.planId);
    return skyPlace(plan?.destination ?? user.home, { date: plan?.startDate ?? undefined });
  };
  const sections = briefing.sections.filter((section) => section.items.length > 0);
  const needs = briefing.counts.needsYou;
  const more = briefing.counts.open > needs;
  // the one card that glows: the first thing that needs her
  const first = briefing.sections.find((section) => section.key === "needs_you")?.items[0]?.key ?? null;

  return (
    <>
      <Lead className="mt-1.5">
        {needs === 0 ? "Nothing needs you right now." : needs === 1 ? "Just one thing needs you." : `${countWord(needs)} things need you.`}
        {more ? (needs === 0 ? " Here’s what is good to know." : " The rest is just good to know.") : ""}
      </Lead>

      {sections.length === 0 ? (
        <Section>
          <EmptyState icon={Bell} title={`${briefing.allClear?.headline ?? "All quiet"}.`}>
            {briefing.allClear?.next?.text ?? "When something needs you, or is just good to know before a trip, you’ll find it here."}
          </EmptyState>
        </Section>
      ) : null}

      {sections.map((section) => (
        <Group key={section.key} section={section} first={first} user={user} now={now} placeOf={placeOf} />
      ))}

      {briefing.unavailable.length > 0 ? <p className="mt-5 px-1 text-15 text-ink-3">We couldn’t reach: {briefing.unavailable.join(", ")}. The rest is up to date.</p> : null}
      <ClosingLine mark={<Mark size="s" />}>That’s everything. We’ll tell you if anything changes.</ClosingLine>
    </>
  );
}

function Group({ section, first, user, now, placeOf }: { section: BriefingSection; first: string | null; user: SessionUser; now: Date; placeOf: (item: BriefingItem) => SkyPlace }) {
  const id = `h-${section.key}`;
  return (
    <Section aria-labelledby={id}>
      <SectionHead id={id} title={section.title} star={section.key === "needs_you"} />
      <div className="flex flex-col gap-2.5">
        {section.items.map((item) => {
          const next = item.key === first;
          const action = item.action;
          return (
            <ItemCard
              key={item.key}
              as="article"
              next={next}
              icon={noteIcon(item.category)}
              // a note about a place leads with that place's sky at the moment it is about
              lead={
                !next && noteIsAboutAPlace(item.category) ? (
                  <SmallSky place={placeOf(item)} at={item.when ?? now}>
                    <NoteIcon category={item.category} />
                  </SmallSky>
                ) : undefined
              }
              title={item.headline}
              text={item.detail ?? undefined}
              why={item.why}
              from={
                item.source.name === "Your plan" ? (
                  "From your plan"
                ) : (
                  <>
                    From {item.source.name}, {item.source.stale ? "as of" : "checked"} <Time at={item.source.asOf} tz={user.home.tz} user={user} />
                  </>
                )
              }
              action={
                action ? (
                  action.external ? (
                    <Button kind={next ? "primary" : "soft"} href={action.href} external iconEnd={ArrowUpRight}>
                      {action.label}
                    </Button>
                  ) : (
                    <Button kind={next ? "primary" : "soft"} href={action.href as Route} iconEnd={ArrowRight}>
                      {action.label}
                    </Button>
                  )
                ) : undefined
              }
            />
          );
        })}
      </div>
    </Section>
  );
}

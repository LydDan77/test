import { Luggage } from "lucide-react";
import type { Metadata, Route } from "next";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { PlanThumbnail, YourSkyStrip } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { PlanRow } from "@/components/ui/rows";
import { Lead, ScreenTitle, Section, SectionHead } from "@/components/ui/section";
import { EmptyState, Loading, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { KeptWords } from "@/features/home/home";
import { loadKeptTrips } from "@/features/home/kept";
import { findPlanData, listPlans } from "@/features/plans/queries";
import { planViewFrom } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { countWord, seedFromId } from "@/lib/constellation";
import { requestNow } from "@/lib/request";
import { firstNightAt, skyPlace } from "@/lib/sky";

export const metadata: Metadata = { title: "Trips" };

// Trips (DESIGN.md section 10; not drawn): "Trips" and one sentence ("Two coming up. Six in
// your sky."); under "Coming up", one row per plan, soonest first: a 92px picture of its
// figure, its name, place and dates, and its next thing with the ringed star, or "All set"
// with a tick; then the Your sky strip exactly as on Home. No filters, no tabs within the tab.
// A trip that is over is not in this list: it is kept in Your sky.

export default function TripsPage() {
  return (
    <Page>
      <ScreenTitle title="Trips" />
      <Suspense
        fallback={
          <Loading label="Loading your trips" className="mt-7">
            <SkeletonRows rows={2} />
          </Loading>
        }
      >
        <Trips />
      </Suspense>
    </Page>
  );
}

async function Trips() {
  const user = await requireUser("/plans");
  const now = await requestNow();
  const list = (await listPlans(user, { now })).filter((plan) => plan.status === "in_progress" || plan.status === "upcoming" || plan.status === "draft");
  const [rows, kept] = await Promise.all([
    Promise.all(
      list.map(async (item) => {
        const data = await findPlanData(user, item.id);
        return data ? { item, view: planViewFrom(data, user, { now }) } : null;
      }),
    ),
    loadKeptTrips(user, { now, limit: 6 }),
  ]);
  const plans = rows.filter((row) => row !== null);

  if (plans.length === 0 && kept.total === 0) {
    return (
      <Section>
        <EmptyState
          icon={Luggage}
          title="Nothing planned yet."
          action={
            <Button kind="primary" size="main" href="/plans/new">
              Plan something new
            </Button>
          }
        >
          A trip, a family get-together or work travel: it shows up here once you start one.
        </EmptyState>
      </Section>
    );
  }

  return (
    <>
      <Lead className="mt-1.5">
        {plans.length === 0 ? "Nothing coming up." : `${countWord(plans.length)} coming up.`}
        {kept.total > 0 ? ` ${countWord(kept.total)} in your sky.` : ""}
      </Lead>

      {plans.length > 0 ? (
        <Section aria-labelledby="h-coming">
          <SectionHead id="h-coming" title="Coming up" />
          <div className="flex flex-col gap-3">
            {plans.map(({ item, view }) => {
              const place = skyPlace(view.plan.destination ?? user.home, { date: view.plan.startDate ?? undefined });
              const next = view.thingsLeft.next;
              return (
                <PlanRow
                  key={view.plan.id}
                  href={view.plan.href as Route}
                  thumb={<PlanThumbnail place={place} night={firstNightAt(place, view.plan.startDate, now)} seed={seedFromId(view.plan.id)} stars={view.figure.stars} />}
                  name={view.plan.title}
                  where={[view.plan.placeText, view.plan.datesText].filter(Boolean).join(" · ") || "No dates yet"}
                  status={
                    <span className="flex flex-col items-start gap-1.5">
                      {next ? <Status kind="next">{next.sentence}</Status> : view.thingsLeft.count === 0 ? <Status kind="done">All set</Status> : <Status kind="going">{view.thingsLeft.headline}</Status>}
                      {/* the plan every new account starts with says what it is */}
                      {item.isExample ? <Tag>Example</Tag> : null}
                    </span>
                  }
                />
              );
            })}
          </div>
        </Section>
      ) : null}

      <Section aria-labelledby="h-sky">
        <SectionHead id="h-sky" title="Your sky" link={{ href: "/you/sky", label: "Open" }} />
        <YourSkyStrip href="/you/sky" home={skyPlace(user.home)} trips={kept.trips}>
          <KeptWords total={kept.total} coming={plans[0]?.view.plan.title} />
        </YourSkyStrip>
      </Section>
    </>
  );
}

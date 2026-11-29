import { ArrowRight, UsersRound } from "lucide-react";
import type { Route } from "next";
import { Suspense } from "react";
import { FinePrint } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { FlowScaffold } from "@/components/ui/flow";
import { Loading, Skeleton, SkeletonRows } from "@/components/ui/states";
import { findPlanData } from "@/features/plans/queries";
import { planViewFrom } from "@/features/plans/view";
import { requirePlan, requireUser } from "@/lib/auth";
import { firstNames, listOf } from "@/lib/people/text";
import { requestNow } from "@/lib/request";
import { notFound } from "next/navigation";
import { whoWasThere, YOUR_SKY } from "./keep";
import { WhoWasThereForm } from "./who-was-there-form";

// "Who was there?" (finding F45): one step, over Your sky, asked once after a get-together.
// What is kept is who came. A guest who said "maybe", or never replied, is not in the picture
// unless she says they were there; so before the keepsake is sent she is asked, on paper, and
// goes back to her sky with them in it.
//
//   /plans/<id>/keepsake/who
//
// The page is the static shell (the question); who is asked about streams in.

type Params = Promise<{ planId: string }>;

export function WhoWasThereScreen({ params }: { params: Params }) {
  return (
    <FlowScaffold
      tool="Your sky"
      trip="Who was there"
      mark={UsersRound}
      backHref={YOUR_SKY}
      backLabel="Back to your sky"
      closeHref={YOUR_SKY}
      closeLabel="Close"
      title="Who was there?"
      lead="What is kept is who came. Tick everyone who was there, and their star is in the picture for good."
    >
      <Suspense
        fallback={
          <Loading label="Loading who to ask about">
            <div aria-hidden="true" className="mt-6">
              <SkeletonRows rows={2} />
              <Skeleton className="mt-7 h-14 w-full rounded-pill" />
            </div>
          </Loading>
        }
      >
        <Who params={params} />
      </Suspense>
    </FlowScaffold>
  );
}

async function Who({ params }: { params: Params }) {
  const { planId } = await params;
  const user = await requireUser(`/plans/${planId}/keepsake/who`);
  const plan = await requirePlan(user, planId);
  const data = await findPlanData(user, plan.id);
  if (!data) notFound();
  const view = planViewFrom(data, user, { now: await requestNow() });
  const guests = whoWasThere(view);
  const came = data.people.filter((person) => person.rsvpStatus === "yes");

  if (guests.length === 0) {
    // Nothing to ask: everyone answered for themselves (or the plan is not over, or is not a get-together).
    return (
      <>
        <p className="mt-6 text-17 text-ink-2">{view.plan.status === "past" ? "Everyone gave their own answer, so there is nobody to ask about." : "This is asked once the get-together is over."}</p>
        <div className="mt-7 flex">
          <Button kind="primary" size="main" href={(view.plan.status === "past" ? YOUR_SKY : view.plan.href) as Route} iconEnd={ArrowRight}>
            {view.plan.status === "past" ? "Back to your sky" : "Open the trip"}
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <WhoWasThereForm planId={plan.id} guests={guests} />
      {came.length > 0 ? <FinePrint className="mt-5">Already in the picture, because they said they were coming: {listOf(firstNames(came))}.</FinePrint> : null}
    </>
  );
}

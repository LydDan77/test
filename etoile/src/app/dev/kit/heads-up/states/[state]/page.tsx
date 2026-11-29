import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { ScreenTitle } from "@/components/ui/section";
import { HeadsUpList, HeadsUpLoading } from "@/features/heads-up/screen";
import { HEADS_UP_STATES, NOW, VIEWER } from "../../samples";

export const metadata: Metadata = { title: "The kit: Heads up, in every state" };

// /dev/kit/heads-up/states/<state>: the Heads up list itself (the screen's own component) with
// sample content, in the states that are hard to reach by hand: drawn, many, one, after,
// clear, no-plans, no-dates, put-away, failed; and "loading" for its skeleton.
// Its buttons are real, so pressing "Done" here answers "That is no longer on your list".
// Not served in production.

export default function KitHeadsUpStatePage({ params }: PageProps<"/dev/kit/heads-up/states/[state]">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Page>
      <ScreenTitle title="Heads up" />
      <Suspense fallback={<HeadsUpLoading />}>
        <State params={params} />
      </Suspense>
    </Page>
  );
}

async function State({ params }: Pick<PageProps<"/dev/kit/heads-up/states/[state]">, "params">) {
  const { state } = await params;
  if (state === "loading") return <HeadsUpLoading />;
  const sample = HEADS_UP_STATES[state];
  if (!sample) notFound();
  return <HeadsUpList headsUp={sample.headsUp()} user={VIEWER} now={NOW} />;
}

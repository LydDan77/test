import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { ScreenTitle } from "@/components/ui/section";
import { HeadsUpLoading, HeadsUpScreen } from "@/features/heads-up/screen";

export const metadata: Metadata = { title: "Heads up" };

// Heads up (drawn in 4-heads-up.png): Needs you, Good to know, In the news.
// The title is the static shell; the list waits on outside sources (it can take a few
// seconds), so it streams in behind its own calm skeleton. See src/features/heads-up/screen.tsx.

export default function HeadsUpPage() {
  return (
    <Page>
      <ScreenTitle title="Heads up" />
      <Suspense fallback={<HeadsUpLoading />}>
        <HeadsUpScreen />
      </Suspense>
    </Page>
  );
}

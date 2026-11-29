import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { ScreenTitle } from "@/components/ui/section";
import { HeadsUpLoading, HeadsUpScreen } from "@/features/heads-up/screen";

export const metadata: Metadata = { title: "Heads up" };

// Heads up (drawn in 4-heads-up.png): Needs you, Good to know, In the news.
// The title is the static shell; the list waits on outside sources (it can take a few
// seconds), so it streams in behind its own calm skeleton. See src/features/heads-up/screen.tsx.
//
// On a computer from 1340 wide the list is two columns (what is hers to do, what is only to
// read), so the page takes the wide column Home has there; up to 1339 it is the 720 column.

export default function HeadsUpPage() {
  return (
    <Page tab={["Heads up"]} className="wide:px-[max(48px,calc((100vw_-_264px_-_1128px)_/_2))]">
      <ScreenTitle title="Heads up" />
      <Suspense fallback={<HeadsUpLoading />}>
        <HeadsUpScreen />
      </Suspense>
    </Page>
  );
}

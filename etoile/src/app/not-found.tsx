import { Compass } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { PlainScreen } from "@/components/ui/plain-screen";
import { EmptyState } from "@/components/ui/states";
import { getUser } from "@/lib/auth";

export const metadata: Metadata = { title: "We can’t find that page" };

// A wrong or mistyped address anywhere in the app (/you/nothing, /a/b/c): the app's own page,
// in the chosen theme, with a way back. Without this file the framework answers with its own
// black-and-white "404", which has no link at all.
//
// (A one-word address is a shared page's: src/app/(site)/[slug]/not-found.tsx answers those.
// A trip that is not there has its own, under plans/[planId].)

/** For someone signed in, the quickest way back to their plans. Reads the session: inside <Suspense>. */
async function TripsLink() {
  if (!(await getUser())) return null;
  return (
    <Button size="main" href="/plans">
      Open your trips
    </Button>
  );
}

export default function NotFound() {
  return (
    <PlainScreen>
      <EmptyState
        headingLevel="h1"
        icon={Compass}
        title="We can’t find that page."
        action={
          <Button kind="primary" size="main" href="/">
            Go home
          </Button>
        }
        second={
          <Suspense fallback={null}>
            <TripsLink />
          </Suspense>
        }
      >
        The address may be mistyped, or the page may have been moved or taken down. Nothing of yours has changed.
      </EmptyState>
    </PlainScreen>
  );
}

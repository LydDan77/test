import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { Home } from "@/features/home/home";
import { litStar } from "@/features/plans/words";
import { Landing } from "@/features/marketing/landing";
import { getUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";

// "/" is one address with two faces: the landing page for a signed-out visitor, Home for a
// signed-in one. (Two route groups cannot both own "/", so the choice is made here.)
//
// The page function is synchronous and reads nothing at request time: it is the static shell.
// The session is read by a child inside <Suspense>, which streams in. Until it has answered
// there is nothing true to show (the two faces share no part), so the fallback is the bare page.
export default function RootPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense
      fallback={
        <main aria-busy="true" className="min-h-dvh">
          <span className="sr-only">Loading…</span>
        </main>
      }
    >
      <HomeOrLanding searchParams={searchParams} />
    </Suspense>
  );
}

async function HomeOrLanding({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const user = await getUser();
  // The landing page lays itself out: it stands alone, with no tabs.
  if (!user) return <Landing />;
  // Home is a tab: the signed-in shell around it. (Home lays out its own wide column: <Page roomy>.)
  // The current time is request data too: read it here, pass it down.
  // `?lit=car`: she has just come back from booking, and that star blooms on the plate.
  const { lit } = await searchParams;
  return (
    <AppShell>
      <Home user={user} now={await requestNow()} lit={litStar(lit)} />
    </AppShell>
  );
}

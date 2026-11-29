import { Suspense, type ReactNode } from "react";
import { getUser } from "@/lib/auth";
import { ShellNav, ShellNavFallback, SkipToPage } from "./chrome";
import { LiveNeedsYou } from "./live-needs-you";
import { needsYouCount } from "./needs-you";
import { BrandLink } from "./top-bar";

// The signed-in app's frame: the five tabs (a rail from 960 wide) around whatever page is
// showing. Used by src/app/(app)/layout.tsx, and by "/" for a signed-in person (that address
// is shared with the landing page, so it cannot live in the (app) folder).
//
// It is synchronous and reads nothing at request time, so it can be part of a page's static
// shell. The two things that do need the request each sit behind their own <Suspense>: which
// tab is current (the address) and the count on Heads up (the session and the database).
//
// What goes inside:
//   <Page> … </Page>                    a screen with tabs (src/components/shell/page.tsx)
//   <FlowScaffold> … </FlowScaffold>    a guided flow: it stands alone, and the tabs step aside

async function Badge() {
  const user = await getUser();
  if (!user) return null;
  // The number as the page is drawn; <LiveNeedsYou> asks again when she arrives on another
  // screen with tabs (the layout is not drawn again on a page change).
  return <LiveNeedsYou count={await needsYouCount(user)} />;
}

export function AppShell({ children }: { children: ReactNode }) {
  const brand = <BrandLink size="l" />;
  return (
    <>
      {/* The tabs come first in the document: from 960 they are the first thing on the screen,
          and the keyboard should meet things in the order the eye does. One link steps over them. */}
      <SkipToPage />
      <Suspense fallback={<ShellNavFallback brand={brand} />}>
        <ShellNav
          brand={brand}
          badge={
            <Suspense fallback={null}>
              <Badge />
            </Suspense>
          }
        />
      </Suspense>
      {children}
    </>
  );
}

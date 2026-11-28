import { Clock, LogOut, Mail, MapPin, Type } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { Loading, Skeleton, SkeletonRows } from "@/components/ui/states";
import { ThemeChoice } from "@/components/ui/theme-choice";
import { YourSkyStrip } from "@/components/sky";
import { signOut } from "@/features/auth/actions";
import { KeptWords } from "@/features/home/home";
import { loadKeptTrips } from "@/features/home/kept";
import { requireUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";
import { skyPlace } from "@/lib/sky";

export const metadata: Metadata = { title: "You" };

// You (DESIGN.md section 10; not drawn): her initial and her name; what the app knows about
// her as filled-in rows; the theme as three choices; the Your sky strip; "Sign out" as a soft
// button.
//
// Not here yet: a Change pill on each row. Changing the home city, the time style and the rest
// are flows of their own (the actions exist in src/features/settings); a row gains its
// <LookRow change={…}> when its flow has a screen to go to.

export default function YouPage() {
  return (
    <Page>
      <Suspense
        fallback={
          <Loading label="Loading your details">
            <div aria-hidden="true" className="flex items-center gap-3.5 pt-0.5">
              <Skeleton className="size-14 rounded-full" />
              <Skeleton className="h-9 w-44" />
            </div>
            <SkeletonRows rows={2} className="mt-7" />
          </Loading>
        }
      >
        <Profile />
      </Suspense>

      <Section aria-labelledby="h-theme">
        <SectionHead id="h-theme" title="Light or dark" />
        <ThemeChoice label="Light or dark" />
      </Section>

      <Suspense fallback={null}>
        <Kept />
      </Suspense>

      <Section>
        <form action={signOut}>
          <Button type="submit" kind="soft" size="main" icon={LogOut}>
            Sign out
          </Button>
        </form>
      </Section>
    </Page>
  );
}

async function Profile() {
  const user = await requireUser("/you");
  return (
    <>
      <header className="flex items-center gap-3.5 pt-0.5">
        <Avatar name={user.name} size="l" />
        <h1 className="moment min-w-0 text-32 leading-[1.15] [overflow-wrap:anywhere]">{user.name}</h1>
      </header>
      <Section aria-label="About you">
        <LookList>
          <LookRow icon={MapPin} label="Home" value={user.home.name} sub="Your home clock, and where your trips start" />
          <LookRow icon={Mail} label="Email" value={<span className="[overflow-wrap:anywhere]">{user.email}</span>} sub="What you sign in with" />
          <LookRow icon={Clock} label="Times" value={TIME_STYLES[user.timeStyle]} sub={user.show24hEverywhere ? "The 24-hour time is shown everywhere" : "The 24-hour time is shown on your clocks"} />
          <LookRow icon={Type} label="Text size" value="Follows your phone" sub="Make text larger in your phone’s settings and everything here grows with it" />
        </LookList>
      </Section>
    </>
  );
}

const TIME_STYLES = { "12h_with_24h": "9:30 AM, with 0930 beneath", "12h": "9:30 AM", "24h": "09:30" } as const;

/** The Your sky strip, exactly as on Home. */
async function Kept() {
  const user = await requireUser("/you");
  const kept = await loadKeptTrips(user, { now: await requestNow(), limit: 6 });
  return (
    <Section aria-labelledby="h-sky">
      <SectionHead id="h-sky" title="Your sky" link={{ href: "/you/sky", label: "Open" }} />
      <YourSkyStrip href="/you/sky" home={skyPlace(user.home)} trips={kept.trips}>
        <KeptWords total={kept.total} />
      </YourSkyStrip>
    </Section>
  );
}

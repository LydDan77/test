import { DoorOpen, FileDown, Globe, House, KeyRound, LogOut, Mail, Phone, Plane, Type, UserRound, type LucideIcon } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Page } from "@/components/shell/page";
import { YourSkyStrip } from "@/components/sky";
import { FinePrint } from "@/components/ui/asides";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { FlowScaffold } from "@/components/ui/flow";
import { LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Loading, Skeleton, SkeletonCard, SkeletonRows } from "@/components/ui/states";
import { SavedNote } from "@/components/ui/you-parts";
import { signOut } from "@/features/auth/actions";
import { listClocks } from "@/features/clock/queries";
import { KeptWords } from "@/features/home/home";
import { loadKeptTrips } from "@/features/home/kept";
import { requireUser, type SessionUser } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { hasCoordinates } from "@/lib/domain";
import { airportByIata, airportPlaceByIata } from "@/lib/places";
import { placeShortLabel } from "@/lib/places/labels";
import { listOf } from "@/lib/people/text";
import { requestNow } from "@/lib/request";
import { skyPlace } from "@/lib/sky";
import { ChangeAirportForm, ChangeHomeForm, ChangeNameForm, ChangePhoneForm, type YouChange } from "./change-forms";
import { ChangePassword, DeleteAccount, DownloadData, MotionSetting, NewsSources, SignOutEverywhere, ThemeSetting, TimeChoices, WeatherAndUnits } from "./controls";
import { loadAccountContents, loadNewsChoices } from "./queries";
import { accountLosing, countOf, newsSourceWords, userPhone } from "./words";

// You (DESIGN.md section 10; described in words, not drawn): her initial and her name; what
// the app knows about her as filled-in rows, each with Change; how times are shown, the
// weather on her clocks, and which news Heads up reads, each changed where it stands; light or
// dark; the Your sky strip; her data, and the way out.
//
// One thing is changed at a time, and a change says it was saved in words beside it.
//
//   /you                    the screen
//   /you/name, /you/home, /you/airport, /you/phone
//                           one question each, over the screen (back and close, no tabs)
//   /you?saved=home         the screen again, saying what was saved under the rows
//
// What has no column of its own is kept where it fits and read through one function each: her
// phone number with her home place (userPhone), her choice of news sources with her Heads up
// marks (loadNewsChoices).

const CHANGES = ["name", "home", "airport", "phone"] as const;

function readSaved(value: string | string[] | undefined): YouChange | null {
  const one = Array.isArray(value) ? value[0] : value;
  return (CHANGES as readonly string[]).includes(one ?? "") ? (one as YouChange) : null;
}

/** The airport as people say it: "Minneapolis (MSP)". Null when she has none, or its code is not one we know. */
function airportWords(code: string | null): string | null {
  const airport = code ? airportByIata(code) : undefined;
  return airport ? `${airport.city || airport.name} (${airport.iata})` : null;
}

const SAVED: Record<YouChange, (user: SessionUser) => string> = {
  name: (user) => `Saved. You are ${user.name} here now.`,
  home: (user) => {
    const airport = airportWords(user.homeAirportIata);
    return `Saved. Home is ${user.home.name} now, and your home clock moved with it.${airport ? ` Flight searches start from ${airport}.` : ""}`;
  },
  airport: (user) => {
    const airport = airportWords(user.homeAirportIata);
    return airport ? `Saved. Flight searches start from ${airport} now.` : "Saved. You have no home airport for now.";
  },
  phone: (user) => {
    const phone = userPhone(user);
    return phone ? `Saved. Your number is ${phone}.` : "Saved. Your number is gone from here.";
  },
};

/* ---------- the screen ---------- */

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export function YouScreen({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Page>
      <Suspense fallback={<YouLoading />}>
        <About searchParams={searchParams} />
      </Suspense>

      <Section aria-labelledby="h-theme">
        <SectionHead id="h-theme" title="Light or dark" />
        <ThemeSetting label="Light or dark" />
        {/* beside light or dark: the other thing about how it looks that is hers to choose */}
        <div className="mt-2.5">
          <MotionSetting />
        </div>
      </Section>

      <Section aria-labelledby="h-sky">
        <SectionHead id="h-sky" title="Your sky" link={{ href: "/you/sky", label: "Open", "aria-label": "Open your sky" }} />
        <Suspense
          fallback={
            <Loading label="Loading your sky">
              <Skeleton className="h-44 w-full rounded-card" />
            </Loading>
          }
        >
          <Kept />
        </Suspense>
      </Section>

      <Section aria-labelledby="h-account">
        <SectionHead id="h-account" title="Your account" />
        <div className="flex flex-col gap-2.5">
          <ItemCard icon={KeyRound} title="Want a new password?" sub="Changing it signs every other phone and computer out. This one stays signed in." action={<ChangePassword />} />
          <ItemCard icon={FileDown} title="Want a copy of everything?" sub="Your plans, the people in them, your bookings and your clocks, as one file to keep." action={<DownloadData />} />
          <Suspense fallback={<SkeletonCard lines={2} action />}>
            <Leaving />
          </Suspense>
        </div>
        <form action={signOut} className="mt-7 flex">
          <Button type="submit" kind="soft" size="main" icon={LogOut}>
            Sign out
          </Button>
        </form>
        {/* for "I left it signed in somewhere": every device, this one too. It asks first. */}
        <div className="mt-2.5 flex">
          <SignOutEverywhere />
        </div>
      </Section>
    </Page>
  );
}

function YouLoading() {
  return (
    <Loading label="Loading your details">
      <div aria-hidden="true" className="flex items-center gap-3.5 pt-0.5">
        <Skeleton className="size-14 rounded-full" />
        <Skeleton className="h-9 w-44" />
      </div>
      {/* each group at about its real size, so what is under it barely moves when she arrives */}
      <div aria-hidden="true">
        <Skeleton className="mt-10 h-6 w-32" />
        <SkeletonRows rows={6} className="mt-3.5" />
        <Skeleton className="mt-10 h-6 w-52" />
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="mt-2.5 h-[76px] w-full rounded-tile" />
        ))}
        <Skeleton className="mt-3 h-[52px] w-full rounded-pill" />
        <Skeleton className="mt-10 h-6 w-48" />
        <SkeletonRows rows={3} className="mt-3.5" />
        <Skeleton className="mt-10 h-6 w-40" />
        <SkeletonRows rows={3} className="mt-3.5" />
      </div>
    </Loading>
  );
}

async function About({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser("/you");
  const saved = readSaved((await searchParams).saved);
  const airport = airportWords(user.homeAirportIata);
  const phone = userPhone(user);
  return (
    <>
      <header className="flex items-center gap-3.5 pt-0.5">
        <Avatar name={user.name} size="l" />
        <h1 className="moment min-w-0 text-32 leading-[1.15] [overflow-wrap:anywhere]">{user.name}</h1>
      </header>

      <Section aria-labelledby="h-about">
        <SectionHead id="h-about" title="About you" />
        <LookList>
          <LookRow icon={UserRound} label="Name" value={<span className="[overflow-wrap:anywhere]">{user.name}</span>} change={{ href: "/you/name" }} />
          {hasCoordinates(user.home) ? (
            <LookRow icon={House} label="Home" value={<span className="[overflow-wrap:anywhere]">{placeShortLabel(user.home)}</span>} sub="Sets your home clock, and where your trips start" change={{ href: "/you/home" }} />
          ) : (
            // Only a guess from her phone's clock so far: it says so, and Change is where she says where home is (decision 12).
            <LookRow icon={House} label="Home" value={<span className="[overflow-wrap:anywhere]">{user.home.name}, as a guess</span>} sub="From your phone’s clock. Say where home is, and your clock has weather and your trips know where they start" change={{ href: "/you/home" }} />
          )}
          <LookRow icon={Plane} label="Home airport" value={airport ?? "None chosen"} sub="Where flight searches start" change={{ href: "/you/airport" }} />
          <LookRow icon={Phone} label="Phone" value={phone ?? "Not added"} sub="Only you see it" change={{ href: "/you/phone" }} />
          <LookRow icon={Mail} label="Email" value={<span className="[overflow-wrap:anywhere]">{user.email}</span>} sub="What you sign in with" />
          <LookRow icon={Type} label="Text size" value="Follows your phone" sub="Make text larger in your phone’s settings and everything here grows with it" />
        </LookList>
        <SavedNote>{saved ? SAVED[saved](user) : null}</SavedNote>
      </Section>

      <Section aria-labelledby="h-times">
        <SectionHead id="h-times" title="How times are shown" />
        <TimeChoices labelledBy="h-times" style={user.timeStyle} military={user.militaryStyle} everywhere={user.show24hEverywhere} />
      </Section>

      <Section aria-labelledby="h-clocks">
        <SectionHead id="h-clocks" title="Clocks and weather" />
        <Suspense fallback={<SkeletonRows rows={1} />}>
          <Places user={user} />
        </Suspense>
        <div className="mt-2.5">
          <WeatherAndUnits weather={user.clockShowsWeather} units={user.units} />
        </div>
      </Section>

      <Section aria-labelledby="h-news">
        <SectionHead id="h-news" title="Heads up reads" />
        <SectionSub>Headlines come only from these, and only when one touches a trip. They all start switched on.</SectionSub>
        <Suspense fallback={<SkeletonRows rows={3} />}>
          <News user={user} />
        </Suspense>
      </Section>
    </>
  );
}

/** Her places, in one row: how many, and which, with Change leading to the world clock. */
async function Places({ user }: { user: SessionUser }) {
  let names: string[];
  try {
    names = (await listClocks(user, { now: await requestNow() })).map((clock) => clock.name);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[you] the clocks could not be listed:", error instanceof Error ? error.message : error);
    names = [];
  }
  const shown = names.slice(0, 3);
  const more = names.length - shown.length;
  const which = names.length === 0 ? "Open it to see your places" : more > 0 ? `${shown.join(", ")} and ${more} more` : listOf(shown);
  return (
    <LookList>
      <LookRow icon={Globe} label="World clock" value={names.length > 0 ? countOf(names.length, "place") : "Your places"} sub={<span className="[overflow-wrap:anywhere]">{which}</span>} change={{ href: "/clocks" }} />
    </LookList>
  );
}

async function News({ user }: { user: SessionUser }) {
  let choices: Awaited<ReturnType<typeof loadNewsChoices>>;
  try {
    choices = await loadNewsChoices(user.id);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[you] the news choices could not be read:", error instanceof Error ? error.message : error);
    return <FinePrint>We couldn’t show your news sources just now. Nothing changed: they are as you left them.</FinePrint>;
  }
  // A publisher's name as the rest of the app writes names: with a curly apostrophe.
  return <NewsSources sources={choices.map(({ source, on }) => ({ id: source.id, name: source.name.replace(/'/g, "’"), sub: newsSourceWords(source.kind), on }))} />;
}

/** The Your sky strip, exactly as on Home. */
async function Kept() {
  const user = await requireUser("/you");
  let kept: Awaited<ReturnType<typeof loadKeptTrips>>;
  try {
    kept = await loadKeptTrips(user, { now: await requestNow(), limit: 6 });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[you] Your sky could not be loaded:", error instanceof Error ? error.message : error);
    return (
      <YourSkyStrip href="/you/sky" home={skyPlace(user.home)} trips={[]}>
        <b>We couldn’t show your sky just now.</b> Your kept trips are safe. Open it to try again.
      </YourSkyStrip>
    );
  }
  return (
    <YourSkyStrip href="/you/sky" home={skyPlace(user.home)} trips={kept.trips}>
      <KeptWords total={kept.total} />
    </YourSkyStrip>
  );
}

/** "Delete my account", with what would go counted from what the account really holds. */
async function Leaving() {
  const user = await requireUser("/you");
  let losing: string;
  try {
    losing = accountLosing(await loadAccountContents(user.id));
  } catch (error) {
    unstable_rethrow(error);
    console.error("[you] the account could not be counted:", error instanceof Error ? error.message : error);
    losing = "every plan with everyone and everything in it, the pages you made to share, your clocks and everything kept in your sky";
  }
  return (
    <ItemCard
      icon={DoorOpen}
      title={`Leaving ${BRAND.name} for good?`}
      sub="Deleting your account removes everything in it. We’ll ask first, and say exactly what would go."
      action={<DeleteAccount losing={losing} />}
    />
  );
}

/* ---------- one thing, changed ---------- */

const CHANGE: Record<YouChange, { tool: string; icon: LucideIcon; title: string; lead: string }> = {
  name: { tool: "Your name", icon: UserRound, title: "What should we call you?", lead: "Your first name is how Home greets you, and how the pages you share sign off." },
  home: { tool: "Home city", icon: House, title: "Where’s home?", lead: "Your home clock moves with it, the other clocks count their hours from it, and flight searches start from its airport." },
  airport: { tool: "Home airport", icon: Plane, title: "Which airport do you fly from?", lead: "Flight searches start from it. Your home city picks the main airport nearby; say so here if you fly from another." },
  phone: { tool: "Phone number", icon: Phone, title: "What’s your phone number?", lead: "Kept with your account, where only you see it. It is never on a page you share unless you put it there." },
};

/** The screen of one change: the question, and its one field. The page is the static shell; her current answer streams into the form. */
export function ChangeYouScreen({ what }: { what: YouChange }) {
  const copy = CHANGE[what];
  return (
    <FlowScaffold tool={copy.tool} trip="You" mark={copy.icon} backHref="/you" backLabel="Back to You" closeHref="/you" closeLabel="Close" title={copy.title} lead={copy.lead}>
      <Suspense
        fallback={
          <Loading label="Loading what we have">
            <div aria-hidden="true" className="mt-6">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-2 h-14 w-full rounded-chip" />
              <Skeleton className="mt-7 h-14 w-full rounded-pill" />
            </div>
          </Loading>
        }
      >
        <ChangeForm what={what} />
      </Suspense>
    </FlowScaffold>
  );
}

async function ChangeForm({ what }: { what: YouChange }): Promise<ReactNode> {
  const user = await requireUser(`/you/${what}`);
  switch (what) {
    case "name":
      return <ChangeNameForm name={user.name} />;
    case "home": {
      // A home chosen from the list has coordinates; the one guessed at sign-up is a zone's city and nothing more.
      const chosen = user.home.lat !== undefined && user.home.lon !== undefined;
      // The field gets the place alone: her phone number is kept with it, and is not the field's to carry.
      const { phone: _phone, ...place } = user.home;
      void _phone;
      return <ChangeHomeForm home={chosen ? place : null} guessed={chosen ? null : user.home.name} />;
    }
    case "airport":
      return <ChangeAirportForm airport={user.homeAirportIata ? airportPlaceByIata(user.homeAirportIata) : null} />;
    case "phone":
      return <ChangePhoneForm phone={userPhone(user) ?? ""} />;
  }
}

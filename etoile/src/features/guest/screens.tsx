import "server-only";

import { Plane, PlaneTakeoff, Salad, Send } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Wordmark } from "@/components/brand/mark";
import { FirstRunPlate } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { Assure, FlowScaffold } from "@/components/ui/flow";
import { PageColumn } from "@/components/ui/page-parts";
import { LookList, LookRow, WhereRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { Loading, Skeleton, SkeletonRows } from "@/components/ui/states";
import { Time } from "@/components/ui/time";
import { icsForItems, type CalendarItem } from "@/lib/calendar";
import { BRAND } from "@/lib/brand";
import { requestOrigin, toAnyonesPlace, visitorFor } from "@/lib/guest";
import { requestNow } from "@/lib/request";
import { addDays, formatDate, formatDateRange, localDateOf, utcToZoned } from "@/lib/time";
import { ArrivalForm, type ArrivalDefaults } from "./arrival-form";
import { DietForm } from "./diet-form";
import { loadSharePage, type LoadedSharePage } from "./load";
import type { SharePageModel } from "./model";
import { SharePage } from "./page-view";
import { PasscodeForm } from "./passcode-form";
import { ReplyForm } from "./reply-form";
import { guestRoutes } from "./routes";

// The screens of a plan's shared page, for the routes under /[slug]. Each is an async server
// component: render it inside <Suspense> (it reads the address, a cookie and the database).
//
//   <SharePageScreen>     the page itself, its passcode gate, or the not-found page
//   <GuestReplyScreen>    each person's answer, and the host's questions
//   <GuestArrivingScreen> how a household gets there, or home
//   <GuestFoodScreen>     what they cannot eat
//
// A page that is not up, has been taken down, has passed its day, or never existed, and a
// link that is not one, all end in the same not-found page: an address never says what exists.

type Open = Extract<LoadedSharePage, { state: "open" }>;

/** The page for this address and link, or the not-found page. Never the gate: a personal link needs no passcode. */
async function guestPage(slug: string, token: string, flights = false): Promise<{ loaded: Open; now: Date }> {
  const now = await requestNow();
  const loaded = await loadSharePage(slug, token, { now, flights });
  if (loaded.state !== "open" || !loaded.page.household || !loaded.token) notFound();
  return { loaded, now };
}

// --- the page ---------------------------------------------------------------------------------------

export async function SharePageScreen({ slug, token }: { slug: string; token?: string }) {
  const now = await requestNow();
  const loaded = await loadSharePage(slug, token, { now, count: true });
  if (loaded.state === "not_found") notFound();
  if (loaded.state === "locked") return <PasscodeGate slug={loaded.slug} title={loaded.title} />;
  return (
    <PageColumn wide>
      <SharePage page={loaded.page} token={loaded.token} units={loaded.units} extras={loaded.extras} now={now} wide />
    </PageColumn>
  );
}

/** While the page is on its way: the invitation's piece of night at its real size, then paper. */
export function SharePageLoading() {
  return (
    <PageColumn wide>
      <Loading label="Loading the page">
        <div aria-hidden="true" className="min-h-[664px] bg-plate rail:min-h-[37.5rem] wide:min-h-[41rem]" />
        <div className="relative -mt-7 rounded-t-sheet bg-bg px-4 pt-4 rail:px-0">
          <div className="rail:mx-auto rail:grid rail:max-w-[72.5rem] rail:grid-cols-[minmax(0,1fr)_22.5rem] rail:gap-x-10 rail:px-8 rail:pt-6 wide:max-w-[80rem] wide:grid-cols-[minmax(0,1fr)_27.5rem] wide:gap-x-12">
            <Skeleton className="h-44 w-full rounded-card rail:col-start-2 rail:row-start-1" />
            <div className="rail:col-start-1 rail:row-start-1">
              <Skeleton className="mt-9 h-6 w-2/5 rail:mt-0" />
              <SkeletonRows rows={3} className="mt-3" />
            </div>
          </div>
        </div>
      </Loading>
    </PageColumn>
  );
}

/**
 * The top of a page that is not the invitation itself (the gate, the not-found page): the
 * product's name, so the screen belongs to something, and one sentence under a short piece of
 * the same night the invitation is drawn on (finding D32).
 */
function PlainPageTop({ title, label, children }: { title: string; label: string; children: string }) {
  return (
    <>
      <Wordmark className="mb-4" />
      <FirstRunPlate title={title} label={label}>
        {children}
      </FirstRunPlate>
    </>
  );
}

function PasscodeGate({ slug, title }: { slug: string; title: string }) {
  return (
    <PageColumn pad>
      <h1 className="sr-only">{title}</h1>
      <PlainPageTop title={title} label={`${title}: this page has a passcode`}>
        This page has a passcode.
      </PlainPageTop>
      <p className="mt-6 text-17 text-ink-2">Enter it once and this phone or computer is remembered for a month. If you were sent your own link, open that instead: it never asks.</p>
      <div className="mt-5">
        <PasscodeForm slug={slug} />
      </div>
    </PageColumn>
  );
}

/** A page that is not there. It says nothing about why: not up, taken down and never existed read the same. */
export function PageNotThere() {
  return (
    <PageColumn pad>
      <h1 className="sr-only">This page isn’t available.</h1>
      <PlainPageTop title="This page isn’t available." label="This page isn’t available">
        It may have been taken down, or the link may have changed.
      </PlainPageTop>
      <p className="mt-6 text-17 text-ink-2">Ask whoever sent it to you for a new one.</p>
      <div className="mt-5 flex">
        <Button size="main" href="/">
          Go to {BRAND.name}
        </Button>
      </div>
    </PageColumn>
  );
}

// --- what a link preview says -----------------------------------------------------------------------

/**
 * The title and description a pasted link shows in a message, and the picture beside them.
 * Never a guest's name, and nothing at all about a page that is not there.
 */
export async function sharePageMetadata(slug: string, guestToken?: string): Promise<Metadata> {
  const robots = { index: false, follow: false, nocache: true } as const;
  const gone: Metadata = { title: { absolute: "This page isn’t available" }, robots };
  // requestNow() also tells Next this is worked out for each request, never ahead of time.
  const now = await requestNow();
  const visitor = await visitorFor(slug, undefined, { now });
  if (visitor.state === "not_found") return gone;
  // A guest's link that is not one is the not-found page, and its tab says so too. A real one
  // gets the same words as the page's own address: never the guest's name, never a guest's view.
  if (guestToken !== undefined && (await visitorFor(slug, guestToken, { now })).state !== "open") return gone;
  const title = visitor.state === "locked" ? visitor.title : visitor.site.title || visitor.plan.title;
  if (visitor.state === "locked") return { title: { absolute: title }, description: "Open it with the passcode you were sent.", robots };
  const plan = visitor.plan;
  const when = plan.startDate ? formatDateRange(plan.startDate, plan.endDate ?? plan.startDate) : null;
  // A link's preview is read by every chat it is pasted into: the place as anyone may know it
  // (never a street, see toAnyonesPlace), whoever is looking (finding S2).
  const where = toAnyonesPlace(plan.destination)?.name || null;
  const facts = [when, where].filter(Boolean).join(" · ");
  const ask = visitor.site.repliesOpen ? "Say if you’re coming, and see the plan." : "See the plan.";
  const description = facts ? `${facts}. ${ask}` : ask;
  const origin = await requestOrigin();
  const image = { url: `/${slug}/card`, width: 1200, height: 630, alt: `${title}, as a constellation` };
  return {
    metadataBase: new URL(origin),
    title: { absolute: title },
    description,
    robots,
    openGraph: { type: "website", title, description, url: `/${slug}`, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

// --- a guest's own screens --------------------------------------------------------------------------

function bar(page: SharePageModel, token: string) {
  const routes = guestRoutes(page.slug, token);
  return { trip: page.title, backHref: routes.mine, backLabel: "Back to the page", routes };
}

export async function GuestReplyScreen({ slug, token }: { slug: string; token: string }) {
  const { loaded } = await guestPage(slug, token);
  const { page, extras } = loaded;
  const household = page.household!;
  const { routes, ...flow } = bar(page, token);
  if (!page.reply.open) {
    return (
      <FlowScaffold tool="Your reply" mark={Send} {...flow} title="Replies are closed." lead={`${page.host ?? "The host"} isn’t taking replies on the page any more. Tell them yourself if something has changed.`} />
    );
  }
  const several = household.members.length > 1;
  return (
    <FlowScaffold
      tool="Your reply"
      mark={Send}
      {...flow}
      title={several ? "Who’s coming?" : `Are you coming, ${household.members[0].first}?`}
      lead={page.reply.byLine ?? (several ? "One answer for each of you. You can change it later." : "You can change it later.")}
    >
      <ReplyForm slug={page.slug} token={token} back={routes.mine} members={household.members} allowMaybe={page.reply.allowMaybe} questions={page.reply.questions} answers={extras?.answers ?? {}} message={extras?.message ?? null} host={page.host} />
    </FlowScaffold>
  );
}

export async function GuestArrivingScreen({ slug, token, way }: { slug: string; token: string; way: "there" | "home" }) {
  const { loaded } = await guestPage(slug, token, true);
  const { page, extras } = loaded;
  const yours = page.yours!;
  const { routes, ...flow } = bar(page, token);
  const home = way === "home";
  const host = page.host ?? "the host";
  // "Orlando time": the place by its name alone, not a whole typed address line.
  const place = (page.clock?.place.name ?? page.forecastPlace?.name ?? "").split(",")[0].trim() || null;
  const current = home ? yours.home : yours.there;
  const local = current?.at ? utcToZoned(current.at.at, current.at.tz) : null;
  const defaults: ArrivalDefaults = {
    // The way home starts from the way there: someone who flew in most likely flies out.
    mode: current ? (current.mode === "train" || current.mode === "bus" ? "other" : current.mode) : home && yours.there && yours.there.mode !== "local" ? (yours.there.mode === "train" || yours.there.mode === "bus" ? "other" : yours.there.mode) : "",
    date: local?.date ?? (home ? (page.endDate ?? "") : (page.startDate ?? "")),
    time: local?.time ?? "",
    flight: current?.flight ?? "",
    from: current?.from ?? (home ? (yours.there?.from ?? "") : ""),
    ride: !current || current.rideNeed === "unknown" ? "" : ["needs_ride", "driver_assigned", "rideshare"].includes(current.rideNeed) ? "yes" : "no",
  };
  const locked = Boolean(current?.fromBooking);
  const flights = !home && !current && extras?.flights && !extras.flights.covered && extras.flights.links.length > 0 ? extras.flights : null;

  return (
    <FlowScaffold
      tool={home ? "Getting home" : "Getting there"}
      mark={home ? PlaneTakeoff : Plane}
      {...flow}
      title={locked ? (home ? "Your flight home is already on the plan." : "Your flight is already on the plan.") : home ? "How are you getting home?" : "How are you getting there?"}
      lead={locked ? `${host} saved it, so there’s nothing to type.${yours.rideAsked ? " Just say whether you need a ride." : ""}` : `So ${host} knows when ${home ? "you’re leaving" : "to expect you"}${yours.rideAsked ? ", and whether you need a ride" : ""}. A rough time is fine.`}
    >
      {locked && current ? (
        <Section gap="tight" aria-label="Your flight">
          <LookList>
            <LookRow
              icon={home ? PlaneTakeoff : Plane}
              label={home ? "Your flight home" : "Your flight"}
              value={current.line}
              sub={
                current.at ? (
                  <>
                    {home ? "Leaves" : "Lands"} {formatDate(localDateOf(current.at.at, current.at.tz), { weekday: true })}, <Time at={current.at.at} tz={current.at.tz} user={null} />
                    {current.rideLine ? ` · ${current.rideLine}` : ""}
                  </>
                ) : (
                  (current.rideLine ?? undefined)
                )
              }
            />
          </LookList>
        </Section>
      ) : null}
      {locked && !yours.rideAsked ? null : (
        <ArrivalForm
          slug={page.slug}
          token={token}
          back={routes.mine}
          direction={home ? "departure" : "arrival"}
          place={place}
          host={page.host}
          defaults={defaults}
          rideAsked={yours.rideAsked}
          locked={locked}
          minDate={page.startDate ? addDays(page.startDate, -30) : undefined}
          maxDate={page.endDate ? addDays(page.endDate, 30) : undefined}
        />
      )}
      {flights ? (
        <Section aria-labelledby="h-flights">
          <SectionHead id="h-flights" title="Still need to book?" />
          <div className="flex flex-col gap-2.5">
            {flights.links.map((link) => (
              <WhereRow key={link.name} name={link.name} sub={link.blurb} href={link.url} external />
            ))}
          </div>
          <Assure icon={Plane}>Each one opens already filled in: {flights.summary}. You book on their site, then tell {host} the flight here.</Assure>
        </Section>
      ) : null}
    </FlowScaffold>
  );
}

export async function GuestFoodScreen({ slug, token }: { slug: string; token: string }) {
  const { loaded } = await guestPage(slug, token);
  const { page, extras } = loaded;
  const household = page.household!;
  const { routes, ...flow } = bar(page, token);
  const coming = household.members.filter((member) => member.reply !== "no");
  const people = (coming.length > 0 ? coming : household.members).map((member) => ({ id: member.id, name: member.first, text: extras?.diet[member.id] ?? "" }));
  return (
    <FlowScaffold tool="Food" mark={Salad} {...flow} title={people.length > 1 ? "Anything any of you can’t eat?" : "Anything you can’t eat?"} lead="Allergies, vegetarian, things you’d rather skip. In your own words.">
      <DietForm slug={page.slug} token={token} back={routes.mine} people={people} host={page.host} />
    </FlowScaffold>
  );
}

// --- the calendar file ------------------------------------------------------------------------------

/**
 * The plan's dates and its days as a calendar file, with only what this visitor's page shows:
 * each thing on the plan with its own place, its end time and the line she wrote about it
 * (finding F12). The places are the ones the page's model holds, so someone with only the
 * page's address never gets a street in a file either.
 */
export function calendarFile(page: SharePageModel, origin: string, now: Date): string {
  const url = `${origin}/${page.slug}`;
  const where = page.plate.when.split(" · ").slice(1).join(" · ") || null;
  const items: CalendarItem[] = [];
  if (page.startDate) {
    items.push({ id: `plan-${page.planId}`, title: page.title, allDay: true, localDate: page.startDate, endDate: page.endDate ?? page.startDate, location: where, url });
  }
  const schedule = page.sections.find((section) => section.type === "schedule");
  if (schedule && schedule.type === "schedule") {
    for (const row of schedule.rows) {
      items.push({ id: `item-${row.id}`, title: row.title, start: row.at, end: row.until, allDay: !row.at, localDate: row.date, location: row.where ?? where, description: row.sub, url });
    }
  }
  return icsForItems(items, { now, calendarName: page.title });
}

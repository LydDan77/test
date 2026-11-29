import "server-only";

import { CalendarOff, KeyRound, Plane, PlaneTakeoff, Salad, Send } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Assure, FlowScaffold } from "@/components/ui/flow";
import { PageColumn } from "@/components/ui/page-parts";
import { LookList, LookRow, WhereRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { EmptyState, Loading, Skeleton, SkeletonRows } from "@/components/ui/states";
import { Time } from "@/components/ui/time";
import { requestOrigin } from "@/features/people/load";
import { icsForItems, type CalendarItem } from "@/lib/calendar";
import { visitorFor } from "@/lib/guest";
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
    <PageColumn>
      <SharePage page={loaded.page} token={loaded.token} units={loaded.units} extras={loaded.extras} now={now} />
    </PageColumn>
  );
}

/** While the page is on its way: the invitation's piece of night at its real size, then paper. */
export function SharePageLoading() {
  return (
    <PageColumn>
      <Loading label="Loading the page">
        <div aria-hidden="true" className="min-h-[664px] bg-plate" />
        <div className="relative -mt-7 rounded-t-sheet bg-bg px-4 pt-4">
          <Skeleton className="h-44 w-full rounded-card" />
          <Skeleton className="mt-9 h-6 w-2/5" />
          <SkeletonRows rows={3} className="mt-3" />
        </div>
      </Loading>
    </PageColumn>
  );
}

function PasscodeGate({ slug, title }: { slug: string; title: string }) {
  return (
    <PageColumn pad>
      <EmptyState headingLevel="h1" icon={KeyRound} title={title}>
        This page has a passcode. Enter it once and this phone or computer is remembered for a month.
      </EmptyState>
      <div className="mt-6">
        <PasscodeForm slug={slug} />
      </div>
    </PageColumn>
  );
}

/** A page that is not there. It says nothing about why: not up, taken down and never existed read the same. */
export function PageNotThere() {
  return (
    <PageColumn pad>
      <EmptyState headingLevel="h1" icon={CalendarOff} title="This page isn’t available.">
        It may have been taken down, or the link may have changed. Ask whoever sent it to you for a new one.
      </EmptyState>
    </PageColumn>
  );
}

// --- what a link preview says -----------------------------------------------------------------------

/**
 * The title and description a pasted link shows in a message, and the picture beside them.
 * Never a guest's name, and nothing at all about a page that is not there.
 */
export async function sharePageMetadata(slug: string): Promise<Metadata> {
  const robots = { index: false, follow: false, nocache: true } as const;
  // requestNow() also tells Next this is worked out for each request, never ahead of time.
  const visitor = await visitorFor(slug, undefined, { now: await requestNow() });
  if (visitor.state === "not_found") return { title: { absolute: "This page isn’t available" }, robots };
  const title = visitor.state === "locked" ? visitor.title : visitor.site.title || visitor.plan.title;
  if (visitor.state === "locked") return { title: { absolute: title }, description: "Open it with the passcode you were sent.", robots };
  const plan = visitor.plan;
  const when = plan.startDate ? formatDateRange(plan.startDate, plan.endDate ?? plan.startDate) : null;
  const where = plan.destination?.name ?? null;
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
  const place = page.clock?.place.name ?? page.forecastPlace?.name ?? null;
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

/** The plan's dates and its days as a calendar file, with only what this visitor's page shows. */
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
      items.push({ id: `item-${row.id}`, title: row.title, start: row.at, end: row.until, allDay: !row.at, localDate: row.date, location: where, description: row.sub, url });
    }
  }
  return icsForItems(items, { now, calendarName: page.title });
}

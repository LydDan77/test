import "server-only";

import { ArrowRight, ArrowUpRight, CalendarPlus, Check, Navigation, PencilLine, Radar } from "lucide-react";
import { MoreFold } from "@/components/ui/asides";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Card, ItemCard } from "@/components/ui/card";
import { CopyChip } from "@/components/ui/copy-chip";
import { FlowScaffold } from "@/components/ui/flow";
import { LookList, LookRow, RowList, StopRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import { toolMeta } from "@/components/ui/tools";
import { loadPlanView } from "@/features/plans/view";
import { requireUser } from "@/lib/auth";
import { flightDesignator } from "@/lib/domain";
import { flightStatusLinks, mapsLinks, providerName, type SearchKind } from "@/lib/booking";
import { calendarItemsForBooking, calendarLinks, localTimeLine } from "@/lib/calendar";
import { requestNow } from "@/lib/request";
import { TOOL_FOR_KIND } from "@/lib/templates";
import { BookingEndings } from "./detail-endings";
import { iconFor } from "./icons";
import { flowContext, kindSpec } from "./kinds";
import { firstNamesOf } from "./kinds/shared";
import { flowModel, toolHref } from "./model";
import { BookingToolLoading } from "./tool-screen";
import { SendSearch } from "./their-own";
import type { RowSpec } from "./types";

// One booking's own screen: /plans/<id>/<tool>/<bookingId>. Everything on record in plain
// rows; its times shown both ways; the confirmation code to copy; add to calendar; for a
// flight, where to see if it is on time; directions; the search to send to someone who books
// their own; Change, cancel it, remove it. The organizer's eyes only: it shows the code and
// the price.

export function BookingDetailPage({ kind, params }: { kind: SearchKind; params: Promise<{ planId: string; bookingId: string }> }) {
  return (
    <Suspense fallback={<BookingToolLoading layout="list" />}>
      <BookingDetailScreen kind={kind} params={params} />
    </Suspense>
  );
}

async function BookingDetailScreen({ kind, params }: { kind: SearchKind; params: Promise<{ planId: string; bookingId: string }> }) {
  const { planId, bookingId } = await params;
  const spec = kindSpec(kind);
  if (!spec) notFound();
  const tool = TOOL_FOR_KIND[kind];
  const user = await requireUser(`/plans/${planId}/${tool}/${bookingId}`);
  const now = await requestNow();
  const view = await loadPlanView(user, planId, { now, include: ["booking"] });
  // The booking must be one of this plan's, and of this tool's kind.
  const booking = view.data.bookings.find((row) => row.id === bookingId && row.kind === kind);
  if (!booking) notFound();

  const ctx = flowContext(view, user);
  const model = flowModel(view, kind);
  const root = toolHref(view.plan.id, tool);
  const target = model.open.find((entry) => entry.booking?.id === booking.id) ?? null;
  const settled = booking.status === "booked" || booking.status === "done";
  const cancelled = booking.status === "cancelled";
  const mark = view.thingsLeft.next?.kind === tool ? "next" : model.open.length === 0 && model.booked.length > 0 ? "lit" : toolMeta(tool).icon;

  // How this kind speaks of a booking on record, where "Booked" does not fit it (a night someone is cooking).
  const onRecord = settled ? (spec.onRecord?.(booking, ctx) ?? null) : null;
  const moments = settled || cancelled ? (spec.moments?.(booking, ctx) ?? []) : [];
  const recorded: RowSpec[] = target ? spec.rows(target, ctx).map((row) => ({ ...row, change: undefined })) : spec.bookedRows(booking, ctx).filter((row) => !(row.moment && moments.length > 0));
  const who = kind === "flight" ? "" : firstNamesOf(view, booking.personIds);
  // A pickup someone in the family drives is settled by naming the driver: there is no search to go on with.
  const familyPickup = booking.details.kind === "ride" && booking.details.rideType === "personal_pickup";
  // Who it is for is said once: a row that already names or counts the people stands for it (finding D20).
  const saysWho = recorded.some((row) => row.icon === "users" || row.key === "who" || row.key === "driver");
  const calendar = settled ? calendarItemsForBooking(booking) : [];
  const flight = settled && booking.details.kind === "flight" ? (booking.details.segments.find((segment) => Date.parse(segment.arrivesAt) > now.getTime()) ?? null) : null;
  const where = settled ? (spec.place?.(booking, ctx) ?? null) : null;
  const directions = where ? mapsLinks(null, where.place) : [];
  const share = target?.links[0] ? { url: target.links[0].url, words: `${target.search.summary}. The search is already filled in:` } : null;

  return (
    <FlowScaffold
      layout="list"
      tool={spec.toolName}
      trip={view.plan.title}
      mark={mark}
      backHref={root as Route}
      backLabel={`Back to ${spec.toolName.toLowerCase()}`}
      closeHref={view.plan.href as Route}
      title={booking.title}
      lead={settled ? spec.bookedLine(booking, ctx) : cancelled ? "This one was canceled. It’s kept here so you can see what it was." : (target?.search.summary ?? "Nothing filled in yet.")}
    >
      <Section gap="tight" aria-label="Where it stands">
        <Status kind={settled ? "done" : cancelled ? "none" : booking.status === "needed" ? "wait" : "going"}>
          {settled ? (onRecord?.status ?? `Booked${booking.provider ? ` with ${providerName(booking.provider)}` : ""}`) : cancelled ? "Canceled" : (target?.statusLabel ?? "Not booked yet")}
        </Status>
      </Section>

      {moments.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-when">
          <SectionHead id="h-when" title="When" />
          <RowList>
            {moments.map((moment) => (
              <StopRow key={moment.key} time={<Time at={moment.at} tz={moment.tz} user={user} variant="lockup" size="s" />} title={moment.title} sub={moment.sub} />
            ))}
          </RowList>
        </Section>
      ) : null}

      {settled && !onRecord?.noCode ? (
        <Section gap="tight" aria-labelledby="h-code">
          <SectionHead id="h-code" title="Confirmation" />
          <Card>{booking.confirmationCode ? <CopyChip label="Confirmation" value={booking.confirmationCode} mono /> : <p className="text-15 text-ink-2">This one came with no confirmation code.</p>}</Card>
        </Section>
      ) : null}

      {recorded.length > 0 || who ? (
        <Section gap="tight" aria-labelledby="h-details">
          <SectionHead id="h-details" title={settled || cancelled ? "What’s booked" : "What we’ll look for"} />
          <LookList>
            {recorded.map((row) => (
              <LookRow key={row.key} icon={iconFor(row.icon) ?? Check} label={row.label} value={row.value} sub={row.sub} />
            ))}
            {who && !saysWho ? <LookRow icon={iconFor("users") ?? Check} label="For" value={who} /> : null}
          </LookList>
        </Section>
      ) : null}

      {target && familyPickup ? (
        <Section gap="tight" aria-label="Change it">
          <Button kind="soft" size="main" href={root as Route} iconEnd={ArrowRight}>
            Change who’s driving, in Rides
          </Button>
        </Section>
      ) : target ? (
        <Section gap="tight" aria-label="Go on">
          <Button kind="primary" size="main" href={toolHref(view.plan.id, tool, { for: target.key }) as Route} iconEnd={ArrowRight}>
            Go on with the search
          </Button>
          {share ? (
            <div className="mt-4">
              <SectionHead as="h3" title="Send this search to someone" />
              <SectionSub>For whoever is booking it. The link opens the same search, already filled in.</SectionSub>
              <SendSearch url={share.url} words={share.words} />
            </div>
          ) : null}
        </Section>
      ) : null}

      {calendar.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-calendar">
          <SectionHead id="h-calendar" title="Add to calendar" />
          {/* One button for all of them; each one by itself waits behind a fold (finding D20: a flight's screen had nineteen buttons). */}
          <div className="flex flex-col gap-2.5">
            <Button kind="soft" block href={`/api/calendar/${booking.id}`} external icon={CalendarPlus}>
              {calendar.length > 2 ? `Add all ${calendar.length} to my calendar` : calendar.length === 2 ? "Add both to my calendar" : "Add it to my calendar"}
            </Button>
            <MoreFold more={calendar.length > 1 ? "One at a time, or Google and Outlook" : "Google Calendar or Outlook"} fewer="Show fewer">
              <div className="mt-2.5 flex flex-col gap-2.5">
                {calendar.slice(0, 8).map((item) => {
                  const links = calendarLinks(item).filter((link) => calendar.length === 1 || link.provider !== "outlook_work");
                  return (
                    <ItemCard
                      key={item.id}
                      icon={CalendarPlus}
                      title={item.title}
                      sub={localTimeLine(item) ?? undefined}
                      action={
                        <div className="flex flex-wrap gap-2">
                          {links.map((link) => (
                            <Button key={link.provider} kind="soft" href={link.url} external iconEnd={ArrowUpRight} aria-label={`${link.actionLabel}: ${item.title}`}>
                              {link.name}
                            </Button>
                          ))}
                        </div>
                      }
                    />
                  );
                })}
              </div>
            </MoreFold>
          </div>
        </Section>
      ) : null}

      {flight ? (
        <Section gap="tight" aria-labelledby="h-status">
          <SectionHead id="h-status" title="Is it on time?" />
          <ItemCard
            icon={Radar}
            title={`${flightDesignator(flight)} leaves at ${ctx.clock(flight.departsAt, flight.originTz)}.`}
            sub="These open the flight’s live page. Nothing here is checked by us."
            action={
              <div className="flex flex-wrap gap-2">
                {flightStatusLinks(flight).map((link) => (
                  <Button key={link.provider} kind="soft" href={link.url} external iconEnd={ArrowUpRight} aria-label={link.actionLabel}>
                    {link.name}
                  </Button>
                ))}
              </div>
            }
          />
        </Section>
      ) : null}

      {directions.length > 0 && where ? (
        <Section gap="tight" aria-labelledby="h-directions">
          <SectionHead id="h-directions" title={`Directions to ${where.label}`} />
          <div className="flex flex-col gap-2.5">
            {directions.map((link) => (
              <Button key={link.provider} kind="soft" block href={link.url} external icon={Navigation}>
                {link.actionLabel}
              </Button>
            ))}
          </div>
        </Section>
      ) : null}

      <Section aria-labelledby="h-change">
        <SectionHead id="h-change" title="Change it" />
        <div className="flex flex-col gap-2.5">
          {settled ? (
            <Button kind="soft" size="main" href={toolHref(view.plan.id, tool, { step: "save", booking: booking.id }) as Route} icon={PencilLine}>
              Change the details
            </Button>
          ) : null}
          <BookingEndings planId={view.plan.id} bookingId={booking.id} title={booking.title} canCancel={settled} />
        </div>
      </Section>
    </FlowScaffold>
  );
}

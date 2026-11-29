import { ArrowRight, CalendarDays, Navigation, Utensils } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { HomePlate, LeavePlate } from "@/components/sky";
import { tintAt } from "@/components/ui/avatar";
import { Button, MoreButton } from "@/components/ui/button";
import { Card, ItemCard } from "@/components/ui/card";
import { NowLine, RowList, StopNote, StopRow, WhoIsList, WhoIsRow } from "@/components/ui/rows";
import { ScreenTitle, Section, SectionHead, SectionSub } from "@/components/ui/section";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import { HeadsUpSection, peopleCount, placeFor, starsToDraw, starsToLookAt } from "@/features/home/parts";
import type { HomeBase } from "@/features/home/queries";
import type { SessionUser } from "@/lib/auth";
import { seedFromId, starCaption } from "@/lib/constellation";
import { firstNightAt } from "@/lib/sky";
import { KeepFresh } from "./keep-fresh";
import type { TravelDayStop, TravelDayView } from "./view";

// Travel day (DESIGN.md section 10; drawn in 6-travel-day.png): what Home becomes on the day
// she travels, in the same place under the same tab.
//
//   "Leave home by"   the plan's one time, on the trip's own plate, with its reason and one button
//   Today             the stops in order, with the line for now; each opens its booking, a
//                     flight its live status
//   Who's where       one row per household (at work: flights, landed or not; never a
//                     colleague's whereabouts)
//   Tonight           this evening's dinner or moment, and who will be there
//
// Then Heads up, which streams in by itself (the airport and the weather speak up today), and
// the way to everything else for the trip. The day after, Home is Home again.
//
// The facts are travelDayFrom() (./view): this file only lays them out with the system's parts.
// The stops are on paper, not on a sky: a sky never carries a list.

const LEAVE_BY_RULE = ["A9"] as const;

export function TravelDay({ user, view, day, now }: { user: SessionUser; view: HomeBase; day: TravelDayView; now: Date }) {
  const { plan, leave } = day;
  const tripHref = plan.href as Route;
  const place = placeFor(plan.destination, user.home, plan.startDate);
  const night = firstNightAt(place, plan.startDate, now);
  const seed = seedFromId(plan.id);
  const stars = starsToDraw(day.figure.stars);
  // The leave-by plate lights every star it is handed. So it is handed the plan's figure with
  // only what is really settled as a star, and everything else as the faint point of its slot:
  // a lit star is never shown before it is known to be lit (findings D17, A19 and P10).
  const settled = day.figure.stars.map(({ id, state, mag }) => ({ id, mag, state: state === "lit" ? ("lit" as const) : ("gone" as const) }));
  const plans = [plan, ...(view.next && view.next.plan.id !== plan.id ? [view.next.plan] : []), ...view.alsoComingUp.map((row) => row.plan)];
  const showWho = day.whosWhere.rows.length > 1 || (day.whosWhere.rows.length === 1 && plan.people > 1);
  // Tints are given out by order across the whole list, so two households never share a row of colours.
  const firstTint = day.whosWhere.rows.map((_, index) => day.whosWhere.rows.slice(0, index).reduce((sum, row) => sum + row.people.length, 0));

  return (
    <>
      <ScreenTitle roomy title={`Travel day, ${view.greeting.firstName}.`}>
        {day.sentence.lead ? `${day.sentence.lead} ` : null}
        <strong>{day.sentence.strong}</strong>
        {day.sentence.tail ? ` ${day.sentence.tail}` : null}
      </ScreenTitle>

      {/* one phone-wide column up to 1340; from there the plate and today stand beside who's where and tonight */}
      <div className="rail:max-w-[720px] wide:col-span-full wide:grid wide:max-w-none wide:grid-cols-[minmax(0,1fr)_496px] wide:items-start wide:gap-x-10">
        <div>
          {leave ? (
            <LeavePlate
              className="mt-3.5 rail:mt-7"
              place={place}
              night={night}
              seed={seed}
              stars={settled}
              label={leave.label}
              at={leave.at.at}
              tz={leave.at.tz}
              user={user}
              fromNow={leave.fromNow}
              reason={leave.reason}
              headingId="h-hero"
              action={
                leave.tell ? (
                  // the phone's share sheet, so it lands in the family chat she already uses
                  <ShareOrCopyButton kind="light" size="main" icon="send" title={leave.tell.title} text={leave.tell.text} path={leave.tell.path ?? undefined}>
                    {leave.tell.label}
                  </ShareOrCopyButton>
                ) : leave.directions ? (
                  <Button kind="light" size="main" href={leave.directions.href} external icon={Navigation}>
                    {leave.directions.label}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <HomePlate
              className="mt-3.5 rail:mt-7"
              place={place}
              night={night}
              seed={seed}
              // The day is not for chores: the figure stands as it is, with nothing ringed and no tag,
              // and the one button opens the trip, where today comes first.
              stars={starsToLookAt(stars)}
              href={tripHref}
              name={plan.title}
              where={[plan.placeText, plan.datesText].filter(Boolean).join(" · ")}
              meta={[plan.isExample ? "Example" : null, plan.people > 0 ? peopleCount(plan.people) : null, plan.countdown].filter(Boolean).join(" · ")}
              left={day.thingsLeft.headline}
              caption={starCaption(stars, { explain: view.keptCount < 3 })}
              subject={`${plan.title} as a constellation`}
              headingId="h-hero"
              action={
                <Button kind="light" size="main" href={tripHref} iconEnd={ArrowRight}>
                  Open the trip
                </Button>
              }
            />
          )}

          <Section gap="roomy" aria-labelledby="h-today">
            <SectionHead roomy id="h-today" title="Today" note={day.dateText} />
            {day.stops.length === 0 ? (
              <Card>
                <p className="text-17 text-ink-2">Nothing with a time on it today. The whole plan is under “See everything for this trip”.</p>
              </Card>
            ) : (
              <RowList>
                {day.stops.map((stop, index) => (
                  <Stops key={stop.key} stop={stop} user={user} nowBefore={index === day.nowIndex ? <Now day={day} user={user} now={now} /> : null} />
                ))}
                {day.nowIndex >= day.stops.length ? <Now day={day} user={user} now={now} /> : null}
              </RowList>
            )}
          </Section>
        </div>

        <div className="wide:mt-7">
          {showWho ? (
            <Section gap="roomy" className="wide:mt-0" aria-labelledby="h-who">
              <SectionHead roomy id="h-who" title={day.whosWhere.title} note={day.whosWhere.note ?? undefined} />
              {day.whosWhere.sentence ? <SectionSub>{day.whosWhere.sentence}</SectionSub> : null}
              <WhoIsList aria-labelledby="h-who">
                {day.whosWhere.rows.map((row, index) => (
                  <WhoIsRow
                    key={row.key}
                    people={row.people.map((member, place) => ({ name: member.name, tint: tintAt(firstTint[index] + place) }))}
                    names={row.names}
                    status={<Status kind={row.kind}>{row.words}</Status>}
                    asOf={row.asOf ?? undefined}
                  />
                ))}
              </WhoIsList>
            </Section>
          ) : null}

          {day.tonight.length > 0 ? (
            <Section gap="roomy" className={showWho ? undefined : "wide:mt-0"} aria-labelledby="h-tonight">
              <SectionHead roomy id="h-tonight" title="Tonight" />
              <div className="flex flex-col gap-2.5">
                {day.tonight.map((item) => (
                  // a suggestion and a thing already settled are both white cards: nothing glows on travel day
                  <ItemCard
                    key={item.key}
                    icon={item.kind === "event" ? CalendarDays : Utensils}
                    title={item.title}
                    sub={item.sub ?? undefined}
                    action={
                      <Button href={item.action.href as Route} iconEnd={ArrowRight}>
                        {item.action.label}
                      </Button>
                    }
                  />
                ))}
              </div>
            </Section>
          ) : null}

          {/* the plate already says when to leave: the leave-by note (rule A9) is not said twice */}
          <HeadsUpSection user={user} now={now} plans={plans} leaveOut={leave ? LEAVE_BY_RULE : undefined} />

          <MoreButton href={tripHref} className="mt-7 rail:mt-9">
            See everything for this trip
          </MoreButton>
        </div>
      </div>

      <KeepFresh />
    </>
  );
}

/** The line for now: a dot, "Now", the time where she is, and a few words. */
function Now({ day, user, now }: { day: TravelDayView; user: SessionUser; now: Date }) {
  return (
    <NowLine>
      <b>Now</b> <Time at={now} tz={day.nowLine.tz} user={user} />.{day.nowLine.words ? ` ${day.nowLine.words}` : null}
    </NowLine>
  );
}

/** One stop: its time both ways, what it is, and where it goes. The line for now sits above the next one. */
function Stops({ stop, user, nowBefore }: { stop: TravelDayStop; user: SessionUser; nowBefore: ReactNode }) {
  const tag =
    stop.note || stop.open || stop.live ? (
      <span className="flex flex-col gap-1">
        {stop.live ? (
          <Status kind="plain" size="s">
            {stop.live}
          </Status>
        ) : null}
        {stop.open ? (
          <Status kind="wait" size="s">
            {stop.open}
          </Status>
        ) : null}
        {stop.note ? <StopNote>{stop.note}</StopNote> : null}
      </span>
    ) : undefined;
  const time = <Time at={stop.at.at} tz={stop.at.tz} user={user} variant="lockup" size="s" />;
  return (
    <>
      {nowBefore}
      {stop.external ? (
        <StopRow href={stop.href} external time={time} title={stop.title} sub={stop.sub ?? undefined} tag={tag} />
      ) : (
        <StopRow href={stop.href as Route} time={time} title={stop.title} sub={stop.sub ?? undefined} tag={tag} />
      )}
    </>
  );
}

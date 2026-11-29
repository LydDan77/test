import { Car, PlaneLanding } from "lucide-react";
import type { ReactNode } from "react";
import { MoreFold } from "@/components/ui/asides";
import { tintAt, type StackPerson } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { Assure } from "@/components/ui/flow";
import { GroupLabel, TimeGap } from "@/components/ui/people-parts";
import { BringRow, RowList, StopRow, WhoIsList, WhoIsRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import type { ArrivalRow, BoardSide, HouseholdWhereabouts } from "@/lib/people";
import type { PeopleScreen } from "./load";
import { rideShape, showsRide, sourceWords, travelLine } from "./model";
import { listNames } from "./words";

// "How everyone arrives" and "The way home" (product spec section 12): each household's
// arrival, from the flights on record, from what they told the page, or typed in here, in the
// order they happen. Under it, who still has no way in. On the day it says where everyone has
// got to. The board itself comes from the plan's view; this only lays it out.

type Way = "arrival" | "departure";

/** How many households with nothing on record are listed before the rest are folded away. */
const MISSING_SHOWN = 4;

function StatusOfDay({ row }: { row: ArrivalRow }) {
  // Only what someone has marked: "Scheduled" and "Not booked" say nothing the row does not.
  switch (row.status.value) {
    case "landed":
    case "picked_up":
    case "en_route":
      return <Status kind="going">{row.status.label}</Status>;
    case "arrived":
      return <Status kind="done">{row.direction === "arrival" ? "Here" : row.status.label}</Status>;
    case "cancelled":
      return <Status kind="none">{row.status.label}</Status>;
    default:
      return null;
  }
}

function Row({ screen, row }: { screen: PeopleScreen; row: ArrivalRow }) {
  const { routes } = screen.model;
  const way = row.direction === "departure" ? "home" : undefined;
  const from = sourceWords(row);
  const changed = row.expected && row.scheduled;
  return (
    <StopRow
      href={routes.arrive(row.partyId, way)}
      time={row.at ? <Time at={row.at.at} tz={row.at.tz} user={screen.user} variant="lockup" size="s" /> : <TimeGap>No time yet</TimeGap>}
      title={row.who}
      sub={
        <>
          {travelLine(row)}
          {changed && row.scheduled ? (
            <>
              . Was <Time at={row.scheduled.at} tz={row.scheduled.tz} user={screen.user} />
            </>
          ) : null}
          {row.childCount > 0 ? `. ${row.childCount === 1 ? "1 child" : `${row.childCount} children`}` : ""}
          {from ? `. ${from}.` : ""}
        </>
      }
      tag={
        showsRide(row) || row.status.value !== "unknown" ? (
          <span className="flex flex-col gap-1">
            {showsRide(row) ? <Status kind={rideShape(row)}>{row.ride.label}</Status> : null}
            <StatusOfDay row={row} />
          </span>
        ) : undefined
      }
    />
  );
}

const WHERE_SHAPE: Record<HouseholdWhereabouts["state"], "done" | "going" | "wait"> = { here: "done", on_the_way: "going", due: "going", no_time: "wait", no_travel: "wait" };

/** On the day: where each household has got to, as the travel-day screen draws it. */
function WhosWhere({ screen }: { screen: PeopleScreen }) {
  const { whereabouts } = screen.view.people;
  const byId = new Map(screen.model.people.map((person) => [person.personId, person]));
  return (
    <>
      <SectionSub>{whereabouts.sentence}</SectionSub>
      <WhoIsList aria-label="Where everyone is" className="mb-5">
        {whereabouts.households.map((household, index) => {
          const people: StackPerson[] = household.personIds.map((id, at) => {
            const person = byId.get(id);
            return { name: person?.name ?? household.who, tint: person?.tint ?? tintAt(index + at) };
          });
          return <WhoIsRow key={household.rowKey ?? `none:${household.partyId}`} people={people} names={household.who} status={<Status kind={WHERE_SHAPE[household.state]}>{household.line}</Status>} />;
        })}
      </WhoIsList>
    </>
  );
}

function Board({ screen, side, way }: { screen: PeopleScreen; side: BoardSide; way: Way }) {
  const { routes } = screen.model;
  const there = way === "arrival";
  const home = there ? undefined : "home";
  const noTime = side.undated.filter((row) => row.mode !== "local");
  const local = side.undated.filter((row) => row.mode === "local");
  const blocks: ReactNode[] = [];

  for (const day of side.days) {
    for (const group of day.groups) {
      const key = `${day.date}:${group.place.key}`;
      blocks.push(
        <div key={key}>
          <GroupLabel note={day.isToday ? "Today" : undefined}>
            {day.label} · {group.place.label}
          </GroupLabel>
          <RowList>
            {group.rows.map((row) => (
              <Row key={row.key} screen={screen} row={row} />
            ))}
          </RowList>
          {group.runs.map((run) => (
            <Assure key={run.id} icon={Car}>
              {run.sentence}
              {run.seatCheck ? ` ${run.seatCheck.sentence}` : ""}
            </Assure>
          ))}
        </div>,
      );
    }
  }

  if (noTime.length > 0) {
    blocks.push(
      <div key="no-time">
        <GroupLabel>No time yet</GroupLabel>
        <RowList>
          {noTime.map((row) => (
            <Row key={row.key} screen={screen} row={row} />
          ))}
        </RowList>
      </div>,
    );
  }

  if (local.length > 0 && there) {
    blocks.push(
      <RowList key="local">
        {local.map((row) => (
          <StopRow key={row.key} href={routes.arrive(row.partyId)} time={<TimeGap>Already there</TimeGap>} title={row.who} sub="Lives nearby" />
        ))}
      </RowList>,
    );
  }

  if (side.missing.length > 0) {
    const row = (missing: (typeof side.missing)[number]) => (
      <BringRow
        key={missing.partyId}
        title={missing.label}
        status={<Status kind="wait">Not added yet</Status>}
        action={
          <Button href={routes.arrive(missing.partyId, home)} aria-label={`Add how ${listNames(missing.names)} ${there ? (missing.names.length === 1 ? "arrives" : "arrive") : missing.names.length === 1 ? "gets home" : "get home"}`}>
            Add it
          </Button>
        }
      />
    );
    // A fold that hides one row saves nothing: it is only used for two or more.
    const shown = side.missing.length <= MISSING_SHOWN + 1 ? side.missing.length : MISSING_SHOWN;
    const first = side.missing.slice(0, shown);
    const rest = side.missing.slice(shown);
    blocks.push(
      <div key="missing">
        <GroupLabel note={side.missing.length > 1 ? `${side.missing.length} ${side.missing.every((entry) => entry.personIds.length === 1) ? "people" : screen.view.words.parties}` : undefined}>{there ? "Still to add" : "Still to add for the way home"}</GroupLabel>
        <RowList as="ul">{first.map(row)}</RowList>
        {rest.length > 0 ? (
          <MoreFold className="mt-3" more={`See the other ${rest.length}`} fewer="Show fewer">
            <RowList as="ul" className="mt-3">
              {rest.map(row)}
            </RowList>
          </MoreFold>
        ) : null}
      </div>,
    );
  }

  return <div className="flex flex-col gap-5">{blocks}</div>;
}

/** "How everyone arrives": the board on the way in, with rides, and on the day who has landed. */
export function ArrivalsSection({ screen }: { screen: PeopleScreen }) {
  const { view, model } = screen;
  const { routes } = model;
  const side = view.people.board.arrivals;
  const solo = model.people.length <= 1;
  const title = solo ? "How you’re getting there" : "How everyone arrives";
  const onTheDay = side.days.some((day) => day.isToday);
  // A ride is only worth sorting out for someone who has not arrived yet.
  const ridesOpen = model.over ? 0 : side.rows.filter((row) => !row.past && !row.here && showsRide(row) && (!row.ride.resolved || (row.ride.credit !== null && row.ride.credit < 1))).length;
  const nothing = side.rows.length === 0;
  const shareable = !solo && !nothing && side.text !== "";

  return (
    <Section id="arrivals" aria-labelledby="h-arrivals" className="scroll-mt-4">
      {/* One way to Rides at a time: the quiet link here, or the button under the board while a ride is still open. */}
      <SectionHead id="h-arrivals" title={title} link={side.rows.length > 0 && ridesOpen === 0 ? { href: routes.rides, label: "Rides" } : undefined} />
      {nothing ? (
        <ItemCard
          className="mb-5"
          icon={PlaneLanding}
          title={solo ? "We don’t know how you’re getting there yet." : "We don’t know how anyone is getting there yet."}
          sub={
            solo
              ? "It fills in from the flights you save. Driving? Add it here."
              : `It fills in from the flights you save and from what each ${model.households.every((household) => household.solo) ? "person" : view.words.party} tells the page. Or add it here yourself.`
          }
          action={model.justYou ? <Button href={routes.flights}>Open Flights</Button> : <Button href={routes.send}>Send their links</Button>}
        />
      ) : onTheDay ? (
        <WhosWhere screen={screen} />
      ) : side.summary ? (
        <SectionSub>{side.summary}</SectionSub>
      ) : null}
      <Board screen={screen} side={side} way="arrival" />
      {ridesOpen > 0 || shareable ? (
        <div className="mt-4 flex flex-col gap-2.5">
          {ridesOpen > 0 ? (
            <Button href={routes.rides} block>
              Sort out the rides
            </Button>
          ) : null}
          {/* The board as a plain list for the family chat: first names, times, flights and rides only. */}
          {shareable ? (
            <ShareOrCopyButton title={view.plan.title} text={side.text} block copied="List copied">
              Share who lands when
            </ShareOrCopyButton>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

/** "The way home": the same board in reverse. Left out until anyone has a way home or a way there. */
export function WayHomeSection({ screen }: { screen: PeopleScreen }) {
  const { view, model } = screen;
  const side = view.people.board.departures;
  // Nothing to say about going home before anyone has a way there.
  if (side.rows.length === 0 && view.people.board.arrivals.rows.length === 0) return null;
  // Someone who lives nearby has no way home to show: with only them, there is nothing to list.
  if (side.rows.every((row) => row.mode === "local") && side.missing.length === 0) return null;
  return (
    <Section aria-labelledby="h-home">
      <SectionHead id="h-home" title={model.people.length <= 1 ? "Your way home" : "The way home"} />
      <Board screen={screen} side={side} way="departure" />
    </Section>
  );
}

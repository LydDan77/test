import { CarTaxiFront, Clock, Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LookList, LookRow, WhereRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Time } from "@/components/ui/time";
import { flightStatusLinks } from "@/lib/booking";
import { utcToZoned } from "@/lib/time";
import { ArrivalForm, type ArrivalDefaults } from "./arrival-form";
import type { PeopleScreen } from "./load";
import { travelLine } from "./model";
import { GoneScreen, PeopleFlow, whoOf } from "./parts";
import { arrivalDayRange } from "./words";
import { MarkArrival, RemoveArrival } from "./small-controls";

// How one household arrives, or goes home. When their travel comes from a flight on record, the
// flight is the truth: this shows it and points at Flights and Rides. Otherwise it is typed in
// here by hand ("Driving, about 4 PM", or a flight number and a time) and can be changed here.

const SAME_AS: Record<string, ArrivalDefaults["rideNeed"]> = {
  needs_ride: "needs_ride",
  driver_assigned: "needs_ride",
  rideshare: "needs_ride",
  not_needed: "not_needed",
  rental_car: "not_needed",
  own_car: "not_needed",
  unknown: "unknown",
};

export function ArriveScreen({ screen, partyId, way }: { screen: PeopleScreen; partyId: string; way: "there" | "home" }) {
  const { view, model, user } = screen;
  const { routes } = model;
  const household = model.households.find((entry) => entry.partyId === partyId);
  const party = view.data.parties.find((entry) => entry.id === partyId);
  if (!household || !party) return <GoneScreen screen={screen} />;

  const there = way === "there";
  const direction = there ? "arrival" : "departure";
  const side = there ? view.people.board.arrivals : view.people.board.departures;
  const row = side.rows.find((entry) => entry.partyId === partyId) ?? null;
  const stored = view.data.arrivals.find((entry) => entry.partyId === partyId && entry.direction === direction) ?? null;
  const fromFlight = Boolean(row?.flight?.bookingId);
  const who = whoOf(household);
  const yours = household.people.some((person) => person.you);
  const one = household.people.length === 1;
  const subject = yours ? "you" : who;
  const verb = yours || !one ? "are" : "is";
  const title = there ? `How ${verb} ${subject} getting there?` : `How ${verb} ${subject} getting home?`;
  const onOrAfter = Boolean(row?.localDate && row.localDate <= view.today);
  const marked = stored && ["landed", "picked_up", "arrived"].includes(stored.status);

  const marks =
    stored && there && (onOrAfter || marked) ? (
      <Section aria-labelledby="h-now">
        <SectionHead id="h-now" title="Where have they got to?" />
        <SectionSub>Mark it as you hear. It shows on the list for the day.</SectionSub>
        <MarkArrival planId={view.plan.id} arrivalId={stored.id} current={stored.status} />
      </Section>
    ) : null;

  if (fromFlight && row) {
    // A live tracker for the flight itself (the app cannot see the plane; these sites can).
    const booking = view.data.bookings.find((entry) => entry.id === row.flight?.bookingId);
    const segment = booking?.details.kind === "flight" && row.flight?.segmentIndex != null ? booking.details.segments[row.flight.segmentIndex] : undefined;
    const tracker = segment ? flightStatusLinks(segment)[0] : undefined;
    return (
      <PeopleFlow screen={screen} title={title} lead="This comes from the flight you saved. Change the flight in Flights and it changes here by itself.">
        <Section gap="tight" aria-labelledby="h-flight">
          <SectionHead id="h-flight" title="What’s booked" />
          <LookList>
            <LookRow icon={Plane} label="Flight" value={travelLine(row)} sub={row.place.label ? `${there ? "Lands at" : "Leaves from"} ${row.place.label}${row.place.terminal ? `, terminal ${row.place.terminal}` : ""}` : undefined} change={{ href: routes.flights }} />
            {row.at ? (
              <LookRow
                icon={Clock}
                label={there ? "Lands" : "Leaves"}
                value={
                  <>
                    {side.days.find((day) => day.date === row.localDate)?.label ?? ""}, <Time at={row.at.at} tz={row.at.tz} user={user} />
                  </>
                }
              />
            ) : null}
            {there ? <LookRow icon={CarTaxiFront} label="Ride from the airport" value={row.ride.label} sub={row.ride.seatCheck?.sentence} change={{ href: routes.rides }} /> : null}
          </LookList>
        </Section>
        {tracker ? (
          <Section gap="tight" aria-labelledby="h-track">
            <SectionHead id="h-track" title="Where the plane is" />
            <WhereRow href={tracker.url} external name={tracker.name} sub={`${tracker.actionLabel}. Opens in a new tab.`} />
          </Section>
        ) : null}
        {marks}
        <Section gap="tight">
          <Button size="main" href={routes.arrivals}>
            Back to how everyone arrives
          </Button>
        </Section>
      </PeopleFlow>
    );
  }

  // The example in the airport box is this trip's own airport: the one its other flights use, or the place itself when that is an airport.
  const usualAirport = side.rows.find((entry) => entry.place.iata)?.place.iata ?? view.people.board.arrivals.rows.find((entry) => entry.place.iata)?.place.iata ?? (view.plan.destination?.kind === "airport" ? view.plan.destination.iata : null) ?? null;
  const local = stored?.scheduledAt ? utcToZoned(stored.scheduledAt, stored.tz ?? view.plan.tz) : null;
  const storedMode = stored ? (stored.mode === "train" || stored.mode === "bus" ? "other" : stored.mode) : "";
  const defaults: ArrivalDefaults = {
    mode: storedMode,
    date: local?.date ?? (there ? view.plan.startDate : view.plan.endDate) ?? "",
    time: local?.time ?? "",
    flight: [stored?.carrier, stored?.number].filter(Boolean).join(" "),
    from: stored?.fromLabel ?? (there ? (party.origin?.name ?? "") : ""),
    rideNeed: SAME_AS[stored?.rideNeed ?? "unknown"] ?? "unknown",
    airport: stored?.toPlace?.kind === "airport" ? stored.toPlace : null,
  };

  return (
    <PeopleFlow screen={screen} title={title} lead={stored ? "Change anything that’s different now." : "A rough time is fine. If you booked their flight, save it in Flights instead and it shows up here by itself."}>
      <Section gap="tight" aria-label={there ? "How they arrive" : "How they get home"}>
        <ArrivalForm
          planId={view.plan.id}
          partyId={partyId}
          direction={direction}
          defaults={defaults}
          placeName={view.plan.destination?.name ?? null}
          doneHref={routes.arrivals}
          days={arrivalDayRange({ startDate: view.plan.startDate ?? null, endDate: view.plan.endDate ?? null })}
          examples={{ airport: usualAirport ?? undefined, from: party.origin?.name ?? undefined }}
        />
      </Section>
      {marks}
      {stored ? (
        <Section gap="tight">
          <RemoveArrival planId={view.plan.id} arrivalId={stored.id} doneHref={routes.arrivals} label={there ? "Take this arrival off the list" : "Take this trip home off the list"} />
        </Section>
      ) : null}
    </PeopleFlow>
  );
}

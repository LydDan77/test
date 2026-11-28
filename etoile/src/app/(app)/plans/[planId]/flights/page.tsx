import type { Metadata } from "next";
import { BookingToolPage } from "@/features/booking";

export const metadata: Metadata = { title: "Flights" };

// Flights: "Who's flying · Search · Save it". One row per group that travels together, each
// from its own airport with its own search. The shared booking flow (src/features/booking)
// draws it; what is particular to flights is in src/features/booking/kinds/flight.ts.
export default function FlightsPage({ params, searchParams }: PageProps<"/plans/[planId]/flights">) {
  return <BookingToolPage kind="flight" params={params} searchParams={searchParams} />;
}

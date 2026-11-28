import type { Metadata } from "next";
import { BookingDetailPage } from "@/features/booking";

export const metadata: Metadata = { title: "Flight booking" };

// One flight booking's own screen: every flight, the code, calendar, live status, change, cancel, remove.
export default function FlightBookingPage({ params }: PageProps<"/plans/[planId]/flights/[bookingId]">) {
  return <BookingDetailPage kind="flight" params={params} />;
}

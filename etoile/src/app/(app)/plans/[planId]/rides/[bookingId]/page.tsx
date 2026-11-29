import type { Metadata } from "next";
import { BookingDetailPage } from "@/features/booking";

export const metadata: Metadata = { title: "Ride" };

// One ride's own screen: what is on record, the code, calendar, directions, change, cancel, remove.
export default function RideBookingPage({ params }: PageProps<"/plans/[planId]/rides/[bookingId]">) {
  return <BookingDetailPage kind="ride" params={params} />;
}

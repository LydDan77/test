import type { Metadata } from "next";
import { BookingDetailPage } from "@/features/booking";

export const metadata: Metadata = { title: "A place to stay" };

// One stay's own screen: its times both ways, the code, how to get in (private), calendar,
// directions, change, cancel, remove.
export default function StayBookingPage({ params }: PageProps<"/plans/[planId]/stay/[bookingId]">) {
  return <BookingDetailPage kind="lodging" params={params} />;
}

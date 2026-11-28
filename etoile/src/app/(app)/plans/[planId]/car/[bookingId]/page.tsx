import type { Metadata } from "next";
import { BookingDetailPage } from "@/features/booking";

export const metadata: Metadata = { title: "Car booking" };

// One car booking's own screen: what is on record, the code, calendar, directions, change, cancel, remove.
export default function CarBookingPage({ params }: PageProps<"/plans/[planId]/car/[bookingId]">) {
  return <BookingDetailPage kind="car" params={params} />;
}

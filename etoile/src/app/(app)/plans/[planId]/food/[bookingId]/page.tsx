import type { Metadata } from "next";
import { BookingDetailPage } from "@/features/booking";

export const metadata: Metadata = { title: "A meal" };

// One meal's own screen: when it arrives (or when dinner is), where it goes, who it feeds,
// calendar, change, cancel, remove.
export default function FoodBookingPage({ params }: PageProps<"/plans/[planId]/food/[bookingId]">) {
  return <BookingDetailPage kind="meal" params={params} />;
}

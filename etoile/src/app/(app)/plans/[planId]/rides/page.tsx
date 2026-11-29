import type { Metadata } from "next";
import { RidesPage } from "@/features/rides/screen";

export const metadata: Metadata = { title: "Rides" };

// Rides: "Who lands when · Choose rides · Tell everyone". Who is picking up whom, and the cars
// that are booked for the rest. The screens are in src/features/rides; "Book them a car" runs
// on the shared booking flow (src/features/booking, kinds/ride.ts).
export default function Rides({ params, searchParams }: PageProps<"/plans/[planId]/rides">) {
  return <RidesPage params={params} searchParams={searchParams} />;
}

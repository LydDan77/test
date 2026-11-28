import type { Metadata } from "next";
import { BookingToolPage } from "@/features/booking";

export const metadata: Metadata = { title: "Car" };

// Car (3-car.png): "Your trip · Search · Save it". The whole screen is the shared booking flow
// (src/features/booking); what is particular to a car is in src/features/booking/kinds/car.ts.
export default function CarPage({ params, searchParams }: PageProps<"/plans/[planId]/car">) {
  return <BookingToolPage kind="car" params={params} searchParams={searchParams} />;
}

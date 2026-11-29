import type { Metadata } from "next";
import { BookingToolPage } from "@/features/booking";
import { staySettledExtra } from "@/features/stay/extras";

export const metadata: Metadata = { title: "Stay" };

// Stay: "What you need · Search · Save it". The whole screen is the shared booking flow
// (src/features/booking); what is particular to a place to stay is in src/features/stay:
// spec.ts (the search, the record, what is on record) and extras.tsx (who sleeps where).
export default function StayPage({ params, searchParams }: PageProps<"/plans/[planId]/stay">) {
  return <BookingToolPage kind="lodging" params={params} searchParams={searchParams} include={["people"]} extra={{ settled: staySettledExtra }} />;
}

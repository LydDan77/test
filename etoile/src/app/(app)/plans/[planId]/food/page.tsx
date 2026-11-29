import type { Metadata } from "next";
import { FoodToolPage } from "@/features/food/screens";

export const metadata: Metadata = { title: "Food" };

// Food: "Which night · Where from · Save it". The nights of the trip and the ways to feed one
// are Food's own screens (src/features/food/screens.tsx); an order that goes to a seller is the
// shared booking flow (src/features/booking) with src/features/food/spec.ts.
export default function FoodPage({ params, searchParams }: PageProps<"/plans/[planId]/food">) {
  return <FoodToolPage params={params} searchParams={searchParams} />;
}

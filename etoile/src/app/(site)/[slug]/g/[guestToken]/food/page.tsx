import type { Metadata } from "next";
import { Suspense } from "react";
import { GuestFoodScreen } from "@/features/guest/screens";
import { GuestScreenLoading } from "../loading-parts";

export const metadata: Metadata = { title: { absolute: "Food" }, robots: { index: false, follow: false } };

// What the people of a household cannot eat, in their own words.

export default function GuestFoodPage({ params }: PageProps<"/[slug]/g/[guestToken]/food">) {
  return (
    <Suspense fallback={<GuestScreenLoading label="Loading" />}>
      <Opened params={params} />
    </Suspense>
  );
}

async function Opened({ params }: Pick<PageProps<"/[slug]/g/[guestToken]/food">, "params">) {
  const { slug, guestToken } = await params;
  return <GuestFoodScreen slug={slug} token={guestToken} />;
}

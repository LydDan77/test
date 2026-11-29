import type { Metadata } from "next";
import { Suspense } from "react";
import { GuestArrivingScreen } from "@/features/guest/screens";
import { GuestScreenLoading } from "../loading-parts";

export const metadata: Metadata = { title: { absolute: "Getting there" }, robots: { index: false, follow: false } };

// How a household gets there (?way=home: how it gets home): a flight number and a time, a
// pasted confirmation, or "driving, about 4 PM".

export default function GuestArrivingPage({ params, searchParams }: PageProps<"/[slug]/g/[guestToken]/arriving">) {
  return (
    <Suspense fallback={<GuestScreenLoading label="Loading" />}>
      <Opened params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Opened({ params, searchParams }: Pick<PageProps<"/[slug]/g/[guestToken]/arriving">, "params" | "searchParams">) {
  const [{ slug, guestToken }, query] = await Promise.all([params, searchParams]);
  return <GuestArrivingScreen slug={slug} token={guestToken} way={query.way === "home" ? "home" : "there"} />;
}

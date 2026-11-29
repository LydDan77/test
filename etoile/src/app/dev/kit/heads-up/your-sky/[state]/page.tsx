import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { YourSkyFailed, YourSkyLoading, YourSkyView } from "@/features/sky/your-sky";
import { skyPlace } from "@/lib/sky";
import { HOME, YOUR_SKY_STATES } from "../../samples";

export const metadata: Metadata = { title: "The kit: Your sky, in every state" };

// /dev/kit/heads-up/your-sky/<state>: the Your sky screen itself with sample content, in the
// states that are hard to reach by hand: drawn, week-after, work, one, long, many, empty,
// empty-none, failed; and "loading". The picture its buttons would send is a real plan's, so
// here they answer that the picture could not be made.
// Not served in production.

export default function KitYourSkyStatePage({ params }: PageProps<"/dev/kit/heads-up/your-sky/[state]">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense fallback={<YourSkyLoading />}>
      <State params={params} />
    </Suspense>
  );
}

async function State({ params }: Pick<PageProps<"/dev/kit/heads-up/your-sky/[state]">, "params">) {
  const { state } = await params;
  if (state === "loading") return <YourSkyLoading />;
  const sample = YOUR_SKY_STATES[state];
  if (!sample) notFound();
  const sky = sample.sky();
  return sky ? <YourSkyView sky={sky} /> : <YourSkyFailed home={skyPlace(HOME)} />;
}

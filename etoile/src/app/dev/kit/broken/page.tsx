import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlainScreen } from "@/components/ui/plain-screen";
import { Lead } from "@/components/ui/section";

export const metadata: Metadata = { title: "The kit: a page that breaks" };

// /dev/kit/broken: a page that fails on purpose, to look at the app's own error screen
// (src/app/error.tsx) without breaking anything real.
//
//   /dev/kit/broken            says what it is for
//   /dev/kit/broken?now=1      throws while it is being drawn
//
// Not served in production.

export default function KitBrokenPage({ searchParams }: PageProps<"/dev/kit/broken">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <Breaks searchParams={searchParams} />
    </Suspense>
  );
}

async function Breaks({ searchParams }: Pick<PageProps<"/dev/kit/broken">, "searchParams">) {
  const { now } = await searchParams;
  if (now === "1") throw new Error("This page fails on purpose (/dev/kit/broken?now=1).");
  return (
    <PlainScreen>
      <h1 className="moment text-28">A page that breaks on purpose.</h1>
      <Lead className="mt-1.5">Add ?now=1 to the address to see the app’s own error screen.</Lead>
    </PlainScreen>
  );
}

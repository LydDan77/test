import type { Metadata } from "next";
import { Suspense } from "react";
import { SharePageLoading, SharePageScreen, sharePageMetadata } from "@/features/guest/screens";

// /[slug]/g/[guestToken]: the same page for one household (or one person), through their own
// link. It greets them by name, their star says "You", and they can answer. The token is the
// permission; a token that is not this page's is the not-found page. The link preview says
// nothing about who the link is for.

export async function generateMetadata({ params }: PageProps<"/[slug]/g/[guestToken]">): Promise<Metadata> {
  const { slug, guestToken } = await params;
  return sharePageMetadata(slug, guestToken);
}

export default function GuestPage({ params }: PageProps<"/[slug]/g/[guestToken]">) {
  return (
    <Suspense fallback={<SharePageLoading />}>
      <Opened params={params} />
    </Suspense>
  );
}

async function Opened({ params }: Pick<PageProps<"/[slug]/g/[guestToken]">, "params">) {
  const { slug, guestToken } = await params;
  return <SharePageScreen slug={slug} token={guestToken} />;
}

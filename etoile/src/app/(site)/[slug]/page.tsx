import type { Metadata } from "next";
import { Suspense } from "react";
import { SharePageLoading, SharePageScreen, sharePageMetadata } from "@/features/guest/screens";

// /[slug]: the page a plan shares with everyone coming. No app chrome and no account: anyone
// with the address may open it, and sees only what anyone may see. A page that is not up is
// the not-found page beside this file. Never indexed (the root layout says so for every page,
// and the metadata here says it again).

export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return sharePageMetadata(slug);
}

export default function SharedPage({ params }: PageProps<"/[slug]">) {
  return (
    <Suspense fallback={<SharePageLoading />}>
      <Opened params={params} />
    </Suspense>
  );
}

async function Opened({ params }: Pick<PageProps<"/[slug]">, "params">) {
  const { slug } = await params;
  return <SharePageScreen slug={slug} />;
}

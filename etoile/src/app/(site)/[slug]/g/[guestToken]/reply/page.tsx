import type { Metadata } from "next";
import { Suspense } from "react";
import { GuestReplyScreen } from "@/features/guest/screens";
import { GuestScreenLoading } from "../loading-parts";

export const metadata: Metadata = { title: { absolute: "Your reply" }, robots: { index: false, follow: false } };

// A household's reply, person by person, with the host's own questions.

export default function GuestReplyPage({ params }: PageProps<"/[slug]/g/[guestToken]/reply">) {
  return (
    <Suspense fallback={<GuestScreenLoading label="Loading your reply" />}>
      <Opened params={params} />
    </Suspense>
  );
}

async function Opened({ params }: Pick<PageProps<"/[slug]/g/[guestToken]/reply">, "params">) {
  const { slug, guestToken } = await params;
  return <GuestReplyScreen slug={slug} token={guestToken} />;
}

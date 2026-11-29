import type { Metadata } from "next";
import { SendAheadPage } from "@/features/send-ahead/screen";

export const metadata: Metadata = { title: "Send ahead" };

// Send ahead: "What you're sending · Where and when · Get the label". A box of gifts or a
// suitcase waiting where she is staying, its tracking afterwards, and her own mail while she is
// away. The screens are in src/features/send-ahead; the dates, the label and the note come from
// src/lib/shipping.
export default function SendAhead({ params, searchParams }: PageProps<"/plans/[planId]/send-ahead">) {
  return <SendAheadPage params={params} searchParams={searchParams} />;
}

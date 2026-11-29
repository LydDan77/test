import type { Metadata } from "next";
import { PageNotThere } from "@/features/guest/screens";

export const metadata: Metadata = { title: { absolute: "This page isn’t available" }, robots: { index: false, follow: false } };

// A shared page that is not there: not put up, taken down, past its day, never made, or a
// guest link that is not one. They read the same on purpose, so an address never says what exists.

export default function SharedPageNotFound() {
  return <PageNotThere />;
}

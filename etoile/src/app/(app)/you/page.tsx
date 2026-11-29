import type { Metadata } from "next";
import { YouScreen } from "@/features/settings/screen";

export const metadata: Metadata = { title: "You" };

// You (DESIGN.md section 10): her name, what the app knows about her, how times are shown,
// the weather on her clocks, which news Heads up reads, light or dark, Your sky, her data and
// the way out. The page is the static shell; everything about her streams in inside the
// screen's own <Suspense> boundaries (src/features/settings/screen.tsx).
export default function YouPage({ searchParams }: PageProps<"/you">) {
  return <YouScreen searchParams={searchParams} />;
}

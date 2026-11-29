import type { Metadata } from "next";
import { ClocksScreen } from "@/features/clock/screen";

export const metadata: Metadata = { title: "World clock" };

// The world-clock screen: every place as a full-width clock, who is there, "Add a place" and
// "Change the order" (DESIGN.md section 9). It stands alone, with back and close and no tabs.
// The page is the static shell; her clocks stream in inside the screen's own <Suspense>.
export default function ClocksPage() {
  return <ClocksScreen />;
}

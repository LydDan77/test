import type { Metadata } from "next";
import { Suspense } from "react";
import { YourSkyLoading, YourSkyScreen } from "@/features/sky/your-sky";

export const metadata: Metadata = { title: "Your sky" };

// Your sky (drawn in 7-signature.png and, empty, in states.png): every trip that is over, kept
// as its constellation, over the sky of home. The screen is a whole screen of its own (it
// brings its <main>, and the tabs step aside), so this page is only the boundary it streams
// in behind. See src/features/sky/your-sky.tsx.

export default function YourSkyPage() {
  return (
    <Suspense fallback={<YourSkyLoading />}>
      <YourSkyScreen />
    </Suspense>
  );
}

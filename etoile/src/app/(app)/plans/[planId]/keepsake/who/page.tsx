import type { Metadata } from "next";
import { WhoWasThereScreen } from "@/features/sky/who-was-there";

export const metadata: Metadata = { title: "Who was there" };

// "Who was there?", asked once after a get-together: see src/features/sky/who-was-there.tsx.
export default function WhoWasTherePage({ params }: PageProps<"/plans/[planId]/keepsake/who">) {
  return <WhoWasThereScreen params={params} />;
}

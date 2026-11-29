import type { Metadata } from "next";
import { ChangeYouScreen } from "@/features/settings/screen";

export const metadata: Metadata = { title: "Home airport" };

// One thing about her, changed: one question, one field, and back to You (DESIGN.md section 10).
export default function YouAirportPage() {
  return <ChangeYouScreen what="airport" />;
}

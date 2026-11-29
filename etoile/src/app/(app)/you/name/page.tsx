import type { Metadata } from "next";
import { ChangeYouScreen } from "@/features/settings/screen";

export const metadata: Metadata = { title: "Your name" };

// One thing about her, changed: one question, one field, and back to You (DESIGN.md section 10).
export default function YouNamePage() {
  return <ChangeYouScreen what="name" />;
}

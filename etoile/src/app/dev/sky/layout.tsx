import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "The sky" };

// /dev/sky: the gallery of the sky, the constellations and the world clock. Not served in
// production.
export default function SkyGalleryLayout({ children }: LayoutProps<"/dev/sky">) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}

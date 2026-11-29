import { notFound } from "next/navigation";
import { keepsakeFonts } from "@/components/sky/keepsake-fonts";
import { keepsakeSvg } from "@/components/sky/keepsake-image";
import { PLACES, SEEDS, WHEN, christmasPeople } from "../../samples";

// /dev/sky/keepsake/image: the sample keepsake as the picture that is sent, 1080 by 1350
// (keepsake.png). Not served in production.
export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production") notFound();
  void request.url; // per request: the fonts are read from disk
  const svg = keepsakeSvg({
    place: { ...PLACES.orlando, extras: { house: 1.25, houseX: 0.5, lights: true } },
    night: WHEN.christmasEve,
    seed: SEEDS.christmas,
    stars: christmasPeople({ tom: "lit", ben: "lit" }),
    name: "Hartley Family Christmas",
    where: "Orlando, Florida · Dec 19–27, 2026",
    facts: ["Nine of us.", "A full moon on Christmas Eve."],
    fonts: await keepsakeFonts(),
  });
  return new Response(svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "no-store" } });
}

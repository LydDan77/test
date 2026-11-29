import { KeepsakeCard, MoonDot } from "@/components/sky";
import { PLACES, SEEDS, WHEN, christmasPeople } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/keepsake: the picture "Send it to the family" sends, as drawn (keepsake.png): the
// card, and under it the same thing as the one picture that leaves the app, 1080 by 1350
// (/dev/sky/keepsake/image, from keepsakeSvg()).

export default function SkyKeepsakePage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    // the card is 432 by 540 whatever the screen (it is sent at 1080 by 1350); a narrower screen scrolls it
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 overflow-x-auto bg-[#E4E7F0] py-10">
      <KeepsakeCard
        place={{ ...PLACES.orlando, extras: { house: 1.25, houseX: 0.5, lights: true } }}
        night={WHEN.christmasEve}
        seed={SEEDS.christmas}
        stars={christmasPeople({ tom: "lit", ben: "lit" })}
        name="Hartley Family Christmas"
        where="Orlando, Florida · Dec 19–27, 2026"
        subject="The Hartley family as a constellation"
        facts={
          <>
            Nine of us. <MoonDot /> A full moon on Christmas Eve.
          </>
        }
      />
      {/* a picture served by a route handler, not a page: a plain link is right */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/dev/sky/keepsake/image" className="inline-flex min-h-11 items-center text-15 font-bold text-[#0E1730] underline decoration-2 underline-offset-4">
        The picture that is sent, 1080 by 1350
      </a>
    </main>
  );
}

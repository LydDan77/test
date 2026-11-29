import { ArrowLeft, Send, Share } from "lucide-react";
import { MoonDot, YourSky } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { KEPT, PLACES, SEEDS, christmasPeople } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/your-sky: Your sky on the morning after a trip, as drawn (7-signature.png).
// `?trips=30` would show more than twelve kept trips, with the year above each year's first row.

export default function SkyYourSkyPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <YourSky
      home={PLACES.minneapolis}
      back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" href="/dev/sky" />}
      share={<RoundButton kind="glass" icon={Share} label="Share your sky" href="/dev/sky" />}
      kicker="Welcome home, Lydia."
      title="Christmas is in your sky."
      newest={{
        name: "Hartley Family Christmas",
        where: "Orlando, Florida · Dec 19–27, 2026",
        seed: SEEDS.christmas,
        stars: christmasPeople({ tom: "lit", ben: "lit" }),
        subject: "The constellation of Hartley Family Christmas, kept",
        facts: (
          <>
            Nine of us. <MoonDot />A full moon on Christmas Eve.
          </>
        ),
      }}
      send={
        <Button kind="light" size="main" href="/dev/sky/keepsake" icon={Send}>
          Send it to the family
        </Button>
      }
      sendNote="Everyone gets this picture, with all nine names on it."
      earlierTitle="That makes seven."
      earlier={KEPT}
    />
  );
}

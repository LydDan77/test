import { ArrowLeft, ArrowRight } from "lucide-react";
import { YourSkyEmpty } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { PLACES } from "../../samples";
import { notFound } from "next/navigation";

// /dev/sky/your-sky/empty: Your sky before the first trip is over (states.png, right).

export default function SkyYourSkyEmptyPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <YourSkyEmpty
      home={PLACES.minneapolis}
      back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" href="/dev/sky" />}
      action={
        <Button kind="light" size="main" href="/dev/sky/trip" iconEnd={ArrowRight}>
          Open the Christmas trip
        </Button>
      }
    >
      When a trip is over, its constellation is kept here for good. Your first one is Christmas, 23 days away.
    </YourSkyEmpty>
  );
}

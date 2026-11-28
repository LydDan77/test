import { ArrowLeft, ArrowRight } from "lucide-react";
import { YourSkyEmpty } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { PLACES } from "../../samples";

// /dev/sky/your-sky/empty: Your sky before the first trip is over (states.png, right).

export default function SkyYourSkyEmptyPage() {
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

import { ArrowLeft, Share } from "lucide-react";
import { AfterCard, PlanThumbnail, TripCover } from "@/components/sky";
import { RoundButton } from "@/components/ui/button";
import { PLACES, SEEDS, WHEN, christmasThings, kickoffThings } from "../samples";

// /dev/sky/trip: a trip's cover as the drawn trip has it (2-trip.png), to hold beside that
// picture, with the paper that slides over its last 28px. From 960px it stands in the 720px
// column every screen but Home keeps beside the rail, with the cover's top corners rounded.

export default function SkyTripPage() {
  return (
    <main className="mx-auto w-full max-w-[430px] pb-24 rail:max-w-[720px] rail:pt-5">
      <TripCover
        place={PLACES.orlando}
        night={WHEN.christmasFirstNight}
        seed={SEEDS.christmas}
        stars={christmasThings()}
        name="LaFond Family Christmas"
        where="Orlando, Florida · Dec 19–27"
        count={{ figure: 23, words: "days to go" }}
        back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" href="/dev/sky/home" />}
        share={<RoundButton kind="glass" icon={Share} label="Share this trip" href="/dev/sky/page" />}
        rounded
      />
      <div className="relative -mt-7 rounded-t-sheet bg-bg px-4 pt-1.5 rail:px-0">
        <h2 className="moment mt-2.5 text-28 text-ink">3 things left</h2>
        <p className="text-17 text-ink-2">Do these and Christmas is all set.</p>
        <div className="mt-4">
          <AfterCard place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={christmasThings()} href="/dev/sky/trip" label="Your Christmas trip. Booking the car lights its star." title="When it’s booked, the car’s star comes on.">
            That leaves two things for Christmas.
          </AfterCard>
        </div>
        <div className="mt-7 flex items-center gap-3.5 rounded-card bg-surface p-3 shadow-card">
          <PlanThumbnail place={PLACES.austin} night={WHEN.kickoffFirstNight} seed={SEEDS.kickoff} stars={kickoffThings()} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="moment text-24 leading-[1.15] text-ink">Q1 Sales Kickoff</span>
            <span className="mt-[3px] text-15 text-ink-2">Austin · Jan 12–15</span>
          </span>
        </div>
      </div>
    </main>
  );
}

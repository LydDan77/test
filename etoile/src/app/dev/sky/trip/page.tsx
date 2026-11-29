import { ArrowLeft, Share } from "lucide-react";
import type { Route } from "next";
import { PaperOverCover } from "@/components/shell/page";
import { AfterCard, PlanThumbnail, TripCover } from "@/components/sky";
import { RoundButton } from "@/components/ui/button";
import { PlanRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Status } from "@/components/ui/status";
import { PLACES, SEEDS, WHEN, christmasThings, kickoffThings } from "../samples";

// /dev/sky/trip: a trip's cover as the drawn trip has it (2-trip.png), to hold beside that
// picture, with the paper that slides over its last 28px (<PaperOverCover>). From 960px it
// stands in the 720px column every screen but Home keeps beside the rail, with the cover's top
// corners rounded. Under it: the after-card of a flow, and another plan's row with its thumbnail.

const HERE = "/dev/sky/trip" as Route;

export default function SkyTripPage() {
  return (
    <main className="mx-auto w-full max-w-[430px] pb-24 rail:max-w-[720px] rail:pt-5">
      <TripCover
        place={PLACES.orlando}
        night={WHEN.christmasFirstNight}
        seed={SEEDS.christmas}
        stars={christmasThings()}
        name="Hartley Family Christmas"
        where="Orlando, Florida · Dec 19–27"
        count={{ figure: 23, words: "days to go" }}
        back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" href="/dev/sky/home" />}
        share={<RoundButton kind="glass" icon={Share} label="Share this trip" href="/dev/sky/page" />}
        rounded
      />
      <PaperOverCover>
        <Section gap="first" aria-labelledby="h-left">
          <SectionHead id="h-left" title="3 things left" big live />
          <SectionSub>Do these and Christmas is all set.</SectionSub>
          <AfterCard place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={christmasThings()} href={HERE} label="Your Christmas trip. Booking the car lights its star." title="When it’s booked, the car’s star comes on.">
            That leaves two things for Christmas.
          </AfterCard>
        </Section>
        <Section aria-labelledby="h-also">
          <SectionHead id="h-also" title="Also coming up" />
          <PlanRow
            href={HERE}
            thumb={<PlanThumbnail place={PLACES.austin} night={WHEN.kickoffFirstNight} seed={SEEDS.kickoff} stars={kickoffThings()} />}
            name="Q1 Sales Kickoff"
            where="Austin · Jan 12–15"
            status={<Status kind="next">3 people still need flights</Status>}
          />
        </Section>
      </PaperOverCover>
    </main>
  );
}

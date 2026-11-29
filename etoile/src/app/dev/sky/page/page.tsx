import { Navigation, Share } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { PaperOverCover } from "@/components/shell/page";
import { NowClock, PlacePicture, PlanThumbnail } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { PageCard, PictureCard } from "@/components/ui/card";
import { Section, SectionHead } from "@/components/ui/section";
import { Status } from "@/components/ui/status";
import { InvitationDemo } from "../demos";
import { NOW, PLACES, SEEDS, WHEN, christmasPeople, reading } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/page: the top of the family's page as the drawn one has it (5-page.png), to hold
// beside that picture: the invitation, "Right now in Orlando", and where we're staying; then
// the card that stands for the page on Home.

const HERE = "/dev/sky/page" as Route;

export default function SkyInvitationPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[430px] pb-24">
      <InvitationDemo />
      <PaperOverCover className="pt-4 pb-10 rail:px-4">
        <NowClock place={PLACES.orlando} reading={reading("Clear", 74)} now={NOW} frozen />
        <Section aria-labelledby="h-stay">
          <SectionHead id="h-stay" title="Where we’re staying" />
          <PictureCard
            picture={<PlacePicture place={{ ...PLACES.orlando, extras: { house: 1.7, houseX: 0.4 } }} noon={WHEN.christmasNoon} />}
            title="Lakeside house"
            action={
              <Button kind="soft" block icon={Navigation} href={HERE}>
                Get directions
              </Button>
            }
          >
            Right on the lake, with room for all nine of us.
          </PictureCard>
        </Section>
        <Section aria-labelledby="h-card">
          <SectionHead id="h-card" title="The family’s page, as a card" />
          <PageCard
            thumb={
              <Link href={HERE} aria-label="Open the family’s page" className="flex-none rounded-chip">
                <PlanThumbnail size="page" place={{ ...PLACES.orlando, extras: { house: true, lights: true } }} night={WHEN.christmasEve} seed={SEEDS.christmas} stars={christmasPeople()} />
              </Link>
            }
            address="etoile.app/hartley-christmas"
            status={<Status kind="going">7 of 9 have replied</Status>}
            action={
              <Button kind="soft" icon={Share} href={HERE}>
                Share
              </Button>
            }
          />
        </Section>
      </PaperOverCover>
    </main>
  );
}

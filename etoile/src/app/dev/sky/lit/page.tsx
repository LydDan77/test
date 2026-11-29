import { ArrowLeft, ArrowRight, Share, UsersRound } from "lucide-react";
import type { Route } from "next";
import { PaperOverCover } from "@/components/shell/page";
import { AfterCard, HomePlate, TripCover } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { Section, SectionHead } from "@/components/ui/section";
import { Tiles, ToolTile } from "@/components/ui/tile";
import { toolMeta } from "@/components/ui/tools";
import { starCaption, type StarState } from "@/lib/constellation";
import { PLACES, SEEDS, WHEN, christmasThings } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/lit: a star seen coming on as a screen arrives (the `fresh` prop).
//
// She has just saved the car's booking on another screen. Each picture here is told which star
// that was (fresh="car"): the figure stands complete instead of drawing itself in, and that one
// star blooms, with its ring and its lines, when the picture is seen. The tile's gold edge
// fades. Reload the page to see it again. With reduced motion everything is simply lit.

const HERE = "/dev/sky/lit" as Route;
const L: StarState = "lit";
// the car is booked; who's coming is next; the groceries are still to do
const AFTER_THE_CAR: StarState[] = [L, L, L, L, L, "hollow", L, "next", L, L];

export default function SkyLitPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  const stars = christmasThings(AFTER_THE_CAR);
  const car = toolMeta("car");
  const people = toolMeta("people");
  return (
    <main className="mx-auto w-full max-w-[430px] pb-24">
      {/* the trip she comes back to: its cover, the done card, and the tool's tile */}
      <TripCover
        place={PLACES.orlando}
        night={WHEN.christmasFirstNight}
        seed={SEEDS.christmas}
        stars={stars}
        fresh="car"
        name="Hartley Family Christmas"
        where="Orlando, Florida · Dec 19–27"
        count={{ figure: 23, words: "days to go" }}
        back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to the sky gallery" href="/dev/sky" />}
        share={<RoundButton kind="glass" icon={Share} label="Share this trip" href="/dev/sky/page" />}
      />
      <PaperOverCover>
        <Section gap="first" aria-labelledby="h-done">
          <SectionHead id="h-done" title="The after-card, after the act" />
          <AfterCard place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={stars} href={HERE} tool="Car" fresh="car">
            2 things left.
          </AfterCard>
        </Section>
        <Section aria-labelledby="h-before">
          <SectionHead id="h-before" title="…and before it" />
          <AfterCard place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={christmasThings()} href={HERE} tool="Car" />
        </Section>
        <Section aria-labelledby="h-tiles">
          <SectionHead id="h-tiles" title="The tool’s tile" />
          <Tiles>
            <ToolTile href={HERE} icon={car.icon} name={car.name} status="done" words="Booked: a minivan" fresh />
            <ToolTile href={HERE} icon={people.icon} name={people.name} status="next" words="Needs you" />
          </Tiles>
        </Section>
        <Section aria-labelledby="h-home">
          <SectionHead id="h-home" title="Home’s plate" />
          <HomePlate
            place={PLACES.orlando}
            night={WHEN.christmasFirstNight}
            seed={SEEDS.christmas}
            stars={stars}
            fresh="car"
            href={HERE}
            name="Hartley Family Christmas"
            where="Orlando, Florida · Dec 19–27"
            meta="9 people · 23 days to go"
            left="2 things left"
            caption={starCaption(stars)}
            headingId="h-lit-hero"
            action={
              <Button kind="light" size="main" href={HERE} icon={UsersRound} iconEnd={ArrowRight}>
                See who hasn’t replied
              </Button>
            }
          />
        </Section>
      </PaperOverCover>
    </main>
  );
}

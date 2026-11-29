"use client";

import { ArrowRight, Car, UsersRound } from "lucide-react";
import { useState } from "react";
import { HomePlate, InvitationPlate, CornerLink } from "@/components/sky";
import { Button, ButtonPair } from "@/components/ui/button";
import { StarGlyph } from "@/components/ui/star-glyph";
import { starCaption, type StarState } from "@/lib/constellation";
import { Moon } from "lucide-react";
import { PLACES, SEEDS, WHEN, christmasPeople, christmasThings } from "./samples";

// The two moments the look is built around, to try by hand: she says "Yes, I booked it" and
// the car's star comes on; a guest taps "I'm coming" and theirs does. Gallery only.

const L: StarState = "lit";
const D: StarState = "hollow";
const N: StarState = "next";
// the order the things still left are due: the car, then who's coming, then the groceries
const STEPS: StarState[][] = [
  [L, L, N, L, L, D, L, D, L, L],
  [L, L, L, L, L, D, L, N, L, L],
  [L, L, L, L, L, N, L, L, L, L],
  [L, L, L, L, L, L, L, L, L, L],
];
const LEFT = ["3 things left", "2 things left", "1 thing left", "All set"];
const ACTIONS = ["Find a minivan", "See who hasn’t replied", "Order the groceries", "Open the trip"];

/** Home's plate, with a button beside it that settles the next thing, so the star can be watched coming on. */
export function HomePlateDemo({ roomy = false, explain = true }: { roomy?: boolean; explain?: boolean }) {
  const [step, setStep] = useState(0);
  const stars = christmasThings(STEPS[step]);
  return (
    <div>
      <HomePlate
        place={PLACES.orlando}
        night={WHEN.christmasFirstNight}
        seed={SEEDS.christmas}
        stars={stars}
        href="/dev/sky/trip"
        name="Hartley Family Christmas"
        where="Orlando, Florida · Dec 19–27"
        meta="9 people · 23 days to go"
        left={LEFT[step]}
        caption={starCaption(stars, { explain: explain && step === 0 })}
        subject="Your Christmas trip as a constellation"
        roomy={roomy}
        headingId="h-demo-hero"
        action={
          <Button kind="light" size="main" roomy={roomy} href="/dev/sky/trip" icon={step === 0 ? Car : step === 1 ? UsersRound : undefined} iconEnd={ArrowRight}>
            {ACTIONS[step]}
          </Button>
        }
      />
      <p className="mt-3 flex flex-wrap items-center gap-2 text-15 text-ink-2">
        <Button onClick={() => setStep((s) => Math.min(3, s + 1))} disabled={step === 3}>
          {step === 3 ? "Every star is lit" : "Say “Yes, I booked it”"}
        </Button>
        <Button kind="outline" onClick={() => setStep(0)}>
          Start again
        </Button>
      </p>
    </div>
  );
}

/** The family's page, as Tom sees it: tap "I'm coming" and his star comes on. The picture does not move. */
export function InvitationDemo() {
  const [coming, setComing] = useState(false);
  return (
    <InvitationPlate
      place={{ ...PLACES.orlando, extras: { house: 1.3, houseX: 0.42, lights: true } }}
      night={WHEN.christmasEve}
      seed={SEEDS.christmas}
      stars={christmasPeople({ viewer: "tom", tom: coming ? "lit" : "next" })}
      greeting="Tom, you’re invited"
      corner={<CornerLink href="/dev/sky">Not Tom?</CornerLink>}
      title="Hartley Family Christmas"
      when="Dec 19–27 · Orlando, Florida"
      reply={
        coming ? (
          <ButtonPair replied>
            <Button kind="glass" size="pair" aria-pressed="true" lead={<StarGlyph kind="lit" className="size-[26px]" />}>
              You’re coming
            </Button>
            <Button kind="glass" size="pair" onClick={() => setComing(false)}>
              Change reply
            </Button>
          </ButtonPair>
        ) : (
          <ButtonPair>
            <Button kind="light" size="pair" onClick={() => setComing(true)}>
              I’m coming
            </Button>
            <Button kind="glass" size="pair">
              Can’t make it
            </Button>
          </ButtonPair>
        )
      }
      note={
        coming ? (
          <>
            <b>You’re coming, Tom.</b>
            <br />
            That makes eight of nine.
          </>
        ) : (
          <>
            <b>7 of 9 are coming so far.</b>
            <br />
            Say yes and your star comes on.
          </>
        )
      }
      moonIcon={<Moon strokeWidth={2} aria-hidden="true" />}
      moonLine="There’ll be a full moon on Christmas Eve."
    />
  );
}

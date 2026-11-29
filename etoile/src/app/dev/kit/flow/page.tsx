import { ArrowUpRight, CalendarCheck, Car, ClipboardPaste, CloudOff, MapPin, PlaneLanding, RotateCw, Sunset, WandSparkles } from "lucide-react";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AfterCard } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { FieldStack, TextInput } from "@/components/ui/field";
import { Assure, FlowScaffold, PasteCard } from "@/components/ui/flow";
import { LookList, LookRow, WhereRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { PLACES, SEEDS, WHEN, christmasThings } from "../../sky/samples";
import { SheetDemo } from "../demos";

export const metadata: Metadata = { title: "The kit: a guided flow" };

// /dev/kit/flow: one whole step of a guided flow, built only from the system, to hold against
// the drawings.
//
//   /dev/kit/flow               "Booking a car", step 2 (3-car.png)
//   /dev/kit/flow?sheet=1       the same with its sheet open (3b-car-return.png)
//   /dev/kit/flow?state=form    a form with a mistake, and its main button pinned (states.png, first)
//   /dev/kit/flow?state=error   something went wrong (states.png, second)
//
// Not served in production.

const KIT = "/dev/kit" as Route;
const STEPS = ["Your trip", "Search", "Save it"] as const;
const BAR = { tool: "Rental car", trip: "Hartley Family Christmas", mark: "next", backHref: KIT, closeHref: KIT, steps: STEPS } as const;

export default function KitFlowPage({ searchParams }: PageProps<"/dev/kit/flow">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <Screen searchParams={searchParams} />
    </Suspense>
  );
}

async function Screen({ searchParams }: Pick<PageProps<"/dev/kit/flow">, "searchParams">) {
  const { state, sheet } = await searchParams;
  if (state === "form") return <FormWithMistake />;
  if (state === "error") return <SomethingWentWrong />;
  return <CarSearch sheetOpen={sheet === "1"} />;
}

function CarSearch({ sheetOpen }: { sheetOpen: boolean }) {
  return (
    <FlowScaffold
      {...BAR}
      step={2}
      title="Ready to search for your minivan."
      lead="We filled this in from your flights. Change anything that looks off."
      after={
        // What this will change: the trip's own small constellation on a plate. The only star on the screen.
        <AfterCard place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={christmasThings()} href={KIT} label="Your Christmas trip. Booking the car lights its star." title="When it’s booked, the car’s star comes on.">
          That leaves two things for Christmas.
        </AfterCard>
      }
    >
      <Section gap="tight" aria-labelledby="h-look">
        <SectionHead id="h-look" title="Here’s what we’ll look for" />
        <LookList>
          <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM" because="30 minutes after you land" becauseIcon={PlaneLanding} change={{ href: KIT }} />
          <LookRow icon={CalendarCheck} label="Drop off" value="Sun Dec 27, 9:00 AM" sub="Same place" change={{ href: KIT }} />
          <LookRow icon={Car} label="Car" value="A minivan, 7 seats" change={{ href: KIT }} />
        </LookList>
        <Assure icon={Sunset}>Sunset is 5:33 PM that day, so you’ll drive to the house in daylight.</Assure>
      </Section>

      <Section gap="tight" aria-labelledby="h-where">
        <SectionHead id="h-where" title="Where to look" />
        <div className="flex flex-col gap-2.5">
          <WhereRow href={"/dev/kit/flow?sheet=1" as Route} name="Kayak" sub="Compares all the rental companies" />
          <WhereRow href={"/dev/kit/flow?sheet=1" as Route} name="Expedia" sub="Good if you want to add insurance" />
          <WhereRow href={"/dev/kit/flow?sheet=1" as Route} name="Turo" sub="Rent a car from a local owner" />
        </div>
        <Assure icon={WandSparkles}>The search opens already filled in. Just pick a car and book it there.</Assure>
      </Section>

      <Section gap="tight" aria-labelledby="h-already">
        <PasteCard
          id="h-already"
          title="Already booked it?"
          action={
            <Button kind="outline" href={"/dev/kit/flow?state=form" as Route} icon={ClipboardPaste}>
              Paste confirmation
            </Button>
          }
        >
          Paste your confirmation and we’ll fill in the rest.
        </PasteCard>
      </Section>

      <Section gap="tight" aria-label="The sheet">
        <SheetDemo openAtStart={sheetOpen} />
      </Section>
    </FlowScaffold>
  );
}

function FormWithMistake() {
  return (
    <FlowScaffold
      {...BAR}
      step={3}
      title="Paste your confirmation."
      lead="The email from the rental company. We’ll pull out the dates and the pickup spot."
      action={
        <Button kind="primary" size="main">
          Save the booking
        </Button>
      }
    >
      <FieldStack className="mt-[22px]">
        <TextInput
          label="Confirmation"
          name="confirmation"
          defaultValue="Thanks for booking with us!"
          error="We couldn’t find a confirmation number in that. It’s usually six letters and numbers, like K7QX2M."
        />
        <TextInput label="Who’s driving?" optional name="driver" placeholder="Name on the licence" />
      </FieldStack>
    </FlowScaffold>
  );
}

function SomethingWentWrong() {
  return (
    <FlowScaffold {...BAR} step={2} icon={CloudOff} title="We couldn’t open Kayak just now." lead="Your search is saved and nothing was lost. It’s usually back within a minute.">
      <div className="mt-5 flex flex-col gap-2.5">
        <Button kind="primary" size="main" href={KIT} icon={RotateCw}>
          Try again
        </Button>
        <Button kind="soft" size="main" href={KIT} iconEnd={ArrowUpRight}>
          Try Expedia instead
        </Button>
      </div>
      <Section gap="tight" aria-labelledby="h-holding">
        <SectionHead id="h-holding" title="What we’re holding for you" />
        <LookList>
          <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM" change={{ href: KIT }} />
          <LookRow icon={Car} label="Car" value="A minivan, 7 seats" change={{ href: KIT }} />
        </LookList>
      </Section>
    </FlowScaffold>
  );
}

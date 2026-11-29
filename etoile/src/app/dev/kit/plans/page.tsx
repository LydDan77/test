import { ListChecks, Package } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FinePrint, MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { ChoiceRow } from "@/components/ui/rows";
import { Tag } from "@/components/ui/tag";
import { Group, Specimen, Stack } from "../parts";
import { TRIP_STATES } from "./samples";

export const metadata: Metadata = { title: "The kit: Trips, New, a trip and its settings" };

// /dev/kit/plans: the parts the Trips slice added to the system (src/components/ui/asides.tsx),
// in every state, and a trip's own screen in each state it has to read well in.
// Not served in production.

export default function KitPlansPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">Trips, New, a trip and its settings</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">Three small parts these screens needed, and a trip in every state. Everything else on them is the kit as it stands.</p>

      <Group id="asides" title="Asides" note="Small things said beside a screen’s main content. Built from parts that are drawn: the “More” pill, a field’s mistake line, the 13px “as of” line.">
        <Specimen label="MoreFold, closed" note="The rest of a long list, folded behind one quiet pill. A native <details>: it opens before the page’s scripts arrive, by keyboard, and says whether it is open.">
          <Stack>
            <ItemCard icon={ListChecks} title="Arrange airport pickups." sub="Due Dec 12." kicker="To do" action={<Button>Mark done</Button>} />
            <MoreFold more="See the other 2" fewer="Show fewer">
              <Stack className="mt-3">
                <ItemCard icon={ListChecks} title="Confirm who cooks what." sub="Due Dec 12." kicker="To do" action={<Button>Mark done</Button>} />
                <ItemCard icon={Package} title="1 box is on its way." sub="It should arrive Dec 21." kicker="Send ahead" action={<Button>Track it</Button>} />
              </Stack>
            </MoreFold>
          </Stack>
        </Specimen>
        <Specimen label="MoreFold, open">
          <MoreFoldOpen />
        </Specimen>
        <Specimen label="Problem" note="An action that did not work, as a sentence under the button that was pressed. Announced when it appears. Never red, never a toast.">
          <Stack>
            <div>
              <Button>Put it away</Button>
              <Problem>We could not put it away just now. Try again in a moment.</Problem>
            </div>
            <div>
              <Button kind="primary" size="main">
                Make this plan
              </Button>
              <Problem>That is more people than a plan can hold. A very long sentence still wraps under its button and never runs off the side of the screen.</Problem>
            </div>
          </Stack>
        </Specimen>
        <Specimen label="FinePrint" note="One quiet 13px line: where a fact came from, or what could not be reached.">
          <Stack>
            <FinePrint className="mt-0">We couldn’t reach: Airport status, Weather alerts. The rest is up to date.</FinePrint>
            <FinePrint className="mt-0">
              <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
                Weather data by Open-Meteo.com
              </a>
            </FinePrint>
            <FinePrint className="mt-0 text-center">Change the name, the place or the dates, make a copy, or put it away.</FinePrint>
          </Stack>
        </Specimen>
      </Group>

      <Group id="trip" title="A trip, in each state" note="The real screen with a sample plan: the Hartley family Christmas of the product spec, bent into each state. Its buttons act on a plan that does not exist.">
        {(Object.keys(TRIP_STATES) as (keyof typeof TRIP_STATES)[]).map((state) => (
          <Specimen key={state} label={state}>
            <ChoiceRow href={`/dev/kit/plans/trip?state=${state}` as Route} title={TRIP_STATES[state]} />
          </Specimen>
        ))}
      </Group>
    </main>
  );
}

/** The fold with its list showing, as it stands after the pill is pressed. */
function MoreFoldOpen() {
  return (
    <Stack>
      <ItemCard icon={ListChecks} title="Arrange airport pickups." sub="Due Dec 12." kicker="To do" action={<Button>Mark done</Button>} />
      <MoreFold more="See the other 2" fewer="Show fewer" open>
        <Stack className="mt-3">
          <ItemCard icon={ListChecks} title="Confirm who cooks what." sub="Due Dec 12." kicker="To do" action={<Button>Mark done</Button>} />
          <ItemCard icon={Package} title="1 box is on its way." sub="It should arrive Dec 21." kicker="Send ahead" action={<Button>Track it</Button>} />
        </Stack>
      </MoreFold>
    </Stack>
  );
}
